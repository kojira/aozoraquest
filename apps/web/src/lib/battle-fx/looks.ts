/**
 * とくぎ → エフェクトの見た目 (D-SKILLFX-001)。core は「どの技が、だれに当たったか」(TurnFx) だけを渡し、形と色はここで決める。
 * 新しいとくぎは、ここに書かなくても属性・効果の種類から見た目が決まる。個性を出したい技だけ SKILL_LOOKS に足す。
 */
import type { TurnFx } from '@aozoraquest/core';

/** 当たったときの形。描き方は draw.ts。 */
export type FxShape =
  | 'flame' | 'blast' | 'splash' | 'ice' | 'rock' | 'quake' | 'gale' | 'stars' | 'starfall' | 'meteor' | 'bolt' | 'rune' | 'paint' | 'arrow'
  | 'slash' | 'cross' | 'thrust' | 'bash' | 'claw' | 'light'
  | 'heal' | 'revive' | 'mana' | 'cleanse' | 'shatter' | 'up' | 'down' | 'shield'
  | 'poison' | 'sleep' | 'shock' | 'bind' | 'smoke' | 'doom' | 'seal' | 'notes' | 'drain';

/** tier: 1 ふつう / 2 強い技 / 3 大技 (画面がゆれ、広く光る)。 */
export interface FxLook { shape: FxShape; color: string; tier: 1 | 2 | 3 }

const C = {
  fire: '255,120,40', water: '80,170,255', ice: '150,225,255', earth: '214,160,90', wind: '120,240,170', void: '190,140,255',
  thunder: '255,235,110', plain: '200,210,255', steel: '225,235,255', blood: '255,80,80', light: '255,236,170',
  heal: '120,255,160', mana: '110,160,255', atk: '255,110,90', def: '100,170,255', agi: '130,240,150',
  poison: '180,90,230', sleep: '150,160,255', smoke: '170,170,185', doom: '170,60,200', seal: '217,167,255', pink: '255,150,210',
} as const;

const look = (shape: FxShape, color: keyof typeof C, tier: 1 | 2 | 3 = 1): FxLook => ({ shape, color: C[color], tier });

/** 個性を出す攻撃の技。 */
export const SKILL_LOOKS: Readonly<Record<string, FxLook>> = {
  'mage-decode': look('rune', 'plain'), 'mage-freeze': look('ice', 'ice'), 'mage-melt': look('flame', 'fire', 2), 'mage-blaze': look('blast', 'fire', 2),
  'mage-quake': look('quake', 'earth', 3), 'mage-permafrost': look('ice', 'ice', 2), 'mage-meteor': look('meteor', 'fire', 3),
  'sage-decode': look('rune', 'plain'), 'sage-frost': look('ice', 'ice'), 'sage-gale': look('gale', 'wind', 2), 'sage-revelation': look('light', 'void', 2), 'sage-starlight': look('starfall', 'void', 3),
  'seer-switch': look('rune', 'void'), 'seer-thunder': look('bolt', 'thunder'), 'seer-king': look('doom', 'poison', 3),
  'ninja-poison-hand': look('claw', 'poison'), 'ninja-katon': look('flame', 'fire', 2), 'ninja-vitals': look('thrust', 'blood', 2),
  'poet-outburst': look('splash', 'water', 2),
  'warrior-thrust': look('thrust', 'steel'), 'warrior-helmsplit': look('slash', 'steel', 2), 'warrior-fullslash': look('slash', 'light', 3),
  'paladin-lightblade': look('light', 'light', 2),
  'performer-gamble': look('bash', 'pink', 2), 'performer-acrobat': look('bash', 'pink'),
  'shogun-flash': look('slash', 'steel', 2), 'shogun-sweep': look('slash', 'agi'), 'shogun-oni': look('cross', 'blood', 3),
  'captain-charge': look('slash', 'atk', 2), 'captain-rush': look('bash', 'atk', 2), 'captain-desperate': look('cross', 'atk', 2),
  'miko-purify-dance': look('gale', 'wind', 2),
  'bard-desperado': look('notes', 'void'), 'bard-applause': look('notes', 'light', 2), 'bard-lullaby': look('notes', 'sleep'), 'bard-discord': look('notes', 'doom'),
  'guardian-bash': look('bash', 'def', 2),
  'explorer-gale': look('gale', 'wind'), 'explorer-hitrun': look('slash', 'agi', 2), 'explorer-lastditch': look('cross', 'fire', 2),
  'artist-bolt': look('paint', 'void'), 'artist-mist': look('paint', 'pink'), 'artist-blade': look('paint', 'void', 2), 'artist-explosion': look('blast', 'pink', 3),
  'fighter-contraption': look('arrow', 'steel'), 'fighter-ironball': look('bash', 'smoke', 2), 'fighter-flamethrower': look('flame', 'fire', 2), 'fighter-waterjet': look('splash', 'water', 2),
  smash: look('bash', 'atk', 2), flurry: look('slash', 'void'), spell: look('rune', 'plain'), gamble: look('light', 'light'),
  'full-heal-one': look('heal', 'heal', 2), 'full-heal-all': look('heal', 'heal', 2),
};

const ELEMENT: Record<NonNullable<TurnFx['element']>, FxLook> = {
  fire: look('flame', 'fire'), water: look('splash', 'water'), earth: look('rock', 'earth'), wind: look('gale', 'wind'), void: look('stars', 'void'),
};
const STATUS: Record<NonNullable<TurnFx['status']>, FxLook> = {
  atkUp: look('up', 'atk'), defUp: look('shield', 'def'), agiUp: look('up', 'agi'), atkDown: look('down', 'atk'), defDown: look('down', 'def'), agiDown: look('down', 'agi'),
  poison: look('poison', 'poison'), sleep: look('sleep', 'sleep'), stun: look('shock', 'thunder'), tumble: look('shock', 'earth'), restraint: look('bind', 'light'),
  hidden: look('smoke', 'smoke'), accDown: look('smoke', 'smoke'), critCharge: look('rune', 'blood'), doomMark: look('doom', 'doom'), skillSeal: look('seal', 'seal'),
  thorns: look('shield', 'atk'), ironWall: look('shield', 'light', 2), magicReflect: look('shield', 'void'),
};

/** 1 つの行の見た目。技ごとの指定 → 状態 → 属性 → 種類の順。 */
export function fxLookOf(fx: TurnFx): FxLook {
  // 攻撃の技に乗った状態 (毒手の毒 など) は、その状態の見た目にする。歌だけは音符のまま。
  const own = fx.skill ? SKILL_LOOKS[fx.skill] : undefined;
  if (own && (fx.kind !== 'status' || own.shape === 'notes') && fx.kind !== 'recoil') return own;
  switch (fx.kind) {
    case 'status': return fx.status ? STATUS[fx.status] : look('rune', 'plain');
    case 'heal': return look('heal', 'heal');
    case 'mp': return look('mana', 'mana');
    case 'revive': return look('revive', 'light', 2);
    case 'cleanse': return look('cleanse', 'light');
    case 'dispel': return look('shatter', 'void');
    case 'drain': return look('drain', 'doom', 2);
    case 'stance': return look('shield', 'steel');
    case 'recoil': return look('bash', 'blood');
    case 'magic': case 'damage': {
      const base = fx.element ? ELEMENT[fx.element] : fx.kind === 'magic' ? look('rune', 'plain') : look('slash', 'steel');
      if (!fx.heavy) return base;
      return fx.element === 'fire' ? look('blast', 'fire', 3) : { ...(fx.element ? base : look('claw', 'blood')), tier: 3 };
    }
  }
}
