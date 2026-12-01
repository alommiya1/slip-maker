import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';
import { Gender, Voter } from '../types/voter';
import { convertBijoyToUnicode, isLikelyBijoyText } from './bijoyConverter';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
} catch {
  // Ignore in non-browser env
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const EN_DIGITS = '0123456789';

export function toBanglaDigits(str: string | number): string {
  return String(str ?? '').replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function toEnglishDigits(str: string | number): string {
  return String(str ?? '').replace(/[০-৯]/g, (d) => {
    const idx = BN_DIGITS.indexOf(d);
    return idx >= 0 ? EN_DIGITS[idx] : d;
  });
}

export function normalizeSearch(str: string): string {
  return toBanglaDigits(str.normalize('NFC').trim().toLowerCase());
}

const BN_CONSONANT_CLUSTER =
  '[\\u0995-\\u09B9\\u09DC-\\u09DF](?:\\u09CD[\\u0995-\\u09B9\\u09DC-\\u09DF])*';

export const DEMO_DEFAULT_CENTER = 'বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়';
export const DEMO_DEFAULT_AREA = 'বড়কান্দা দক্ষিণপাড়া';

export function sanitizeCampaignDefault(value: string | undefined, kind: 'center' | 'area'): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (kind === 'center' && trimmed === DEMO_DEFAULT_CENTER) return undefined;
  if (kind === 'area' && trimmed === DEMO_DEFAULT_AREA) return undefined;
  return trimmed;
}

const EC_WORD_FIXES: [RegExp, string][] = [
  [/(^|(?<=[\s,।\-(\[]))ঢফিয়া(?=$|[\s,।\-)\]])/g, 'সুফিয়া'],
  [/(^|(?<=[\s,।\-(\[]))৮ফিয়া(?=$|[\s,।\-)\]])/g, 'সুফিয়া'],
  [/(^|(?<=[\s,।\-(\[]))৮মন(?=$|[\s,।\-)\]])/g, 'সুমন'],
  [/(^|(?<=[\s,।\-(\[]))৮মনা(?=$|[\s,।\-)\]])/g, 'সুমনা'],
  [/(^|(?<=[\s,।\-(\[]))৮লতানা(?=$|[\s,।\-)\]])/g, 'সুলতানা'],
  [/(^|(?<=[\s,।\-(\[]))৮লতান(?=$|[\s,।\-)\]])/g, 'সুলতান'],
  [/(^|(?<=[\s,।\-(\[]))৮ল৮ম(?=$|[\s,।\-)\]])/g, 'কুলসুম'],
  [/(^|(?<=[\s,।\-(\[]))৮কর(?=$|[\s,।\-)\]])/g, 'শুকর'],
  [/(^|(?<=[\s,।\-(\[]))৮ভ(?=$|[\s,।\-)\]])/g, 'শুভ'],
  [/(^|(?<=[\s,।\-(\[]))৮ভঙ্কর(?=$|[\s,।\-)\]])/g, 'শুভঙ্কর'],
  [/(^|(?<=[\s,।\-(\[]))৮জন(?=$|[\s,।\-)\]])/g, 'সুজন'],
  [/(^|(?<=[\s,।\-(\[]))৮জা(?=$|[\s,।\-)\]])/g, 'সুজা'],
  [/(^|(?<=[\s,।\-(\[]))৮মাইয়া(?=$|[\s,।\-)\]])/g, 'সুমাইয়া'],
  [/(^|(?<=[\s,।\-(\[]))৮মী(?=$|[\s,।\-)\]])/g, 'সুমী'],
  [/(^|(?<=[\s,।\-(\[]))৮মি(?=$|[\s,।\-)\]])/g, 'সুমি'],
  [/(^|(?<=[\s,।\-(\[]))৮মা(?=$|[\s,।\-)\]])/g, 'সুমা'],
  [/(^|(?<=[\s,।\-(\[]))৮রাইয়া(?=$|[\s,।\-)\]])/g, 'সুরাইয়া'],
  [/(^|(?<=[\s,।\-(\[]))৮হাগ(?=$|[\s,।\-)\]])/g, 'সোহাগ'],
  [/(^|(?<=[\s,।\-(\[]))৮হাগী(?=$|[\s,।\-)\]])/g, 'সোহাগী'],
  [/(^|(?<=[\s,।\-(\[]))৮হেল(?=$|[\s,।\-)\]])/g, 'সোহেল'],
  [/(^|(?<=[\s,।\-(\[]))৮রুজ(?=$|[\s,।\-)\]])/g, 'সুরুজ'],
  [/(^|(?<=[\s,।\-(\[]))৮খী(?=$|[\s,।\-)\]])/g, 'সুখী'],
  [/(^|(?<=[\s,।\-(\[]))৮বোধ(?=$|[\s,।\-)\]])/g, 'সুবোধ'],
  [/(^|(?<=[\s,।\-(\[]))৮ভাস(?=$|[\s,।\-)\]])/g, 'সুভাস'],
  [/(^|(?<=[\s,।\-(\[]))৮ভাষ(?=$|[\s,।\-)\]])/g, 'সুভাষ'],
  [/(^|(?<=[\s,।\-(\[]))৮রেন্দ্র(?=$|[\s,।\-)\]])/g, 'সুরেন্দ্র'],
  [/(^|(?<=[\s,।\-(\[]))৮রেশ(?=$|[\s,।\-)\]])/g, 'সুরেশ'],
  [/(^|(?<=[\s,।\-(\[]))৮শীল(?=$|[\s,।\-)\]])/g, 'সুশীল'],
  [/(^|(?<=[\s,।\-(\[]))৮লেমান(?=$|[\s,।\-)\]])/g, 'সুলেমান'],
  [/(^|(?<=[\s,।\-(\[]))৮লাইমান(?=$|[\s,।\-)\]])/g, 'সুলাইমান'],
  [/(^|(?<=[\s,।\-(\[]))৮নীল(?=$|[\s,।\-)\]])/g, 'সুনীল'],
  [/(^|(?<=[\s,।\-(\[]))৮বীর(?=$|[\s,।\-)\]])/g, 'সুবীর'],
  [/(^|(?<=[\s,।\-(\[]))৮ধীর(?=$|[\s,।\-)\]])/g, 'সুধীর'],
  [/(^|(?<=[\s,।\-(\[]))৮কুমার(?=$|[\s,।\-)\]])/g, 'সুকুমার'],
  [/(^|(?<=[\s,।\-(\[]))৮জিত(?=$|[\s,।\-)\]])/g, 'সুজিত'],
  [/(^|(?<=[\s,।\-(\[]))৮শান্ত(?=$|[\s,।\-)\]])/g, 'সুশান্ত'],
  [/(^|(?<=[\s,।\-(\[]))৮রা(?=[\u0980-\u09FF]{2,})/g, 'সুরা'],
  [/(^|(?<=[\s,।\-(\[]))তোফাঠল(?=$|[\s,।\-)\]])/g, 'তোফায়েল'],
  [/(^|(?<=[\s,।\-(\[]))চলাল(?=$|[\s,।\-)\]])/g, 'দুলাল'],
  [/(^|(?<=[\s,।\-(\[]))হোসন(?=$|[\s,।\-)\]])/g, 'হোসেন'],
  [/(^|(?<=[\s,।\-(\[]))আহেমদ(?=$|[\s,।\-)\]])/g, 'আহমেদ'],
  [/(^|(?<=[\s,।\-(\[]))মোসেলমা(?=$|[\s,।\-)\]])/g, 'মোসলেমা'],
  [/(^|(?<=[\s,।\-(\[]))তোরক(?=$|[\s,।\-)\]])/g, 'তারেক'],
  [/(^|(?<=[\s,।\-(\[]))দেলায়ার(?=$|[\s,।\-)\]])/g, 'দেলোয়ার'],
  [/(^|(?<=[\s,।\-(\[]))আোবদ(?=$|[\s,।\-)\]])/g, 'আবেদ'],
  [/(^|(?<=[\s,।\-(\[]))ওোবদ(?=$|[\s,।\-)\]])/g, 'আবেদ'],
  [/(^|(?<=[\s,।\-(\[]))শোহনা(?=$|[\s,।\-)\]])/g, 'শাহেনা'],
  [/(^|(?<=[\s,।\-(\[]))ইয়ালিদ(?=$|[\s,।\-)\]])/g, 'ওয়ালিদ'],
  [/(^|(?<=[\s,।\-(\[]))রাবিনা(?=$|[\s,।\-)\]])/g, 'রুবিনা'],
  [/(^|(?<=[\s,।\-(\[]))আতিরুর(?=$|[\s,।\-)\]])/g, 'আতিকুর'],
  [/(^|(?<=[\s,।\-(\[]))আতিরুল(?=$|[\s,।\-)\]])/g, 'আতিকুল'],
  [/(^|(?<=[\s,।\-(\[]))শফিরুর(?=$|[\s,।\-)\]])/g, 'শফিকুর'],
  [/(^|(?<=[\s,।\-(\[]))শফিরুল(?=$|[\s,।\-)\]])/g, 'শফিকুল'],
  [/(^|(?<=[\s,।\-(\[]))রফিরুর(?=$|[\s,।\-)\]])/g, 'রফিকুর'],
  [/(^|(?<=[\s,।\-(\[]))রফিরুল(?=$|[\s,।\-)\]])/g, 'রফিকুল'],
  [/(^|(?<=[\s,।\-(\[]))তৌফিরুর(?=$|[\s,।\-)\]])/g, 'তৌফিকুর'],
  [/(^|(?<=[\s,।\-(\[]))তওফিরুর(?=$|[\s,।\-)\]])/g, 'তওফিকুর'],
  [/(^|(?<=[\s,।\-(\[]))তারিরুল(?=$|[\s,।\-)\]])/g, 'তারিকুল'],
  [/(^|(?<=[\s,।\-(\[]))সাদিরুর(?=$|[\s,।\-)\]])/g, 'সাদিকুর'],
  [/(^|(?<=[\s,।\-(\[]))সাদিরুল(?=$|[\s,।\-)\]])/g, 'সাদিকুল'],
  [/(^|(?<=[\s,।\-(\[]))মজিরুর(?=$|[\s,।\-)\]])/g, 'মজিবুর'],
  [/(^|(?<=[\s,।\-(\[]))হাবিরুর(?=$|[\s,।\-)\]])/g, 'হাবিবুর'],
  [/(^|(?<=[\s,।\-(\[]))মাহবুরুর(?=$|[\s,।\-)\]])/g, 'মাহবুবুর'],
  [/(^|(?<=[\s,।\-(\[]))সাইরুল(?=$|[\s,।\-)\]])/g, 'সাইফুল'],
  [/(^|(?<=[\s,।\-(\[]))সাইরুর(?=$|[\s,।\-)\]])/g, 'সাইফুর'],
  [/(^|(?<=[\s,।\-(\[]))আশরারুল(?=$|[\s,।\-)\]])/g, 'আশরাফুল'],
  [/(^|(?<=[\s,।\-(\[]))রাকিরুল(?=$|[\s,।\-)\]])/g, 'রাকিবুল'],
  [/(^|(?<=[\s,।\-(\[]))বগেম(?=$|[\s,।\-)\]])/g, 'বেগম'],
  [/(^|(?<=[\s,।\-(\[]))খাতন(?=$|[\s,।\-)\]])/g, 'খাতুন'],
  [/(^|(?<=[\s,।\-(\[]))আক্তর(?=$|[\s,।\-)\]])/g, 'আক্তার'],
  [/(^|(?<=[\s,।\-(\[]))গোলম(?=$|[\s,।\-)\]])/g, 'গোলাম'],
  [/(^|(?<=[\s,।\-(\[]))খোরশদ(?=$|[\s,।\-)\]])/g, 'খোরশেদ'],
  [/(^|(?<=[\s,।\-(\[]))মোর্শদ(?=$|[\s,।\-)\]])/g, 'মোর্শেদ'],
  [/(^|(?<=[\s,।\-(\[]))জাহাগীর(?=$|[\s,।\-)\]])/g, 'জাহাঙ্গীর'],
  [/(^|(?<=[\s,।\-(\[]))মনোয়রা(?=$|[\s,।\-)\]])/g, 'মনোয়ারা'],
  [/(^|(?<=[\s,।\-(\[]))আনোয়রা(?=$|[\s,।\-)\]])/g, 'আনোয়ারা'],
  [/(^|(?<=[\s,।\-(\[]))রোকসনা(?=$|[\s,।\-)\]])/g, 'রোকসানা'],
  [/(^|(?<=[\s,।\-(\[]))গৃহণী(?=$|[\s,।\-)\]])/g, 'গৃহিণী'],
  [/(^|(?<=[\s,।\-(\[]))গৃহিণ(?=$|[\s,।\-)\]])/g, 'গৃহিণী'],
  [/(^|(?<=[\s,।\-(\[]))ছাতর(?=$|[\s,।\-)\]])/g, 'ছাত্র'],
  [/(^|(?<=[\s,।\-(\[]))ছাতরী(?=$|[\s,।\-)\]])/g, 'ছাত্রী'],
  [/(^|(?<=[\s,।\-(\[]))মোহম্মদ(?=$|[\s,।\-)\]])/g, 'মোহাম্মদ'],
  [/(^|(?<=[\s,।\-(\[]))মুহম্মদ(?=$|[\s,।\-)\]])/g, 'মুহাম্মদ'],
  [/(^|(?<=[\s,।\-(\[]))অৃtৃ(?=$|[\s,।\-)\]])/g, 'অন্যান্য'],
  [/(^|(?<=[\s,।\-(\[]))ওয়াডর্(?=$|[\s,।\-)\]])/g, 'ওয়ার্ড'],
  [/(^|(?<=[\s,।\-(\[]))ওয়াডর্(?=$|[\s,।\-)\]])/g, 'ওয়ার্ড'],
  [/(^|(?<=[\s,।\-(\[]))কেন্দর্(?=$|[\s,।\-)\]])/g, 'কেন্দ্র'],
];

/**
 * Fixes known Bangladesh Election Commission (EC) PDF subset-font /ToUnicode glitches:
 * - U+00CF (Ï) -> visual e-kar (ে)
 * - জˆh / ˆh -> জন্ম / ন্ম
 * - U+00CB (Ë) -> ্য, U+0147 (Ň) -> ম্ম, U+00F5 (õ) -> জ্জ, U+016D (ŭ) -> স্ত
 * - U+00EA (ê) -> ঙ্গ (with উêর -> উত্তর), U+00EB (ë) -> ত্ত
 * - Bengali-adjacent 'f' -> নু, 'B' -> রু (with post-fixes for কু/বু/ফু), 'U' -> স্থ, 'b' -> কু
 * - Word-initial apostrophe ('বেল, 'বিনা) -> রু
 * - Invisible control/PUA/mark glitch before া -> ল্ল (বল্লা, কিশমতুল্লাহ)
 * - Unambiguous EC font word fixes (ঢফিয়া->সুফিয়া, ৮মন->সুমন, হোসন->হোসেন, etc.)
 */
export function fixEcFontGlitches(text: string): string {
  if (!text || !/[\u0980-\u09FF]/.test(text)) return text;
  let out = text;

  // 1. Conjunct & ligature glitches observed in EC PDFs
  out = out
    .replace(/জ\u02C6h/g, 'জন্ম')
    .replace(/\u02C6h/g, 'ন্ম')
    .replace(/\u00CB/g, '\u09CD\u09AF')
    .replace(/\u0147/g, '\u09AE\u09CD\u09AE')
    .replace(/\u00F5/g, '\u099C\u09CD\u099C')
    .replace(/\u016D/g, '\u09B8\u09CD\u09A4')
    .replace(/উ[\u00EA\u00EB]র/g, 'উত্তর')
    .replace(/(^|(?<=[\s,।\-(\[]))ডি[\u00EA\u00EB][নn](?=$|[\s,।\-)\]])/g, 'উদ্দিন')
    .replace(/\u00EA/g, '\u0999\u09CD\u0997')
    .replace(/\u00EB/g, '\u09A4\u09CD\u09A4')
    .replace(/(^|(?<=[\s,।\-(\[]))['‘’](?=[\u0980-\u09FF]{2,})/g, 'রু')
    .replace(/(?<=[\u0980-\u09FF])f|f(?=[\u0980-\u09FF])/g, 'নু')
    .replace(/(?<=[\u0980-\u09FF])U|U(?=[\u0980-\u09FF])/g, '\u09B8\u09CD\u09A5')
    .replace(/(?<=[\u0980-\u09FF])B|B(?=[\u0980-\u09FF])/g, '\u09B0\u09C1')
    .replace(/(?<=[\u0980-\u09FF])b|b(?=[\u0980-\u09FF])/g, '\u0995\u09C1')
    .replace(/(?<=[\u0980-\u09FF])অৃ[\u0000-\u001F\u0300-\u036F\uE000-\uF8FF\uFFFD]*tৃ/g, 'অন্যান্য')
    .replace(/(^|(?<=[\s,।\-(\[:]))অৃ[\u0000-\u001F\u0300-\u036F\uE000-\uF8FF\uFFFD]*tৃ(?=$|[\s,।\-)\]])/g, 'অন্যান্য')
    // Invisible control / format / PUA / non-Bengali combining char right before া (e.g. ব◌া -> বল্লা)
    .replace(
      /(?<=[\u0980-\u09FF])[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u0300-\u036F\u200E\u200F\u202A-\u202E\u2060-\u206F\uE000-\uF8FF\uFFFD]+(?=\u09BE)/g,
      '\u09B2\u09CD\u09B2'
    )
    // Chandrabindu before া (e.g. কিশমতুঁ◌াহ -> কিশমতুল্লাহ)
    .replace(/(?<=[\u0980-\u09FF])\u0981(?=\u09BE)/g, '\u09B2\u09CD\u09B2')
    .replace(/\u09C1\u0981\u09B2\u09CD\u09B2/g, '\u09C1\u09B2\u09CD\u09B2')
    // Broken 'ন্নে' ligature emitted as ৌ (\u09CC) after a vowel sign (e.g. তুৌছা -> তুন্নেছা)
    .replace(/(?<=[\u09BE-\u09CB])\u09CC/g, '\u09A8\u09CD\u09A8\u09C7')
    .replace(/(?<=[\u0980-\u09FF]{2,})\u09CCছা(?=$|[\s,।\-)\]])/g, '\u09A8\u09CD\u09A8\u09C7ছা')
    // Strip any remaining invisible C0/C1/PUA/bidi control chars
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200E\u200F\u202A-\u202E\u2060-\u206F\uE000-\uF8FF\uFFFD]/g, '');

  // 2. Broken e-kar U+00CF (Ï): reorder visual-order Ï + consonant + (া/ৗ) -> consonant + (ো/ৌ/ে)
  if (out.includes('\u00CF')) {
    const twoPartA = new RegExp(`\\u00CF\\s*(${BN_CONSONANT_CLUSTER})\\u09BE`, 'g');
    const twoPartAu = new RegExp(`\\u00CF\\s*(${BN_CONSONANT_CLUSTER})\\u09D7`, 'g');
    const singleE = new RegExp(`\\u00CF\\s*(${BN_CONSONANT_CLUSTER})`, 'g');
    out = out
      .replace(twoPartA, '$1\u09CB')
      .replace(twoPartAu, '$1\u09CC')
      .replace(singleE, '$1\u09C7')
      .replace(/\u00CF/g, '\u09C7');
  }

  // 3. Safe exact-word EC font repairs
  for (const [re, rep] of EC_WORD_FIXES) {
    out = out.replace(re, rep);
  }

  return out;
}

/**
 * Detects whether extracted Unicode Bengali text has visual-order pre-base vowel signs
 * (e-kar/ai-kar vs i-kar checked independently so logical i-kar is never flipped).
 */
export function isVisualOrderBengali(text: string): boolean {
  if (!text) return false;
  if (/(?:েভাট|েভাটার|িপতা|েপশা|িঠকানা|েকন্দ্র|েকন্দর্|তািরখ|েবগম|েহাসেন|েহােসন)/.test(text)) {
    return true;
  }
  const wordInitialVowels = text.match(
    /(?:^|[\s:ঃ।,\-\(\)\[\]0-9০-৯])[িেৈ][\u0995-\u09B9\u09DC-\u09DF]/g
  );
  return (wordInitialVowels?.length || 0) >= 3;
}

/**
 * Converts visual-order Bengali Unicode back to logical Unicode reading order,
 * checking visual e-kar/ai-kar, visual i-kar, and trailing Reph independently
 * so PDFs that only misplace e-kar never corrupt logical i-kar words like "তারিখ".
 */
export function fixVisualOrderBengali(text: string): string {
  let out = text;

  const hasVisualE =
    /(?:েভাট|েভাটার|েপশা|েকন্দ|েবগম|েহাসেন|েহােসন)/.test(out) ||
    (out.match(/(?:^|[\s:ঃ।,\-\(\)\[\]0-9০-৯])[েৈ][\u0995-\u09B9\u09DC-\u09DF]/g)?.length || 0) >= 2;

  const hasVisualI =
    /(?:িপতা|িঠকানা|তািরখ|কিরম|রিফক|জিসম|িবেবক)/.test(out) ||
    (out.match(/(?:^|[\s:ঃ।,\-\(\)\[\]0-9০-৯])ি[\u0995-\u09B9\u09DC-\u09DF]/g)?.length || 0) >= 2;

  if (hasVisualE) {
    const eA = new RegExp(`\\u09C7(${BN_CONSONANT_CLUSTER})\\u09BE`, 'g');
    const eAu = new RegExp(`\\u09C7(${BN_CONSONANT_CLUSTER})\\u09D7`, 'g');
    const eOnly = new RegExp(`([\\u09C7\\u09C8])(${BN_CONSONANT_CLUSTER})`, 'g');
    out = out.replace(eA, '$1\u09CB').replace(eAu, '$1\u09CC').replace(eOnly, '$2$1');
  }

  if (hasVisualI) {
    const iOnly = new RegExp(`(\\u09BF)(${BN_CONSONANT_CLUSTER})`, 'g');
    out = out.replace(iOnly, '$2$1');
  }

  // Trailing misplaced Reph (র্ at end of consonant like ওয়াডর্ -> ওয়ার্ড, কেন্দর্ -> কেন্দ্র)
  const trailingReph = new RegExp(
    `(${BN_CONSONANT_CLUSTER})\\u09B0\\u09CD(?=$|[\\s:ঃ।,\\-])`,
    'g'
  );
  out = out.replace(trailingReph, '\u09B0\u09CD$1');

  return out;
}

/**
 * Normalizes Bengali PDF text: fixes decomposed nukta characters,
 * strips zero-width joiners/spaces, unifies colons, converts legacy Bijoy,
 * repairs EC subset font glitches (Ï, জˆh), and reorders visual-order glyphs.
 */
export function normalizeBengaliPdfText(raw: string): string {
  let normalized = raw
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[：︰]/g, ':')
    .replace(/[ \f\v]+/g, ' ')
    .trim();

  if (isLikelyBijoyText(normalized)) {
    normalized = convertBijoyToUnicode(normalized).normalize('NFC');
  }
  normalized = fixEcFontGlitches(normalized);
  if (isVisualOrderBengali(normalized)) {
    normalized = fixVisualOrderBengali(normalized).normalize('NFC');
  }
  // In logical Bengali, ে (\u09C7) can NEVER follow another vowel sign or independent vowel;
  // whenever <vowel> + ে + <consonant> occurs (e.g. তােরক, মুেজল, আেবদ, হোেসন), ে belongs AFTER that consonant.
  normalized = normalized.replace(
    new RegExp(`([\\u09BE-\\u09CC\\u09D7\\u0985-\\u0994])\\u09C7(${BN_CONSONANT_CLUSTER})`, 'g'),
    '$1$2\u09C7'
  );
  // Collapse ONLY visual-order ে + া (never া + ে, which belongs to the next consonant)
  normalized = normalized.replace(
    new RegExp(`(${BN_CONSONANT_CLUSTER})\\u09C7\\u09BE`, 'g'),
    '$1\u09CB'
  );
  // Trailing misplaced Rophala (কেন্দর্ -> কেন্দ্র, চন্দর্ -> চন্দ্র) & Reph (ওয়াডর্ -> ওয়ার্ড, ধমর্ -> ধর্ম)
  normalized = normalized
    .replace(/\u09A8\u09CD\u09A6\u09B0\u09CD(?=$|[\s:ঃ।,\-\)\]])/g, '\u09A8\u09CD\u09A6\u09CD\u09B0')
    .replace(/([\u0995-\u09B9\u09DC-\u09DF])\u09B0\u09CD(?=$|[\s:ঃ।,\-\)\]])/g, '\u09B0\u09CD$1');
  // Re-run word fixes after post-vowel ে & trailing Reph reordering
  for (const [re, rep] of EC_WORD_FIXES) {
    normalized = normalized.replace(re, rep);
  }
  return normalized;
}

