/**
 * ワールドのいまの場面から曲を決める (D-SOUND-001 §3)。
 * - 戦闘: イービル・マスクは final、変身の場面は 曲なし → omen、変身後は final2 (D-FINALE-FORM-001)、ほかのストーリーの敵 (storyOnly・ストーリー戦) は boss、ほかは battle。
 *   決着の画面は、勝ちなら victory、負けなら曲なし (defeat のジングル)。
 * - はじめての開始 (導入の会話) は title、カジノの画面を開いている間は casino。
 * - 街と建物の中は town、外は地方の危険度 (tier) で field (1–2)・field2 (3–5)・field3 (6–8)。
 * jingle: 決着で鳴らすジングルと、その鍵 (同じ決着で 2 回鳴らさない)。
 */
import { MONSTERS_BY_ID, type BattleState, type TransformStage } from '@aozoraquest/core';
import type { JingleId, SongId } from './songs';

export interface WorldSoundBattle {
  battleId: string;
  phase: 'input' | 'message' | 'result';
  state: Pick<BattleState, 'monsterId' | 'outcome' | 'story'> & Partial<Pick<BattleState, 'lastEvents'>>;
  /** 表示中の行の変身の段 (戦闘の画面が知らせる)。変身のターンでまだ無ければ、変身の前。 */
  stage?: TransformStage | null | undefined;
  /** 負けた場面の段 (D-DEFEAT-001)。 */
  defeat?: 'dark' | 'black' | 'light' | 'talk' | undefined;
  awarded?: { leveledUp?: unknown; allyLeveledUp?: readonly unknown[] } | undefined;
}

export interface WorldSound { scene: SongId | null; jingle: { id: JingleId; key: string } | null; fade?: { out: number; in: number } }

/** イービル・マスクと、その 2 つめの姿の曲。 */
export const FINAL_BOSS_SONGS: Readonly<Record<string, SongId>> = { 'mask-1': 'final', 'mask-2': 'final2' };

/** 外を歩いているときの曲。tier は tierForRegion の危険度 (1–8)。 */
export function fieldSong(tier: number): SongId {
  return tier >= 6 ? 'field3' : tier >= 3 ? 'field2' : 'field';
}

export interface WorldSoundPlace {
  /** 現在地を読み込めたか (読み込み前は曲なし)。 */
  loaded: boolean;
  battle: WorldSoundBattle | null;
  /** 街か建物の中。 */
  indoors: boolean;
  /** 外の危険度 (tierForRegion)。 */
  tier: number;
  /** はじめての開始の会話 (openingLines) の間。 */
  opening: boolean;
  /** カジノの画面を開いている間。 */
  casino: boolean;
}

export function worldSound({ loaded, battle, indoors, tier, opening, casino }: WorldSoundPlace): WorldSound {
  if (!loaded) return { scene: null, jingle: null };
  if (!battle) return { scene: opening ? 'title' : casino ? 'casino' : indoors ? 'town' : fieldSong(tier), jingle: null };
  if (battle.defeat === 'dark') return { scene: null, jingle: null, fade: { out: 0.6, in: 0 } }; // 暗くなるあいだに曲が消え、暗くなってから defeat
  if (battle.phase === 'result') {
    if (battle.state.outcome === 'lose') return { scene: null, jingle: { id: 'defeat', key: `${battle.battleId}:defeat` } };
    const up = !!battle.awarded?.leveledUp || !!battle.awarded?.allyLeveledUp?.length;
    return { scene: 'victory', jingle: up ? { id: 'levelup', key: `${battle.battleId}:levelup` } : null };
  }
  const final = FINAL_BOSS_SONGS[battle.state.monsterId];
  if (final) {
    if (battle.phase !== 'message' || !battle.state.lastEvents?.some((e) => e.transform)) return { scene: final, jingle: null };
    if (battle.stage === 'quiet') return { scene: null, jingle: null, fade: { out: 2, in: 0 } };
    if (battle.stage === 'rise' || battle.stage === 'change') return { scene: 'omen', jingle: null, fade: { out: 0.3, in: 2 } };
    return battle.stage === 'done' ? { scene: final, jingle: null, fade: { out: 1.2, in: 0.6 } } : { scene: 'final', jingle: null };
  }
  const boss = !!battle.state.story || !!MONSTERS_BY_ID[battle.state.monsterId]?.storyOnly;
  return { scene: boss ? 'boss' : 'battle', jingle: null };
}
