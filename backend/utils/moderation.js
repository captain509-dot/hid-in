// R2-16: Hardened UGC moderation (NFKC + zero-width stripping + leetspeak folding + stem matching)

const BLOCKED_ROOTS = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy',
  'slut', 'whore', 'nigger', 'nigga', 'faggot', 'retard', 'killyourself',
  'suicide', 'porn', 'viagra', 'casino', 'cryptogiveaway', 'dmme'
];

const URL_REGEX = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|xyz|co|ru|cn|app|me)\b)/i;
const VERSE_REF_REGEX = /^[1-3]?\s?[A-Za-z][A-Za-z.\s]{1,28}\s+\d{1,3}:\d{1,3}(?:\s*[-–]\s*\d{1,3})?$/;

export const MAX_DAILY_REWARDED_SUBMISSIONS = 3;
export const MAX_PENDING_SUBMISSIONS_PER_USER = 5;
export const AUTO_HIDE_REPORT_THRESHOLD = 3;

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
  for (const root of BLOCKED_ROOTS) {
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

  if (!VERSE_REF_REGEX.test(ref)) {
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

  return { ok: true, verseReference: ref, verseText: text, explanation: exp };
}