/**
 * Extracts header metadata (Voting Center, Voter Area, Ward No, Stated Total Voters)
 * from top-of-page lines before column splitting.
 */
export function extractPageHeaderMeta(
  fullPageText: string,
  options: { allowBeforeNumberWard?: boolean } = {}
): {
  center?: string;
  area?: string;
  ward?: string;
  district?: string;
  upazila?: string;
  union?: string;
  statedTotal?: number;
} {
  const txt = normalizeBengaliPdfText(fullPageText).replace(/[\t\r\n]+/g, ' ');
  const meta: {
    center?: string;
    area?: string;
    ward?: string;
    district?: string;
    upazila?: string;
    union?: string;
    statedTotal?: number;
  } = {};

  const stopBoundary =
    '(?=\\s*(?:ভোটার\\s*এলাকা|এলাকার\\s*(?:নাম|নং)|ওয়ার্ড|ওয়ার্ড|ওয়াডর্|ওয়াডর্|ও[^\\s:ঃ]{1,5}[ডড়][^\\s:ঃ]{0,3}|ইউনিয়ন|ইউনিয়ন|পৌরসভা|সিটি|উপজেলা|থানা|জেলা|ভোট\\s*কেন্দ্র|ভোটকেন্দ্র|কেন্দ্রের\\s*নাম|ক্রমিক|মোট\\s*ভোটার|সর্বমোট|পৃষ্ঠা|(?:[০-৯0-9]{1,5}\\s*[.।)\\-]\\s*)?না\\s*ম\\s*[:ঃ]|$))';

  const centerRe = new RegExp(
    `(?:ভোট\\s*(?:কেন্দ্র(?:ের\\s*নাম(?:\\s*ও\\s*(?:অবস্থান|নং|ঠিকানা))?)?|কে[^\\s:ঃ]{1,8}|কেন[^\\s:ঃ]{0,8})|ভোটকেন্দ্র(?:ের\\s*নাম)?|কেন্দ্রের\\s*নাম|কেন্দ্র\\s*(?:নং\\s*ও\\s*নাম)?|ভোট\\s*গ্রহণ\\s*কেন্দ্র)\\s*[:ঃ\\-]+\\s*(.+?)${stopBoundary}`,
    'i'
  );
  const centerMatch = txt.match(centerRe);
  if (centerMatch?.[1]) {
    const cleaned = centerMatch[1].replace(/^[,،\-\s]+|[,،\-\s]+$/g, '').trim();
    if (cleaned && cleaned.length >= 2) meta.center = cleaned.slice(0, 100);
  }

  const areaRe = new RegExp(
    `(?:ভোটার\\s*এলাকা(?:র\\s*নাম)?|এলাকা(?:র\\s*নাম)?|গ্রাম\\s*\\/\\s*মহল্লা)\\s*[:ঃ\\-]+\\s*(.+?)${stopBoundary}`,
    'i'
  );
  const areaMatch = txt.match(areaRe);
  if (areaMatch?.[1]) {
    const cleaned = areaMatch[1].replace(/^[,،\-\s]+|[,،\-\s]+$/g, '').trim();
    if (cleaned && cleaned.length >= 2) meta.area = cleaned.slice(0, 100);
  }

  const districtMatch = txt.match(
    new RegExp(`জেলা\\s*[:ঃ\\-]+\\s*(.+?)${stopBoundary}`, 'i')
  );
  if (districtMatch?.[1]) {
    const cleaned = districtMatch[1].replace(/^[,،\-\s]+|[,،\-\s]+$/g, '').trim();
    if (cleaned && cleaned.length >= 2) meta.district = cleaned.slice(0, 50);
  }

  const upazilaMatch = txt.match(
    new RegExp(`(?:উপজেলা\\s*\\/\\s*থানা|উপজেলা|থানা)\\s*[:ঃ\\-]+\\s*(.+?)${stopBoundary}`, 'i')
  );
  if (upazilaMatch?.[1]) {
    const cleaned = upazilaMatch[1].replace(/^[,،\-\s]+|[,،\-\s]+$/g, '').trim();
    if (cleaned && cleaned.length >= 2) meta.upazila = cleaned.slice(0, 50);
  }

  const unionMatch = txt.match(
    new RegExp(`(?:ইউনিয়ন\\s*\\/\\s*পৌরসভা|ইউনিয়ন\\s*\\/\\s*পৌরসভা|ইউনিয়ন|ইউনিয়ন|পৌরসভা|সিটি\\s*কর্পোরেশন)\\s*[:ঃ\\-]+\\s*(.+?)${stopBoundary}`, 'i')
  );
  if (unionMatch?.[1]) {
    const cleaned = unionMatch[1].replace(/^[,،\-\s]+|[,،\-\s]+$/g, '').trim();
    if (cleaned && cleaned.length >= 2) meta.union = cleaned.slice(0, 60);
  }

  const wardMatch = txt.match(
    /(?:ওয়ার্ড|ওয়ার্ড|ওয়াডর্|ওয়াডর্|ও[^\s:ঃ]{1,5}[ডড়][^\s:ঃ]{0,3}|ward)\s*(?:নং|নম্বর|নং\/নাম|no)?\s*[:ঃ\-]?\s*([০-৯0-9]{1,3})/i
  );
  if (wardMatch?.[1]) {
    meta.ward = toBanglaDigits(wardMatch[1].trim());
  } else if (options.allowBeforeNumberWard) {
    const beforeWardMatch = txt.match(
      /([০-৯0-9]{1,3})\s*(?:নং|নম্বর)\s*(?:ওয়ার্ড|ওয়ার্ড|ওয়াডর্|ওয়াডর্|ও[^\s:ঃ]{1,5}[ডড়][^\s:ঃ]{0,3})/i
    );
    if (beforeWardMatch?.[1]) {
      meta.ward = toBanglaDigits(beforeWardMatch[1].trim());
    }
  }

  const totalMatch = txt.match(
    /(?:সর্বমোট|মোট)\s*ভোটার(?:\s*সংখ্যা)?\s*[:ঃ\-]?\s*([০-৯0-9,]+)/i
  );
  if (totalMatch?.[1]) {
    const num = Number(toEnglishDigits(totalMatch[1]).replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) meta.statedTotal = num;
  }

  return meta;
}

