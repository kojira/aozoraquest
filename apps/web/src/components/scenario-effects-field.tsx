import { MAX_STORY_EFFECTS, STORY_SHOW_MOTIONS, type StoryEffect, type StoryShowMotion } from '@aozoraquest/core';

/** 管理画面で選べる演出 (D-STORY-007)。閉じた列挙のプリセットだけ。 */
export const STORY_EFFECT_PRESETS: readonly { label: string; effect: StoryEffect }[] = [
  { label: '暗転する', effect: { kind: 'fade', to: 'black' } },
  { label: '暗転を戻す', effect: { kind: 'fade', to: 'clear' } },
  { label: 'シルエットを出す', effect: { kind: 'silhouette', show: true } },
  { label: 'シルエットを消す', effect: { kind: 'silhouette', show: false } },
  { label: '白い閃光', effect: { kind: 'flash', color: 'white' } },
  { label: '赤い閃光', effect: { kind: 'flash', color: 'red' } },
  { label: '空が赤く染まる', effect: { kind: 'tint', color: 'red' } },
  { label: '画面がゆれる', effect: { kind: 'shake' } },
  { label: '絵を出す', effect: { kind: 'show', art: 'monster:slime' } },
  { label: '絵を消す', effect: { kind: 'hide' } },
];
const SHOW = 8;
const MOTION_LABELS: Record<StoryShowMotion, string> = { descend: '上から降りる', rise: '下から浮かぶ', appear: 'その場に出る', 'fly-away': '飛び去る' };

const presetIndex = (e: StoryEffect) => (e.kind === 'show' ? SHOW : STORY_EFFECT_PRESETS.findIndex((p) => JSON.stringify(p.effect) === JSON.stringify(e)));

/** お知らせ行の演出の並び。お知らせが空なら編集できない (描画先が無い)。 */
export function ScenarioEffectsField({ effects, disabled, onChange, label = '演出 (お知らせを出す瞬間に地図へ)', idPrefix = '' }: {
  effects: readonly StoryEffect[];
  disabled: boolean;
  onChange: (next: StoryEffect[]) => void;
  /** 会話の行で使うとき (D-DIALOGUE-006) は「その行を出す瞬間」と書く。 */
  label?: string;
  /** 1 画面に複数並べるとき、選択欄の名前を区別する (例「3 行目の」)。 */
  idPrefix?: string;
}) {
  return (
    <div style={{ fontSize: '0.8em' }}>
      <span style={{ color: 'var(--color-muted)' }}>{label}</span>
      {effects.map((e, i) => (
        <div key={i} style={{ display: 'flex', gap: '0.3em', margin: '0.15em 0' }}>
          <select aria-label={`${idPrefix}演出 ${i + 1}`} value={presetIndex(e)} disabled={disabled}
            onChange={(ev) => onChange(effects.map((x, j) => (j === i ? STORY_EFFECT_PRESETS[Number(ev.target.value)]!.effect : x)))}>
            {STORY_EFFECT_PRESETS.map((p, k) => <option key={k} value={k}>{p.label}</option>)}
          </select>
          {e.kind === 'show' && (
            <>
              {/* 絵は monster:<モンスターid> か npc:<NPC id> (D-HOMURA-SHOW-001) */}
              <input aria-label={`${idPrefix}演出 ${i + 1} の絵`} value={e.art} disabled={disabled} style={{ width: '12em', fontFamily: 'ui-monospace, monospace' }}
                onChange={(ev) => onChange(effects.map((x, j) => (j === i ? { ...e, art: ev.target.value } : x)))} />
              <select aria-label={`${idPrefix}演出 ${i + 1} の動き`} value={e.motion ?? 'appear'} disabled={disabled}
                onChange={(ev) => onChange(effects.map((x, j) => (j === i ? { ...e, motion: ev.target.value as StoryShowMotion } : x)))}>
                {STORY_SHOW_MOTIONS.map((m) => <option key={m} value={m}>{MOTION_LABELS[m]}</option>)}
              </select>
            </>
          )}
          <button type="button" aria-label={`${idPrefix}演出 ${i + 1} を消す`} onClick={() => onChange(effects.filter((_, j) => j !== i))} style={{ fontSize: '0.8em' }}>×</button>
        </div>
      ))}
      <button type="button" disabled={disabled || effects.length >= MAX_STORY_EFFECTS} aria-label={idPrefix ? `${idPrefix}演出を足す` : undefined}
        onClick={() => onChange([...effects, STORY_EFFECT_PRESETS[6]!.effect])} style={{ fontSize: '0.8em' }}>
        ＋演出
      </button>
      {disabled && <span style={{ marginLeft: '0.4em', color: 'var(--color-muted)' }}>お知らせを書くと使える</span>}
    </div>
  );
}
