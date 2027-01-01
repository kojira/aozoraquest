/**
 * **ゲーム内クエストの受注・達成** (#423)。進行と報酬はここ (edge) が権威。
 *
 * - 受注: `GameState.activeQuests` に追加する。達成済みは再受注できない
 * - 達成: 条件を**権威データで検証**してから報酬を付与する
 *   - defeat: 勝利時に数えた討伐数 (battle-reward が増やす)
 *   - collect: 権威在庫の所持数。達成時に**引き取る** (渡すのが DQ の作法で、
 *     引かないと同じ素材で何度も達成できてしまう)
 *   - talk: 相手の NPC の上下左右の隣にいること (署名済みの位置トークン、無ければ state の位置。D-STORY-009)
 * - 報酬のパワーは定義の値だけ。client は金額を送らない (サーバー権威)
 */
import { allNpcs, gameQuestById, isGuildQuest, itemsSatisfied, MAX_QUEST_REWARD_POWER, rankAfterGuildReport, WORLD_MAP_ID, WORLD_SIZE, type HeroClass, type NpcDef } from '@aozoraquest/core';
import { questEquipmentReward } from './quest-equipment';
import { readModifyWriteInPlace, type GameState, type GameStateEnv } from './game-state';
import { verifyPosition, type PositionClaim } from './world-token';
import { advanceScenario, type ScenarioMessage, type ScenarioResult } from './scenario-progress';
import { partyWithQuestBond, type AllyBondUp } from './party-bond';

export class GameQuestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface QuestStateResult {
  activeQuests: Array<{ id: string; progress: number }>;
  questsDone?: string[];
  /** 冒険者ランク (書いてある値) と 勝った回数 (D-RANK-002)。 */
  adventurerRank?: number;
  battleWins?: number;
  power: number;
  materials: Record<string, number>;
  /** 達成時のみ: 付与した報酬。equipment = もらった装備 (本編の 1 品か、選んだ品。D-RARE-GEAR-001)。 */
  rewarded?: { power?: number; itemId?: string; count?: number; equipment?: string };
  /** 装備をもらったときの持ち物。 */
  pieces?: GameState['pieces'];
  /** 進行フラグ (#545)。達成でシナリオが進むと増える。 */
  flags?: string[];
  /** シナリオのお知らせ (「東の橋が直ったらしい」)。一度だけ出す。 */
  notices?: string[];
  /** notices と同じ行 + 演出 (D-STORY-007)。新 web はこちらを使う。 */
  scenarioMessages?: ScenarioMessage[];
  /** 達成時のみ: きずなの ♥ が増えた仲間 (D-PARTY-004)。 */
  allyBondUp?: AllyBondUp[];
  /** 達成時のみ: 仲間がいれば、きずなを足したあとの party。 */
  party?: GameState['party'];
}

export async function handleQuestAccept(
  env: GameStateEnv,
  did: string,
  questId: string,
  now: number,
  init?: (did: string, nowIso: string) => Promise<GameState>,
): Promise<QuestStateResult & { newlyAccepted: boolean }> {
  const def = gameQuestById(questId);
  if (!def) throw new GameQuestError('そのクエストは無い', 404, 'unknown_quest');
  // 今回の呼び出しで新しく受けたか (受注で始まる戦闘を、受注済みの再送で何度も起こさない。D-STORY-009)。
  let newlyAccepted = false;
  const next = await readModifyWriteInPlace(
    env,
    did,
    (cur) => {
      if ((cur.questsDone ?? []).includes(questId)) throw new GameQuestError('もう達成している', 400, 'already_done');
      newlyAccepted = false;
      if (cur.activeQuests.some(q => q.id === questId)) return cur; // duplicate: preserve progress even after losing required items
      // **解禁フラグ** (#545)。立っていないクエストはサーバーが受け付けない
      // (client が NPC の分岐を無視して直接 POST しても通らない)。
      const need = def.requireFlags ?? [];
      // フラグと持ち物の**両方**を権威側で見る (#426)。client が NPC の分岐を無視して
      // 直接 POST しても通らない。
      if (need.some((f) => !(cur.flags ?? []).includes(f)) || !itemsSatisfied(def.requireItems, cur.materials)) {
        throw new GameQuestError('まだその頼まれごとは出ていない', 400, 'locked');
      }
      newlyAccepted = true;
      return { ...cur, activeQuests: [...cur.activeQuests, { id: questId, progress: 0 }] };
    },
    init ? { now, init } : { now },
  );
  return { activeQuests: next.activeQuests, questsDone: next.questsDone, adventurerRank: next.adventurerRank ?? 1, battleWins: next.battleWins ?? 0, power: next.power, materials: next.materials, ...(next.flags ? { flags: next.flags } : {}), newlyAccepted };
}

/** NPC の上下左右の隣か (斜め・同じマスは不可)。フィールドはトーラスで丸めて比べる。 */
export function besideNpc(npc: NpcDef, pos: { mapId?: string; x: number; y: number }): boolean {
  const mapId = npc.mapId ?? WORLD_MAP_ID;
  if ((pos.mapId ?? WORLD_MAP_ID) !== mapId) return false;
  const d = (a: number, b: number) => {
    const raw = Math.abs(a - b);
    return mapId === WORLD_MAP_ID ? Math.min(raw % WORLD_SIZE, WORLD_SIZE - (raw % WORLD_SIZE)) : raw;
  };
  return d(npc.x, pos.x) + d(npc.y, pos.y) === 1;
}

