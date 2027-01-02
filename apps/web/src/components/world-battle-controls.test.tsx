// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { activeEquipment, activeItems, setItemOverrides, type BattleState } from '@aozoraquest/core';
import { WorldBattleControls, type BattlePhase } from './world-battle-controls';

const fighter = (name: string, hp: number) => ({ name, hp, maxHp: 30, mp: 5, maxMp: 5, atk: 1, def: 1, agi: 1, int: 1, luk: 1, vit: 0, guarding: false, parrying: false, charging: false, focus: 0, statuses: [], passives: [] });
const state = (turn = 1): BattleState => ({
  seed: 1, turn, player: fighter('ゆうしゃ', 20), monster: fighter('スライム', 10), monsterId: 'none',
  playerSkill: { name: 'わざ', kind: 'smash' }, playerSkills: [{ name: 'わざ', kind: 'smash' }], outcome: 'ongoing',
  herbs: 0, herbsUsed: 0, tonics: 0, tonicsUsed: 0, mpAttackGain: 0, mpGuardGain: 0,
  lastEvents: [{ actor: 'player', text: 'ゆうしゃのこうげき! スライムに 5 のダメージ' }, { actor: 'monster', text: 'スライムは ねむっている…' }],
}) as unknown as BattleState;

function setup(phase: BattlePhase = 'message', busy = false) {
  const onAdvance = vi.fn();
  const view = render(<WorldBattleControls state={state()} phase={phase} busy={busy} showEnemyVitals={false} resultLines={['けいけんち 3']} onCommand={vi.fn()} onAdvance={onAdvance} />);
  return { onAdvance, view };
}
const shown = () => [...document.querySelectorAll('.dq-message [aria-hidden]')].map((e) => e.textContent).filter((t) => t && t !== '\u00a0');
const layer = () => document.querySelector<HTMLElement>('[data-battle-advance]');
const finishTyping = () => act(() => { vi.advanceTimersByTime(5_000); });

const openSkills = () => fireEvent.click(screen.getByRole('button', { name: 'とくぎ' }));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('WorldBattleControls message 送り', () => {
  it('1 タップで 1 行ずつ増え、最後の行の あとで はじめて onAdvance', () => {
    const { onAdvance } = setup();
    finishTyping();
    expect(shown()).toEqual(['ゆうしゃのこうげき!']);
    fireEvent.click(layer()!);
    finishTyping();
    expect(shown()).toEqual(['ゆうしゃのこうげき!', 'スライムに 5 のダメージ']);
    fireEvent.click(document.querySelector('.dq-message')!);
    finishTyping();
    expect(shown()).toHaveLength(3);
    expect(onAdvance).not.toHaveBeenCalled();
    fireEvent.click(layer()!);
    expect(onAdvance).toHaveBeenCalledOnce();
  });
  it('タイプ中の タップは 全文に するだけ', () => {
    const { onAdvance } = setup();
    act(() => { vi.advanceTimersByTime(11); });
    fireEvent.click(layer()!);
    expect(shown()).toEqual(['ゆうしゃのこうげき!']);
    fireEvent.click(layer()!);
    act(() => { vi.advanceTimersByTime(11); });
    expect(shown()).toEqual(['ゆうしゃのこうげき!', 'ス']);
    expect(onAdvance).not.toHaveBeenCalled();
  });
  // オーナー「戦闘の攻撃がめっちょおそい」(D-TURN-PERF-001)。1 文字 11ms: 「ゆうしゃのこうげき!」(10 字) は 110ms で打ち終わる。
  it('1 文字 11ms で打つ (10 字の行は 110ms で全文)', () => {
    setup();
    act(() => { vi.advanceTimersByTime(55); });
    expect(shown()[0]!.length).toBe(5);
    act(() => { vi.advanceTimersByTime(55); });
    expect(shown()).toEqual(['ゆうしゃのこうげき!']);
  });
  it('busy の間は 進まない', () => {
    const { onAdvance } = setup('message', true);
    finishTyping();
    for (let i = 0; i < 4; i++) fireEvent.click(layer()!);
    expect(shown()).toEqual(['ゆうしゃのこうげき!']);
    expect(onAdvance).not.toHaveBeenCalled();
  });
  it('input では 全画面の 送り面を 出さない (コマンドは そのまま押せる)', () => {
    setup('input');
    expect(layer()).toBeNull();
    expect(screen.getByRole('button', { name: 'たたかう' })).toBeTruthy();
  });
  it('result の 報酬行は まとめて 出し、送り面の タップで onAdvance', () => {
    const { onAdvance } = setup('result');
    finishTyping();
    expect(shown()).toEqual(['けいけんち 3']);
    fireEvent.click(layer()!);
    expect(onAdvance).toHaveBeenCalledOnce();
  });
});

