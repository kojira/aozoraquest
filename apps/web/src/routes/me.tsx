import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AtpAgent } from '@atproto/api';
import type { Archetype, DiagnosisResult } from '@aozoraquest/core';
import { ARCHETYPES, DIAGNOSIS_MIN_POST_COUNT, JOBS_BY_ID, archetypePairRelation, jobDisplayName, jobLevelFromXp, jobTagline, jobTypeCode, jobXpToNextLevel, playerCombatant, questXpScalar, statVectorToArray } from '@aozoraquest/core';
import { useSession } from '@/lib/session';
import { runDiagnosis } from '@/lib/diagnosis-flow';
import { listReceivedQuests, loadCompletionsByUri } from '@/lib/quest-api';
import { getRecord } from '@/lib/atproto';
import { COL } from '@/lib/collections';
import { JOB_CHANGE_STREAK_THRESHOLD, confirmJobChange, dismissPendingArchetype } from '@/lib/post-processor';
import { loadCraftInventory, type CraftedPiece } from '@/lib/crafting';
import { useJobXp, xpOfJob } from '@/lib/use-job-xp';
import { loadGearRefs, resolveGear, type GearRefs } from '@/lib/gear';
import { RadarChart } from '@/components/radar-chart';
import { JobGuideView } from '@/components/job-guide';
import { SpiritBubble } from '@/components/spirit-bubble';
import { Avatar } from '@/components/avatar';
import { Spinner } from '@/components/spinner';
import { BookIcon, BoardIcon } from '@/components/icons';
import { ActionLink } from '@/components/action-link';
import { PUBLIC_APPVIEW_URL } from '@/lib/atproto-endpoints';

type DiagnosisState =
  | { status: 'idle' }
  | { status: 'running'; phase: string; done?: number; total?: number }
  | { status: 'insufficient'; postCount: number }
  | { status: 'done'; result: DiagnosisResult }
  | { status: 'error'; error: string };

interface Profile {
  targetJob?: string;
  updatedAt?: string;
}

