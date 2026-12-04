/** 休んだ party (宿屋・街・そらのはね。D-HUD-PARTY-001): edge の restedParty と同じく、生きている仲間は全快・倒れた仲間はそのまま。 */
import { describe, expect, it } from 'vitest';
import { restedParty } from './use-field-heal';

describe('restedParty', () => {
  it('生きている仲間の hp/mp を消し (全快)、倒れた仲間 (HP 0) だけ残す', () => {
    expect(restedParty({ ids: ['a', 'b'], hp: { a: 3, b: 0 }, mp: { a: 1 }, names: { a: 'ナツメ' } }))
      .toEqual({ ids: ['a', 'b'], hp: { b: 0 }, names: { a: 'ナツメ' } });
  });
  it('みんな元気なら hp も mp も持たない', () => {
    expect(restedParty({ ids: ['a'], hp: { a: 3 }, mp: { a: 1 } })).toEqual({ ids: ['a'] });
  });
});
