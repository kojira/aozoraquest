import { useEffect, useState } from 'react';
import { POST_MAX_LENGTH } from '@aozoraquest/core';
import { ModalShell } from './world-item-modals';
import { TextField } from './text-field';

/** 羽ペンの投稿に最初から入れるタグ (D-WORLD-POST-001 C)。チェックで外せる。 */
export const WORLD_POST_TAG = '#あおぞらワールド';

/** 本文にタグがあるか (チェックの状態は本文から決める。手で消してもチェックが外れる)。 */
export function hasWorldTag(text: string): boolean {
  return text.split(/\s+/).includes(WORLD_POST_TAG);
}

/** タグを付け外しした本文。外すときは前後の空白・改行ごと取る。 */
export function toggleWorldTag(text: string, on: boolean): string {
  if (on) return hasWorldTag(text) ? text : `${text.replace(/\s+$/, '')}${text.trim() ? '\n' : ''}${WORLD_POST_TAG}`;
  return text.split(/(\s+)/).filter((w) => w !== WORLD_POST_TAG).join('').replace(/[ \t]*\n[ \t]*$/, '').replace(/\s+$/, '');
}

export interface WorldPostDraft {
  text: string;
  /** 添える けしき (チェックが外れていれば null)。 */
  shot: { blob: Blob; alt: string } | null;
}

/**
 * ことだまの羽ペンで書く窓 (D-WORLD-POST-001)。送る処理は呼び出し側 (use-world-post → lib/self-post)。
 * `shot` は開いたときに写した いまの けしき (写せなかったら null、写している間は undefined)。
 */
export function WorldPostSheet({ initialText, defaultAlt, shot, onSend, onClose }: {
  initialText: string;
  defaultAlt: string;
  shot: Blob | null | undefined;
  /** 投稿が作れたら resolve。失敗は throw (窓に出す)。 */
  onSend: (draft: WorldPostDraft) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [withShot, setWithShot] = useState(true);
  const [alt, setAlt] = useState(defaultAlt);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!shot) { setPreview(null); return; }
    const url = URL.createObjectURL(shot);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [shot]);

  const attach = withShot && !!shot;
  const tooLong = text.trim().length > POST_MAX_LENGTH;
  const disabled = busy || tooLong || (!text.trim() && !attach);
  const send = async () => {
    if (disabled) return;
    setBusy(true);
    setErr(null);
    try {
      await onSend({ text: text.trim(), shot: attach ? { blob: shot, alt: alt.trim() } : null });
    } catch (e) {
      setErr(`とどかなかった: ${String((e as Error)?.message ?? e)}`);
      setBusy(false);
    }
  };

  return (
    <ModalShell title="ことだまの羽ペン" onClose={busy ? () => {} : onClose}>
      <div data-world-post-sheet style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: '0.78em', color: 'var(--color-muted)' }}>（ことばを空へとどければ、ちからになる）</div>
        <TextField multiline rows={4} value={text} onChange={setText} disabled={busy} aria-label="とどける ことば"
          style={{ width: '100%', boxSizing: 'border-box', fontSize: '16px' }} />
        <div style={{ fontSize: '0.72em', color: tooLong ? '#e8566a' : 'var(--color-muted)', textAlign: 'right' }}>{text.trim().length} / {POST_MAX_LENGTH}</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85em' }}>
          <input type="checkbox" checked={hasWorldTag(text)} disabled={busy} onChange={(e) => setText((t) => toggleWorldTag(t, e.target.checked))} />
          {WORLD_POST_TAG} をつける
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85em' }}>
          <input type="checkbox" checked={withShot} disabled={busy || shot === null} onChange={(e) => setWithShot(e.target.checked)} />
          いまの けしきを そえる
        </label>
        {shot === undefined && <div style={{ fontSize: '0.75em', color: 'var(--color-muted)' }}>けしきを写している…</div>}
        {shot === null && <div style={{ fontSize: '0.75em', color: 'var(--color-muted)' }}>けしきを写せなかった (ことばだけ とどけられる)</div>}
        {attach && preview && (
          <>
            <img data-world-post-preview src={preview} alt="" style={{ width: '60%', display: 'block', border: '1px solid var(--color-border)', imageRendering: 'pixelated' }} />
            <TextField value={alt} onChange={setAlt} disabled={busy} aria-label="けしきの説明" style={{ width: '100%', boxSizing: 'border-box', fontSize: '0.85em' }} />
          </>
        )}
        <div style={{ fontSize: '0.72em', color: 'var(--color-muted)' }}>あなたの Bluesky に 公開で投稿されます</div>
        {err && <div role="alert" style={{ fontSize: '0.8em', color: '#e8566a' }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="secondary" disabled={busy} onClick={onClose} style={{ fontSize: '0.85em', padding: '0.4em 1em' }}>やめる</button>
          <button type="button" disabled={disabled} onClick={() => void send()} style={{ fontSize: '0.85em', padding: '0.4em 1em', touchAction: 'manipulation' }}>
            {busy ? 'とどけている…' : 'とどける'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
