import { useEffect, useState } from 'react';
import type { Agent } from '@atproto/api';
import { applyBookmark, bookmarkStatus, listBookmarks, restoreBookmark, type BookmarkStatus, type BookmarkSummary } from '@/lib/bookmark';
import { WorldServerError } from '@/lib/world-server';

const DONE_KEY = 'aq-bookmark-done';
const OTHER_TABS = 'ワールドを開いているほかのタブや端末があれば、閉じてください。';

function errorText(e: unknown): string {
  if (e instanceof WorldServerError && e.status === 403) return 'このアカウントでは使えません。';
  if (e instanceof WorldServerError && e.status === 404 && e.code !== 'bookmark_not_found') return 'このサーバーでは使えません。';
  return e instanceof Error ? e.message : '通信に失敗しました';
}
function takeDone(): string | null {
  try {
    const text = sessionStorage.getItem(DONE_KEY);
    sessionStorage.removeItem(DONE_KEY);
    return text;
  } catch { return null; }
}

/** 物語の節目に移る・元に戻す (D-BOOKMARK-001。dev だけ)。終わったらページを読みこみ直し、前の進み具合を画面に残さない。 */
export function BookmarkAdmin({ agent, did, reload = () => window.location.reload() }: { agent: Agent; did: string; reload?: () => void }) {
  const [list, setList] = useState<BookmarkSummary[] | null>(null);
  const [status, setStatus] = useState<BookmarkStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => { const text = takeDone(); if (text) setDone(text); }, []);
  useEffect(() => {
    let cancelled = false;
    Promise.all([listBookmarks(agent), bookmarkStatus(agent)])
      .then(([l, s]) => { if (!cancelled) { setList(l); setStatus(s); } })
      .catch((e) => { if (!cancelled) setErr(errorText(e)); });
    return () => { cancelled = true; };
  }, [agent]);

  const run = async (question: string, work: () => Promise<string>) => {
    if (busy || !window.confirm(question)) return;
    setBusy(true); setErr(null); setDone(null);
    try {
      const text = await work();
      try { sessionStorage.setItem(DONE_KEY, text); } catch { /* 読みこみ直した後の一言が出ないだけ */ }
      reload();
    } catch (e) {
      console.warn('[bookmark] failed', e);
      setErr(`${errorText(e)} (途中で止まっても、元のデータの控えは残っています)`);
      bookmarkStatus(agent).then(setStatus).catch(() => {});
      setBusy(false);
    }
  };
  const onApply = (b: BookmarkSummary) => void run(
    `「${b.name}」に移ります。\n${OTHER_TABS}\n\n今のデータは控えておき、あとで元に戻せます。${status?.active ? '\n今の節目で遊んだぶんは消えます。' : ''}`,
    async () => { await applyBookmark(agent, did, b.id); return `「${b.name}」に移りました。${OTHER_TABS}`; },
  );
  const onRestore = () => void run(
    `元のデータに戻します。\n${OTHER_TABS}\n\n節目に移ってから遊んだぶんは消えます。`,
    async () => {
      const { localRestored } = await restoreBookmark(agent, did);
      return `元のデータに戻しました。${localRestored ? '' : '地図のメモと装備の控えは見つからず、戻せませんでした。'}${OTHER_TABS}`;
    },
  );
  const activeName = status?.active ? list?.find((b) => b.id === status.active!.id)?.name ?? status.active.id : null;

  return (
    // 下の余白: いちばん下の「移る」が、右下の投稿ボタンに隠れないように
    <section style={{ marginTop: '2em', paddingBottom: '5em' }}>
      <h3 style={{ fontSize: '0.95em' }}>節目に移る (テスト)</h3>
      <p style={{ fontSize: '0.8em', color: 'var(--color-muted)', marginBottom: '0.5em' }}>
        自分のデータを、物語の途中の進み具合に置きかえる。元のデータは控えておき、いつでも戻せる。
      </p>
      {done && <p role="status" style={{ fontSize: '0.85em', color: 'var(--color-accent)' }}>{done} <a href="/world">ワールドを開く</a></p>}
      {err && <p role="alert" style={{ fontSize: '0.85em', color: 'var(--color-danger, crimson)' }}>{err}</p>}
      {status?.active && (
        <div style={{ margin: '0.6em 0' }}>
          <p style={{ fontSize: '0.85em', margin: '0 0 0.4em' }}>今は「{activeName}」にいます。</p>
          <button onClick={onRestore} disabled={busy}>元のデータに戻す</button>
        </div>
      )}
      {busy && <p aria-live="polite" style={{ fontSize: '0.8em', color: 'var(--color-muted)' }}>書きかえています…</p>}
      {!list && !err && <p style={{ fontSize: '0.8em', color: 'var(--color-muted)' }}>読みこんでいます…</p>}
      {list?.length === 0 && <p style={{ fontSize: '0.85em' }}>節目はまだありません。</p>}
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {list?.map((b) => (
          <li key={b.id} style={{ display: 'flex', alignItems: 'center', gap: '0.8em', padding: '0.5em 0', borderTop: '1px solid var(--color-border)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>{b.name}</div>
              <div style={{ fontSize: '0.78em', color: 'var(--color-muted)' }}>{b.description}・Lv{b.level}・装備 {b.gearGrade}段目</div>
            </div>
            <button onClick={() => onApply(b)} disabled={busy} aria-label={`${b.name}に移る`}>移る</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