export async function handleQuestComplete(
  env: GameStateEnv,
  did: string,
  questId: string,
  now: number,
  init?: (did: string, nowIso: string) => Promise<GameState>,
  token?: string,
  /** 選べる品の報酬 (D-RARE-GEAR-001): 選んだ品の id と、主人公の職 (診断。サーバーが読む)。 */
  reward?: { choice?: unknown; heroArchetype?: () => Promise<HeroClass> },
): Promise<QuestStateResult> {
  const def = gameQuestById(questId);
  if (!def) throw new GameQuestError('そのクエストは無い', 404, 'unknown_quest');
  // 選べる品の一覧は主人公の職で変わる。職は診断 (サーバーが読む) から。client の申告は使わない。
  const hero = def.reward?.choices?.length && reward?.heroArchetype ? await reward.heroArchetype() : undefined;
  // talk の位置は署名済みトークンが正。無い/無効なら state の位置に倒す (handleSearch と同じ作法)。
  let claim: PositionClaim | null = null;
  try { claim = verifyPosition(env, token ?? '', did, now); } catch { claim = null; }
  // 報酬の再検証 (定義レコードが壊れても暴走しない最後の砦)
  const rewardPower = Math.min(def.reward?.power ?? 0, MAX_QUEST_REWARD_POWER);
  let rewarded: QuestStateResult['rewarded'];
  const scenarioBox: { v: ScenarioResult | null } = { v: null };
  let bondUp: AllyBondUp[] = [];
  const next = await readModifyWriteInPlace(
    env,
    did,
    (cur) => {
      if ((cur.questsDone ?? []).includes(questId)) throw new GameQuestError('もう達成している', 400, 'already_done');
      const active = cur.activeQuests.find(q => q.id === questId);
      if (!active) throw new GameQuestError('うけていない', 400, 'not_accepted');

      let materials = cur.materials;
      const o = def.objective;
      if (o.kind === 'defeat') {
        if ((active.progress ?? 0) < o.count) {
          throw new GameQuestError(`まだ ${active.progress ?? 0}/${o.count} 体`, 400, 'not_ready');
        }
      } else if (o.kind === 'talk') {
        const npc = allNpcs().find((n) => n.id === o.npcId);
        if (!npc || !besideNpc(npc, claim ?? cur)) throw new GameQuestError('話す相手が近くにいない', 400, 'not_ready');
      } else {
        const have = cur.materials[o.itemId] ?? 0;
        if (have < o.count) throw new GameQuestError(`まだ ${have}/${o.count} こ`, 400, 'not_ready');
        // **引き取る** — 引かないと同じ素材で何度も達成できる (別クエストや将来の複数進行で)。
        materials = { ...cur.materials };
        const left = have - o.count;
        if (left > 0) materials[o.itemId] = left;
        else delete materials[o.itemId];
      }

      if (def.reward?.itemId) {
        materials = { ...materials };
        materials[def.reward.itemId] = (materials[def.reward.itemId] ?? 0) + (def.reward.count ?? 0);
      }
      // 装備 (本編の 1 品・選んだ品)。選んでいない・一覧に無い・持ち物がいっぱいなら達成しない。
      const equip = questEquipmentReward(cur, def, reward?.choice, hero);
      rewarded = {
        ...(rewardPower > 0 ? { power: rewardPower } : {}),
        ...(def.reward?.itemId ? { itemId: def.reward.itemId, count: def.reward.count ?? 0 } : {}),
        ...(equip ? { equipment: equip.equipment } : {}),
      };
      // その時パーティにいる全員の きずな (本編 +10・それ以外 +5。D-PARTY-004)。
      const bonded = partyWithQuestBond(cur.party, questId);
      bondUp = bonded.deepened;
      const done: GameState = {
        ...cur,
        ...(bonded.party ? { party: bonded.party } : {}),
        activeQuests: cur.activeQuests.filter(q => q.id !== questId),
        questsDone: [...(cur.questsDone ?? []), questId],
        power: cur.power + rewardPower,
        materials,
        ...(equip ? { pieces: equip.pieces } : {}),
      };
      // 冒険者ランクが上がるのは ギルドの依頼を報告したときだけ (依頼の数と勝った回数の両方を見る。D-RANK-002)。
      if (isGuildQuest(questId)) done.adventurerRank = rankAfterGuildReport(done);
      // 達成はシナリオが動く主な経路 (#545)。フラグと お知らせ をここで確定する。
      // mutate は純関数なので、リトライで複数回走っても同じ結果になる。
      scenarioBox.v = advanceScenario(done);
      return scenarioBox.v ? { ...done, flags: scenarioBox.v.flags } : done;
    },
    init ? { now, init } : { now },
  );
  return {
    activeQuests: next.activeQuests, questsDone: next.questsDone, adventurerRank: next.adventurerRank ?? 1, battleWins: next.battleWins ?? 0, power: next.power, materials: next.materials,
    ...(rewarded ? { rewarded } : {}),
    ...(rewarded?.equipment ? { pieces: next.pieces ?? [] } : {}),
    ...(next.flags ? { flags: next.flags } : {}),
    ...(next.party ? { party: next.party } : {}),
    ...(bondUp.length ? { allyBondUp: bondUp } : {}),
    ...(scenarioBox.v?.notices.length ? { notices: scenarioBox.v.notices, scenarioMessages: scenarioBox.v.messages } : {}),
  };
}
