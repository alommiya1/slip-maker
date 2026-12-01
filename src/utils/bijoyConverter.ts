/**
 * Lightweight Bijoy (SutonnyMJ / ANSI) to Unicode Bengali converter
 * for legacy Bangladesh voter list PDFs encoded in ASCII/ANSI glyph mapping.
 */

const BIJOY_DIGITS: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

const BIJOY_MAP: [string, string][] = [
  // Multi-char conjuncts & common EC words/tokens
  ['bvg', 'নাম'],
  ['wcZv', 'পিতা'],
  ['¯^vgx', 'স্বামী'],
  ['gvZv', 'মাতা'],
  ['†ckv', 'পেশা'],
  ['Rb¥', 'জন্ম'],
  ['ZvwiL', 'তারিখ'],
  ['wVKvbv', 'ঠিকানা'],
  ['†fvUvi', 'ভোটার'],
  ['†fvU', 'ভোট'],
  ['†K›`ª', 'কেন্দ্র'],
  ['GjvKv', 'এলাকা'],
  ['IqvW©', 'ওয়ার্ড'],
  ['bs', 'নং'],
  ['µwgK', 'ক্রমিক'],
];

const CHAR_MAP: Record<string, string> = {
  A: 'অ',
  Av: 'আ',
  B: 'ই',
  C: 'ঈ',
  D: 'উ',
  E: 'ঊ',
  F: 'ঋ',
  G: 'এ',
  H: 'ঐ',
  I: 'ও',
  J: 'ঔ',
  K: 'ক',
  L: 'খ',
  M: 'গ',
  N: 'ঘ',
  O: 'ঙ',
  P: 'চ',
  Q: 'ছ',
  R: 'জ',
  S: 'ঝ',
  T: 'ঞ',
  U: 'ট',
  V: 'ঠ',
  W: 'ড',
  X: 'ঢ',
  Y: 'ণ',
  Z: 'ত',
  _: 'থ',
  '`': 'দ',
  a: 'ধ',
  b: 'ন',
  c: 'প',
  d: 'ফ',
  e: 'ব',
  f: 'ভ',
  g: 'ম',
  h: 'য',
  i: 'র',
  j: 'ল',
  k: 'শ',
  l: 'ষ',
  m: 'স',
  n: 'হ',
  o: 'ড়',
  p: 'ঢ়',
  q: 'য়',
  r: 'ৎ',
  s: 'ং',
  t: 'ঃ',
  u: 'ঁ',
  v: 'া',
  w: 'ি',
  x: 'ী',
  y: 'ু',
  z: 'ূ',
  '~': 'ূ',
  '„': 'ৃ',
  '‡': 'ে',
  '†': 'ে',
  'ˆ': 'ৈ',
  '‰': 'ৈ',
  'Š': 'ো',
  '‹': 'ৌ',
  'Œ': 'ৌ',
  '&': '্',
  '|': '।',
};

export function isLikelyBijoyText(text: string): boolean {
  if (!text || text.length < 20) return false;
  // Check if Unicode Bengali characters are almost absent while Bijoy EC tokens exist
  const unicodeBnCount = (text.match(/[\u0980-\u09FF]/g) || []).length;
  if (unicodeBnCount > 25) return false;
  return /(?:bvg\s*[:t]|wcZv\s*[:t]|gvZv\s*[:t]|fvUvi\s*bs|wVKvbv\s*[:t])/.test(text);
}

export function convertBijoyToUnicode(text: string): string {
  let out = text;
  // First replace known EC structural keywords cleanly
  for (const [k, v] of BIJOY_MAP) {
    out = out.split(k).join(v);
  }
  // Convert character by character for remaining tokens
  let res = '';
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (ch >= '\u0980' && ch <= '\u09FF') {
      res += ch;
    } else if (BIJOY_DIGITS[ch]) {
      res += BIJOY_DIGITS[ch];
    } else if (CHAR_MAP[ch]) {
      res += CHAR_MAP[ch];
    } else {
      res += ch;
    }
  }
  // Reorder pre-base vowel signs (ে, ি, ৈ) that appear before consonant in ANSI
  res = res.replace(/([েিৈ])([\u0995-\u09B9\u09DC-\u09DF](?:্[\u0995-\u09B9\u09DC-\u09DF])*)/g, '$2$1');
  return res;
}
