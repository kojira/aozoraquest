import type { BattleState } from '@aozoraquest/core';
import { SOUND_MUTE_BUTTON_SIZE } from './sound/sound-mute-button';

const mono = { fontFamily: 'ui-monospace, monospace' } as const;

/** 数字のすぐ下に細いバーを重ねる (行の高さを増やさない)。色は HP バー (battle-view の HpBar) と同じ しきい値。 */
function Gauge({ kind, label, value, max, textColor, barColor }: { kind: 'hp' | 'mp'; label: string; value: number; max: number; textColor: string; barColor: string }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <span style={{ position: 'relative', paddingBottom: 3, ...mono, color: textColor }}>
      {label} {value}/{max}
      <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, background: 'var(--color-track-bg)', overflow: 'hidden' }}>
        <span data-bar={kind} style={{ display: 'block', width: `${ratio * 100}%`, height: '100%', background: barColor, transition: 'width 300ms ease' }} />
      </span>
    </span>
  );
}

/**
 * 味方の段 (D-PARTY-001)。主人公と仲間の名前・HP/MP の数字とバーを 1 人 1 行で出す。倒れた仲間は薄くする。
 * バーは数字のすぐ下に重ね、行は詰める (390px の戦闘枠に 4 行と敵の段がおさまるように)。
 * 右は 🔊 のぶんあける (戦闘の枠は上をあけないので、4 人だと段が枠の上端まで来る)。
 * 1 人の戦闘でも主人公の 1 行を出す (戦闘中は上枠 HUD を出さないので、主人公の HP/MP はここだけ。D-BATTLE-HUD-001)。
 */
export function BattleAllyRow({ state, hps, mpState = state, hitKeys }: {
  state: BattleState;
  /** 表示中の行の 味方ごとの HP (TurnEvent.hp.allies。1 人戦は [主人公])。無ければ state の値。 */
  hps?: readonly number[] | undefined;
  /** MP を読む state。message の最後の行までは前ターンの state (#757)。 */
  mpState?: BattleState | undefined;
  /** 表示中の行で 被弾した味方の key (行ごとに 揺れを 出し直す。#764)。 */
  hitKeys?: ReadonlyArray<string | undefined>;
}) {
  const allies = state.allies?.length ? state.allies : [state.player];
  const mpAllies = mpState.allies?.length ? mpState.allies : [mpState.player];
  return (
    <div style={{ display: 'grid', gap: 1, padding: '0.1em 0.5em', margin: `0 ${SOUND_MUTE_BUTTON_SIZE}px 0.2em 0`, lineHeight: 1.15, border: '1px solid rgba(255,255,255,0.55)', borderRadius: 4, background: 'rgba(16,18,26,0.85)', fontSize: '0.78em', color: '#fff' }}>
      {allies.map((a, i) => {
        const hp = hps?.[i] ?? a.hp;
        const mp = mpAllies[i]?.mp ?? a.mp;
        const ratio = a.maxHp > 0 ? hp / a.maxHp : 0;
        const hitKey = hitKeys?.[i];
        return (
          <div key={hitKey ? `${i}:${hitKey}` : i} data-ally data-hit={hitKey} className={hitKey ? 'trial-hit' : undefined} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', alignItems: 'center', gap: '0.6em', opacity: hp <= 0 ? 0.4 : 1 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}{hp <= 0 && i > 0 ? <span data-down style={{ fontSize: '0.85em' }}> たおれている</span> : null}</span>
            <Gauge kind="hp" label="HP" value={hp} max={a.maxHp} textColor={ratio > 0.5 ? '#fff' : ratio > 0.25 ? '#f5c542' : '#e8566a'} barColor={ratio > 0.5 ? '#5fc37e' : ratio > 0.25 ? '#f5c542' : '#e8566a'} />
            <Gauge kind="mp" label="MP" value={mp} max={a.maxMp} textColor="#fff" barColor="#8ab6f0" />
          </div>
        );
      })}
    </div>
  );
}
