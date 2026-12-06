import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CRAFT_TUNING,
  allStoneIds,
  EQUIPMENT_BY_ID,
  ITEMS,
  SALE_TUNING,
  bonusText,
  canEquip,
  equipHands,
  forgedLevel,
  gearKey,
  isMasterwork,
  isSellableMaterial,
  parseNpcLine,
  jobDisplayName,
  leveledName,
  salePowerFor,
  signed,
  tierForRegion,
  tierRecommendLabel,
  townShopStock,
  type HeroClass,
  type EquipmentDef,
  type GearSelection,
  type Town,
  shopKeeperFor,
  worldOverlay,
  withCharacterNames,
} from '@aozoraquest/core';
import type { CraftedPiece } from '@/lib/crafting';
import { DialogueWindow } from '@/components/dialogue-window';
import type { DialogueLine } from '@/lib/dialogue';
import { sceneDialogue } from '@/lib/scene-dialogue';
import { ShopItemSection } from './shop-item-section';
import { ShopExchangeSection } from './shop-exchange-section';
import { canAffordStonePrice, stonePriceText } from '@/lib/stone-price';
import { GearDeltaText } from './gear-delta-text';
import { SellPanel, ShopTabs, UsedShelf, type ShopTab } from './shop-market';
import { SellGearPanel } from './shop-sell-gear';
import type { MarketView } from '@/lib/use-market';
import { useHandle } from '@/lib/handle-cache';

/**
 * なんでも屋 (docs/20, W6b)。街に入ると開ける制作 + 合成モーダル。
 *
 * - **制作** (つくってもらう): パワー + 素材をわたす。できあがりの強化値は
 *   −1〜+5 で、制作時の luk が下限を引き上げる (「うんが高いほど下振れしにくい」)。
 * - **合成** (きたえてもらう): 同じアイテム・同じ強化値 2 つ → +1。+6 以上への
 *   唯一の道 = 過剰なアイテムを燃やすシンク。
 * - 装備できない品も制作・所持は可能 (転職準備 / クエスト交換の材料 — docs/20)。
 */

export type LastShopAction =
  | { kind: 'craft' | 'forge'; piece: CraftedPiece }
  // ひきとりの結果もモーダル内のセリフ窓で出す (#607) — 以前は世界の通知行に出していて、
  // この全画面モーダルの背面に描かれてプレイヤーには見えなかった。
  | { kind: 'sell'; materialId: string; count: number; powerGained: number }
  // 装備を店に うった (D-GEAR-SELL-001)。
  | { kind: 'sellGear'; count: number; powerGained: number }
  | { kind: 'buy'; itemId: string }
  | { kind: 'exchange'; id: string };

const NO_ALLY_WORN: ReadonlyMap<string, number> = new Map();

/** 初回チュートリアル (最初の街のなんでも屋) を出したか。 */
const SHOP_TUTORIAL_KEY = 'aozora:shop-tutorial-done';

/** アイテムごとの「合成できる最良の組」(同強化値 2 個体の最大レベル)。
 *  装備中の個体は候補から除外 (そうび中の武器が黙って燃えるのを防ぐ)。
 *  仲間の装備は (品・強化値) で持つので、その数だけ同じ強化値の個体を残す (D-PARTY-004 §6。サーバーも断る)。 */
function bestForgePair(pieces: CraftedPiece[], equippedRkeys: readonly string[], allyWorn: ReadonlyMap<string, number>): { level: number; rkeys: [string, string] } | null {
  const equipped = new Set(equippedRkeys);
  const byLevel = new Map<number, CraftedPiece[]>();
  for (const p of pieces) {
    if (equipped.has(p.rkey)) continue;
    if (p.level >= CRAFT_TUNING.levelMax) continue;
    const list = byLevel.get(p.level) ?? [];
    list.push(p);
    byLevel.set(p.level, list);
  }
  let best: { level: number; rkeys: [string, string] } | null = null;
  for (const [level, list] of byLevel) {
    const free = list.length - (allyWorn.get(gearKey(list[0]!.itemId, level)) ?? 0);
    if (free >= 2 && (!best || level > best.level)) {
      best = { level, rkeys: [list[0]!.rkey, list[1]!.rkey] };
    }
  }
  return best;
}