export function MyProfile() {
  const session = useSession();
  const navigate = useNavigate();
  const [state, setState] = useState<DiagnosisState>({ status: 'idle' });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [targetArchetype, setTargetArchetype] = useState<Archetype | null>(null);
  const [summoned, setSummoned] = useState<boolean>(false);
  const [summonedLoaded, setSummonedLoaded] = useState<boolean>(false);
  const [gearData, setGearData] = useState<{ refs: GearRefs; pieces: CraftedPiece[] } | null>(null);
  // 受託して完了したクエストから得た経験値 (現職 LV に加算)。
  const [questXp, setQuestXp] = useState<number>(0);
  const { jobXp } = useJobXp();

  useEffect(() => {
    if (session.status !== 'signed-in' || !session.agent || !session.did) return;
    const agent = session.agent;
    const did = session.did;
    let cancelled = false;
    (async () => {
      try {
        const existing = await getRecord<DiagnosisResult>(agent, did, COL.analysis, 'self');
        if (cancelled) return;
        // 診断実行中 (running) や結果表示中 (done/error/insufficient) を勝手に上書きしない。
        // idle の時だけ既存レコードを反映する。
        setState((prev) => {
          if (prev.status !== 'idle') return prev;
          return existing ? { status: 'done', result: existing } : prev;
        });
      } catch (e) {
        console.warn('existing analysis load failed', e);
      }
    })();
    // 自分の Bluesky プロフィールのアバター画像を取る (公開 AppView 経由)
    (async () => {
      try {
        const publicAgent = new AtpAgent({ service: PUBLIC_APPVIEW_URL });
        const res = await publicAgent.getProfile({ actor: did });
        if (!cancelled && res.data.avatar) setAvatarUrl(res.data.avatar);
      } catch (e) {
        console.warn('self avatar fetch failed', e);
      }
    })();
    // 目指すジョブ (COL.profile/self の targetJob)
    (async () => {
      try {
        const p = await getRecord<Profile>(agent, did, COL.profile, 'self');
        if (!cancelled && p?.targetJob && p.targetJob in JOBS_BY_ID) {
          setTargetArchetype(p.targetJob as Archetype);
        }
      } catch (e) {
        console.warn('target job load failed', e);
      }
    })();
    // 装備 (HP/MP 表示に反映する。docs/20 W6c)
    (async () => {
      try {
        const [inv, refs] = await Promise.all([loadCraftInventory(agent, did), loadGearRefs(agent, did)]);
        if (!cancelled) setGearData({ refs, pieces: inv.pieces });
      } catch (e) {
        console.warn('gear load failed', e);
      }
    })();
    // ブルスコン召喚済みか (カード機能のゲート)。
    // フル points 計算 (post 500 件 scan) は不要、spiritChat 存在判定だけで済む。
    (async () => {
      try {
        const { hasSummoned } = await import('@/lib/points');
        const ok = await hasSummoned(agent, did);
        if (!cancelled) setSummoned(ok);
      } catch (e) {
        console.warn('summon state load failed', e);
      } finally {
        if (!cancelled) setSummonedLoaded(true);
      }
    })();
    // 受託して完了したクエストの件数 (表示用)。
    (async () => {
      try {
        const received = await listReceivedQuests(agent, did);
        // 複数受託で一部だけ承認 (quest 未完了) のときも、自分が承認済みなら XP に計上する。
        const compMap = await loadCompletionsByUri(received);
        if (cancelled) return;
        // 完了件数の表示用。**XP には効かない** (2026-07-27 にクエスト完了の XP を廃止)。
        setQuestXp(questXpScalar(received, did, compMap));
      } catch (e) {
        console.warn('quest xp load failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, [session.status, session.agent, session.did]);

  if (session.status !== 'signed-in' || !session.agent) {
    return (
      <div>
        <p>まずはログインしてください。</p>
        <button onClick={() => navigate('/onboarding')}>ログイン</button>
      </div>
    );
  }

  const agent = session.agent;

  async function runAgain() {
    setState({ status: 'running', phase: 'starting' });
    try {
      const result = await runDiagnosis(agent, (phase, done, total) => {
        const next: DiagnosisState = { status: 'running', phase };
        if (done !== undefined) next.done = done;
        if (total !== undefined) next.total = total;
        setState(next);
      });
      if ('insufficient' in result) {
        setState({ status: 'insufficient', postCount: result.postCount });
      } else {
        setState({ status: 'done', result });
      }
    } catch (e) {
      setState({ status: 'error', error: String((e as Error)?.message ?? e) });
    }
  }

  const myArchetype: Archetype | null =
    state.status === 'done' && state.result.archetype && state.result.archetype in JOBS_BY_ID
      ? (state.result.archetype as Archetype)
      : null;
  // **LV は権威 state 由来** (#534)。投稿もデイリークエストも依頼クエストも戦闘も、XP は
  // すべて GameState.jobXp に積む。analysis.jobLevel.xp はベータ期間の記録として凍結済み。
  // 職が確定していないうちは LV を出さない — 基準曲線にフォールバックすると、職ごとの
  // 曲線 (#536) とずれた LV が一瞬だけ出る = サーバーの数え方と食い違う値を見せることになる。
  // 取得できていないうちは null。0 に丸めると、通信断が「Lv1 に戻された」に見えてしまう。
  const myJobXp = xpOfJob(jobXp, myArchetype);
  const myJobLv = myArchetype && myJobXp !== null ? jobLevelFromXp(myJobXp, myArchetype) : null;

  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.8em' }}>
        <Avatar src={avatarUrl ?? undefined} size={72} archetype={myArchetype} />
        <div>
          <h2 style={{ margin: 0 }}>{session.handle ?? '自分'}</h2>
          {myArchetype && (
            <p style={{ margin: 0, fontSize: '0.85em', color: 'var(--color-muted)' }}>
              <span style={{ color: 'var(--color-muted)' }}>今:</span>{' '}
              {jobNameWithTypeCode(myArchetype)}
              <span style={{ marginLeft: '0.4em', fontFamily: 'ui-monospace, monospace', color: 'var(--color-accent)' }}>
                LV{myJobLv}
              </span>
              <span style={{ marginLeft: '0.5em', fontSize: '0.9em' }}>{jobTagline(myArchetype)}</span>
            </p>
          )}
          {state.status === 'done' && myArchetype && (
            // 試練 (docs/18) と同じ導出で戦闘値の HP/MP を表示。バトル外でも自分の
            // 強さが分かるように (個人の rpgStats + レベルから決まる値で、消耗状態ではない)。
            <p style={{ margin: '0.15em 0 0', fontSize: '0.8em', color: 'var(--color-muted)' }}>
              {(() => {
                const gearSel = gearData ? resolveGear(gearData.refs, gearData.pieces, myArchetype).selection : {};
                const c = playerCombatant(
                  myArchetype,
                  myJobLv ?? 1,
                  1, // プレイヤー Lv は戦闘値に影響しない (#507) ので固定値でよい
                  '',
                  state.result.rpgStats ? statVectorToArray(state.result.rpgStats) : undefined,
                  undefined,
                  gearSel,
                );
                return (
                  <>
                    <span style={{ fontFamily: 'ui-monospace, monospace' }}>HP {c.maxHp}</span>
                    <span style={{ marginLeft: '0.6em', fontFamily: 'ui-monospace, monospace' }}>MP {c.maxMp}</span>
                    <span style={{ marginLeft: '0.6em', opacity: 0.8 }}>(きみのジョブとパラメータ、レベルで決まる戦闘値)</span>
                  </>
                );
              })()}
            </p>
          )}
          <p style={{ margin: '0.15em 0 0', fontSize: '0.85em', color: 'var(--color-muted)' }}>
            <span style={{ color: 'var(--color-muted)' }}>目指す:</span>{' '}
            {targetArchetype ? (
              <>
                <span style={{ color: 'var(--color-fg)' }}>{jobNameWithTypeCode(targetArchetype)}</span>
                <span style={{ marginLeft: '0.5em', fontSize: '0.9em' }}>{jobTagline(targetArchetype)}</span>
                <Link to="/settings" style={{ marginLeft: '0.6em', fontSize: '0.85em' }}>変更</Link>
              </>
            ) : (
              <Link to="/settings">目指す姿を選ぶ</Link>
            )}
          </p>
          <p style={{ margin: '0.5em 0 0', display: 'flex', gap: '0.5em', flexWrap: 'wrap' }}>
            <ActionLink to="/me/portfolio" icon={<BookIcon size={20} />}>ポートフォリオ</ActionLink>
            <ActionLink to="/board" icon={<BoardIcon size={20} />}>クエスト掲示板</ActionLink>
          </p>
        </div>
      </div>

      {state.status === 'done' && state.result.pendingArchetype && (state.result.pendingArchetypeStreak ?? 0) >= JOB_CHANGE_STREAK_THRESHOLD && (
        <JobChangeBanner
          current={state.result.archetype}
          pending={state.result.pendingArchetype}
          streak={state.result.pendingArchetypeStreak ?? 0}
          onConfirm={async () => {
            if (session.status !== 'signed-in' || !session.agent || !session.did) return;
            const next = await confirmJobChange(session.agent, session.did, state.result.pendingArchetype!);
            if (next) setState({ status: 'done', result: next });
          }}
          onDismiss={async () => {
            if (session.status !== 'signed-in' || !session.agent || !session.did) return;
            await dismissPendingArchetype(session.agent, session.did);
            setState({
              status: 'done',
              result: (() => {
                const r = { ...state.result };
                delete r.pendingArchetype;
                delete r.pendingArchetypeStreak;
                return r;
              })(),
            });
          }}
        />
      )}

      {state.status === 'idle' && (
        <div style={{ marginTop: '1em' }}>
          <p>まだあなたの気質を調べていません。</p>
          <p style={{ fontSize: '0.85em', color: 'var(--color-muted)' }}>
            あなたの Bluesky の投稿を読み、どんな考え方のクセがあるかを見つけます。
            投稿の中身は一切アプリ外に送りません (ブラウザの中だけで処理)。
          </p>
          <button onClick={runAgain}>気質を調べる</button>
        </div>
      )}

      {state.status === 'running' && (() => {
        const pct =
          typeof state.done === 'number' && typeof state.total === 'number' && state.total > 0
            ? Math.min(100, Math.max(0, (state.done / state.total) * 100))
            : null;
        return (
        <div style={{ marginTop: '1em' }}>
          <p>
            <strong>{phaseLabel(state.phase)}</strong>
            {state.done !== undefined && state.total !== undefined && ` (${state.done}/${state.total}${pct != null ? ` = ${pct.toFixed(1)}%` : ''})`}
          </p>
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '10px',
              background: 'var(--color-track-bg)',
              border: '1px solid var(--color-track-border)',
              borderRadius: 5,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${pct ?? 20}%`,
                height: '100%',
                background: 'var(--color-accent)',
                transition: 'width 0.1s linear',
              }}
            />
          </div>
          <p style={{ fontSize: '0.8em', color: 'var(--color-muted)', marginTop: '0.5em' }}>
            初回はアプリが使うファイルを読み込みます。回線状況により数分かかることがあります。
          </p>
        </div>
        );
      })()}

      {state.status === 'insufficient' && (
        <div style={{ marginTop: '1em' }}>
          <SpiritBubble>まだ歩みが浅い。もう少し投稿してから、改めて来てくれ。</SpiritBubble>
          <p style={{ fontSize: '0.85em', color: 'var(--color-muted)', marginTop: '0.5em' }}>
            見つかった投稿 {state.postCount} 件 (判定には {DIAGNOSIS_MIN_POST_COUNT} 件以上必要です)。
          </p>
        </div>
      )}

      {state.status === 'error' && (
        <div style={{ marginTop: '1em' }}>
          <p style={{ color: '#b00' }}>うまく調べられませんでした: {state.error}</p>
          <button onClick={runAgain}>もう一度試す</button>
        </div>
      )}

      {state.status === 'done' && <ResultView result={state.result} jobXp={myJobXp} onRerun={runAgain} />}

      {state.status === 'done' && (
        <div style={{ marginTop: '1.5em', display: 'flex', flexDirection: 'column', gap: '0.6em', alignItems: 'center' }}>
          <Link to="/friends">
            <button>フォロー中の相性ランキングを見る</button>
          </Link>
          {!summonedLoaded ? (
            <Spinner label="カード情報を確認中…" />
          ) : summoned ? (
            <Link to="/me/card">
              <button>カードを見る</button>
            </Link>
          ) : (
            <p style={{ fontSize: '0.85em', color: 'var(--color-muted)', margin: 0 }}>
              ブルスコンを召喚すると、カードを見られるようになる。
              {' '}
              <Link to="/spirit">精霊の社へ</Link>
            </p>
          )}
        </div>
      )}

      <div style={{ marginTop: '2em' }}>
        <Link to="/settings">設定</Link>
      </div>
    </div>
  );
}

function phaseLabel(phase: string): string {
  const MAP: Record<string, string> = {
    starting: '準備しています',
    'fetching-posts': 'あなたの投稿を集めています',
    'loading-prototypes': '手がかりを読み込んでいます',
    'embedding-posts': '投稿を読み解いています',
    analyzing: '気質の形を描いています',
    saving: '結果を保存しています',
    done: '完了',
  };
  return MAP[phase] ?? phase;
}

const CONFIDENCE_LABEL: Record<string, string> = {
  high: '強い手応え',
  medium: 'ほどほどの手応え',
  low: '弱い手応え',
  ambiguous: '揺れあり',
  insufficient: '材料不足',
};

const COGNITIVE_LABEL: Record<string, string> = {
  Ni: 'ひらめき (内向き)',
  Ne: 'ひらめき (外向き)',
  Si: '記憶・慣習',
  Se: 'その場の感覚',
  Ti: '理屈を組み立てる',
  Te: '段取り・実行',
  Fi: '価値観',
  Fe: '場の調和',
};

/** 「賢者(INTJ)」形式のジョブ名。4 文字型が無い ID は名前だけ。 */
function jobNameWithTypeCode(archetype: string): string {
  const code = jobTypeCode(archetype);
  const name = jobDisplayName(archetype, 'default');
  return code ? `${name}(${code})` : name;
}

/**
 * 診断結果の表示。**`jobXp` は呼び出し側が渡す** (#534)。
 * - `/me` は権威 state (`GameState.jobXp`) から渡す = 実際に戦闘で使われる LV と一致する
 * - `/debug-me` (README 画像用) はセッションが無く権威 state を読めないので、
 *   analysis に凍結された記録値を渡す
 * hook で内部から取ると後者が LV1 に落ちるので、明示的に受け取る形にしてある。
 */
export function ResultView({ result, jobXp, onRerun }: { result: DiagnosisResult; jobXp: number | null; onRerun: () => void }) {
  const jobName = jobDisplayName(result.archetype, 'default');
  const tagline = jobTagline(result.archetype);
  const conf = CONFIDENCE_LABEL[result.confidence] ?? result.confidence;
  // jobXp が null = 権威 state をまだ読めていない。LV は出さない (#534)。
  const jobLv = jobXp === null ? null : jobXpToNextLevel(jobXp, result.archetype);
  const jobPct = jobLv && jobLv.next > 0 ? Math.min(1, jobLv.current / jobLv.next) * 100 : 100;
  // ベータ期間の記録 (#534)。XP の記録先を一本化したとき、それまでの到達レベルは
  // analysis.jobLevel.xp に凍結して残した。今の LV とは別枠で「これまで」を見せる。
  const legacyXp = result.jobLevel?.xp ?? 0;
  const legacy = legacyXp > 0 ? jobXpToNextLevel(legacyXp, result.jobLevel?.archetype ?? result.archetype) : null;
  return (
    <section style={{ marginTop: '1em' }}>
      <h3 style={{ fontSize: '1em' }}>
        今の姿: {jobNameWithTypeCode(result.archetype)}
        {jobLv && <span style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--color-accent)', marginLeft: '0.4em' }}>LV{jobLv.level}</span>}
        {tagline && <span style={{ fontSize: '0.8em', fontWeight: 400, color: 'var(--color-muted)', marginLeft: '0.5em' }}>{tagline}</span>}
      </h3>
      <p style={{ fontSize: '0.85em', color: 'var(--color-muted)' }}>
        {result.analyzedPostCount} 件の投稿から読み取りました · {conf}
      </p>

      {legacy && (
        // ベータ期間の記録。経験値の記録先を変えたときに LV1 から数え直したので、
        // それまでの到達点を消さずに残す (#534)。
        <p style={{ fontSize: '0.8em', color: 'var(--color-muted)', margin: '0.3em 0 0' }}>
          ベータ期間の記録: {jobDisplayName(result.jobLevel?.archetype ?? result.archetype, 'default')} LV{legacy.level}
        </p>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1em', marginTop: '0.8em', flexWrap: 'wrap' }}>
        <RadarChart stats={result.rpgStats} size={180} normalize showValues={false} />
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontFamily: 'ui-monospace, monospace', fontSize: '0.95em' }}>
          <StatRow label="攻 ATK" value={result.rpgStats.atk} color="var(--color-atk)" />
          <StatRow label="守 DEF" value={result.rpgStats.def} color="var(--color-def)" />
          <StatRow label="速 AGI" value={result.rpgStats.agi} color="var(--color-agi)" />
          <StatRow label="知 INT" value={result.rpgStats.int} color="var(--color-int)" />
          <StatRow label="運 LUK" value={result.rpgStats.luk} color="var(--color-luk)" />
        </ul>
      </div>

      <div style={{ margin: '0.8em auto 0', maxWidth: '28em', display: 'flex', flexDirection: 'column', gap: '0.5em' }}>
        {jobLv && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8em', color: 'var(--color-muted)', fontFamily: 'ui-monospace, monospace' }}>
              <span>{jobName} LV{jobLv.level} → LV{jobLv.level + 1}</span>
              <span>{jobLv.next > 0 ? `${jobLv.current} / ${jobLv.next} XP` : `MAX (累計 ${jobXp} XP)`}</span>
            </div>
            <div style={{ height: 5, background: 'var(--color-border)', borderRadius: 3, overflow: 'hidden', marginTop: '0.2em' }}>
              <div style={{ width: `${jobPct}%`, height: '100%', background: 'var(--color-accent)' }} />
            </div>
          </div>
        )}
      </div>

      {/* 決まったジョブが何をする職か (D-JOB-GUIDE-001)。「適正なジョブ」に意味を持たせる。 */}
      {result.archetype in JOBS_BY_ID && (
        <section aria-label="ジョブの せつめい" style={{ margin: '1em auto 0', maxWidth: '28em', textAlign: 'left' }}>
          <h4 style={{ fontSize: '0.95em', margin: '0 0 0.3em' }}>{jobName}は こんな ジョブ</h4>
          <JobGuideView id={result.archetype} heading={false} />
        </section>
      )}

      <h4 style={{ fontSize: '0.95em', marginTop: '1em' }}>考え方のクセ</h4>
      <p style={{ fontSize: '0.75em', color: 'var(--color-muted)', marginTop: '0.2em' }}>
        8 つの傾向を 100 点満点で表示しています。
      </p>
      <ul style={{
        fontSize: '0.85em',
        color: 'var(--color-muted)',
        listStyle: 'none',
        padding: 0,
        margin: '0 auto',
        maxWidth: '20em',
        textAlign: 'left',
      }}>
        {Object.entries(result.cognitiveScores)
          .sort((a, b) => b[1] - a[1])
          .map(([fn, score]) => (
            <li key={fn} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6em' }}>
              <span>
                <span style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--color-accent)' }}>({fn})</span>{' '}
                {COGNITIVE_LABEL[fn] ?? fn}
              </span>
              <span style={{
                fontFamily: 'ui-monospace, monospace',
                fontVariantNumeric: 'tabular-nums',
                minWidth: '2.5em',
                textAlign: 'right',
              }}>
                {score}
              </span>
            </li>
          ))}
      </ul>

      <CompatibleJobs myArchetype={result.archetype} />

      <p style={{ fontSize: '0.8em', color: 'var(--color-muted)', marginTop: '1em' }}>
        最後に調べた日時: {new Date(result.analyzedAt).toLocaleString()}
      </p>

      <button onClick={onRerun} style={{ marginTop: '1em' }}>もう一度調べる</button>
    </section>
  );
}

/** 自分の archetype と他 15 ジョブの関係性を表示する。 */
function CompatibleJobs({ myArchetype }: { myArchetype: Archetype }) {
  if (!(myArchetype in JOBS_BY_ID)) return null;
  const pairs = ARCHETYPES
    .filter((a) => a !== myArchetype)
    .map((a) => ({
      archetype: a,
      rel: archetypePairRelation(myArchetype, a),
    }))
    .sort((a, b) => b.rel.baseScore - a.rel.baseScore);
  const top = pairs.slice(0, 3);
  const bottom = [...pairs].slice(-2).reverse();
  return (
    <>
      <h4 style={{ fontSize: '0.95em', marginTop: '1.2em' }}>相性の良いジョブ</h4>
      <ul style={{
        fontSize: '0.85em', color: 'var(--color-muted)', listStyle: 'none',
        padding: 0, margin: '0 auto', maxWidth: '22em', textAlign: 'left',
      }}>
        {top.map(({ archetype, rel }) => (
          <li key={archetype} style={{ display: 'flex', alignItems: 'baseline', gap: '0.6em', margin: '0.2em 0' }}>
            <span style={{ minWidth: '5em', fontWeight: 700, color: 'var(--color-fg)' }}>
              {jobDisplayName(archetype, 'default')}
            </span>
            <span style={{ flex: 1, color: 'var(--color-accent)' }}>{rel.label}</span>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontVariantNumeric: 'tabular-nums', minWidth: '2.5em', textAlign: 'right' }}>
              {Math.round(rel.baseScore * 100)}
            </span>
          </li>
        ))}
      </ul>

      <h4 style={{ fontSize: '0.95em', marginTop: '0.8em' }}>相性が試されるジョブ</h4>
      <ul style={{
        fontSize: '0.85em', color: 'var(--color-muted)', listStyle: 'none',
        padding: 0, margin: '0 auto', maxWidth: '22em', textAlign: 'left',
      }}>
        {bottom.map(({ archetype, rel }) => (
          <li key={archetype} style={{ display: 'flex', alignItems: 'baseline', gap: '0.6em', margin: '0.2em 0' }}>
            <span style={{ minWidth: '5em', fontWeight: 700, color: 'var(--color-fg)' }}>
              {jobDisplayName(archetype, 'default')}
            </span>
            <span style={{ flex: 1, color: 'var(--color-muted)' }}>{rel.label}</span>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontVariantNumeric: 'tabular-nums', minWidth: '2.5em', textAlign: 'right' }}>
              {Math.round(rel.baseScore * 100)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function JobChangeBanner({
  current,
  pending,
  streak,
  onConfirm,
  onDismiss,
}: {
  current: Archetype;
  pending: Archetype;
  streak: number;
  onConfirm: () => void | Promise<void>;
  onDismiss: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const handle = async (fn: () => void | Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  return (
    <section
      style={{
        marginTop: '1em',
        padding: '0.8em',
        border: '2px solid var(--color-accent)',
        borderRadius: 4,
        background: 'rgba(159, 215, 255, 0.08)',
      }}
    >
      <p style={{ margin: 0, fontWeight: 700 }}>
        最近の投稿は <strong>{jobDisplayName(pending, 'default')}</strong> に近づいています
      </p>
      <p style={{ margin: '0.3em 0 0.6em', fontSize: '0.85em', color: 'var(--color-muted)' }}>
        今は「{jobDisplayName(current, 'default')}」のまま。{streak} 投稿連続で {jobDisplayName(pending, 'default')} 寄りに判定されました。
        転職しても、今のジョブで貯めた XP は<strong>残ります</strong>。戻れば その LV から再開できます
        (経験値はジョブごとに別々に記録されます)。
      </p>
      <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap' }}>
        <button disabled={busy} onClick={() => void handle(onConfirm)}>
          {jobDisplayName(pending, 'default')} に転職する
        </button>
        <button className="secondary" disabled={busy} onClick={() => void handle(onDismiss)}>
          このまま続ける
        </button>
      </div>
    </section>
  );
}

function StatRow({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: '0.6em', padding: '0.15em 0' }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: color, display: 'inline-block', flexShrink: 0 }} />
      <span style={{ minWidth: '4.5em', color: 'var(--color-muted)' }}>{label}</span>
      <span style={{ fontWeight: 700, fontSize: '1.05em', minWidth: '2em', textAlign: 'right' }}>{value}</span>
    </li>
  );
}
