import { isSkillSealed, type BattleState } from '@aozoraquest/core';
import { SOUND_MUTE_BUTTON_SIZE } from './sound/sound-mute-button';
import { PartyVitals } from './party-vitals';


/**
 * 味方の段 (D-PARTY-001)。主人公と仲間の名前・HP/MP の数字とバーを 1 人 1 行で出す。倒れた仲間は薄くする。
 * HP/MP は PartyVitals の決まった幅なので、名前の長さによらず列がそろう (D-PARTY-ALIGN-001)。
 * バーは数字のすぐ下に重ね、行は詰める (390px の戦闘枠に 4 行と敵の段がおさまるように)。
 * 右は 🔊 のぶんあける (戦闘の枠は上をあけないので、4 人だと段が枠の上端まで来る)。
 * 1 人の戦闘でも主人公の 1 行を出す (戦闘中は上枠 HUD を出さないので、主人公の HP/MP はここだけ。D-BATTLE-HUD-001)。
 */
export function BattleAllyRow({ state, hps, mpState = state, hitKeys, clear = false }: {
  state: BattleState;
  /** 表示中の行の 味方ごとの HP (TurnEvent.hp.allies。1 人戦は [主人公])。無ければ state の値。 */
  hps?: readonly number[] | undefined;
  /** MP を読む state。message の最後の行までは前ターンの state (#757)。 */
  mpState?: BattleState | undefined;
  /** 表示中の行で 被弾した味方の key (行ごとに 揺れを 出し直す。#764)。 */
  hitKeys?: ReadonlyArray<string | undefined>;
  /** 大きい敵の絵がこの段にかぶるとき: 地を透かし、数字は絵の上に出す (D-FINALE-FORM-001)。 */
  clear?: boolean;
}) {
  const allies = state.allies?.length ? state.allies : [state.player];
  const mpAllies = mpState.allies?.length ? mpState.allies : [mpState.player];
  return (
    <div style={{ display: 'grid', gap: 1, padding: '0.1em 0.5em', margin: `0 ${SOUND_MUTE_BUTTON_SIZE}px 0.2em 0`, lineHeight: 1.15, border: '1px solid rgba(255,255,255,0.55)', borderRadius: 4, background: clear ? 'rgba(16,18,26,0.3)' : 'rgba(16,18,26,0.85)', ...(clear ? { position: 'relative', zIndex: 1, textShadow: '0 0 3px #000, 0 0 3px #000, 0 1px 2px #000' } : {}), fontSize: '0.78em', color: '#fff' }}>
      {allies.map((a, i) => {
        const hp = hps?.[i] ?? a.hp;
        const mp = mpAllies[i]?.mp ?? a.mp;
        const ratio = a.maxHp > 0 ? hp / a.maxHp : 0;
        const hitKey = hitKeys?.[i];
        return (
          <div key={hitKey ? `${i}:${hitKey}` : i} data-ally data-hit={hitKey} className={hitKey ? 'trial-hit' : undefined} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', alignItems: 'center', gap: '0.6em', opacity: hp <= 0 ? 0.4 : 1 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}{hp <= 0 && i > 0 ? <span data-down style={{ fontSize: '0.85em' }}> たおれている</span> : isSkillSealed(mpAllies[i] ?? a) ? <span data-sealed style={{ fontSize: '0.85em', color: '#d9a7ff' }}> とくぎ封じ</span> : null}</span>
            <PartyVitals hp={hp} maxHp={a.maxHp} mp={mp} maxMp={a.maxMp} hpColor={ratio > 0.5 ? '#fff' : ratio > 0.25 ? '#f5c542' : '#e8566a'} hpBar={ratio > 0.5 ? '#5fc37e' : ratio > 0.25 ? '#f5c542' : '#e8566a'} mpBar="#8ab6f0" />
          </div>
        );
      })}
    </div>
  );
}
