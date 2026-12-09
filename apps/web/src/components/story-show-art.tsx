import { allNpcs, MONSTERS_BY_ID, type StoryShowMotion } from '@aozoraquest/core';
import { MonsterSvg } from '@/components/monster-svg';
import { NpcPortrait } from '@/components/npc-image';
import { npcImageUrl } from '@/lib/npc-image';

/**
 * 演出 show の絵 (D-HOMURA-SHOW-001)。`monster:<id>` はモンスターの絵、`npc:<id>` は NPC の会話イラスト
 * (無ければマップのドット絵の 1 コマ目を大きく)。どちらもデータにある絵だけ。見つからなければ何も出さない。
 * 動きは CSS (story-effect-layer の aq-show-*)。reduced-motion では動かさずに出す。
 */
export function StoryShowArt({ art, motion }: { art: string; motion: StoryShowMotion }) {
  const [kind, id] = art.split(':') as ['monster' | 'npc', string];
  const body = kind === 'monster' ? monsterArt(id) : npcArt(id);
  if (!body) return null;
  return (
    <div data-testid="story-show" data-art={art} data-motion={motion} className={`aq-show aq-show-${motion}`}
      style={{ position: 'absolute', top: '0.5em', bottom: 'calc(35% + 2.5em)', left: 0, right: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {motion === 'fly-away' && <div className="aq-show-trail" />}
      <div style={{ position: 'relative', width: 'min(70%, 220px)', maxHeight: '100%', display: 'flex', justifyContent: 'center' }}>{body}</div>
    </div>
  );
}

function monsterArt(id: string): React.ReactNode {
  const def = MONSTERS_BY_ID[id];
  return def ? <MonsterSvg species={def.species} tint={def.tint} monsterId={def.id} size={200} /> : null;
}

function npcArt(id: string): React.ReactNode {
  const npc = allNpcs().find((n) => n.id === id);
  if (!npc) return null;
  if (npc.portraitImage) return <NpcPortrait src={npcImageUrl(npc.id, 'portrait', npc.portraitImage)} name={npc.name} fitMap />;
  if (npc.spriteImage) {
    return <NpcPortrait src={npcImageUrl(npc.id, 'sprite', npc.spriteImage)} name={npc.name} fitMap
      mapSprite={{ frames: npc.spriteImage.width === npc.spriteImage.height * 2 ? 2 : 1 }} />;
  }
  return null;
}
