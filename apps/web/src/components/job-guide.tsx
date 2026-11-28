import { useEffect, useRef, useState } from 'react';
import { JOB_GUIDE_IDS, jobGuide, type JobGuideId } from '@aozoraquest/core';
import { Section } from './status-sheet';

/**
 * ジョブのせつめい (D-JOB-GUIDE-001)。中身は core の jobGuide (データから作る) をそのまま並べるだけ。
 * つよさ・ギルドの候補・診断の結果・ジョブずかん が同じものを出す。
 */

const muted = { color: 'var(--color-muted)' };
const lv = { fontFamily: 'ui-monospace, monospace', ...muted, minWidth: '2.6em', display: 'inline-block' } as const;

export function JobGuideView({ id, heading = true }: { id: JobGuideId; heading?: boolean }) {
  const g = jobGuide(id);
  return (
    <div data-job-guide={g.id} style={{ overflowWrap: 'anywhere' }}>
      {heading && (
        <div style={{ fontWeight: 700 }}>
          {g.name}
          {g.tagline && <span style={{ fontWeight: 400, fontSize: '0.8em', ...muted, marginLeft: '0.5em' }}>{g.tagline}</span>}
        </div>
      )}
      <div style={{ fontSize: '0.9em', margin: '0.2em 0 0' }}>{g.role}</div>
      <Section title="つよみ・よわみ">
        <div style={{ lineHeight: 1.7 }}>
          {g.strengths.map((t) => <div key={t}>○ {t}</div>)}
          {g.weaknesses.map((t) => <div key={t} style={muted}>△ {t}</div>)}
        </div>
      </Section>
      {g.skills.length > 0 && (
        <Section title="おぼえる とくぎ">
          <div style={{ lineHeight: 1.6 }}>
            {g.skills.map((s) => (
              <div key={`${s.level}-${s.name}`} style={{ display: 'flex', gap: '0.4em' }}>
                <span style={lv}>Lv{s.level}</span>
                <span style={{ minWidth: 0 }}>
                  <strong>{s.name}</strong> <span style={{ fontSize: '0.85em', ...muted }}>{s.summary}</span>
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
      {g.traits.length > 0 && (
        <Section title="とくせい">
          <div style={{ lineHeight: 1.6 }}>
            {g.traits.map((t) => (
              <div key={t.name} style={{ display: 'flex', gap: '0.4em' }}>
                <span style={lv}>Lv{t.level}</span>
                <span style={{ minWidth: 0 }}>
                  <strong>{t.name}</strong> <span style={{ fontSize: '0.85em', ...muted }}>{t.text}</span>
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
      {g.abilities.length > 0 && (
        <Section title="できること">
          <div style={{ lineHeight: 1.7 }}>{g.abilities.map((t) => <div key={t}>・{t}</div>)}</div>
        </Section>
      )}
      <Section title="そうび">
        <div style={{ lineHeight: 1.7 }}>
          {g.gear.exclusive.length > 0 && <div>専用の ぶき: <strong>{g.gear.exclusive.join('、')}</strong></div>}
          <div>使える: {g.gear.kinds.join('・')}</div>
        </div>
      </Section>
      <Section title="なかまと">
        <div style={{ lineHeight: 1.7 }}>{g.tip}</div>
      </Section>
    </div>
  );
}

/** 窓の外わく (つよさ と同じ形)。over: ほかの窓の上に重ねる (Escape はこの窓だけを閉じる)。 */
function GuideWindow({ title, over, onClose, children }: { title: string; over: boolean; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (over) e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, over);
    return () => window.removeEventListener('keydown', onKey, over);
  }, [onClose, over]);
  return (
    // 窓の上に重ねて開くので、外側を押したときも下の窓まで閉じないよう ここで止める。
    <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { e.stopPropagation(); onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: over ? 320 : 300, background: 'rgba(0, 0, 0, 0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1em' }}>
      <div className="dq-window" onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--color-window-solid)', padding: 10, width: 'min(94vw, 420px)', maxHeight: '86svh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
          <strong style={{ fontSize: '0.95em' }}>{title}</strong>
          <button ref={closeRef} type="button" onClick={onClose} style={{ fontSize: '0.8em', padding: '0.3em 0.9em' }}>とじる</button>
        </div>
        <div style={{ overflowY: 'auto', fontSize: '0.9em' }}>{children}</div>
      </div>
    </div>
  );
}

/** 1 つのジョブの せつめいの窓 (つよさ・ギルドの候補から重ねて開く)。 */
export function JobGuideModal({ id, over = true, onClose }: { id: JobGuideId; over?: boolean; onClose: () => void }) {
  return (
    <GuideWindow title="ジョブの せつめい" over={over} onClose={onClose}>
      <JobGuideView id={id} />
    </GuideWindow>
  );
}

/** 「ジョブの せつめい」を開く小さなボタン (つよさ・ギルドの候補)。 */
export function JobGuideButton({ label, name, onOpen }: { label: string; name: string; onOpen: () => void }) {
  return (
    <button type="button" className="secondary" aria-label={`${name}の ジョブの せつめい`} onClick={onOpen}
      style={{ fontSize: '0.8em', padding: '0.2em 0.6em', flexShrink: 0, touchAction: 'manipulation' }}>
      {label}
    </button>
  );
}

/** ジョブずかん: 16 職＋見習い の一覧。押すと その せつめい (もどる で一覧へ)。 */
export function JobGuideBookModal({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState<JobGuideId | null>(null);
  return (
    <GuideWindow title="ジョブずかん" over={false} onClose={onClose}>
      {open ? (
        <>
          <button type="button" className="secondary" onClick={() => setOpen(null)} style={{ fontSize: '0.8em', padding: '0.3em 0.8em', marginBottom: 6 }}>もどる</button>
          <JobGuideView id={open} />
        </>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4 }}>
          {JOB_GUIDE_IDS.map((id) => {
            const g = jobGuide(id);
            return (
              <button key={id} type="button" className="secondary" onClick={() => setOpen(id)}
                style={{ textAlign: 'left', padding: '0.35em 0.5em', fontSize: '0.9em', touchAction: 'manipulation', minWidth: 0 }}>
                <strong>{g.name}</strong>
                <span style={{ display: 'block', fontSize: '0.75em', ...muted, overflowWrap: 'anywhere' }}>{g.role}</span>
              </button>
            );
          })}
        </div>
      )}
    </GuideWindow>
  );
}