/**
 * Parses a single voter text block into structured Voter fields without overwriting
 * earlier fields if trailing text bleeds over.
 */
function extractFieldsFromBlock(
  block: string,
  namePart: string,
  sl: string,
  seq: number,
  defaults: {
    gender?: Gender;
    center?: string;
    area?: string;
    ward?: string;
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
  },
  idPrefix: string
): Voter | null {
  const fieldLabelRe =
    /(ভোটার\s*নং|ভোটার\s*নম্বর|ভোটার\s*আইডি|ভোঃ?\s*নং|আইডি\s*(?:নং|নম্বর)?|এনআইডি|Voter\s*No|NID|পিতা\s*\/\s*স্বামী|পিতার?\s*নাম|স্বামীর?\s*নাম|পিতা|স্বামী|[^\s:ঃ,]{1,4}ামী|মাতার?\s*নাম|মাতা|পেশা|(?:জন্ম|জ[^\s:ঃ,]{1,4})\s*তারিখ|জন্মতারিখ|ঠিকানা)\s*[:ঃ]?/gi;

  const labels: { key: string; idx: number; valStart: number }[] = [];
  let fm: RegExpExecArray | null;
  while ((fm = fieldLabelRe.exec(block)) !== null) {
    const hasColon = /[:ঃ]$/.test(fm[0]);
    const nextChar = block[fm.index + fm[0].length] || '';
    if (!hasColon && nextChar && !/[\s০-৯0-9]/.test(nextChar)) continue;
    // Fuzzy স্বামী fallback requires explicit colon so regular names ending in ামী aren't matched
    if (fm[1].endsWith('ামী') && !fm[1].includes('স্বামী') && !hasColon) continue;
    labels.push({
      key: fm[1].replace(/\s+/g, '').toLowerCase(),
      idx: fm.index,
      valStart: fm.index + fm[0].length,
    });
  }

  const firstLabelIdx = labels.length > 0 ? labels[0].idx : block.length;
  const name = (namePart || block.slice(0, firstLabelIdx)).replace(/^[:ঃ\s]+/, '').trim();

  let no = '';
  let father = '';
  let mother = '';
  let job = '';
  let dob = '';
  let addr = '';

  for (let j = 0; j < labels.length; j++) {
    const cur = labels[j];
    const nextIdx = j + 1 < labels.length ? labels[j + 1].idx : block.length;
    const val = block.slice(cur.valStart, nextIdx).replace(/^[,،:\-\s]+|[,،\s]+$/g, '').trim();

    if (
      cur.key.includes('ভোটার') ||
      cur.key.includes('ভোঃ') ||
      cur.key.includes('আইডি') ||
      cur.key.includes('এনআইডি') ||
      cur.key.includes('voter') ||
      cur.key === 'nid'
    ) {
      if (!no) {
        const compactVal = val.replace(/([০-৯0-9])\s+([০-৯0-9])/g, '$1$2');
        const numMatch = compactVal.match(/[০-৯0-9]{5,20}/);
        no = numMatch ? numMatch[0] : val.split(/\s+/)[0] || val;
      } else {
        break;
      }
    } else if (cur.key.includes('পিতা') || cur.key.includes('ামী')) {
      if (!father) father = val;
    } else if (cur.key.includes('মাতা')) {
      if (!mother) mother = val;
    } else if (cur.key.includes('পেশা')) {
      if (!job) job = val.replace(/[,،।]+$/, '').trim();
    } else if (cur.key.includes('তারিখ') || cur.key.includes('জন্ম')) {
      if (!dob) {
        const dm = val.match(/[০-৯0-9]{1,4}[/\-.][০-৯0-9]{1,2}[/\-.][০-৯0-9]{2,4}/);
        dob = dm ? dm[0] : val.replace(/[,،।]+$/, '').split(/\s+/)[0] || val;
      }
    } else if (cur.key.includes('ঠিকানা')) {
      if (!addr) {
        addr = val
          .replace(/(?:পৃষ্ঠা\s*[:ঃ]?\s*[০-৯0-9]+.*|সর্বমোট\s*ভোটার.*)$/i, '')
          .replace(/\s+[০-৯0-9]{1,5}\s*[.।)]$/, '')
          .trim();
      }
    }
  }

  if (!name && !no) return null;
  if (!no && !father && !addr) return null;

  return {
    id: `${idPrefix}-${seq}`,
    sl: sl || toBanglaDigits(seq),
    name: name || '—',
    no,
    father,
    mother,
    job,
    dob,
    addr,
    gender: defaults.gender || 'male',
    center: defaults.center,
    area: defaults.area,
    ward: defaults.ward,
    division: defaults.division,
    district: defaults.district,
    upazila: defaults.upazila,
    union: defaults.union,
  };
}

