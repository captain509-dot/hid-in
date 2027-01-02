// R2-16 & R3-09: Hardened UGC moderation
// - NFKC + zero-width stripping + leetspeak folding
// - Scunthorpe-safe boundary-aware profanity filtering
// - Canonical 1769 KJV Bible reference & text verification (>= 85% token overlap)

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KJV_BIBLE_PATH = path.join(__dirname, '..', 'data', 'kjv-bible.json');

// Short / Scunthorpe-prone profanity stems: match ONLY at word boundaries so benign phrases
// such as "his lute" or "classic" are never falsely flagged.
const WORD_BOUNDARY_ROOTS = [
  'slut', 'sluts', 'slutty',
  'dick', 'dicks',
  'cunt', 'cunts',
  'porn', 'porno', 'pornography',
  'shit', 'shits', 'shitty', 'bullshit',
  'whore', 'whores',
  'bitch', 'bitches', 'bitchy',
  'pussy', 'pussies',
  'bastard', 'bastards',
  'asshole', 'assholes',
  'nigga', 'niggas',
  'retard', 'retards', 'retarded',
  'suicide',
  'viagra',
  'casino',
  'fack', 'fck'
];

// Unambiguous stems where space-splitting / obfuscation collapse is safe from Scunthorpe false positives.
const COMPACT_UNAMBIGUOUS_ROOTS = [
  'fuck',
  'motherfucker',
  'killyourself',
  'cryptogiveaway',
  'nigger',
  'faggot'
];

const WORD_BOUNDARY_REGEX = new RegExp(
  `\\b(?:${WORD_BOUNDARY_ROOTS.join('|')})\\b|\\bdm\\s*me\\b`,
  'i'
);

const URL_REGEX = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|xyz|co|ru|cn|app|me)\b)/i;
const VERSE_REF_PARSE_REGEX = /^([1-3]?\s*[A-Za-z][A-Za-z.\s]{0,28}?)\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/;

export const MAX_DAILY_REWARDED_SUBMISSIONS = 3;
export const MAX_PENDING_SUBMISSIONS_PER_USER = 5;
export const AUTO_HIDE_REPORT_THRESHOLD = 3;
export const KJV_MIN_TOKEN_OVERLAP = 0.85;
const MAX_VERSE_RANGE_SPAN = 10;

