import { describe, expect, it } from 'vitest';
import { heroDisplayName } from '../index.js';

describe('heroDisplayName (D-EARLY-003 I-04)', () => {
  it('表示名があればそれ、無ければハンドルの最初の部分、DID なら「あなた」', () => {
    expect(heroDisplayName('questtest.bsky.social')).toBe('questtest');
    expect(heroDisplayName('kojira.io', 'こじら')).toBe('こじら');
    expect(heroDisplayName('kojira.io', '  ')).toBe('kojira');
    expect(heroDisplayName('did:plc:abc')).toBe('あなた');
  });
});
