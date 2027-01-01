import { useCallback, useEffect, useState } from 'react';
import { jobDisplayName, npcTown, npcTownTier, overLevelPower, partyCapacity, partyDefsOf, recruitById, tierRecommendLabel, townRecommendLabel, type AdventurerProgress, type NpcDef, type PartyAlly, type RecruitCandidate } from '@aozoraquest/core';
import { ModalShell } from './world-item-modals';
import { PartyMemberList, starText, type PartyLoad } from './party-modal';
import type { ServerParty, ServerPartyCandidates } from '@/lib/world-server';
import { PARTY_LINES } from '@/lib/party-lines';
import { AllyNameButton, StatusModal } from './status-modal';
import { JobGuideButton, JobGuideModal } from './job-guide';
import { FaceIcon } from './avatar';
import { AdventurerRankPanel } from './adventurer-rank-panel';
import { partyCountLine } from '@/lib/adventurer-rank-view';

export { PARTY_LINES };

const muted = { color: 'var(--color-muted)' };
const small = { fontSize: '0.8em', padding: '0.3em 0.7em', flexShrink: 0, touchAction: 'manipulation' } as const;
const newRkey = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * ギルドの「なかまを さがす」(D-PARTY-001 / D-PARTY-002)。上に今のパーティ、下にこのギルドに今日来ている冒険者 (edge の候補)。
 * くわえる / はずす / (いっぱいなら) いれかえる を選ぶと、その場でサーバーへ送る (権威は edge)。
 * はずす・いれかえるときは 1 回だけ確かめる (はずした仲間とは もう会えない)。
 * パワーを払って、今日の候補を引き直せる (§10)。パワーが足りなければボタンを押せない。
 * Lv の足りない人は「Lv N から」と「パワー◯で くわえる」(§14)。パワーが足りなければ押せない。払ったら残りのパワーを出しなおす。
 * 上に冒険者ランクと なかまの枠 (ランク N で ひらく) を出す (D-RANK-001)。
 */