/**
 * O(N) linear-time voter parser.
 * Primary pass matches "নাম:" markers; secondary recovery pass captures any
 * remaining "ভোটার নং:" entries whose "নাম:" label had unusual formatting.
 */
export function parseVoterText(
  rawText: string,
  defaults: {
    gender?: Gender;
    center?: string;
    area?: string;
    ward?: string;
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
    startSeq?: number;
  } = {}
): Voter[] {
  if (!rawText || rawText.length < 10) return [];

  const txt = normalizeBengaliPdfText(rawText)
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/[ ]{2,}/g, ' ');

  const entryStartRe =
    /(?:^|\s|।|,)(?:(?:ক্রমিক\s*(?:নং|নম্বর)?\s*[:ঃ]?\s*)?([০-৯0-9]{1,5})\s*[.।)\-:]?\s*)?(?:ভোটারের\s*)?না\s*ম\s*[:ঃ]/g;
  const starts: { index: number; sl: string; contentStart: number }[] = [];
  let m: RegExpExecArray | null;

  while ((m = entryStartRe.exec(txt)) !== null) {
    const before = txt.slice(Math.max(0, m.index - 22), m.index + m[0].length);
    if (
      /(?:কেন্দ্রের|এলাকার|ইউনিয়নের|ইউনিয়নের|জেলার|উপজেলার|থানার|পিতার|স্বামীর|মাতার)\s*না\s*ম\s*[:ঃ]/.test(
        before
      )
    ) {
      continue;
    }
    starts.push({
      index: m.index,
      sl: (m[1] || '').trim(),
      contentStart: m.index + m[0].length,
    });
  }

  const voters: Voter[] = [];
  const seenNos = new Set<string>();
  const baseId = `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let seq = defaults.startSeq ?? 1;

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1].index : txt.length;
    const block = txt.slice(start.contentStart, end).trim();
    if (!block) continue;

    const v = extractFieldsFromBlock(block, '', start.sl, seq, defaults, baseId);
    if (v) {
      voters.push(v);
      if (v.no) seenNos.add(toEnglishDigits(v.no));
      seq++;
    }
  }

  // Secondary recovery pass: capture any ভোটার নং / NID not yet matched by নাম:
  const voterNoAnchorRe =
    /(?:ভোটার\s*(?:নং|নম্বর|আইডি)|ভোঃ?\s*নং|আইডি\s*(?:নং|নম্বর)?|এনআইডি|Voter\s*No|NID)\s*[:ঃ]?\s*([০-৯0-9][০-৯0-9\s\-]{4,22}[০-৯0-9])/gi;
  let vm: RegExpExecArray | null;
  const uncapturedAnchors: { no: string; idx: number }[] = [];

  while ((vm = voterNoAnchorRe.exec(txt)) !== null) {
    const compactNo = vm[1].replace(/[\s\-]+/g, '');
    if (compactNo.length < 6) continue;
    const normNo = toEnglishDigits(compactNo);
    if (!seenNos.has(normNo)) {
      uncapturedAnchors.push({ no: compactNo, idx: vm.index });
    }
  }

  for (let i = 0; i < uncapturedAnchors.length; i++) {
    const anc = uncapturedAnchors[i];
    const normNo = toEnglishDigits(anc.no);
    if (seenNos.has(normNo)) continue;

    const prevBound = Math.max(0, anc.idx - 140);
    const nextBound =
      i + 1 < uncapturedAnchors.length
        ? Math.min(txt.length, uncapturedAnchors[i + 1].idx - 35)
        : Math.min(txt.length, anc.idx + 240);

    const preSnippet = txt.slice(prevBound, anc.idx).trim();
    const postSnippet = txt.slice(anc.idx, nextBound).trim();

    const cleanPre = preSnippet
      .replace(/^.*(?:জন্ম\s*তারিখ\s*[:ঃ]\s*[০-৯0-9/\-.]+\s*|ঠিকানা\s*[:ঃ][^।]*[।]\s*)/, '')
      .trim();
    const slMatch = cleanPre.match(/(?:^|\s)([০-৯0-9]{1,5})\s*[.।)\-]\s*(.+)$/);
    const recoveredName = (slMatch ? slMatch[2] : cleanPre)
      .replace(/^(?:নাম|ভোটারের\s*নাম)\s*[:ঃ]?\s*/i, '')
      .trim();
    const recoveredSl = slMatch ? slMatch[1] : '';

    const v = extractFieldsFromBlock(
      postSnippet,
      recoveredName,
      recoveredSl,
      seq,
      defaults,
      `${baseId}-rec`
    );
    if (v) {
      voters.push(v);
      seenNos.add(normNo);
      seq++;
    }
  }

  return voters;
}

/**
 * Parses tabular PDF pages (e.g. Excel/Word/Web exported voter tables where
 * rows do NOT repeat "নাম:", "ভোটার নং:", "পিতা:" labels on every row).
 */
function parseTabularLines(
  lineText: string,
  defaults: {
    gender?: Gender;
    center?: string;
    area?: string;
    ward?: string;
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
    startSeq?: number;
  } = {}
): Voter[] {
  const lines = lineText.split('\n');
  const voters: Voter[] = [];
  const baseId = `v-tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let seq = defaults.startSeq ?? 1;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.length < 10) continue;
    if (/ভোটারের\s*নাম.*ভোটার\s*নং|ক্রমিক.*নাম.*পিতা/i.test(rawLine)) continue;

    const idMatch = rawLine.match(/(?:^|\t|\s)([০-৯0-9]{7,17})(?=$|\t|\s)/);
    if (!idMatch) continue;

    const voterNo = idMatch[1];
    const cells = rawLine
      .split('\t')
      .map((c) => c.trim())
      .filter(Boolean);

    let sl = '';
    let name = '';
    let father = '';
    let mother = '';
    let job = '';
    let dob = '';
    let addr = '';

    if (cells.length >= 3) {
      const idCellIdx = cells.findIndex((c) => c.includes(voterNo));
      if (idCellIdx >= 1) {
        if (idCellIdx >= 2 && /^[০-৯0-9]{1,5}[.।)]?$/.test(cells[0])) {
          sl = cells[0].replace(/[.।)]$/, '');
          name = cells.slice(1, idCellIdx).join(' ');
        } else {
          const mSl = cells[0].match(/^([০-৯0-9]{1,5})[.।)\-]\s*(.+)$/);
          if (mSl) {
            sl = mSl[1];
            name = mSl[2];
          } else {
            name = cells.slice(0, idCellIdx).join(' ');
          }
        }
        const rest = cells.slice(idCellIdx + 1);
        father = rest[0] || '';
        mother = rest[1] || '';
        if (rest.length === 3) {
          addr = rest[2];
        } else if (rest.length === 4) {
          if (/[০-৯0-9]{1,2}[/\-][০-৯0-9]{1,2}[/\-][০-৯0-9]{2,4}/.test(rest[2])) {
            dob = rest[2];
          } else {
            job = rest[2];
          }
          addr = rest[3];
        } else if (rest.length >= 5) {
          job = rest[2];
          dob = rest[3];
          addr = rest.slice(4).join(', ');
        }
      } else {
        const afterId = cells.slice(idCellIdx + 1);
        if (idCellIdx === 1 && /^[০-৯0-9]{1,5}[.।)]?$/.test(cells[0])) {
          sl = cells[0].replace(/[.।)]$/, '');
        }
        name = afterId[0] || '';
        father = afterId[1] || '';
        mother = afterId[2] || '';
        addr = afterId.slice(3).join(', ');
      }
    } else {
      const idPos = rawLine.indexOf(voterNo);
      const leftPart = rawLine.slice(0, idPos).trim();
      const rightPart = rawLine.slice(idPos + voterNo.length).trim();
      const mSl = leftPart.match(/^([০-৯0-9]{1,5})[.।)\-\s]+(.+)$/);
      if (mSl) {
        sl = mSl[1];
        name = mSl[2].trim();
      } else {
        name = leftPart;
      }
      const rTokens = rightPart.split(/\s{2,}|\t/).filter(Boolean);
      father = rTokens[0] || '';
      mother = rTokens[1] || '';
      addr = rTokens.slice(2).join(', ');
    }

    name = name.replace(/^(?:নাম|ভোটারের\s*নাম)\s*[:ঃ]?\s*/i, '').trim();
    if (!name || name.length < 2) continue;

    voters.push({
      id: `${baseId}-${seq}`,
      sl: sl || toBanglaDigits(seq),
      name,
      no: voterNo,
      father,
      mother,
      job,
      dob,
      addr,
      gender: defaults.gender || 'male',
      center: defaults.center,
      area: defaults.area,
      ward: defaults.ward,
      division: defaults.division,
      district: defaults.district,
      upazila: defaults.upazila,
      union: defaults.union,
    });
    seq++;
  }

  return voters;
}

