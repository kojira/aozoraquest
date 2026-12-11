/**
 * なかまの HP/MP の数字 (D-PARTY-ALIGN-001)。戦闘の味方の段・フィールドの HUD の仲間・どうぐ／とくぎ／なかま の一覧で共通。
 * 「HP」「今の値」「/」「最大」をそれぞれ決まった幅 (等幅・tabular-nums) にして、名前の長さや数字のけたに
 * かかわらず、行どうしで HP・MP・「/」 が縦にそろう (オーナー「HP/MPの横の表示位置がバラバラで視認性が悪い」)。
 */
/** 今の値は右寄せ・最大は左寄せ (「9/64」と「46/46」の「/」がそろう)。どちらも 3 けたぶんの幅。 */
const NUM: React.CSSProperties = { display: 'inline-block', minWidth: '3ch', textAlign: 'right' };
const MAX: React.CSSProperties = { ...NUM, textAlign: 'left' };
const CELL: React.CSSProperties = { position: 'relative', display: 'inline-block', whiteSpace: 'nowrap', fontFamily: 'ui-monospace, monospace', fontVariantNumeric: 'tabular-nums' };

function VitalCell({ kind, value, max, color, bar }: { kind: 'hp' | 'mp'; value: number; max: number; color?: string | undefined; bar?: string | undefined }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <span data-vital={kind} style={{ ...CELL, ...(color ? { color } : {}), ...(bar ? { paddingBottom: 3 } : {}) }}>
      {kind === 'hp' ? 'HP' : 'MP'} <span style={NUM}>{Math.max(0, value)}</span>/<span style={MAX}>{max}</span>
      {bar && (
        <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, background: 'var(--color-track-bg)', overflow: 'hidden' }}>
          <span data-bar={kind} style={{ display: 'block', width: `${ratio * 100}%`, height: '100%', background: bar, transition: 'width 300ms ease' }} />
        </span>
      )}
    </span>
  );
}

/** HP と MP の 2 つのセル。親の行 (grid / flex) にそのまま 2 列として入る。bar を渡すと数字のすぐ下に細いバー (戦闘の味方の段)。 */
export function PartyVitals({ hp, maxHp, mp, maxMp, hpColor, hpBar, mpBar }: {
  hp: number; maxHp: number; mp: number; maxMp: number;
  /** HP の数字の色 (減ったときの黄・赤)。省略は親の色。 */
  hpColor?: string | undefined;
  hpBar?: string | undefined;
  mpBar?: string | undefined;
}) {
  return (
    <>
      <VitalCell kind="hp" value={hp} max={maxHp} color={hpColor} bar={hpBar} />
      <VitalCell kind="mp" value={mp} max={maxMp} bar={mpBar} />
    </>
  );
}

/** 一覧 (どうぐ・とくぎ・なかま) の、名前の下の 1 行。HP と MP の間は決まったすき間。 */
export function PartyVitalsLine({ c, style, children }: { c: { hp: number; maxHp: number; mp: number; maxMp: number }; style?: React.CSSProperties; children?: React.ReactNode }) {
  return (
    <span data-vitals style={{ display: 'inline-flex', gap: '1ch', alignItems: 'baseline', ...style }}>
      <PartyVitals hp={c.hp} maxHp={c.maxHp} mp={c.mp} maxMp={c.maxMp} />
      {children}
    </span>
  );
}