export function GuildPartyModal({ guild, jobLevel, load, save, candidates, reroll, onClose }: {
  guild: NpcDef;
  jobLevel: number;
  load: PartyLoad;
  /** 新しい ids を送り、確定したパーティと残りのパワーを返す。payRkey があれば Lv の足りない人のパワーを払う。 */
  save: (ids: string[], payRkey?: string) => Promise<{ party: ServerParty; power: number }>;
  /** 今日の候補を読む。 */
  candidates: () => Promise<ServerPartyCandidates>;
  /** 候補を引き直す (rkey は押すたびに 1 つ)。 */
  reroll: (rkey: string) => Promise<ServerPartyCandidates>;
  onClose: () => void;
}) {
  const [data, setData] = useState<{ party: ServerParty; rank: AdventurerProgress } | null>(null);
  const [offer, setOffer] = useState<ServerPartyCandidates | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [swapIn, setSwapIn] = useState<RecruitCandidate | null>(null);
  /** はずす前の確かめ。ids は確かめたあとに送る ids。 */
  const [parting, setParting] = useState<{ who: PartyAlly; ids: string[]; said: string; pay: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  /** つよさを開いている候補 (入ったときの Lv で見せる)。 */
  const [viewing, setViewing] = useState<RecruitCandidate | null>(null);
  /** ジョブの せつめいを開いている候補 (D-JOB-GUIDE-001。パーティの組み方を選ぶため)。 */
  const [guideOf, setGuideOf] = useState<RecruitCandidate | null>(null);
  const closeView = useCallback(() => setViewing(null), []);
  useEffect(() => {
    let live = true;
    Promise.all([load(), candidates()]).then(([r, c]) => {
      if (!live) return;
      setData(r);
      setOffer(c);
      if (r.party.ids.length === 0) setLine(PARTY_LINES.first);
    }, () => live && setLine('読み込めなかった…もう一度 話しかけてね。'));
    return () => { live = false; };
  }, [load, candidates]);

  const send = async (ids: string[], said: string, pay = false) => {
    if (!data || busy) return;
    setBusy(true);
    setSwapIn(null);
    setParting(null);
    setLine(PARTY_LINES.sending);
    try {
      const { party, power } = await (pay ? save(ids, newRkey()) : save(ids));
      setData({ ...data, party });
      // 入れた人は今日の一覧から消える (edge も同じく met で除く)。
      setOffer((o) => (o ? { ...o, power, candidates: o.candidates.filter((c) => !party.ids.includes(c.id)) } : o));
      setLine(said);
    } catch (e) {
      setLine(e instanceof Error && e.message ? e.message : '通信に失敗した…');
      // 日付をまたいだなど、候補が変わっていたら読みなおす。
      candidates().then(setOffer, () => {});
    } finally {
      setBusy(false);
    }
  };
  const doReroll = async () => {
    if (busy) return;
    setBusy(true);
    setSwapIn(null);
    try {
      setOffer(await reroll(newRkey()));
      setLine(PARTY_LINES.rerolled);
    } catch (e) {
      setLine(e instanceof Error && e.message ? e.message : '通信に失敗した…');
    } finally {
      setBusy(false);
    }
  };
  // 今のデータに無い id (admin で消した冒険者) は数えず、送らない (edge も同じく落とす)。
  const members = data ? partyDefsOf(data.party, recruitById, jobLevel) : [];
  const ids = members.map((m) => m.id);
  const cap = data ? partyCapacity(data.rank) - 1 : 0;
  const offered = (offer?.candidates ?? []).filter((c) => !ids.includes(c.id));
  const canReroll = !!offer && offer.power >= offer.rerollPower;
  // おすすめは同じ街の なんでも屋 の見出しと同じ (店が売る段から。D-DEVPLAY-BUGS-001)。
  const guildTown = npcTown(guild);
  const add = (c: RecruitCandidate) => {
    if (ids.length >= cap) { setSwapIn(c); setLine(PARTY_LINES.full); return; }
    // はじめての なかま のときだけ、きずな の しくみを 1 回 話す (D-DEVPLAY-BUGS-002 L-03)。
    const said = ids.length === 0 ? `${PARTY_LINES.joined(c.name)}　${PARTY_LINES.bondHint}` : PARTY_LINES.joined(c.name);
    void send([...ids, c.id], said, overLevelPower(c.minLevel, jobLevel) > 0);
  };

  return (
    <ModalShell title="なかまを さがす" onClose={onClose}>
      <div style={{ overflowY: 'auto', minHeight: 0 }}>
        {!data && !line && <p aria-live="polite" style={{ fontSize: '0.85em', margin: '0 0 0.5em', ...muted }}>読み込み中…</p>}
        {line && <p aria-live="polite" style={{ fontSize: '0.85em', margin: '0 0 0.5em' }}>{line}</p>}
        {parting && (
          <div role="alertdialog" aria-label="はずす確認" style={{ border: '1px solid rgba(255,255,255,0.55)', borderRadius: 4, padding: '0.4em 0.5em', margin: '0 0 0.5em' }}>
            <p style={{ fontSize: '0.85em', margin: '0 0 0.4em' }}>{PARTY_LINES.partConfirm(parting.who.name)}</p>
            <div style={{ display: 'flex', gap: '0.5em' }}>
              <button type="button" disabled={busy} style={small} onClick={() => void send(parting.ids, parting.said, parting.pay)}>はずす</button>
              <button type="button" style={small} onClick={() => setParting(null)}>やめる</button>
            </div>
          </div>
        )}
        {data && offer && (
          <>
            <AdventurerRankPanel rank={data.rank} members={ids.length} />
            <section aria-label="いまの パーティ" style={{ marginBottom: '0.6em' }}>
              <div style={{ fontSize: '0.72em', ...muted, margin: '0 0 2px' }}>{partyCountLine(data.rank, ids.length)}</div>
              <PartyMemberList party={data.party} jobLevel={jobLevel} right={(r) => swapIn
                ? <button type="button" disabled={busy || !!parting} style={small} onClick={() => setParting({ who: r, ids: ids.map((id) => (id === r.id ? swapIn.id : id)), said: PARTY_LINES.joined(swapIn.name), pay: overLevelPower(swapIn.minLevel, jobLevel) > 0 })}>{r.name}と いれかえる</button>
                : <button type="button" disabled={busy || !!parting} style={small} onClick={() => setParting({ who: r, ids: ids.filter((id) => id !== r.id), said: PARTY_LINES.left(r.name), pay: false })}>{r.name}を はずす</button>} />
              {swapIn && <button type="button" style={small} onClick={() => { setSwapIn(null); setLine(null); }}>やめる</button>}
            </section>
            <section aria-label={PARTY_LINES.heading}>
              <div style={{ fontSize: '0.8em', margin: '0 0 2px' }}>{PARTY_LINES.heading}</div>
              <div style={{ fontSize: '0.72em', ...muted, margin: '0 0 4px' }}>{PARTY_LINES.onceOnly}</div>
              <div data-testid="tier-recommend" style={{ fontSize: '0.72em', ...muted, margin: '0 0 4px' }}>{guildTown ? townRecommendLabel(guildTown) : tierRecommendLabel(npcTownTier(guild))}</div>
              {offered.length === 0 ? <p style={{ fontSize: '0.85em', margin: '0.2em 0' }}>{PARTY_LINES.goneToday}</p> : offered.map((c) => {
                const price = overLevelPower(c.minLevel, jobLevel);
                const locked = price > 0;
                return (
                  <div key={c.id} data-candidate style={{ display: 'flex', alignItems: 'center', gap: '0.5em', padding: '0.35em 0.4em', margin: '0 0 4px', fontSize: '0.85em' }}>
                    <FaceIcon name={c.name} archetype={c.archetype} size={28} />
                    <span style={{ flex: '1 1 auto', minWidth: 0 }}>
                      <AllyNameButton name={c.name} onOpen={() => setViewing(c)} /> <span style={muted}>{jobDisplayName(c.archetype)} Lv{c.level}</span> <JobGuideButton label="？" name={c.name} onOpen={() => setGuideOf(c)} /> <span aria-label={`★${c.star}`} style={{ color: '#f5c542' }}>{starText(c.star)}</span>
                      {locked && <span style={muted}>（Lv {c.minLevel} から）</span>}
                      <span style={{ display: 'block', fontSize: '0.9em' }}>「{c.line}」</span>
                    </span>
                    <button type="button" aria-label={locked ? `${c.name}を ${PARTY_LINES.payJoin(price)}` : undefined} disabled={busy || !!swapIn || !!parting || price > offer.power} style={small} onClick={() => add(c)}>{locked ? PARTY_LINES.payJoin(price) : `${c.name}を くわえる`}</button>
                  </div>
                );
              })}
              <button type="button" disabled={busy || !canReroll} style={{ ...small, marginTop: '0.3em' }} onClick={() => void doReroll()}>{PARTY_LINES.reroll(offer.rerollPower)}</button>
              <span style={{ fontSize: '0.72em', ...muted, marginLeft: '0.5em' }}>パワー {offer.power}</span>
            </section>
          </>
        )}
      </div>
      {viewing && <StatusModal allies={[viewing]} over onClose={closeView} />}
      {guideOf && <JobGuideModal id={guideOf.archetype} onClose={() => setGuideOf(null)} />}
    </ModalShell>
  );
}