interface VisualPdfItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function toVisualItems(
  rawItems: { str?: string; transform?: number[]; width?: number; height?: number }[],
  viewport: pdfjsLib.PageViewport
): VisualPdfItem[] {
  const out: VisualPdfItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    if (!it.str || !it.str.trim() || !it.transform) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, it.transform);
    const x = tx[4];
    const y = tx[5];
    const h = Math.hypot(tx[2], tx[3]) || Math.abs(it.height || 10) || 10;
    const scaleX = Math.hypot(viewport.transform[0], viewport.transform[1]) || 1;
    const w = Math.abs((it.width || 0) * scaleX);
    out.push({ str: it.str, x, y, w, h });
  }
  return out;
}

const FORCE_SPACE_BEFORE_RE =
  /^(?:[০-৯0-9]{1,5}[.।)\-]|নাম|ভোটার|পিতা|স্বামী|মাতা|পেশা|জন্ম|ঠিকানা|েভাট|েভাটার|িপতা|েপশা|িঠকানা|\u00CFভাট|\u00CFভাটার|\u00CFপশা|জ\u02C6h)/;

/**
 * Transitive line-bucketed reading order joiner.
 * Fuses combining marks and pre-base vowel signs without breaking Bengali syllables,
 * while guaranteeing spaces before EC labels and serial numbers.
 */
function joinItemsInReadingOrder(items: VisualPdfItem[]): string {
  if (items.length === 0) return '';

  const byY = [...items].sort((a, b) => a.y - b.y);
  const lines: { baseY: number; avgH: number; items: VisualPdfItem[] }[] = [];

  for (let i = 0; i < byY.length; i++) {
    const item = byY[i];
    const lastLine = lines[lines.length - 1];
    const tol = lastLine ? Math.max(3.2, lastLine.avgH * 0.45) : 4;
    if (lastLine && Math.abs(item.y - lastLine.baseY) <= tol) {
      lastLine.items.push(item);
    } else {
      lines.push({ baseY: item.y, avgH: item.h, items: [item] });
    }
  }

  const lineStrings: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const lineItems = lines[i].items.sort((a, b) => a.x - b.x);
    let s = '';
    for (let j = 0; j < lineItems.length; j++) {
      const cur = lineItems[j];
      if (j === 0) {
        s = cur.str;
      } else {
        const prev = lineItems[j - 1];
        const gap = cur.x - (prev.x + prev.w);
        const spaceThreshold = Math.max(0.8, cur.h * 0.12);
        const tabThreshold = Math.max(11, cur.h * 1.15);
        const curNorm = cur.str.normalize('NFC').trim();
        const prevNorm = prev.str.normalize('NFC');
        const prevEndsSpaceOrPunct = /[\s:ঃ।,]$/.test(prevNorm);

        // Keep pre-base vowel signs (including U+00CF) glued to following consonant,
        // and combining signs glued to preceding consonant
        const isBengaliAttachment =
          /[\u09BF\u09C7\u09C8\u09CD\u00CF]$/.test(prevNorm) ||
          /^[\u09BE-\u09CD\u0981-\u0983\u09BC\u09D7]/.test(curNorm);

        if (isBengaliAttachment && gap < cur.h * 0.6) {
          s += cur.str;
        } else if (gap >= tabThreshold) {
          s += '\t' + cur.str;
        } else if (
          gap >= spaceThreshold ||
          prevEndsSpaceOrPunct ||
          FORCE_SPACE_BEFORE_RE.test(curNorm)
        ) {
          s += ' ' + cur.str;
        } else {
          s += cur.str;
        }
      }
    }
    const trimmed = s.trim();
    if (trimmed) lineStrings.push(trimmed);
  }

  return lineStrings.join('\n');
}

/**
 * Anchor-based column detector: clusters strictly on the LEFT X-coordinates
 * of "ভোটার নং" / "নাম:" anchors (1 per card!) so inflated Bengali font widths
 * or inner field labels never split a single card in half.
 */
function detectColumnSplitXs(items: VisualPdfItem[], pageWidth: number, pageHeight: number): number[] {
  const anchorXs: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.y <= pageHeight * 0.08 || it.y >= pageHeight * 0.96) continue;
    const norm = it.str.normalize('NFC').trim();
    if (/^(?:[০-৯0-9]{1,5}[.।)\-]\s*)?(?:ভোটার\s*নং|েভাটার\s*নং|\u00CFভাটার\s*নং|নাম\s*[:ঃ])/.test(norm)) {
      anchorXs.push(it.x);
    }
  }

  if (anchorXs.length >= 4) {
    const sorted = [...anchorXs].sort((a, b) => a - b);
    const clusters: { sum: number; count: number; minX: number }[] = [];
    for (const x of sorted) {
      const last = clusters[clusters.length - 1];
      if (last && x - last.sum / last.count < 32) {
        last.sum += x;
        last.count++;
      } else {
        clusters.push({ sum: x, count: 1, minX: x });
      }
    }
    const strongCols = clusters.filter((c) => c.count >= 2);
    if (strongCols.length >= 2 && strongCols.length <= 4) {
      return strongCols.slice(1).map((c) => Math.max(0, c.minX - 24));
    }
  }

  // Density-valley fallback
  const widthInt = Math.max(100, Math.ceil(pageWidth));
  const density = new Uint16Array(widthInt);

  const bodyItems = items.filter(
    (it) => it.y > pageHeight * 0.08 && it.y < pageHeight * 0.96 && it.w < pageWidth * 0.42
  );
  const source = bodyItems.length >= 15 ? bodyItems : items.filter((it) => it.w < pageWidth * 0.42);
  if (source.length < 10) return [];

  for (let i = 0; i < source.length; i++) {
    const it = source[i];
    const x0 = Math.max(0, Math.floor(it.x));
    const x1 = Math.min(widthInt - 1, Math.ceil(it.x + Math.max(2, it.w)));
    for (let x = x0; x <= x1; x++) {
      density[x]++;
    }
  }

  const minX = Math.floor(widthInt * 0.18);
  const maxX = Math.floor(widthInt * 0.84);
  const minGutterWidth = Math.max(4, Math.floor(widthInt * 0.008));

  for (const maxAllowedCrossings of [0, 1]) {
    const gutters: { mid: number; len: number }[] = [];
    let gStart = -1;

    for (let x = minX; x <= maxX; x++) {
      if (density[x] <= maxAllowedCrossings) {
        if (gStart === -1) gStart = x;
      } else if (gStart !== -1) {
        const len = x - gStart;
        if (len >= minGutterWidth) {
          gutters.push({ mid: (gStart + x) / 2, len });
        }
        gStart = -1;
      }
    }
    if (gStart !== -1 && maxX - gStart >= minGutterWidth) {
      gutters.push({ mid: (gStart + maxX) / 2, len: maxX - gStart });
    }

    if (gutters.length > 0) {
      const sortedByWidth = [...gutters].sort((a, b) => b.len - a.len);
      const selected: number[] = [];
      for (const g of sortedByWidth) {
        if (selected.every((sx) => Math.abs(sx - g.mid) > pageWidth * 0.18)) {
          selected.push(g.mid);
        }
        if (selected.length >= 3) break;
      }
      return selected.sort((a, b) => a - b);
    }
  }

  return [];
}

function splitByFixedX(items: VisualPdfItem[], splitX: number): string {
  const left: VisualPdfItem[] = [];
  const right: VisualPdfItem[] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].x < splitX) left.push(items[i]);
    else right.push(items[i]);
  }
  return joinItemsInReadingOrder(left) + '\n' + joinItemsInReadingOrder(right);
}

