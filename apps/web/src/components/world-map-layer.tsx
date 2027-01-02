import { SHORE_NEIGHBORS, shoreGroundKey, shoreMaskAt, usesStandardShore } from '@/lib/shore-autotile';
import { NpcSprite } from '@/components/npc-sprite';
import { MonsterSvg } from '@/components/monster-svg';
import { MONSTERS_BY_ID, WORLD_MAP_ID, casinoSpots, fieldMonsters, interiorById, interiorPartAt, interiorTerrainAt, mappedPartAt, npcsOn, npcGone, storyBattleById, storyBattleOpen, terrainAt, tileArtFor, tileDetailAt, wrap } from '@aozoraquest/core';
import { PLAINS_VARIANTS, TERRAIN_TILES, fallbackTile, pixelPart, pixelTile, renderArt, shoreTile } from '@/components/world-tiles';
import { isFutabaGuild } from '@/lib/futaba-guild';
import { HALF, TILE, VIEW } from '@/lib/world-view';
import { placedSpotSprites } from '@/components/placed-spot-sprites';

/**
 * ワールドマップのタイルと NPC (スクロール層の中身)。プレイヤー中央固定のビューポートに、
 * 歩行スクロール用の余白 scrollPadding マスを足して描く。
 */
export function WorldMapLayer({ at, scrollPadding, flags, opened = [] }: { at: { x: number; y: number; mapId?: string }; scrollPadding: number; flags: readonly string[]; opened?: readonly string[] }) {
  // ビューポートのタイル列 (プレイヤー中央固定)。平地は見た目バリアントを散らす。
  // **同じパーツは <defs> に 1 回だけ定義して <use> で参照する** (#605)。全地形が
  // ドット絵 (タイルあたり最大 ~150 rect) になったので、マスごとにインライン展開すると
  // ビューポートだけで数千〜万 rect の DOM になり、歩くたびの再描画がモバイルで重くなる。
  // 今いるマップ (#424)。内部なら地形もパーツもそのマップから引く。
  const inside = at.mapId ? interiorById(at.mapId) ?? null : null;
  const tileDefs = new Map<string, React.ReactElement>();
  const tiles = [];
  for (let vy = -scrollPadding; vy < VIEW + scrollPadding; vy++) {
    for (let vx = -scrollPadding; vx < VIEW + scrollPadding; vx++) {
      // 内部マップ (#424) は端で折り返さない (範囲外は外側の絵。省略 = 山)。
      const x = inside ? at.x - HALF + vx : wrap(at.x - HALF + vx);
      const y = inside ? at.y - HALF + vy : wrap(at.y - HALF + vy);
      const t = inside ? interiorTerrainAt(inside, x, y) : terrainAt(x, y);
      // ドット絵 (エディタ or 同梱 #605) → 従来の SVG → 代表色のべた塗り、の順に倒す。
      // **パーツ (index) ごとの絵を最優先。** 「縦の橋」のように、通行判定は同じで
      // 絵だけ違うパーツを足せるようにするため、地形 id ではなく index で引く。
      const pi = inside ? interiorPartAt(inside, x, y) : mappedPartAt(x, y);
      // **独自のパーツ表を持つ内部マップは index で引かない** (#626)。`part:<index>` は
      // フィールドと番号空間を共有するので、村の 4 番が「以前フィールドの 4 番に
      // 描いた水の絵」になってしまう。地形名だけで引く。
      const ownParts = !!inside?.parts;
      const artOf = (terrain: string) => (ownParts ? pixelTile(terrain) : pixelPart(pi, terrain));
      // 平地でドット絵が無いときだけ SVG バリアント (見た目散らし) が効くので、id に含める。
      const detail = t === 'plains' && !artOf(t) ? tileDetailAt(x, y) : 0;
      const mask = usesStandardShore(t, ownParts ? undefined : pi) ? shoreMaskAt(x, y, (nx, ny) => {
        if (!inside) return terrainAt(wrap(nx), wrap(ny));
        return nx < 0 || ny < 0 || nx >= inside.size || ny >= inside.size ? undefined : interiorTerrainAt(inside, nx, ny);
      }) : null;
      const groundAt = (neighbor: number) => {
        const [dx, dy] = SHORE_NEIGHBORS[neighbor]!;
        const nx = inside ? x + dx : wrap(x + dx), ny = inside ? y + dy : wrap(y + dy);
        const terrain = inside ? interiorTerrainAt(inside, nx, ny) : terrainAt(nx, ny);
        const index = inside ? interiorPartAt(inside, nx, ny) : mappedPartAt(nx, ny);
        return (ownParts ? pixelTile(terrain) : pixelPart(index, terrain)) ?? TERRAIN_TILES[terrain] ?? fallbackTile(terrain);
      };
      const groundKey = mask === null ? '' : shoreGroundKey(mask, x, y, (nx, ny) => {
        const terrain = inside ? interiorTerrainAt(inside, nx, ny) : terrainAt(wrap(nx), wrap(ny));
        const index = inside ? interiorPartAt(inside, nx, ny) : mappedPartAt(wrap(nx), wrap(ny));
        return `${ownParts ? 'own' : (index ?? 'x')}-${terrain}`;
      });
      const defId = `wt-${ownParts ? `i:${inside!.id}` : (pi ?? 'x')}-${t}-${detail}-${mask ?? 'plain'}-${groundKey}`;
      if (!tileDefs.has(defId)) {
        tileDefs.set(
          defId,
          <g id={defId} key={defId}>
            {(mask === null ? artOf(t) : shoreTile(mask, defId, groundAt))
              ?? (t === 'plains' ? PLAINS_VARIANTS[detail] : TERRAIN_TILES[t])
              ?? fallbackTile(t)}
          </g>,
        );
      }
      tiles.push(<use key={`${vx}-${vy}`} href={`#${defId}`} x={vx * TILE} y={vy * TILE} />);
    }
  }
  tiles.unshift(<defs key="tile-defs">{[...tileDefs.values()]}</defs>);

  // ビューポート内の NPC (#425)。ドット絵 (npc:<id>) → 代替の見た目 (人form) に倒す。
  const npcSprites = [];
  // 今いるマップの NPC だけ描く (#613)。内部マップは端で折り返さないので wrap しない。
  for (const n of npcsOn(inside?.id ?? WORLD_MAP_ID)) {
    const relative = (value: number) => wrap(value + scrollPadding) - scrollPadding;
    const vx = inside ? n.x - (at.x - HALF) : relative(n.x - (at.x - HALF));
    const vy = inside ? n.y - (at.y - HALF) : relative(n.y - (at.y - HALF));
    if (vx < -scrollPadding || vy < -scrollPadding || vx >= VIEW + scrollPadding || vy >= VIEW + scrollPadding) continue;
    const gone = npcGone(n, flags);
    if (gone && n.hideMark === 'none') continue; // 何も描かない (D-CASTLE-001)。マスは塞いだまま、話せる。
    npcSprites.push(
      <g key={`npc-${n.id}`} transform={`translate(${vx * TILE},${vy * TILE})`}>
        {gone
          // 立ち去ったあと (D-HOMURA-SHOW-001): 本人は描かず、すすの跡だけ。マスは塞いだまま、話すと跡の地の文。
          ? <SootMark id={n.id} />
          : isFutabaGuild(n)
          ? <text x={TILE / 2} y={-TILE / 3} textAnchor="middle" fontSize={TILE * 0.42} fill="white" stroke="#202030" strokeWidth={2} paintOrder="stroke">ギルド</text>
          : <NpcSprite npc={n} />}
      </g>,
    );
  }

  // 立つと開くマスの床の印 (D-EARLY-002)。カジノの両替・景品・台の前の床に、うすい四すみのかぎ。
  // マスはデータ (InteriorMap.casino) から引くので、どの内部マップのカジノにも付く。絵は tileArt の spot-mark。
  const spotMarks = inside ? casinoSpots(inside.id).flatMap(({ x, y }) => {
    const vx = x - (at.x - HALF), vy = y - (at.y - HALF);
    if (vx < -scrollPadding || vy < -scrollPadding || vx >= VIEW + scrollPadding || vy >= VIEW + scrollPadding) return [];
    return [<svg key={`spot-mark-${x}-${y}`} data-spot-mark={`${x},${y}`} x={vx * TILE} y={vy * TILE} width={TILE} height={TILE} viewBox="0 0 32 32" opacity={0.75}>{renderArt(tileArtFor('spot-mark'))}</svg>];
  }) : [];

  // 宝箱・キラキラ (D-CHEST-001)。NPC と固定モンスターの下に重ねる。
  const placedSprites = placedSpotSprites({ mapId: inside?.id ?? WORLD_MAP_ID, inside: !!inside, at, scrollPadding, flags, opened });

  // 固定モンスター (D-STORY-009 M3)。sprite のものを、まだ居るあいだだけ描く (見た目だけ。戦闘はサーバーが決める)。
  const mapId = inside?.id ?? WORLD_MAP_ID;
  for (const m of fieldMonsters()) {
    const battle = m.sprite && m.mapId === mapId ? storyBattleById(m.battleId) : undefined;
    const def = battle ? MONSTERS_BY_ID[battle.monsterId] : undefined;
    if (!battle || !def || !storyBattleOpen(battle, m.requireFlags, flags)) continue;
    const relative = (value: number) => wrap(value + scrollPadding) - scrollPadding;
    const vx = inside ? m.x - (at.x - HALF) : relative(m.x - (at.x - HALF));
    const vy = inside ? m.y - (at.y - HALF) : relative(m.y - (at.y - HALF));
    if (vx < -scrollPadding || vy < -scrollPadding || vx >= VIEW + scrollPadding || vy >= VIEW + scrollPadding) continue;
    npcSprites.push(
      <svg key={`fm-${m.id}`} x={vx * TILE} y={vy * TILE} width={TILE} height={TILE} viewBox="0 0 100 100">
        <MonsterSvg species={def.species} size={100} tint={def.tint} monsterId={def.id} />
      </svg>,
    );
  }

  return <>{tiles}{spotMarks}{placedSprites}{npcSprites}</>;
}

/** 立ち去った NPC の跡 (黒いすすの染み)。 */
function SootMark({ id }: { id: string }) {
  return <g data-npc-gone={id} opacity={0.8}>
    <ellipse cx={16} cy={22} rx={11} ry={5} fill="#14141c" opacity={0.55} />
    <ellipse cx={13} cy={21} rx={5} ry={2.5} fill="#05050a" opacity={0.7} />
    <circle cx={21} cy={20} r={1.6} fill="#05050a" opacity={0.6} />
    <circle cx={9} cy={24} r={1.1} fill="#05050a" opacity={0.5} />
  </g>;
}