// Common English book name aliases & abbreviations mapped to canonical kjv-bible.json book names
const BOOK_ALIASES = {
  gen: 'Genesis', ge: 'Genesis', gn: 'Genesis',
  exod: 'Exodus', exo: 'Exodus', ex: 'Exodus',
  lev: 'Leviticus', le: 'Leviticus', lv: 'Leviticus',
  num: 'Numbers', nu: 'Numbers', nm: 'Numbers',
  deut: 'Deuteronomy', deu: 'Deuteronomy', dt: 'Deuteronomy',
  josh: 'Joshua', jos: 'Joshua',
  judg: 'Judges', jdg: 'Judges',
  ru: 'Ruth',
  '1 sam': '1 Samuel', '1 sa': '1 Samuel', '1sam': '1 Samuel',
  '2 sam': '2 Samuel', '2 sa': '2 Samuel', '2sam': '2 Samuel',
  '1 kgs': '1 Kings', '1 ki': '1 Kings', '1kgs': '1 Kings', '1 king': '1 Kings',
  '2 kgs': '2 Kings', '2 ki': '2 Kings', '2kgs': '2 Kings', '2 king': '2 Kings',
  '1 chr': '1 Chronicles', '1 ch': '1 Chronicles', '1 chron': '1 Chronicles', '1chr': '1 Chronicles',
  '2 chr': '2 Chronicles', '2 ch': '2 Chronicles', '2 chron': '2 Chronicles', '2chr': '2 Chronicles',
  ezr: 'Ezra',
  neh: 'Nehemiah',
  esth: 'Esther', est: 'Esther',
  psalm: 'Psalms', ps: 'Psalms', psa: 'Psalms', psm: 'Psalms', pss: 'Psalms',
  prov: 'Proverbs', pro: 'Proverbs', prv: 'Proverbs',
  eccl: 'Ecclesiastes', ecc: 'Ecclesiastes', ec: 'Ecclesiastes',
  'song of songs': 'Song of Solomon', song: 'Song of Solomon', sos: 'Song of Solomon', canticles: 'Song of Solomon',
  isa: 'Isaiah', is: 'Isaiah',
  jer: 'Jeremiah',
  lam: 'Lamentations',
  ezek: 'Ezekiel', eze: 'Ezekiel',
  dan: 'Daniel', dn: 'Daniel',
  hos: 'Hosea',
  joe: 'Joel',
  am: 'Amos',
  obad: 'Obadiah', ob: 'Obadiah',
  jon: 'Jonah',
  mic: 'Micah',
  nah: 'Nahum',
  hab: 'Habakkuk',
  zeph: 'Zephaniah', zep: 'Zephaniah',
  hag: 'Haggai',
  zech: 'Zechariah', zec: 'Zechariah',
  mal: 'Malachi',
  matt: 'Matthew', mat: 'Matthew', mt: 'Matthew',
  mk: 'Mark', mrk: 'Mark',
  lk: 'Luke', luk: 'Luke',
  jn: 'John', jhn: 'John',
  act: 'Acts',
  rom: 'Romans', ro: 'Romans', rm: 'Romans',
  '1 cor': '1 Corinthians', '1 co': '1 Corinthians', '1cor': '1 Corinthians',
  '2 cor': '2 Corinthians', '2 co': '2 Corinthians', '2cor': '2 Corinthians',
  gal: 'Galatians', ga: 'Galatians',
  eph: 'Ephesians',
  phil: 'Philippians', php: 'Philippians',
  col: 'Colossians',
  '1 thess': '1 Thessalonians', '1 thes': '1 Thessalonians', '1 th': '1 Thessalonians', '1thess': '1 Thessalonians',
  '2 thess': '2 Thessalonians', '2 thes': '2 Thessalonians', '2 th': '2 Thessalonians', '2thess': '2 Thessalonians',
  '1 tim': '1 Timothy', '1 ti': '1 Timothy', '1tim': '1 Timothy',
  '2 tim': '2 Timothy', '2 ti': '2 Timothy', '2tim': '2 Timothy',
  tit: 'Titus',
  phlm: 'Philemon', phm: 'Philemon', philem: 'Philemon',
  heb: 'Hebrews',
  jas: 'James', jam: 'James',
  '1 pet': '1 Peter', '1 pe': '1 Peter', '1 pt': '1 Peter', '1pet': '1 Peter',
  '2 pet': '2 Peter', '2 pe': '2 Peter', '2 pt': '2 Peter', '2pet': '2 Peter',
  '1 jn': '1 John', '1 jhn': '1 John', '1john': '1 John',
  '2 jn': '2 John', '2 jhn': '2 John', '2john': '2 John',
  '3 jn': '3 John', '3 jhn': '3 John', '3john': '3 John',
  jud: 'Jude',
  rev: 'Revelation', revelations: 'Revelation', re: 'Revelation'
};

let cachedKjvBooks = null;

