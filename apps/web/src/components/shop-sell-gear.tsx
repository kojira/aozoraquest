/**
 * なんでも屋の「うる」(店のひきとり。D-GEAR-SELL-001)。もちものの装備を店に うって、すこし パワーが返る。
 *
 * - 品ごとに ひきとりの値段 (core の gearSellPrice。edge と同じ式)。チェックをつけると合計が出る
 * - 「○こ うる → パワー +N」→「うる!」で まとめて うる (1 回の送信)
 * - そうび中 (主人公・仲間)・カジノの景品・貴重な装備・値打ちの無い品は選べず、理由を薄い字で出す
 * 中古に出すのは「出品」タブ (shop-market.tsx)。
 */
import { useState } from 'react';
import { EQUIPMENT_BY_ID, gearKey, gearSellable, leveledName, type GearUnsellableReason } from '@aozoraquest/core';
import type { CraftedPiece } from '@/lib/crafting';
import { BTN, MUTED, ROW } from './shop-market';

const REASON_TEXT: Record<GearUnsellableReason | 'equipped', string> = {
  casino: 'カジノの けいひんは うれない',
  precious: 'きちょうな品は うれない',
  no_value: 'ひきとれない',
  equipped: 'そうび中 (はずしてから うれる)',
};

export function SellGearPanel({ pieces, equippedRkeys, wornKeys, busy, onSellGear }: {
  pieces: CraftedPiece[];
  /** 主人公が着ている個体の rkey。 */
  equippedRkeys: readonly string[];
  /** 仲間が着ている (品・強化値) → 人数。その数だけ「そうび中」にする。 */
  wornKeys: ReadonlyMap<string, number>;
  busy: boolean;
  onSellGear: (rkeys: string[]) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  // 仲間が着ているぶんは、同じ (品・強化値) の個体から順に「そうび中」に数える (出品と同じ数え方)。
  const allyLeft = new Map(wornKeys);
  const hero = new Set(equippedRkeys);
  const rows = pieces.map((p) => {
    const def = EQUIPMENT_BY_ID[p.itemId];
    if (!def) return null;
    const k = gearKey(p.itemId, p.level);
    let reason: GearUnsellableReason | 'equipped' | null = null;
    let price = 0;
    if (hero.has(p.rkey)) reason = 'equipped';
    else if ((allyLeft.get(k) ?? 0) > 0) { allyLeft.set(k, allyLeft.get(k)! - 1); reason = 'equipped'; }
    else { const ok = gearSellable(def, p.level); if (ok.ok) price = ok.price; else reason = ok.reason; }
    return { p, name: leveledName(def, p.level), reason, price };
  }).filter((r): r is NonNullable<typeof r> => r !== null);
  rows.sort((a, b) => Number(a.reason !== null) - Number(b.reason !== null));
  const chosen = rows.filter((r) => !r.reason && picked.has(r.p.rkey));
  const total = chosen.reduce((n, r) => n + r.price, 0);
  const toggle = (rkey: string) => {
    setConfirm(false);
    setPicked((cur) => { const next = new Set(cur); if (next.has(rkey)) next.delete(rkey); else next.add(rkey); return next; });
  };
  const sell = () => {
    setConfirm(false);
    setPicked(new Set());
    onSellGear(chosen.map((r) => r.p.rkey));
  };
  return (
    <>
      <p style={{ ...MUTED, margin: '0 0 2px' }}>いらない装備を 店に ひきとってもらう。つくった値の 3わりくらいが もどる。</p>
      {rows.length === 0 && <p style={MUTED}>もちものに 装備が ない。</p>}
      {rows.map(({ p, name, reason, price }) => (
        <label key={p.rkey} style={{ ...ROW, opacity: reason ? 0.6 : 1, cursor: reason ? 'default' : 'pointer' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.5em', minWidth: 0, flex: 1 }}>
            {!reason && (
              <input type="checkbox" checked={picked.has(p.rkey)} disabled={busy} onChange={() => toggle(p.rkey)}
                aria-label={`${name} パワー+${price}`} style={{ width: 22, height: 22, flexShrink: 0 }} />
            )}
            <span style={{ minWidth: 0 }}>
              <strong>{name}</strong>
              {reason && <span style={{ ...MUTED, display: 'block' }}>{REASON_TEXT[reason]}</span>}
            </span>
          </span>
          {!reason && <span style={{ whiteSpace: 'nowrap' }}>パワー+{price}</span>}
        </label>
      ))}
      {rows.some((r) => !r.reason) && (
        <div style={{ position: 'sticky', bottom: 0, display: 'flex', gap: 4, justifyContent: 'flex-end', background: 'var(--color-bg, #000)', paddingTop: 4 }}>
          {confirm ? (
            <>
              <button type="button" disabled={busy || chosen.length === 0} onClick={sell} style={BTN}>うる!</button>
              <button type="button" className="secondary" onClick={() => setConfirm(false)} style={BTN}>やめる</button>
            </>
          ) : (
            <button type="button" disabled={busy || chosen.length === 0} onClick={() => setConfirm(true)} style={BTN}>
              {chosen.length}こ うる → パワー +{total}
            </button>
          )}
        </div>
      )}
    </>
  );
}
