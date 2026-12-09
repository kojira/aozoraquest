import { describe, it, expect } from 'vitest';
import { startBattle, resolveTurn, resolveTurnMulti, mpTraitChanceOf, BATTLE_TUNING, JOB_MP_TRAITS, mpGainsFor, JOBS, type Command } from '../index.js';

/**
 * **パラディンの MP 回復は確率発動** (#564)。回復とくぎ (聖光の癒し) と
 * 確実な MP 回復が噛み合うと資源が尽きず、低 tier を無限に周回できてしまう。
 *
 * `chance` を持たないジョブは**乱数を 1 つも引かない**こと。引くと乱数ストリームが
 * ずれて他ジョブの戦闘結果まで変わる。下の「乱数を引かない」テストがそれを固定する。
 */
describe('MP 特性の確率発動 (#564)', () => {
  it('パラディンだけが chance を持つ (他ジョブは従来どおり毎ターン確実)', () => {
    const withChance = Object.entries(JOB_MP_TRAITS)
      .filter(([, t]) => t?.chance !== undefined)
      .map(([id]) => id);
    expect(withChance).toEqual(['paladin']);
    expect(mpGainsFor('paladin').chance).toBe(0.5);
    expect(mpGainsFor('paladin').attackGain).toBe(1);
    expect(mpGainsFor('paladin').guardGain).toBe(1);
    // 特性を持つ他ジョブは chance なし = 乱数を引かない
    for (const job of JOBS) {
      if (job.id === 'paladin') continue;
      expect(mpGainsFor(job.id).chance, `${job.id}`).toBeUndefined();
    }
  });

  it('ぼうぎょの MP 回復が毎回は起きない (だいたい設定した確率で起きる)', () => {
    let fired = 0;
    const N = 400;
    for (let seed = 0; seed < N; seed++) {
      // MP を減らしてから測る (満タンだと増えたか分からない)
      const s = startBattle('paladin', 10, 1, 'x', 1, seed, 0, { hp: 40, mp: 1 });
      const after = resolveTurn(s, 'guard', seed * 31 + 7);
      if (after.player.mp > s.player.mp) fired++;
    }
    const rate = fired / N;
    // **state が持つ実効確率と突き合わせる。** 固定値と比べると、うんの係数を変えたときに
    // どちらが正しいのか分からなくなる。0 でも 1 でもないことも同時に見る。
    const expected = startBattle('paladin', 10, 1, 'x', 1, 0, 0).mpTraitChance!;
    expect(expected, '実効確率').toBeGreaterThan(0);
    expect(expected, '実効確率').toBeLessThan(1);
    expect(Math.abs(rate - expected), `発動率 ${rate} / 期待 ${expected}`).toBeLessThan(0.08);
  });

  it('chance の無いジョブは毎ターン必ず回復する (退行検知)', () => {
    // bard の 歌の余韻 は従来どおり確実。ここが確率になったら気づけるようにする。
    for (let seed = 0; seed < 60; seed++) {
      const s = startBattle('bard', 10, 1, 'x', 1, seed, 0, { hp: 40, mp: 1 });
      const after = resolveTurn(s, 'guard', seed * 31 + 7);
      expect(after.player.mp, `bard seed=${seed}`).toBeGreaterThan(s.player.mp);
    }
  });

  it('確率判定で乱数を余計に引いていない (他ジョブの戦闘結果が 1 ビットも変わらない)', () => {
    // **これが崩れると全職の戦闘結果が変わる。** `mpTraitFires` が chance 無しでも
    // rng() を引く実装に変わると、乱数ストリームが 1 つずれて以降の命中・会心・行動順が
    // 全部変わる。既存のテストはこれを検出できない (world-data は地形生成なので
    // 戦闘 rng を通らず、全職の通しテストも存在しない) ので、ここで固定する。
    //
    // 期待値は「chance を持つ paladin 以外は、この PR の前後で完全一致」。
    // ハッシュではなく**具体的な系列**を固定して、落ちたときに何が変わったか読めるようにする。
    const trace = (job: Parameters<typeof startBattle>[0]) => {
      let s = startBattle(job, 10, 1, 'x', 2, 4242, 2);
      const out: string[] = [];
      const cmds: Command[] = ['attack', 'guard', 'skill', 'attack'];
      for (let i = 0; i < 12 && s.outcome === 'ongoing'; i++) {
        // とくぎは [1] = 最初のキット技 ([0] は署名スキル)。系列を採った当時の [0] と同じ技。
        s = resolveTurn(s, cmds[i % cmds.length]!, i * 97 + 3, 1);
        out.push(`${s.player.hp}/${s.player.mp}/${s.monster.hp}`);
      }
      return out.join(' ');
    };
    // chance を持たない代表 4 職 (特性あり 2 + 特性なし 2)。値はこの変更を入れる**前**の
    // 実装から採ったもので、入れた後と一致することを確認済み。
    // bard の [1] は プレリュード (素早さ↑)。素早さの状態が行動順にも効くようになった (D-SUPPORT-001) ので、3 ターンめのあとから系列を採り直した。
    // D-SUPPORT-002 で tier2 の道の敵の倍率 (HP 3.5 倍・強さ 0.9 倍) を変えたので、4 職とも系列を採り直した (乱数を引く数は変えていない)。
    // D-EARLY-004 で敵が会心を出さなくなった (乱数を引く数は同じ)。4 職とも 6 手めは敵の会心だったので、そこから先の HP を採り直した。
    expect(trace('bard'), 'bard').toBe('30/22/75 22/22/75 17/18/75 13/21/65 8/22/55 5/22/55 0/18/55');
    // miko は回復のとくぎを使うので、回復の幅 (D-HEAL-RANGE-001) の乱数を 1 つ引く。その分だけ系列を採り直した。
    expect(trace('miko'), 'miko').toBe('40/16/76 32/16/76 33/12/76 29/14/70 25/16/63 23/16/63 32/12/63 28/14/56 24/16/42 22/16/42 26/12/42 23/14/35');
    expect(trace('warrior'), 'warrior').toBe('57/16/67 49/16/67 41/12/47 38/12/32 35/12/15 34/12/15 34/8/3 34/8/0');
    expect(trace('ninja'), 'ninja').toBe('41/24/69 33/24/69 29/20/53 24/22/38 19/24/23 16/24/21 16/20/13 16/22/0');
  });

  it('4 つの付与箇所すべてで確率が効く (ソロ/マルチ × たたかう/ぼうぎょ)', () => {
    // ゲートは battle.ts に 4 箇所ある。1 箇所でも外れると、そこだけ確実回復に戻り、
    // #564 の「たたかう を選び続けて MP が尽きない」ループが復活する。
    //
    // **マルチは resolveTurnMulti を直接呼ぶこと。** startBattle に extraEnemies を渡しても
    // resolveTurn はソロ経路を通るので、マルチ側のゲートを外した変異を検出できない (実測)。
    const rate = (cmd: 'attack' | 'guard', multi: boolean) => {
      let fired = 0;
      const N = 300;
      for (let seed = 0; seed < N; seed++) {
        const s = startBattle('paladin', 10, 1, 'x', 1, seed, 0, { hp: 40, mp: 1 },
          multi ? { extraEnemies: 2 } : undefined);
        const after = multi
          ? resolveTurnMulti(s, cmd, seed * 31 + 7)
          : resolveTurn(s, cmd, seed * 31 + 7);
        const before = multi ? (s.allies?.[0] ?? s.player) : s.player;
        const now = multi ? (after.allies?.[0] ?? after.player) : after.player;
        if (now.mp > before.mp) fired++;
      }
      return fired / N;
    };
    const expected = startBattle('paladin', 10, 1, 'x', 1, 0, 0).mpTraitChance!;
    for (const [label, r] of [
      ['ソロ ぼうぎょ', rate('guard', false)],
      ['ソロ たたかう', rate('attack', false)],
      ['マルチ ぼうぎょ', rate('guard', true)],
      ['マルチ たたかう', rate('attack', true)],
    ] as Array<[string, number]>) {
      expect(Math.abs(r - expected), `${label} の発動率 ${r} (期待 ${expected}) — 1.0 ならゲートが外れている`)
        .toBeLessThan(0.09);
    }
  });

  it('うん が高いほど出やすく、上限で頭打ちになる', () => {
    const t = BATTLE_TUNING;
    // 基準値 + うん × 係数。うん 0 なら基準値そのもの。
    expect(mpTraitChanceOf(0.5, 0)).toBe(0.5);
    expect(mpTraitChanceOf(0.5, 50)).toBeCloseTo(0.5 + 50 * t.mpTraitLukScale, 10);
    // 上限を超えない (Lv50 のパラディンは装備込みで うん 112 まで伸びる)
    expect(mpTraitChanceOf(0.5, 1000)).toBe(t.mpTraitChanceMax);
    // 特性なし (chance 未指定) は undefined のまま = 毎ターン確実
    expect(mpTraitChanceOf(undefined, 50)).toBeUndefined();

    // 実戦の state にも効いている: レベルが上がる = うんが上がる = 確率が上がる
    const at = (lv: number) => startBattle('paladin', lv, 1, 'x', 1, 1).mpTraitChance!;
    expect(at(1)).toBeLessThan(at(20));
    expect(at(20)).toBeLessThan(at(30));
    // **上限に早く届かせない**: 裸の最高レベルでもまだ頭打ちになっていないこと
    // (届いてしまうとそこから先は うん を盛っても確率が動かず、装備を選ぶ動機が消える)
    expect(at(50), '裸 Lv50 で頭打ちになっている').toBeLessThan(t.mpTraitChanceMax);

    // **装備のうんも乗る** (パラディンの専用武器は luk 型なので、盛ると祈りが通りやすくなる)
    const bare = startBattle('paladin', 20, 1, 'x', 1, 1).mpTraitChance!;
    const geared = startBattle('paladin', 20, 1, 'x', 1, 1, 0, undefined,
      { gear: { weapon: { id: 'wp-paladin-high', level: 3 } } }).mpTraitChance!;
    expect(geared).toBeGreaterThan(bare);

    // 到達しうる最大 (Lv50 × 最良装備 +10) でちょうど上限に触れる = 全域で うん が効く
    const maxed = startBattle('paladin', 50, 1, 'x', 1, 1, 0, undefined, {
      gear: { weapon: { id: 'wp-paladin-high', level: 10 }, armor: { id: 'ar-cloth', level: 10 }, charm: { id: 'ch-life', level: 10 } },
    }).mpTraitChance!;
    expect(maxed).toBe(t.mpTraitChanceMax);
  });
});