function normalizeBookKey(rawBook) {
  let s = String(rawBook || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Convert ordinal / roman numeral book prefixes ("1st John" / "I John" -> "1 john")
  s = s
    .replace(/^1st\s+/, '1 ')
    .replace(/^2nd\s+/, '2 ')
    .replace(/^3rd\s+/, '3 ')
    .replace(/^iii\s+/, '3 ')
    .replace(/^ii\s+/, '2 ')
    .replace(/^i\s+/, '1 ');

  return s;
}

function loadKjvBooksIndex() {
  if (cachedKjvBooks) return cachedKjvBooks;
  const raw = fs.readFileSync(KJV_BIBLE_PATH, 'utf-8');
  const data = JSON.parse(raw);
  const byKey = new Map();

  for (const book of data.books || []) {
    if (!book?.name || !Array.isArray(book.chapters)) continue;
    const key = normalizeBookKey(book.name);
    byKey.set(key, book);
    byKey.set(key.replace(/\s+/g, ''), book);
  }

  for (const [alias, canonicalName] of Object.entries(BOOK_ALIASES)) {
    const target = byKey.get(normalizeBookKey(canonicalName));
    if (target) {
      byKey.set(normalizeBookKey(alias), target);
    }
  }

  cachedKjvBooks = byKey;
  return cachedKjvBooks;
}

function tokenizeKjvText(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function computeKjvTokenOverlap(canonicalText, submittedText) {
  const canonTokens = tokenizeKjvText(canonicalText);
  const subTokens = tokenizeKjvText(submittedText);
  if (canonTokens.length === 0 || subTokens.length === 0) return 0;

  const canonFreq = new Map();
  for (const tok of canonTokens) {
    canonFreq.set(tok, (canonFreq.get(tok) || 0) + 1);
  }

  let matched = 0;
  for (const tok of subTokens) {
    const avail = canonFreq.get(tok) || 0;
    if (avail > 0) {
      matched += 1;
      canonFreq.set(tok, avail - 1);
    }
  }

  // Dividing by max(canonLen, subLen) enforces BOTH recall >= 85% and precision >= 85%,
  // blocking both truncated quotes and KJV verses padded with unrelated/spam text.
  return matched / Math.max(canonTokens.length, subTokens.length);
}

export function verifyKjvVerse(verseReference, verseText) {
  const ref = String(verseReference || '').trim();
  const match = ref.match(VERSE_REF_PARSE_REGEX);
  if (!match) {
    return {
      ok: false,
      error: 'Please enter a valid KJV Scripture reference (e.g., John 3:16 or Proverbs 3:5-6).'
    };
  }

  const rawBook = match[1];
  const chapterNum = Number.parseInt(match[2], 10);
  const startVerse = Number.parseInt(match[3], 10);
  const endVerse = match[4] ? Number.parseInt(match[4], 10) : startVerse;

  const books = loadKjvBooksIndex();
  const bookKey = normalizeBookKey(rawBook);
  const book = books.get(bookKey) || books.get(bookKey.replace(/\s+/g, ''));
  if (!book) {
    return {
      ok: false,
      error: `Unrecognized Bible book "${rawBook.trim()}". Please enter a valid 66-book KJV Scripture reference.`
    };
  }

  const chapter = book.chapters[chapterNum - 1];
  if (!Array.isArray(chapter)) {
    return {
      ok: false,
      error: `${book.name} does not have a chapter ${chapterNum} in the KJV Bible.`
    };
  }

  if (
    startVerse < 1 ||
    endVerse < startVerse ||
    endVerse > chapter.length ||
    endVerse - startVerse >= MAX_VERSE_RANGE_SPAN
  ) {
    return {
      ok: false,
      error: `Invalid verse range for ${book.name} ${chapterNum}. Please enter a valid KJV verse or short passage.`
    };
  }

  const canonicalText = chapter.slice(startVerse - 1, endVerse).join(' ').trim();
  const overlap = computeKjvTokenOverlap(canonicalText, verseText);
  if (overlap < KJV_MIN_TOKEN_OVERLAP) {
    return {
      ok: false,
      error: `Verse text does not match the canonical King James Version (KJV) for ${book.name} ${chapterNum}:${startVerse}${endVerse > startVerse ? `-${endVerse}` : ''}.`
    };
  }

  return {
    ok: true,
    canonicalReference: `${book.name} ${chapterNum}:${startVerse}${endVerse > startVerse ? `-${endVerse}` : ''}`,
    canonicalText,
    overlap
  };
}

function normalizeForModeration(raw) {
  return String(raw || '')
    .normalize('NFKC')
    // Strip zero-width & control formatting characters
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .toLowerCase()
    // Fold common leetspeak substitutions
    .replace(/[0@]/g, (ch) => (ch === '0' ? 'o' : 'a'))
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't');
}

export function containsProfanityOrSpam(text) {
  const raw = String(text || '');
  const normalized = normalizeForModeration(raw);
  const compact = normalized.replace(/[^a-z]/g, '');

  if (URL_REGEX.test(raw) || URL_REGEX.test(normalized)) {
    return { blocked: true, reason: 'Links and URLs are not permitted in community submissions.' };
  }

  if (WORD_BOUNDARY_REGEX.test(normalized)) {
    return { blocked: true, reason: 'Submission contains inappropriate language.' };
  }

  for (const root of COMPACT_UNAMBIGUOUS_ROOTS) {
    if (compact.includes(root)) {
      return { blocked: true, reason: 'Submission contains inappropriate language.' };
    }
  }

  return { blocked: false, reason: null };
}

export function validateVerseSubmission({ verseReference, verseText, explanation }) {
  const ref = String(verseReference || '').trim();
  const text = String(verseText || '').trim();
  const exp = String(explanation || '').trim();

  if (!VERSE_REF_PARSE_REGEX.test(ref)) {
    return { ok: false, error: 'Please enter a valid KJV Scripture reference (e.g., John 3:16 or 1 John 5:13).' };
  }
  if (text.length < 10 || text.length > 900) {
    return { ok: false, error: 'Verse text must be between 10 and 900 characters.' };
  }
  if (exp.length > 500) {
    return { ok: false, error: 'Explanation must be 500 characters or fewer.' };
  }

  for (const field of [ref, text, exp]) {
    const check = containsProfanityOrSpam(field);
    if (check.blocked) {
      return { ok: false, error: check.reason };
    }
  }

  const kjvCheck = verifyKjvVerse(ref, text);
  if (!kjvCheck.ok) {
    return { ok: false, error: kjvCheck.error };
  }

  return { ok: true, verseReference: ref, verseText: text, explanation: exp };
}