function extractPageTextColumns(
  items: VisualPdfItem[],
  pageWidth: number,
  pageHeight: number
): { headerText: string; bodyColumnText: string; twoColMidText: string; fullWidthText: string } {
  const fullWidthText = joinItemsInReadingOrder(items);
  const topItems = items.filter((it) => it.y <= pageHeight * 0.24);
  const headerText = joinItemsInReadingOrder(topItems);
  const twoColMidText = splitByFixedX(items, pageWidth * 0.5);

  const splitXs = detectColumnSplitXs(items, pageWidth, pageHeight);
  if (splitXs.length === 0) {
    return { headerText, bodyColumnText: fullWidthText, twoColMidText, fullWidthText };
  }

  const colBuckets: VisualPdfItem[][] = Array.from({ length: splitXs.length + 1 }, () => []);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let colIdx = splitXs.length;
    for (let c = 0; c < splitXs.length; c++) {
      if (it.x < splitXs[c]) {
        colIdx = c;
        break;
      }
    }
    colBuckets[colIdx].push(it);
  }

  const bodyColumnText = colBuckets.map((b) => joinItemsInReadingOrder(b)).join('\n');
  return { headerText, bodyColumnText, twoColMidText, fullWidthText };
}

function countRawVoterNumbers(normalizedText: string): number {
  const labeledMatches = normalizedText.match(
    /(?:ভোটার\s*(?:নং|নম্বর|আইডি)|ভোঃ?\s*নং|আইডি\s*(?:নং|নম্বর)?|এনআইডি|Voter\s*No|NID)\s*[:ঃ]?\s*[০-৯0-9]{5,20}/gi
  );
  if (labeledMatches && labeledMatches.length > 0) return labeledMatches.length;

  const idMatches = normalizedText.match(/(?:^|[\s\t])[০-৯0-9]{8,17}(?=$|[\s\t])/gm);
  return idMatches ? idMatches.length : 0;
}

export interface PdfStreamProgress {
  page: number;
  totalPages: number;
  votersFound: number;
  voterNumbersDetected: number;
  currentWard?: string;
  currentCenter?: string;
}

export interface PageMismatchInfo {
  page: number;
  expected: number;
  parsed: number;
}

export interface PdfParseResult {
  voters: Voter[];
  pages: number;
  cancelled: boolean;
  totalVoterNumbersInPdf: number;
  statedTotalInPdf?: number;
  scannedPagesCount: number;
  zeroVoterPages: number[];
  mismatchPages: PageMismatchInfo[];
  sampleUnparsedText?: string;
  pageSamples: { page: number; text: string; voterCount: number }[];
  suspiciousTokens: string[];
  suspiciousPageNumbers: number[];
  suspiciousTokenPages: Record<string, number[]>;
  suspiciousSampleRecords: Array<{
    sl: string;
    name: string;
    father: string;
    mother: string;
    job: string;
    addr: string;
    page?: number;
  }>;
  detectedMeta: {
    center?: string;
    area?: string;
    ward?: string;
    district?: string;
    upazila?: string;
    union?: string;
    centers: string[];
    areas: string[];
    wards: string[];
  };
}

export function isSuspiciousBengaliWord(w: string): boolean {
  if (!w || w.length < 2) return false;
  if (/[\u0000-\u0008\u000B-\u001F\u007F-\u02FF\uE000-\uF8FF\uFFFD]/.test(w)) return true;
  if (/[\u0980-\u09FF]/.test(w) && /[a-zA-Z]/.test(w)) return true;
  if (
    /[\u0980-\u09FF]['"‘’“”†‡¡¤ˆ¨°~^*_=+<>|\\/@#$%&]|['"‘’“”†‡¡¤ˆ¨°~^*_=+<>|\\/@#$%&][\u0980-\u09FF]/.test(
      w
    )
  ) {
    return true;
  }
  if (/^[০-৯]+[\u0985-\u09B9]/.test(w) && !/^[০-৯]+নং/.test(w)) return true;
  if (/^[\u09BE-\u09CC\u09D7\u09CD]/.test(w) || /\u09CD$/.test(w)) return true;
  if (/[\u09BE-\u09CC][\u09BE-\u09CC]/.test(w)) return true;
  return false;
}

export function collectSuspiciousTokens(voters: Voter[], limit = 300): string[] {
  const counts = new Map<string, number>();
  const fields: (keyof Voter)[] = ['name', 'father', 'mother', 'job', 'addr'];
  for (let i = 0; i < voters.length; i++) {
    const v = voters[i];
    for (const f of fields) {
      const val = String(v[f] || '');
      if (!val) continue;
      const words = val.split(/[\s,।()\[\]]+/);
      for (const w of words) {
        if (isSuspiciousBengaliWord(w)) {
          counts.set(w, (counts.get(w) || 0) + 1);
        }
      }
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([token]) => token);
}

export function findSuspiciousWordsInVoter(v: Voter): string[] {
  const found: string[] = [];
  const fields: (keyof Voter)[] = ['name', 'father', 'mother', 'job', 'addr'];
  for (const f of fields) {
    const val = String(v[f] || '');
    if (!val) continue;
    const words = val.split(/[\s,।()\[\]]+/);
    for (const w of words) {
      if (isSuspiciousBengaliWord(w)) found.push(w);
    }
  }
  return found;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function collectUniqueVocabularyWords(voters: Voter[], limit = 1400): string[] {
  const counts = new Map<string, number>();
  const fields: (keyof Voter)[] = ['name', 'father', 'mother', 'job', 'addr'];
  for (let i = 0; i < voters.length; i++) {
    const v = voters[i];
    for (const f of fields) {
      const val = String(v[f] || '');
      if (!val) continue;
      const words = val.split(/[\s,।()\[\]:;]+/);
      for (const w of words) {
        if (!w || w.length < 2) continue;
        if (/^[০-৯0-9/\-.]+$/.test(w)) continue;
        counts.set(w, (counts.get(w) || 0) + 1);
      }
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => {
      const aSusp = isSuspiciousBengaliWord(a[0]) ? 1 : 0;
      const bSusp = isSuspiciousBengaliWord(b[0]) ? 1 : 0;
      if (aSusp !== bSusp) return bSusp - aSusp;
      return b[1] - a[1];
    })
    .slice(0, limit)
    .map(([word]) => word);
}

export function applyTextReplacementsToVoters(
  voters: Voter[],
  replacements: Array<{ find: string; replace: string }>
): { voters: Voter[]; changedRows: number } {
  const validRules = replacements
    .filter((r) => r.find && r.find.length >= 2 && r.find !== r.replace)
    .sort((a, b) => b.find.length - a.find.length)
    .map((r) => {
      const isPureBengali = /^[\u0980-\u09FF]+$/.test(r.find);
      return {
        find: r.find,
        replace: r.replace,
        wordRegex: isPureBengali
          ? new RegExp(`(?<=^|[\\s,।;\\-("'\\[/:])${escapeRegExp(r.find)}(?=$|[\\s,।;\\-)"'\\]/:])`, 'g')
          : null,
      };
    });

  if (validRules.length === 0) return { voters, changedRows: 0 };

  const fields: (keyof Voter)[] = ['name', 'father', 'mother', 'job', 'addr', 'center', 'area'];
  let changedRows = 0;

  const updated = voters.map((v) => {
    let rowModified = false;
    const copy = { ...v };
    for (const f of fields) {
      const cur = copy[f];
      if (typeof cur !== 'string' || !cur) continue;
      let next = cur;
      for (const rule of validRules) {
        if (!next.includes(rule.find)) continue;
        if (rule.wordRegex) {
          next = next.replace(rule.wordRegex, () => rule.replace);
        } else {
          next = next.split(rule.find).join(rule.replace);
        }
      }
      if (next !== cur) {
        (copy[f] as string) = next;
        rowModified = true;
      }
    }
    if (rowModified) changedRows++;
    return rowModified ? copy : v;
  });

  return { voters: updated, changedRows };
}

export async function renderPdfPagesToImages(
  file: File,
  pageNumbers: number[],
  options: { scale?: number; quality?: number } = {}
): Promise<Array<{ page: number; mimeType: 'image/jpeg'; dataBase64: string }>> {
  const uniquePages = Array.from(new Set(pageNumbers.filter((p) => p >= 1))).sort((a, b) => a - b);
  if (uniquePages.length === 0 || typeof document === 'undefined') return [];

  const buf = await file.arrayBuffer();
  let loadingTask = pdfjsLib.getDocument({
    data: buf,
    disableFontFace: false,
    useSystemFonts: true,
  });

  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    doc = await loadingTask.promise;
  } catch {
    loadingTask = pdfjsLib.getDocument({
      data: buf,
      disableFontFace: true,
      useSystemFonts: false,
    });
    doc = await loadingTask.promise;
  }

  const results: Array<{ page: number; mimeType: 'image/jpeg'; dataBase64: string }> = [];
  const scale = options.scale ?? 1.75;
  const quality = options.quality ?? 0.85;

  try {
    for (const pageNum of uniquePages) {
      if (pageNum > doc.numPages) continue;
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        if (dataBase64) {
          results.push({ page: pageNum, mimeType: 'image/jpeg', dataBase64 });
        }
      }
      canvas.width = 0;
      canvas.height = 0;
      try {
        page.cleanup();
      } catch {
        // Ignore
      }
    }
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore
    }
  }

  return results;
}

/**
 * High-speed, non-blocking, page-by-page streaming PDF voter list extractor.
 * Includes automatic EC font glyph repair (Ï, জˆh), visual-order Bengali reordering,
 * Bijoy conversion, anchor-based column splitting, and tabular fallback.
 */
