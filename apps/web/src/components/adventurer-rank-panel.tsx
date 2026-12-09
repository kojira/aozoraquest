import { adventurerRank, type AdventurerProgress } from '@aozoraquest/core';
import { partySlots, rankLine, slotText } from '@/lib/adventurer-rank-view';

const muted = { color: 'var(--color-muted)' };

/**
 * 冒険者ランクと なかまの枠 (D-RANK-001)。つよさ と ギルドの「なかまを さがす」に出す。
 * 枠は 入っている・空き・「ランク N で ひらく」(鍵) の 3 つ。いつも見える目安なので、ひとことの演出に頼らない。
 */
export function AdventurerRankPanel({ rank, members }: { rank: AdventurerProgress; members: number }) {
  const r = adventurerRank(rank);
  return (
    <section aria-label="冒険者ランク" data-adventurer-rank style={{ fontSize: '0.8em', margin: '0 0 0.5em' }}>
      <div><strong>{rankLine(rank)}</strong> <span style={muted}>{r.title}</span></div>
      <div role="list" aria-label="なかまの枠" style={{ display: 'flex', gap: 4, marginTop: 3 }}>
        {partySlots(rank, members).map((s, i) => (
          <span key={i} role="listitem" data-slot={s.kind} aria-label={slotText(s)}
            style={{ flex: '1 1 0', minWidth: 0, whiteSpace: 'nowrap', textAlign: 'center', padding: '2px 0', borderRadius: 3, fontSize: '0.9em', border: `1px ${s.kind === 'empty' ? 'dashed' : 'solid'} rgba(255,255,255,0.5)`, ...(s.kind === 'locked' ? { ...muted, opacity: 0.8 } : {}), ...(s.kind === 'filled' ? { background: 'rgba(126,224,143,0.18)' } : {}) }}>
            {s.kind === 'locked' ? `🔒ランク${s.rank}` : slotText(s)}
          </span>
        ))}
      </div>
      <div style={{ ...muted, fontSize: '0.9em', marginTop: 2 }}>🔒の枠は そのランクで ひらく。ギルドの依頼と 戦いの勝ちが そろって 報告すると ランクが あがるよ。</div>
    </section>
  );
}
