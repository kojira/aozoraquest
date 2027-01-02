import { ITEMS, itemTargetsDownAlly, withCharacterNames, type BattleState } from '@aozoraquest/core';

/**
 * 戦闘の「どうぐ」に並べる戦闘用のどうぐ (D-ITEM-001)。数は封印した state.battleItems。
 * 0 個の品は出さない。だいじなもの は なくならないので数を出さない (D-BOSSITEM-001)。単体の敵をねらう品で生きている敵が 2 体以上なら、ねらう相手を選ぶ (world-battle-controls)。
 */
export function battleItemEntries(state: BattleState): Array<{ id: string; name: string; count?: number }> {
  return Object.entries(state.battleItems ?? {})
    .filter(([id, n]) => n > 0 && ITEMS[id]?.battle)
    .map(([id, n]) => ({ id, name: withCharacterNames(ITEMS[id]!.name), ...(ITEMS[id]!.key ? {} : { count: n }) }));
}

/** 「どうぐ」の行が押せるか (やくそう・しずく・戦闘用のどうぐのどれかが 1 個以上)。 */
export function hasAnyBattleItem(state: BattleState): boolean {
  return state.herbs > 0 || state.tonics > 0 || battleItemEntries(state).length > 0;
}

export function BattleItemRows({ state, busy, onUse, Row }: {
  state: BattleState;
  busy: boolean;
  onUse: (itemId: string) => void;
  Row: (p: { label: string; onClick: () => void; disabled: boolean; fill: boolean }) => React.ReactElement;
}) {
  return (
    <>
      {battleItemEntries(state).map((it) => (
        // 生き返らせるどうぐは、倒れた味方がいるときだけ押せる (D-REVIVE-001)。
        <Row key={it.id} fill={false} label={it.count === undefined ? it.name : `${it.name} ×${it.count}`} onClick={() => onUse(it.id)} disabled={busy || (itemTargetsDownAlly(it.id) && !(state.allies ?? []).some((a) => a.hp <= 0))} />
      ))}
    </>
  );
}