export async function parseVoterPdfStream(
  file: File,
  defaults: {
    gender?: Gender;
    center?: string;
    area?: string;
    ward?: string;
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
  } = {},
  options: {
    onProgress?: (prog: PdfStreamProgress) => void;
    signal?: AbortSignal;
  } = {}
): Promise<PdfParseResult> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: buf,
    disableFontFace: true,
    useSystemFonts: false,
  });
  const doc = await loadingTask.promise;

  const totalPages = doc.numPages;
  const allVoters: Voter[] = [];
  const centersSet = new Set<string>();
  const areasSet = new Set<string>();
  const wardsSet = new Set<string>();

  let pdfCenter = '';
  let pdfArea = '';
  let pdfWard = '';
  let pdfDistrict = '';
  let pdfUpazila = '';
  let pdfUnion = '';
  let statedTotalInPdf: number | undefined;
  let totalVoterNumbersInPdf = 0;
  let scannedPagesCount = 0;
  const zeroVoterPages: number[] = [];
  const mismatchPages: PageMismatchInfo[] = [];
  let sampleUnparsedText: string | undefined;
  const pageSamples: { page: number; text: string; voterCount: number }[] = [];

  const suspiciousPageHits = new Map<number, number>();
  const suspiciousTokenPages: Record<string, number[]> = {};
  const seenBadWordsForSample = new Set<string>();
  const suspiciousSampleRecords: Array<{
    sl: string;
    name: string;
    father: string;
    mother: string;
    job: string;
    addr: string;
    page?: number;
  }> = [];

  const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  try {
    for (let p = 1; p <= totalPages; p++) {
      if (options.signal?.aborted) {
        return {
          voters: allVoters,
          pages: p - 1,
          cancelled: true,
          totalVoterNumbersInPdf,
          statedTotalInPdf,
          scannedPagesCount,
          zeroVoterPages,
          mismatchPages,
          sampleUnparsedText,
          pageSamples,
          suspiciousTokens: collectSuspiciousTokens(allVoters),
          suspiciousPageNumbers: Array.from(suspiciousPageHits.keys()),
          suspiciousTokenPages,
          suspiciousSampleRecords,
          detectedMeta: {
            center: Array.from(centersSet)[0] || pdfCenter || undefined,
            area: Array.from(areasSet)[0] || pdfArea || undefined,
            ward: Array.from(wardsSet)[0] || pdfWard || undefined,
            district: pdfDistrict || undefined,
            upazila: pdfUpazila || undefined,
            union: pdfUnion || undefined,
            centers: Array.from(centersSet),
            areas: Array.from(areasSet),
            wards: Array.from(wardsSet),
          },
        };
      }

      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const visualItems = toVisualItems(
        content.items as { str?: string; transform?: number[]; width?: number; height?: number }[],
        viewport
      );

      try {
        page.cleanup();
      } catch {
        // Ignore cleanup errors
      }

      if (visualItems.length < 4) {
        scannedPagesCount++;
        zeroVoterPages.push(p);
        if (p <= 3) {
          pageSamples.push({
            page: p,
            text: '(সিলেক্টেবল টেক্সট নেই — স্ক্যান করা ছবি পৃষ্ঠা)',
            voterCount: 0,
          });
        }
        if (p === 1 || p % 3 === 0 || p === totalPages) {
          options.onProgress?.({
            page: p,
            totalPages,
            votersFound: allVoters.length,
            voterNumbersDetected: totalVoterNumbersInPdf,
            currentWard: pdfWard || undefined,
            currentCenter: pdfCenter || undefined,
          });
          await yieldToMain();
        }
        continue;
      }

      const { headerText, bodyColumnText, twoColMidText, fullWidthText } = extractPageTextColumns(
        visualItems,
        viewport.width,
        viewport.height
      );

      const normHeader = normalizeBengaliPdfText(headerText);
      const normFull = normalizeBengaliPdfText(fullWidthText);
      const normCol = normalizeBengaliPdfText(bodyColumnText);
      const normTwoCol = normalizeBengaliPdfText(twoColMidText);

      const headerMeta = extractPageHeaderMeta(normHeader, { allowBeforeNumberWard: true });
      const fallbackMeta =
        !headerMeta.center || !headerMeta.ward || !headerMeta.area
          ? extractPageHeaderMeta(normFull, { allowBeforeNumberWard: false })
          : {};

      const foundCenter = headerMeta.center || fallbackMeta.center;
      const foundArea = headerMeta.area || fallbackMeta.area;
      const foundWard = headerMeta.ward || fallbackMeta.ward;
      const foundDistrict = headerMeta.district || fallbackMeta.district;
      const foundUpazila = headerMeta.upazila || fallbackMeta.upazila;
      const foundUnion = headerMeta.union || fallbackMeta.union;
      const foundTotal = headerMeta.statedTotal || fallbackMeta.statedTotal;

      if (foundDistrict && !pdfDistrict) pdfDistrict = foundDistrict;
      if (foundUpazila && !pdfUpazila) pdfUpazila = foundUpazila;
      if (foundUnion && !pdfUnion) pdfUnion = foundUnion;

      if (foundCenter) {
        const hadCenter = Boolean(pdfCenter);
        pdfCenter = foundCenter;
        centersSet.add(foundCenter);
        if (!hadCenter && allVoters.length > 0) {
          for (const prevV of allVoters) {
            if (!prevV.center) prevV.center = foundCenter;
          }
        }
      }
      if (foundArea) {
        const hadArea = Boolean(pdfArea);
        pdfArea = foundArea;
        areasSet.add(foundArea);
        if (!hadArea && allVoters.length > 0) {
          for (const prevV of allVoters) {
            if (!prevV.area) prevV.area = foundArea;
          }
        }
      }
      if (foundWard) {
        const hadWard = Boolean(pdfWard);
        pdfWard = foundWard;
        wardsSet.add(foundWard);
        if (!hadWard && allVoters.length > 0) {
          for (const prevV of allVoters) {
            if (!prevV.ward) prevV.ward = foundWard;
          }
        }
      }
      if (foundTotal && !statedTotalInPdf) {
        statedTotalInPdf = foundTotal;
      }

      const colRawCount = countRawVoterNumbers(normCol);
      const twoColRawCount = countRawVoterNumbers(normTwoCol);
      const fullRawCount = countRawVoterNumbers(normFull);
      const pageRawNoCount = Math.max(colRawCount, twoColRawCount, fullRawCount);
      totalVoterNumbersInPdf += pageRawNoCount;

      const pageDefaults = {
        gender: defaults.gender,
        center: pdfCenter || undefined,
        area: pdfArea || undefined,
        ward: pdfWard || undefined,
        division: defaults.division,
        district: pdfDistrict || defaults.district,
        upazila: pdfUpazila || defaults.upazila,
        union: pdfUnion || defaults.union,
        startSeq: allVoters.length + 1,
      };

      let bestVoters = parseVoterText(normCol, pageDefaults);

      if (bestVoters.length < pageRawNoCount || bestVoters.length === 0) {
        const twoColVoters = parseVoterText(normTwoCol, pageDefaults);
        if (twoColVoters.length > bestVoters.length) {
          bestVoters = twoColVoters;
        }
      }

      if (bestVoters.length < pageRawNoCount || bestVoters.length === 0) {
        const fullWidthVoters = parseVoterText(normFull, pageDefaults);
        if (fullWidthVoters.length > bestVoters.length) {
          bestVoters = fullWidthVoters;
        }
      }

      if (bestVoters.length === 0 || bestVoters.length < Math.floor(pageRawNoCount * 0.5)) {
        const tabularVoters = parseTabularLines(normFull, pageDefaults);
        if (tabularVoters.length > bestVoters.length) {
          bestVoters = tabularVoters;
        }
      }

      if (bestVoters.length === 0) {
        zeroVoterPages.push(p);
        if (!sampleUnparsedText && p >= 2) {
          sampleUnparsedText = normCol.slice(0, 480);
        }
      } else if (pageRawNoCount > 0 && bestVoters.length !== pageRawNoCount) {
        mismatchPages.push({
          page: p,
          expected: pageRawNoCount,
          parsed: bestVoters.length,
        });
      }

      if (p <= 3) {
        pageSamples.push({
          page: p,
          text: normFull.slice(0, 480),
          voterCount: bestVoters.length,
        });
      }

      // Keep voters within each page ordered by their printed serial number (prevents column-jump order like 2073, 2076, 2079...)
      if (bestVoters.length > 1) {
        const numericSls = bestVoters.map((v) => {
          const n = Number(toEnglishDigits(v.sl).replace(/[^0-9]/g, ''));
          return Number.isFinite(n) && n > 0 ? n : NaN;
        });
        const validCount = numericSls.filter((n) => !Number.isNaN(n)).length;
        if (validCount >= Math.ceil(bestVoters.length * 0.8)) {
          const withIdx = bestVoters.map((v, idx) => ({ v, n: numericSls[idx], idx }));
          withIdx.sort((a, b) => {
            if (!Number.isNaN(a.n) && !Number.isNaN(b.n)) return a.n - b.n || a.idx - b.idx;
            if (!Number.isNaN(a.n)) return -1;
            if (!Number.isNaN(b.n)) return 1;
            return a.idx - b.idx;
          });
          bestVoters = withIdx.map((x) => x.v);
        }
      }

      for (let k = 0; k < bestVoters.length; k++) {
        const v = bestVoters[k];
        allVoters.push(v);
        const badWords = findSuspiciousWordsInVoter(v);
        if (badWords.length > 0) {
          suspiciousPageHits.set(p, (suspiciousPageHits.get(p) || 0) + badWords.length);
          for (const bw of badWords) {
            if (!suspiciousTokenPages[bw]) suspiciousTokenPages[bw] = [];
            if (suspiciousTokenPages[bw].length < 3 && !suspiciousTokenPages[bw].includes(p)) {
              suspiciousTokenPages[bw].push(p);
            }
          }
          const hasUnseenBadWord = badWords.some((bw) => !seenBadWordsForSample.has(bw));
          if (hasUnseenBadWord && suspiciousSampleRecords.length < 200) {
            badWords.forEach((bw) => seenBadWordsForSample.add(bw));
            suspiciousSampleRecords.push({
              sl: v.sl,
              name: v.name,
              father: v.father,
              mother: v.mother,
              job: v.job,
              addr: v.addr,
              page: p,
            });
          }
        }
      }

      if (p === 1 || p % 3 === 0 || p === totalPages) {
        options.onProgress?.({
          page: p,
          totalPages,
          votersFound: allVoters.length,
          voterNumbersDetected: totalVoterNumbersInPdf,
          currentWard: pdfWard || undefined,
          currentCenter: pdfCenter || undefined,
        });
        await yieldToMain();
      }
    }
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore destroy errors
    }
  }

  // Fallback to provided campaign defaults ONLY for fields the PDF itself didn't contain
  if ((!pdfCenter && defaults.center) || (!pdfArea && defaults.area) || (!pdfWard && defaults.ward)) {
    for (let i = 0; i < allVoters.length; i++) {
      if (!allVoters[i].center && defaults.center) allVoters[i].center = defaults.center;
      if (!allVoters[i].area && defaults.area) allVoters[i].area = defaults.area;
      if (!allVoters[i].ward && defaults.ward) allVoters[i].ward = defaults.ward;
    }
  }

  const topSuspiciousPages = Array.from(suspiciousPageHits.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([pg]) => pg);

  return {
    voters: allVoters,
    pages: totalPages,
    cancelled: false,
    totalVoterNumbersInPdf,
    statedTotalInPdf,
    scannedPagesCount,
    zeroVoterPages,
    mismatchPages,
    sampleUnparsedText,
    pageSamples,
    suspiciousTokens: collectSuspiciousTokens(allVoters),
    suspiciousPageNumbers: topSuspiciousPages,
    suspiciousTokenPages,
    suspiciousSampleRecords,
    detectedMeta: {
      center: Array.from(centersSet)[0] || pdfCenter || undefined,
      area: Array.from(areasSet)[0] || pdfArea || undefined,
      ward: Array.from(wardsSet)[0] || pdfWard || undefined,
      district: pdfDistrict || undefined,
      upazila: pdfUpazila || undefined,
      union: pdfUnion || undefined,
      centers: Array.from(centersSet),
      areas: Array.from(areasSet),
      wards: Array.from(wardsSet),
    },
  };
}

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, string>[];
  suggestedMapping: Partial<Record<keyof Voter, string>>;
}