export function ShopModal({
  town,
  townIndex,
  archetype,
  balance,
  materials,
  pieces,
  equippedRkeys,
  allyWorn = NO_ALLY_WORN,
  busy,
  lastAction,
  errorText,
  noticeText,
  onCraft,
  onForge,
  onSell,
  onBuy,
  onExchange,
  onSellGear,
  onClose,
  market,
  gear,
}: {
  town: Town;
  townIndex: number;
  archetype: HeroClass | null;
  balance: number;
  materials: Record<string, number>;
  /** 所持している制作品 (強化値つき個体) */
  pieces: CraftedPiece[];
  /** 装備中の個体 rkey (合成候補から除外する) */
  equippedRkeys: readonly string[];
  /** 仲間が着ている (品・強化値) → 人数 (core の equippedCounts)。その数だけ合成候補から残す。 */
  allyWorn?: ReadonlyMap<string, number>;
  busy: boolean;
  lastAction: LastShopAction | null;
  /** 失敗の理由 (#551)。**モーダル内に出す** — ページ本体の通知行に出しても、
   *  この全画面オーバーレイの背面に描かれてプレイヤーには見えない。 */
  errorText: string | null;
  /** 記帳だけ落ちたときの控えめな知らせ (#642)。品もパワーも動いていないので赤字にしない。 */
  noticeText?: string | null;
  onCraft: (def: EquipmentDef) => void;
  onForge: (def: EquipmentDef, level: number, rkeys: [string, string]) => void;
  /** 素材のひきとり (count は materialsPerPower の倍数) */
  onSell: (materialId: string, count: number) => void;
  /** どうぐを 1 個買う (D-ITEM-001)。 */
  onBuy: (itemId: string) => void;
  /** 魔石の交換 (D-MATERIAL-001)。町の魔石だけで買う。無ければ段を出さない。 */
  onExchange?: (id: string) => void;
  /** 装備を店に うる (D-GEAR-SELL-001)。無ければ「うる」タブを出さない。 */
  onSellGear?: (rkeys: string[]) => void;
  onClose: () => void;
  /** 中古・うる (D-MARKET-001)。無ければタブを出さない。 */
  market?: MarketView;
  /** 主人公のいまの装備。品ごとに「いまと比べて こうげき +3」を出す (D-GEAR-DIFF-001)。 */
  gear?: GearSelection | undefined;
}) {
  const [tab, setTab] = useState<ShopTab>('shop');
  const tabs: ShopTab[] = ['shop', ...(onSellGear ? ['sellGear' as const] : []), ...(market ? ['used' as const, 'sell' as const] : [])];
  // tier4 以上の店は自分の職の専用品が 1 つ並ぶ (D-ENDGAME-001。作れるかはサーバーが同じ規則で決める)。
  const stock = useMemo(() => townShopStock(town, townIndex, archetype ?? undefined), [town, townIndex, archetype]);
  // 店主 (#385)。既定は街ごとに決定的な口調で、エディタ (#422) から上書きできる。
  const keeper = useMemo(() => shopKeeperFor(town.x, town.y), [town]);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const piecesByItem = useMemo(() => {
    const m = new Map<string, CraftedPiece[]>();
    for (const p of pieces) {
      const list = m.get(p.itemId) ?? [];
      list.push(p);
      m.set(p.itemId, list);
    }
    return m;
  }, [pieces]);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // ── 店主のセリフ窓 (#607) ──────────────────────────────
  // セリフはインライン文でなく **DialogueWindow をモーダルの上に重ねて**出す
  // (z 901 > モーダル 300)。品目リストと文字が重ならず、DQ の作法にも合う。
  const say = (text: string): DialogueLine => (keeper.name ? { speaker: keeper.name, text } : { text: `「${text}」` });
  // nonce で窓を必ず remount する — talk を差し替えるだけだと DialogueWindow の
  // 行 index が持ち越され、短い配列に替わった瞬間に index 超過で不可視のまま固着する
  // (レビュー ★★: Tab で背面ボタンに抜けて操作した場合に成立)。
  const [talk, setTalk] = useState<{ n: number; lines: DialogueLine[]; tutorial?: boolean } | null>(null);
  const talkSeq = useRef(0);
  const openTalk = (lines: DialogueLine[], tutorial = false) => setTalk({ n: ++talkSeq.current, lines, ...(tutorial ? { tutorial } : {}) });
  useEffect(() => {
    // 入店時のあいさつ。**最初の街 (spawn の村) の初回だけ**は店の使い方を話す
    // チュートリアルにする — 毎回の説明文は出さない。
    // 既読フラグは開いた瞬間でなく**読み終えたとき** (onDone) に立てる — 開いた瞬間に
    // 立てると、途中で閉じたら二度と読めず、StrictMode の二重実行でも即座に既読化して
    // 一度も表示されない (レビュー ★★)。
    const sp = worldOverlay().spawn;
    let done = true;
    try { done = localStorage.getItem(SHOP_TUTORIAL_KEY) === '1'; } catch { /* private mode */ }
    // 説明の文は会話データ (D-DIALOGUE-006)。場面が無ければあいさつだけで、読んだ印も立てない。
    const tutorial = town.x === sp.x && town.y === sp.y && !done ? sceneDialogue('shop.tutorial', { here: (raw) => say(parseNpcLine(raw).text) }) : [];
    if (tutorial.length) {
      openTalk([say(keeper.greeting), ...tutorial], true);
    } else {
      openTalk([say(keeper.greeting)]);
    }
    // 入店時に 1 回だけ。keeper/town はモーダルの寿命中変わらない。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 売れた知らせ (開いたときに受け取った売上)・中古で買えた知らせ。店主のセリフ窓に出す (#607 と同じ形)。
  const soldBuyer = useHandle(market?.sold[0]?.buyer ?? null);
  useEffect(() => {
    const sold = market?.sold ?? [];
    if (sold.length === 0 || soldBuyer.state === 'loading') return; // @handle が決まってから 1 回だけ出す
    const who = soldBuyer.state === 'resolved' && soldBuyer.handle ? `@${soldBuyer.handle}` : 'だれか';
    openTalk([...sold.map((s, i) => {
      const def = EQUIPMENT_BY_ID[s.itemId];
      return { text: `${def ? leveledName(def, s.level) : s.itemId}が ${i === 0 ? who : 'だれか'} に 売れた！ パワー+${s.take}` };
    }), say(keeper.sell)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market?.sold, soldBuyer.state]);
  useEffect(() => {
    const b = market?.bought;
    const def = b ? EQUIPMENT_BY_ID[b.itemId] : undefined;
    if (!b || !def) return;
    openTalk([{ text: `${leveledName(def, b.level)}を かった!` }, say(keeper.sell)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market?.bought]);
  useEffect(() => {
    if (!lastAction) return;
    if (lastAction.kind === 'buy') {
      openTalk([{ text: `${withCharacterNames(ITEMS[lastAction.itemId]?.name ?? lastAction.itemId)}を 1こ かった!` }, say(keeper.sell)]);
      return;
    }
    if (lastAction.kind === 'exchange') {
      const name = ITEMS[lastAction.id]?.name ?? EQUIPMENT_BY_ID[lastAction.id]?.name ?? lastAction.id;
      openTalk([{ text: `魔石と ${withCharacterNames(name)}を こうかんした!` }, say(keeper.sell)]);
      return;
    }
    if (lastAction.kind === 'sellGear') {
      openTalk([{ text: `装備を ${lastAction.count}こ うって、パワーが${lastAction.powerGained}増えた!` }, say(keeper.sell)]);
      return;
    }
    if (lastAction.kind === 'sell') {
      openTalk([
        { text: `${ITEMS[lastAction.materialId]?.name ?? lastAction.materialId} ×${lastAction.count}を引き取ってもらい、パワーが${lastAction.powerGained}増えた!` },
        say(keeper.sell),
      ]);
      return;
    }
    const def = EQUIPMENT_BY_ID[lastAction.piece.itemId];
    if (!def) return;
    openTalk([
      {
        text: `${isMasterwork(lastAction.piece.level) ? '✨ ' : ''}${leveledName(def, lastAction.piece.level)}${
          lastAction.kind === 'forge' ? 'に鍛えあげた!' : 'ができた!'}`,
      },
      say(lastAction.kind === 'forge' ? keeper.forge : keeper.craft),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAction]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="なんでも屋"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        background: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1em',
      }}
    >
      <div
        className="dq-window"
        onClick={(e) => e.stopPropagation()}
        style={{
          padding: 10,
          width: 'min(94vw, 520px)',
          maxHeight: '86svh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
          <span style={{ minWidth: 0 }}>
            <strong style={{ fontSize: '0.95em' }}>🔨 {town.name}のなんでも屋</strong>
            {/* この帯のおすすめ (D-BALANCE-002 TIER_RECOMMEND)。店名の下に小さく 1 行 */}
            <span data-testid="tier-recommend" style={{ display: 'block', fontSize: '0.72em', color: 'var(--color-muted)' }}>{tierRecommendLabel(tierForRegion(town.region))}</span>
          </span>
          <button ref={closeBtnRef} type="button" onClick={onClose} style={{ fontSize: '0.8em', padding: '0.3em 0.9em' }}>
            とじる
          </button>
        </div>
        {tabs.length > 1 && <ShopTabs tab={tab} onTab={setTab} shown={tabs} />}
        {/* 説明文は毎回出さない (#607) — 使い方は最初の街の初回チュートリアルで店主が話す。
            もちもの (残高) だけコンパクトに常設する。 */}
        <p style={{ margin: '0 0 0.5em', fontSize: '0.8em', color: 'var(--color-muted)' }}>
          もちもの: パワー<strong style={{ color: 'var(--color-fg)' }}>{balance}</strong>
          {allStoneIds().filter((id) => (materials[id] ?? 0) > 0 || id === stock.materialId).map((id) => (
            <span key={id}> / {withCharacterNames(ITEMS[id]?.name ?? id)} <strong style={{ color: 'var(--color-fg)' }}>×{materials[id] ?? 0}</strong></span>
          ))}
        </p>
        {/* 失敗の理由はボタンのそばに残す (セリフ窓に出すと閉じた瞬間に消えて読み逃す)。
            live region は常設して中身を差し替える (条件付きマウントは初回読み上げが
            落ちることがある — レビュー指摘) */}
        <p
          aria-live="polite"
          style={{
            margin: '0 0 0.5em',
            fontSize: '0.85em',
            fontWeight: 700,
            minHeight: errorText ? '1.4em' : 0,
            color: 'var(--color-danger, #e8566a)',
          }}
        >
          {market && (tab === 'used' || tab === 'sell') ? market.error : errorText}
        </p>
        {/* live region は**常設**して中身だけ差し替える (条件付きマウントは初回読み上げが
            落ちることがある — 上のエラー行と同じ理由。レビュー ★★) */}
        <p
          aria-live="polite"
          style={{
            margin: noticeText ? '0 0 0.5em' : 0,
            fontSize: '0.8em',
            minHeight: noticeText ? '1.3em' : 0,
            color: 'var(--color-muted)',
          }}
        >
          {noticeText}
        </p>
        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {market && tab === 'used' && <UsedShelf shelf={market.shelf} me={market.me} archetype={archetype} gear={gear} balance={balance} busy={market.busy} onBuy={market.buy} />}
          {market && tab === 'sell' && <SellPanel town={town} pieces={pieces} equippedRkeys={equippedRkeys} wornKeys={allyWorn} listings={market.listings} busy={market.busy} onList={market.list} onCancel={market.cancel} />}
          {onSellGear && tab === 'sellGear' && <SellGearPanel pieces={pieces} equippedRkeys={equippedRkeys} wornKeys={allyWorn} busy={busy} onSellGear={onSellGear} />}
          {tab === 'shop' && <>
          <ShopItemSection stock={stock} balance={balance} materials={materials} busy={busy} onBuy={onBuy} />
          {onExchange && <ShopExchangeSection town={town} materials={materials} busy={busy} onExchange={onExchange} />}
          {stock.equipment.map((id) => {
            const def = EQUIPMENT_BY_ID[id];
            if (!def) return null;
            const equipable = archetype ? canEquip(archetype, def) : false;
            const affordable = canAffordStonePrice(stock, def.price, balance, materials, def.element);
            const owned = piecesByItem.get(id) ?? [];
            const forge = bestForgePair(owned, equippedRkeys, allyWorn);
            // 装備を外せば鍛えられる組があるのに、装備中除外で不成立の場合の注記
            const forgeBlockedByEquip = !forge && bestForgePair(owned, [], NO_ALLY_WORN) !== null;
            const bestOwned = owned.length > 0 ? Math.max(...owned.map((p) => p.level)) : null;
            return (
              <div
                key={id}
                style={{
                  border: '2px solid var(--color-border)',
                  borderRadius: 4,
                  padding: '0.4em 0.6em',
                  fontSize: '0.85em',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5em',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div>
                    <strong>{leveledName(def, 0)}</strong>{/* 属性つきは横に属性 (D-ELEM-001) */}
                    {equipHands(def) === 2 && <span style={{ marginLeft: '0.3em', fontSize: '0.8em', color: 'var(--color-muted)' }}>(両手)</span>}
                    {owned.length > 0 && (
                      <span style={{ marginLeft: '0.4em', color: 'var(--color-muted)' }}>
                        所持{owned.length}{bestOwned !== null && bestOwned !== 0 ? ` (最高${signed(bestOwned)})` : ''}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.85em', color: 'var(--color-muted)' }}>
                    {bonusText(def.bonus)}
                    {def.jobOnly && (
                      <span style={{ marginLeft: '0.5em', color: equipable ? 'var(--color-accent)' : 'var(--color-danger)' }}>
                        (要: {jobDisplayName(def.jobOnly, 'default')})
                      </span>
                    )}
                    {!def.jobOnly && !equipable && (
                      <span style={{ marginLeft: '0.5em' }}>(いまのジョブでは装備できない)</span>
                    )}
                  </div>
                  {/* できあがりの強化値は つくるまで分からないので ±0 で比べる */}
                  {archetype && equipable && gear && <GearDeltaText archetype={archetype} gear={gear} slot={def.slot} piece={{ id, level: 0 }} prefix="いまと比べて" />}
                  <div style={{ fontSize: '0.85em', opacity: affordable ? 1 : 0.65 }}>
                    {stonePriceText(stock, def.price, def.element)}
                  </div>
                </div>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'stretch' }}>
                  {confirmId === id ? (
                    <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      {!equipable && (
                        <span style={{ fontSize: '0.72em', color: 'var(--color-muted)', whiteSpace: 'nowrap' }}>
                          いまは装備できないけど
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy || !affordable}
                        onClick={() => {
                          setConfirmId(null);
                          onCraft(def);
                        }}
                        style={{ fontSize: '0.85em', padding: '0.4em 0.8em' }}
                      >
                        つくる!
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setConfirmId(null)}
                        style={{ fontSize: '0.85em', padding: '0.4em 0.6em' }}
                      >
                        やめる
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !affordable}
                      onClick={() => setConfirmId(id)}
                      style={{ fontSize: '0.85em', padding: '0.4em 0.9em', whiteSpace: 'nowrap' }}
                    >
                      つくってもらう
                    </button>
                  )}
                  {forge && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onForge(def, forgedLevel(forge.level), forge.rkeys)}
                      style={{ fontSize: '0.8em', padding: '0.35em 0.7em', whiteSpace: 'nowrap' }}
                    >
                      きたえる ({signed(forge.level)}×2 → {signed(forgedLevel(forge.level))})
                    </button>
                  )}
                  {forgeBlockedByEquip && (
                    <span style={{ fontSize: '0.7em', color: 'var(--color-muted)', whiteSpace: 'nowrap' }}>
                      装備を外すと鍛えられる
                    </span>
                  )}
                </span>
              </div>
            );
          })}
          {/* 素材のひきとり (素材 → パワー。レートは無限ループ防止で低め — docs/20) */}
          {(() => {
            const sellable = Object.entries(materials).filter(
              ([id, n]) => isSellableMaterial(id) && n >= SALE_TUNING.materialsPerPower,
            );
            if (sellable.length === 0) return null;
            return (
              <div style={{ border: '2px solid var(--color-border)', borderRadius: 4, padding: '0.4em 0.6em', fontSize: '0.85em' }}>
                <div style={{ marginBottom: 4 }}>
                  <strong>魔石のひきとり</strong>{' '}
                  <span style={{ color: 'var(--color-muted)', fontSize: '0.85em' }}>
                    (魔石{SALE_TUNING.materialsPerPower}個 = パワー1)
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {sellable.map(([id, n]) => {
                    const power = salePowerFor(n);
                    const count = power * SALE_TUNING.materialsPerPower;
                    return (
                      <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5em' }}>
                        <span>
                          {withCharacterNames(ITEMS[id]?.name ?? id)} ×{n}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSell(id, count)}
                          style={{ fontSize: '0.85em', padding: '0.35em 0.8em', whiteSpace: 'nowrap' }}
                        >
                          ×{count}引き取り → パワー{power}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          </>}
        </div>
      </div>
      {talk && (
        <DialogueWindow
          key={talk.n}
          lines={talk.lines}
          onDone={() => {
            if (talk.tutorial) {
              try { localStorage.setItem(SHOP_TUTORIAL_KEY, '1'); } catch { /* private mode */ }
            }
            setTalk(null);
          }}
        />
      )}
    </div>
  );
}
