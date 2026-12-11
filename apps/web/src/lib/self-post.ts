/**
 * **自分の投稿を送る共通の処理** (D-WORLD-POST-001)。投稿の画面 (compose-modal) と
 * ワールドの ことだまの羽ペン が同じ順番で使う:
 *
 * 1. 投稿を作る (画像があれば uploadBlob してから)
 * 2. **すぐに申告する** — 作った投稿の URI で /api/xp/claim。パワー +1 と XP はサーバーが決める。
 *    端末内の解析 (数秒〜十数秒) を待たないので、パワーがその場で増える。
 *    見習い (診断なし) は novice で、画像だけの投稿も申告する (同じきまり)。
 * 3. 申告が終わってから、本文があれば解析 (行動分類 → questLog → analysis) を後ろで続ける。
 *
 * 申告が落ちたら pending-claims が覚えて次の投稿で出し直す (冪等なので安全)。
 */
import { useEffect } from 'react';
import type { Agent } from '@atproto/api';
import { heroClassOf, jobDisplayName, jobLevelFromXp, levelUpGains, statVectorToArray, type DiagnosisResult, type HeroClass } from '@aozoraquest/core';
import { createPost, createPostWithImages, getRecord, type ReplyRef } from './atproto';
import { COL } from './collections';
import { bumpPower } from './points';
import { claimPostXp } from './pending-claims';
import { processSelfPost } from './post-processor';
import { serverClaimXp, type XpClaimResult } from './world-server';
import { setJobXpFromServer } from './use-job-xp';
import { notifyLevelUp } from '@/components/level-up-overlay';

// 投稿成功イベント (タイムライン側が購読して自分の投稿をすぐ反映する)
type PostedListener = () => void;
const postedListeners = new Set<PostedListener>();
export function notifyPosted(): void {
  for (const cb of postedListeners) {
    try { cb(); } catch (e) { console.warn('posted listener failed', e); }
  }
}

/** 自分が投稿を作成した直後に呼ばれるコールバックを登録する。return で解除。 */
export function useOnPosted(cb: PostedListener): void {
  useEffect(() => {
    postedListeners.add(cb);
    return () => { postedListeners.delete(cb); };
  }, [cb]);
}

export interface SelfPostInput {
  text: string;
  images?: ReadonlyArray<{ blob: Blob; alt: string }>;
  /** カード共有の画像なら 'AozoraQuest' (createPostWithImages の互換引数)。 */
  tag?: string;
  reply?: ReplyRef;
  /** 返信先の作者 (自分のスレッドの続きかを見る)。 */
  replyAuthor?: string;
}

export interface SelfPostResult {
  uri: string | undefined;
  /** 申告の結果 (power と jobXp はサーバーの値)。失敗・URI 無しは null。投稿の成否とは別。 */
  claimed: Promise<XpClaimResult | null>;
}

/** 主人公の職 (申告の積み先)。診断が無ければ見習い。読めなければ null (申告は保留の出し直しだけ)。 */
async function readHero(agent: Agent, did: string): Promise<{ hero: HeroClass; analysis: DiagnosisResult | null } | null> {
  try {
    const analysis = await getRecord<DiagnosisResult>(agent, did, COL.analysis, 'self');
    return { hero: heroClassOf(analysis), analysis };
  } catch (e) {
    console.warn('analysis read failed; claim deferred', e);
    return null;
  }
}

/** 申告して、職のレベルが上がっていれば演出を出す (sendSelfPost が投稿の直後に呼ぶ)。 */
export async function claimSelfPost(agent: Agent, did: string, postUri: string | undefined): Promise<XpClaimResult | null> {
  const me = postUri ? await readHero(agent, did) : null;
  const r = await claimPostXp((c) => serverClaimXp(agent, c), postUri && me ? { archetype: me.hero, postUri } : null);
  if (!r || !me) return null;
  setJobXpFromServer(did, me.hero, r.jobXp);
  if (r.granted > 0) {
    const before = jobLevelFromXp(r.jobXp - r.granted, me.hero);
    const after = jobLevelFromXp(r.jobXp, me.hero);
    if (after > before) {
      const base = me.analysis?.rpgStats ? statVectorToArray(me.analysis.rpgStats) : undefined;
      notifyLevelUp({
        kind: 'job', from: before, to: after, jobName: jobDisplayName(me.hero, 'default'),
        gains: levelUpGains(me.hero, { jobLevel: before, playerLevel: 1 }, { jobLevel: after, playerLevel: 1 }, base),
      });
    }
  }
  return r;
}

/**
 * 投稿して申告する。**投稿が作れたら resolve** する (申告と解析は後ろで続く。`claimed` で申告を待てる)。
 * 投稿そのものの失敗だけ throw する。
 */
export async function sendSelfPost(agent: Agent, did: string | null | undefined, input: SelfPostInput): Promise<SelfPostResult> {
  const body = input.text.trim();
  const images = input.images ?? [];
  // 投稿の URI は XP 申告の冪等キーに使う (#534)。同じ投稿で二重に XP が入らない。
  const uri = images.length > 0
    ? (await createPostWithImages(agent, body, [...images], input.tag, input.reply))?.uri
    : (await createPost(agent, body, input.reply))?.uri;
  if (!did) { notifyPosted(); return { uri, claimed: Promise.resolve(null) }; }
  // via=AozoraQuest の投稿の累計 (client の台帳)。失敗しても投稿は成功しているので待たない。
  void bumpPower(agent, did, { viaPosts: 1 });
  const claimed = claimSelfPost(agent, did, uri).catch((e) => { console.warn('xp claim failed', e); return null; });
  // 解析は申告の後ろで。推論は重い (モバイルで十数秒) ので待たない。結果は useOnPosted の再取得で画面に出る。
  if (body) {
    const structure = { isReply: !!input.reply, isReplyToSelf: !!input.reply && input.replyAuthor === did, isQuote: false, textLength: body.length };
    void claimed.then(() => processSelfPost(agent, did, body, structure)).catch((e) => console.warn('post-processor failed', e));
  }
  notifyPosted();
  return { uri, claimed };
}