describe('WorldBattleControls 行ごとの HP (#764)', () => {
  const hpState = (): BattleState => ({
    ...state(),
    player: fighter('ゆうしゃ', 12), monster: fighter('スライム', 25),
    lastEvents: [
      { actor: 'player', text: 'ゆうしゃのこうげき! スライムに 5 のダメージ', damage: 5, hp: { player: 20, monsters: [25] } },
      { actor: 'monster', text: 'スライムのこうげき! ゆうしゃに 8 のダメージ', damage: 8, hp: { player: 12, monsters: [25] } },
      { actor: 'monster', text: 'スライムは ねむっている…', hp: { player: 12, monsters: [25] } },
    ],
  }) as unknown as BattleState;
  const prev = (): BattleState => ({ ...state(0), player: fighter('ゆうしゃ', 20), monster: fighter('スライム', 30) }) as unknown as BattleState;
  const enemyHp = () => screen.getByText(/\/ 30$/).textContent;

  // 主人公の HP は 味方の段の 1 行目 (1 人戦でも。上枠 HUD は 戦闘中 出さない。D-BATTLE-HUD-001)。
  const hero = () => document.querySelector<HTMLElement>('[data-ally]')!;
  const heroSays = (hp: number, hit: boolean) => {
    expect(hero().textContent).toContain(`HP ${hp}/30`);
    expect(hero().className).toBe(hit ? 'trial-hit' : '');
  };
  it('ダメージの 行で 自分の HP と 敵の HP が その時点の 値に なり、そこで 揺れる', () => {
    render(<WorldBattleControls state={hpState()} prevState={prev()} phase="message" busy={false} showEnemyVitals resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    const step = () => { finishTyping(); fireEvent.click(layer()!); finishTyping(); };
    const sprite = () => document.querySelector('[data-foe-art]')!;
    finishTyping();
    // 1 行目「ゆうしゃのこうげき!」: まだ 前の HP
    expect(enemyHp()).toBe('30 / 30');
    heroSays(20, false);
    expect(sprite().className).toBe('');
    step(); // 2 行目「スライムに 5 のダメージ」: 敵だけ 減って 揺れる
    expect(enemyHp()).toBe('25 / 30');
    expect(sprite().className).toBe('trial-hit');
    heroSays(20, false);
    step(); // 3 行目「スライムのこうげき!」: まだ 自分は 減らない
    heroSays(20, false);
    expect(sprite().className).toBe('');
    step(); // 4 行目「ゆうしゃに 8 のダメージ」: 自分が 減って 揺れる
    heroSays(12, true);
    step(); // 最後の 行: 最終 state
    heroSays(12, false);
    expect(enemyHp()).toBe('25 / 30');
  });
  it('hp の 無い 旧応答は 最後の 行で はじめて 最終値 (#757 の 挙動)', () => {
    const old = { ...hpState(), lastEvents: hpState().lastEvents.map(({ hp: _hp, ...e }) => e) } as BattleState;
    render(<WorldBattleControls state={old} prevState={prev()} phase="message" busy={false} showEnemyVitals resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    finishTyping();
    for (let i = 0; i < 3; i++) { fireEvent.click(layer()!); finishTyping(); }
    expect(enemyHp()).toBe('30 / 30');
    heroSays(20, false);
    fireEvent.click(layer()!); finishTyping();
    expect(enemyHp()).toBe('25 / 30');
    heroSays(12, true);
  });
  it('敵が次の姿になるターンは、その行が出るまで前の姿を見せる (D-FINALE-LENGTH-001)', () => {
    const s = { ...hpState(), monster: { ...fighter('つぎのすがた', 90), maxHp: 90 }, monsterId: 'next-form', lastEvents: [
      { actor: 'player', text: 'ゆうしゃのこうげき! スライムに 30 のダメージ。スライムをたおした!', damage: 30, fatal: true, hp: { player: 12, monsters: [0] } },
      { actor: 'monster', text: 'ひびがはしった。', nextPhase: true, hp: { player: 12, monsters: [90] } },
    ] } as unknown as BattleState;
    render(<WorldBattleControls state={s} prevState={prev()} phase="message" busy={false} showEnemyVitals resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    const next = () => { finishTyping(); fireEvent.click(layer()!); finishTyping(); };
    finishTyping();
    expect(enemyHp()).toBe('30 / 30');
    next();
    expect(enemyHp()).toBe('0 / 30');
    expect(screen.queryByText('つぎのすがた')).toBeNull();
    expect(document.querySelector('[data-foe-transform]')).toBeNull();
    next();
    expect(document.querySelector('[data-foe-transform]')).toBeTruthy();
    expect(screen.getByText('90 / 90')).toBeTruthy();
    expect(screen.getByText('つぎのすがた')).toBeTruthy();
  });
  it('主人公の MP も 最後の 行までは 前ターンの 値 (#757)', () => {
    const s = { ...hpState(), player: { ...fighter('ゆうしゃ', 12), mp: 1 } } as BattleState;
    render(<WorldBattleControls state={s} prevState={prev()} phase="message" busy={false} showEnemyVitals resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    finishTyping();
    expect(hero().textContent).toContain('MP 5/5');
    for (let i = 0; i < 4; i++) { fireEvent.click(layer()!); finishTyping(); }
    expect(hero().textContent).toContain('MP 1/5');
  });
  it('決着の 画面でだけ パワーの 残りを 出す (D-BATTLE-HUD-001)', () => {
    const { rerender } = render(<WorldBattleControls state={hpState()} phase="input" busy={false} showEnemyVitals resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} power={4} />);
    expect(document.querySelector('[data-hud-power]')).toBeNull();
    rerender(<WorldBattleControls state={hpState()} phase="result" busy={false} showEnemyVitals resultLines={['けいけんち 3']} onCommand={vi.fn()} onAdvance={vi.fn()} power={4} />);
    expect(document.querySelector('[data-hud-power]')!.textContent).toBe('P 4');
  });
});

describe('WorldBattleControls 戦闘のどうぐ (D-ITEM-001)', () => {
  const NEMURI = { id: 'nemuri-kona', name: 'ねむりごな', battle: { effects: [{ kind: 'status' as const, status: 'sleep' as const, target: 'enemy' as const, chance: 0.7, turns: 3 }] } };
  const KEMURI = { id: 'kemuri-dama', name: 'けむりだま', battle: { effects: [{ kind: 'status' as const, status: 'accDown' as const, target: 'allEnemies' as const, chance: 1, turns: 3 }] } };
  beforeEach(() => setItemOverrides({ items: [...activeItems(), NEMURI, KEMURI], equipment: [...activeEquipment()] }));
  afterEach(() => setItemOverrides(null));
  const withItems = (battleItems: Record<string, number>, enemies = 1): BattleState => {
    const s = state();
    const extra = enemies > 1 ? { allies: [s.player], enemies: [s.monster, fighter('スライムB', 10)] } : {};
    return { ...s, battleItems, ...extra } as BattleState;
  };
  const openItems = (s: BattleState, onCommand = vi.fn()) => {
    render(<WorldBattleControls state={s} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={onCommand} onAdvance={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'どうぐ' }));
    return onCommand;
  };

  it('どうぐの行が「名前 ×N」で並び、押すと item と itemId を送る', () => {
    const onCommand = openItems(withItems({ 'nemuri-kona': 2 }));
    fireEvent.click(screen.getByRole('button', { name: 'ねむりごな ×2' }));
    expect(onCommand).toHaveBeenCalledWith('item', undefined, 'nemuri-kona');
  });
  it('やくそう・しずくが 0 でも、戦闘用のどうぐがあれば「どうぐ」を押せる', () => {
    render(<WorldBattleControls state={withItems({ 'nemuri-kona': 1 })} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'どうぐ' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('0 個のどうぐは出さない (何もなければ「どうぐ」は押せない)', () => {
    render(<WorldBattleControls state={withItems({ 'nemuri-kona': 0 })} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'どうぐ' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /ねむりごな/ })).toBeNull();
  });
  it('敵が 2 体で単体ねらいのどうぐなら、ねらう相手を選んで生きている敵の中の番号を送る (#847)', () => {
    const onCommand = openItems(withItems({ 'nemuri-kona': 1 }, 2));
    fireEvent.click(screen.getByRole('button', { name: 'ねむりごな ×1' }));
    expect(onCommand).not.toHaveBeenCalled();
    expect(screen.queryByText('だれを ねらう？')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'スライムB' }));
    expect(onCommand).toHaveBeenCalledWith('item', undefined, 'nemuri-kona', 1);
  });
  it('敵全体をねらうどうぐは、敵が 2 体でも選ばずに送る (#847)', () => {
    const onCommand = openItems(withItems({ 'kemuri-dama': 1 }, 2));
    fireEvent.click(screen.getByRole('button', { name: 'けむりだま ×1' }));
    expect(onCommand).toHaveBeenCalledWith('item', undefined, 'kemuri-dama');
    expect(screen.queryByRole('button', { name: 'スライムB' })).toBeNull();
  });
});

describe('WorldBattleControls パーティと群れ (D-PARTY-001)', () => {
  const group = (enemyHps: number[], allyHps: number[] = [20]): BattleState => {
    const s = state();
    const enemies = enemyHps.map((hp, i) => fighter(['スライムA', 'スライムB', 'スライムC'][i]!, hp));
    const allies = allyHps.map((hp, i) => fighter(['ゆうしゃ', 'カイト', 'ミオ'][i]!, hp));
    return { ...s, player: allies[0]!, monster: enemies[0]!, allies, enemies, playerSkills: [{ name: 'わざ', kind: 'smash' }, { name: 'かまえ', kind: 'warrior-charge' }] } as unknown as BattleState;
  };
  const input = (s: BattleState, onCommand = vi.fn()) => {
    render(<WorldBattleControls state={s} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={onCommand} onAdvance={vi.fn()} />);
    return onCommand;
  };

  it('敵 3 体を名前つきで並べ、倒れた敵は薄くする', () => {
    input(group([10, 0, 7]));
    for (const n of ['スライムA', 'スライムB', 'スライムC']) expect(screen.getByText(n)).toBeTruthy();
    expect(screen.getByText('スライムB').closest<HTMLElement>('[data-enemy]')!.style.opacity).toBe('0.35');
    expect(screen.getByText('スライムA').closest<HTMLElement>('[data-enemy]')!.style.opacity).toBe('1');
  });

  it('生きている敵が 2 体以上なら「たたかう」でねらう相手を選び、生きている敵の中の番号を送る', () => {
    const onCommand = input(group([10, 0, 7]));
    fireEvent.click(screen.getByRole('button', { name: 'たたかう' }));
    expect(onCommand).not.toHaveBeenCalled();
    expect(screen.queryByText('だれを ねらう？')).toBeNull();
    expect(screen.getByRole('button', { name: 'スライムA' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'スライムB' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'スライムC' }));
    expect(onCommand).toHaveBeenCalledWith('attack', undefined, undefined, 1);
  });

  it('単体ねらいのとくぎだけ選ぶ。自分にかけるとくぎはそのまま送る', () => {
    const onCommand = input(group([10, 7]));
    openSkills();
    fireEvent.click(screen.getByRole('button', { name: 'かまえ' }));
    expect(onCommand).toHaveBeenCalledWith('skill', 1);
    openSkills();
    fireEvent.click(screen.getByRole('button', { name: 'わざ' }));
    fireEvent.click(screen.getByRole('button', { name: 'スライムA' }));
    expect(onCommand).toHaveBeenLastCalledWith('skill', 0, undefined, 0);
  });

  it('生きている敵が 1 体なら選ばずに送る', () => {
    const onCommand = input(group([0, 7]));
    fireEvent.click(screen.getByRole('button', { name: 'たたかう' }));
    expect(onCommand).toHaveBeenCalledWith('attack');
  });

  it('仲間がいれば味方の段に 1 人 1 行で HP/MP を出し、倒れた仲間は薄くする', () => {
    input(group([10], [20, 13, 0]));
    const row = (n: string) => screen.getAllByText(n).map((e) => e.closest<HTMLElement>('[data-ally]')).find(Boolean)!;
    expect(row('カイト').textContent).toContain('HP 13/30');
    expect(row('カイト').textContent).toContain('MP 5/5');
    expect(row('ミオ').style.opacity).toBe('0.4');
    expect(row('ゆうしゃ').style.opacity).toBe('1');
  });

  it('味方の段は 数字に加えて HP/MP のバーを出す (HP バーは 残りで色が変わる)', () => {
    input(group([10], [20, 13, 0]));
    const bar = (n: string, kind: 'hp' | 'mp') => screen.getAllByText(n).map((e) => e.closest<HTMLElement>('[data-ally]')).find(Boolean)!.querySelector<HTMLElement>(`[data-bar="${kind}"]`)!;
    expect(bar('カイト', 'hp').style.width).toBe(`${(13 / 30) * 100}%`);
    expect(bar('カイト', 'hp').style.background).toBe('rgb(245, 197, 66)');
    expect(bar('カイト', 'mp').style.width).toBe('100%');
    expect(bar('ゆうしゃ', 'hp').style.background).toBe('rgb(95, 195, 126)');
    expect(bar('ミオ', 'hp').style.width).toBe('0%');
  });

  it('仲間がいれば 聖光の癒し は見出しなしで生きている味方 (主人公を含む) から選び、その番号を送る (D-PARTY-003)', () => {
    const s = { ...group([10], [20, 13, 0, 25].slice(0, 3)), playerSkills: [{ name: 'わざ', kind: 'smash' }, { name: '聖光の癒し', kind: 'paladin-heal' }] } as BattleState;
    const onCommand = input(s);
    openSkills();
    fireEvent.click(screen.getByRole('button', { name: '聖光の癒し' }));
    expect(onCommand).not.toHaveBeenCalled();
    expect(screen.queryByText('だれを かいふくする？')).toBeNull();
    const picker = document.querySelector('[data-picker-back]')!.parentElement!;
    const names = [...picker.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toEqual(['ゆうしゃ', 'カイト', 'もどる']); // 倒れたミオは出ない
    fireEvent.click([...picker.querySelectorAll('button')].find((b) => b.textContent === 'カイト')!);
    expect(onCommand).toHaveBeenCalledWith('skill', 1, undefined, 1);
  });

  it('仲間がいれば やくそうも相手を選ぶ。満タンの人は押せない (D-PARTY-003)', () => {
    const s = { ...group([10], [30, 13]), herbs: 2 } as BattleState;
    const onCommand = input(s);
    fireEvent.click(screen.getByRole('button', { name: 'どうぐ' }));
    fireEvent.click(screen.getByRole('button', { name: 'やくそう ×2' }));
    const picker = document.querySelector('[data-picker-back]')!.parentElement!;
    const btn = (n: string) => [...picker.querySelectorAll('button')].find((b) => b.textContent === n)!;
    expect(btn('ゆうしゃ').disabled).toBe(true);
    fireEvent.click(btn('カイト'));
    expect(onCommand).toHaveBeenCalledWith('herb', undefined, undefined, 1);
  });

  it('1 人戦の 聖光の癒し は選ばずに送る', () => {
    const s = { ...state(), playerSkills: [{ name: 'わざ', kind: 'smash' }, { name: '聖光の癒し', kind: 'paladin-heal' }] } as BattleState;
    const onCommand = input(s);
    openSkills();
    fireEvent.click(screen.getByRole('button', { name: '聖光の癒し' }));
    expect(onCommand).toHaveBeenCalledWith('skill', 1);
  });

  it('1 人でも味方の段に主人公の HP/MP を出す (D-BATTLE-HUD-001)', () => {
    input(group([10, 7]));
    const rows = document.querySelectorAll('[data-ally]');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toMatch(/ゆうしゃ\s*HP 20\/30\s*MP 5\/5/);
  });
});

describe('WorldBattleControls とくぎの一覧は押したときだけ (D-SKILLMENU-001)', () => {
  const list = () => document.querySelector('[data-battle-window]');
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const show = (s: BattleState, onCommand = vi.fn()) => {
    render(<WorldBattleControls state={s} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={onCommand} onAdvance={vi.fn()} />);
    return onCommand;
  };
  const two = () => ({ ...state(), herbs: 1, enemies: [fighter('スライムA', 10), fighter('スライムB', 10)] }) as unknown as BattleState;

  it('最初は右の窓が無い。「とくぎ」で開き、もう一度で閉じる', () => {
    show(state());
    expect(list()).toBeNull();
    press('とくぎ');
    expect(list()!.textContent).toBe('わざ');
    press('とくぎ');
    expect(list()).toBeNull();
  });
  it('とくぎ と どうぐ は閉じずに入れ替わる', () => {
    show(two());
    press('とくぎ');
    press('どうぐ');
    expect(screen.queryByRole('button', { name: 'わざ' })).toBeNull();
    press('とくぎ');
    expect(screen.getByRole('button', { name: 'わざ' })).toBeTruthy();
  });
  it('相手を選ぶ窓の「もどる」はとくぎの一覧へ、たたかう からなら何も開いていない所へ戻る', () => {
    show(two());
    press('とくぎ'); press('わざ'); press('もどる');
    expect(list()!.textContent).toBe('わざ');
    press('たたかう'); press('もどる');
    expect(list()).toBeNull();
  });
  it('相手を選んでいる途中で「とくぎ」は一覧へ戻り、「どうぐ」は切りかわる', () => {
    show(two());
    press('とくぎ'); press('わざ'); press('とくぎ');
    expect(list()!.textContent).toBe('わざ');
    press('わざ'); press('どうぐ');
    expect(screen.queryByRole('button', { name: 'スライムB' })).toBeNull();
    expect(list()!.textContent).toContain('やくそう');
  });
  it('「にげる」は一覧を閉じているときだけ出る', () => {
    show(state());
    expect(screen.getByRole('button', { name: 'にげる' })).toBeTruthy();
    press('とくぎ');
    expect(screen.queryByRole('button', { name: 'にげる' })).toBeNull();
  });
  it('1 手を決めたら閉じる', () => {
    const onCommand = show(state());
    press('とくぎ'); press('わざ');
    expect(onCommand).toHaveBeenCalledWith('skill', 0);
    expect(list()).toBeNull();
  });
  it('とくぎを持たない人には「とくぎ」を出さない', () => {
    show({ ...state(), playerSkills: [] } as unknown as BattleState);
    expect(screen.queryByRole('button', { name: 'とくぎ' })).toBeNull();
  });
});