const HEADER_HINTS: Record<keyof Voter, string[]> = {
  id: ['id'],
  sl: ['sl', 'serial', 'ক্রমিক', 'সিরিয়াল', 'নং'],
  name: ['name', 'নাম', 'ভোটারের নাম', 'voter name'],
  no: ['no', 'nid', 'voter no', 'ভোটার নং', 'ভোটার নম্বর', 'আইডি'],
  father: ['father', 'husband', 'পিতা', 'স্বামী', 'পিতার নাম'],
  mother: ['mother', 'মাতা', 'মাতার নাম'],
  job: ['job', 'occupation', 'profession', 'পেশা'],
  dob: ['dob', 'birth', 'জন্ম', 'জন্ম তারিখ'],
  addr: ['addr', 'address', 'ঠিকানা', 'গ্রাম'],
  gender: ['gender', 'sex', 'লিঙ্গ'],
  center: ['center', 'কেন্দ্র', 'ভোট কেন্দ্র'],
  area: ['area', 'এলাকা', 'ভোটার এলাকা'],
  ward: ['ward', 'ওয়ার্ড', 'ওয়ার্ড'],
  division: ['division', 'বিভাগ'],
  district: ['district', 'জেলা'],
  upazila: ['upazila', 'thana', 'উপজেলা', 'থানা'],
  union: ['union', 'pourashava', 'ইউনিয়ন', 'ইউনিয়ন', 'পৌরসভা'],
};

export async function parseSpreadsheetFile(file: File): Promise<ParsedSpreadsheet> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const rows: Record<string, string>[] = json.map((r) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      out[String(k).trim()] = String(v ?? '').trim();
    }
    return out;
  });

  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const suggestedMapping: Partial<Record<keyof Voter, string>> = {};

  for (const field of Object.keys(HEADER_HINTS) as (keyof Voter)[]) {
    if (field === 'id') continue;
    const hints = HEADER_HINTS[field];
    const matched = headers.find((h) => {
      const low = h.toLowerCase();
      return hints.some((hint) => low === hint || low.includes(hint));
    });
    if (matched) suggestedMapping[field] = matched;
  }

  return { headers, rows, suggestedMapping };
}

export function mapSpreadsheetRowsToVoters(
  rows: Record<string, string>[],
  mapping: Partial<Record<keyof Voter, string>>,
  defaults: {
    gender?: Gender;
    center?: string;
    area?: string;
    ward?: string;
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
  } = {}
): Voter[] {
  const baseTime = Date.now();
  return rows
    .map((r, idx): Voter | null => {
      const name = mapping.name ? r[mapping.name] : '';
      const no = mapping.no ? r[mapping.no] : '';
      if (!name && !no) return null;

      const rawGender = (mapping.gender ? r[mapping.gender] : '').toLowerCase();
      let gender: Gender = defaults.gender || 'male';
      if (rawGender.includes('f') || rawGender.includes('মহিলা') || rawGender.includes('নারী')) {
        gender = 'female';
      } else if (rawGender.includes('m') || rawGender.includes('পুরুষ')) {
        gender = 'male';
      }

      return {
        id: `v-xl-${baseTime}-${idx}`,
        sl: (mapping.sl ? r[mapping.sl] : '') || toBanglaDigits(idx + 1),
        name,
        no,
        father: mapping.father ? r[mapping.father] : '',
        mother: mapping.mother ? r[mapping.mother] : '',
        job: mapping.job ? r[mapping.job] : '',
        dob: mapping.dob ? r[mapping.dob] : '',
        addr: mapping.addr ? r[mapping.addr] : '',
        gender,
        center: (mapping.center ? r[mapping.center] : '') || defaults.center,
        area: (mapping.area ? r[mapping.area] : '') || defaults.area,
        ward: (mapping.ward ? r[mapping.ward] : '') || defaults.ward,
        division: (mapping.division ? r[mapping.division] : '') || defaults.division,
        district: (mapping.district ? r[mapping.district] : '') || defaults.district,
        upazila: (mapping.upazila ? r[mapping.upazila] : '') || defaults.upazila,
        union: (mapping.union ? r[mapping.union] : '') || defaults.union,
      };
    })
    .filter((v): v is Voter => v !== null);
}

export function downloadSampleExcelTemplate() {
  const sample = [
    {
      ক্রমিক: '০০১',
      নাম: 'মোঃ রফিকুল ইসলাম',
      'ভোটার নং': '১৯২৯৫০০০০০১০১',
      পিতা: 'আব্দুল করিম',
      মাতা: 'রহিমা খাতুন',
      পেশা: 'কৃষক',
      'জন্ম তারিখ': '০১/০৮/১৯৮৫',
      ঠিকানা: 'বড়কান্দা, ২নং ওয়ার্ড',
      লিঙ্গ: 'পুরুষ',
      'ভোট কেন্দ্র': 'বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়',
      ওয়ার্ড: '০২',
    },
    {
      ক্রমিক: '০০২',
      নাম: 'মোসাঃ আয়েশা বেগম',
      'ভোটার নং': '১৯২৯৫০০০০০১০২',
      পিতা: 'মোঃ জসিম উদ্দিন',
      মাতা: 'সালমা বেগম',
      পেশা: 'গৃহিণী',
      'জন্ম তারিখ': '১২/০৪/১৯৯০',
      ঠিকানা: 'বড়কান্দা, ২নং ওয়ার্ড',
      লিঙ্গ: 'মহিলা',
      'ভোট কেন্দ্র': 'বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়',
      ওয়ার্ড: '০২',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Voters');
  XLSX.writeFile(wb, 'voter-list-template.xlsx');
}

export function exportVotersToExcel(voters: Voter[], filename = 'voter-list-export.xlsx') {
  const rows = voters.map((v) => ({
    ক্রমিক: v.sl,
    নাম: v.name,
    'ভোটার নং': v.no,
    পিতা: v.father,
    মাতা: v.mother,
    পেশা: v.job,
    'জন্ম তারিখ': v.dob,
    ঠিকানা: v.addr,
    লিঙ্গ: v.gender === 'female' ? 'মহিলা' : v.gender === 'male' ? 'পুরুষ' : 'অন্যান্য',
    'ভোট কেন্দ্র': v.center || '',
    এলাকা: v.area || '',
    ওয়ার্ড: v.ward || '',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Voters');
  XLSX.writeFile(wb, filename);
}

export function generateDemoVoters(): Voter[] {
  const namesMale = [
    'মোঃ রফিকুল ইসলাম',
    'শ্রী সঞ্জীবন বাবু',
    'মোঃ কামাল হোসেন',
    'আব্দুর রহিম উদ্দিন',
    'মোঃ জসিম উদ্দিন',
    'মোঃ মিজানুর রহমান',
    'হাজী আব্দুল মালেক',
    'মোঃ সাইফুল ইসলাম',
    'মোঃ আনোয়ার হোসেন',
    'শ্রী প্রণব কুমার দাস',
    'মোঃ তারিকুল ইসলাম',
    'মোঃ শাহীন আলম',
  ];
  const namesFemale = [
    'মোসাঃ আয়েশা বেগম',
    'ফাতেমা খাতুন',
    'মোসাঃ সালমা আক্তার',
    'রোকসানা পারভীন',
    'শ্রীমতি মিনা রানী',
    'মোসাঃ নাজমা বেগম',
    'হালিমা খাতুন',
    'মোসাঃ তাসলিমা আক্তার',
    'মোসাঃ শিরিন সুলতানা',
    'মোসাঃ বিলকিস বেগম',
  ];
  const fathers = ['আব্দুল করিম', 'হাবিবুর রহমান', 'মজিবুর রহমান', 'নূরুল ইসলাম', 'সামসুল হক', 'রমজান আলী'];
  const mothers = ['রহিমা খাতুন', 'আমেনা বেগম', 'জরিনা খাতুন', 'সাজেদা বেগম', 'মনোয়ারা বেগম'];
  const jobsMale = ['কৃষক', 'ব্যবসায়ী', 'চাকুরীজীবী', 'শিক্ষক', 'প্রবাসী'];

  const list: Voter[] = [];
  let sl = 1;
  namesMale.forEach((n, idx) => {
    list.push({
      id: `demo-m-${idx}`,
      sl: toBanglaDigits(String(sl).padStart(3, '0')),
      name: n,
      no: toBanglaDigits(`1929500010${10 + idx}`),
      father: fathers[idx % fathers.length],
      mother: mothers[idx % mothers.length],
      job: jobsMale[idx % jobsMale.length],
      dob: toBanglaDigits(`${10 + (idx % 18)}/0${1 + (idx % 8)}/${1975 + idx}`),
      addr: `দক্ষিণপাড়া, বড়কান্দা, ${idx < 6 ? '০১' : '০২'}নং ওয়ার্ড`,
      gender: 'male',
      center: 'বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়',
      area: 'বড়কান্দা দক্ষিণপাড়া',
      ward: idx < 6 ? '০১' : '০২',
      division: 'চট্টগ্রাম বিভাগ',
      district: 'কুমিল্লা',
      upazila: 'মেঘনা',
      union: 'বড়কান্দা',
    });
    sl++;
  });

  namesFemale.forEach((n, idx) => {
    list.push({
      id: `demo-f-${idx}`,
      sl: toBanglaDigits(String(sl).padStart(3, '0')),
      name: n,
      no: toBanglaDigits(`1929500020${10 + idx}`),
      father: fathers[(idx + 2) % fathers.length],
      mother: mothers[(idx + 1) % mothers.length],
      job: 'গৃহিণী',
      dob: toBanglaDigits(`${12 + (idx % 15)}/0${2 + (idx % 7)}/${1980 + idx}`),
      addr: `উত্তরপাড়া, বড়কান্দা, ${idx < 5 ? '০১' : '০২'}নং ওয়ার্ড`,
      gender: 'female',
      center: 'বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়',
      area: 'বড়কান্দা উত্তরপাড়া',
      ward: idx < 5 ? '০১' : '০২',
      division: 'চট্টগ্রাম বিভাগ',
      district: 'কুমিল্লা',
      upazila: 'মেঘনা',
      union: 'বড়কান্দা',
    });
    sl++;
  });

  return list;
}
