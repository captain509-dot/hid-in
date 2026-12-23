// Lazy loader & verse lookup for the complete 66-book 1769 King James Version Bible
// Bundled at /kjv-bible.json (works 100% offline on web & Capacitor Android APK).

import { ALL_VERSES } from './seedCurriculum.js';

let cachedBible = null;
let loadPromise = null;
let verseByIdCache = null;
let verseByRefCache = null;

export function normalizeRefKey(ref) {
  return String(ref || '')
    .trim()
    .toLowerCase()
    .replace(/^psalm\s+/, 'psalms ')
    .replace(/\s+/g, ' ');
}

export function makeKjvVerseId(bookName, chapter, verseNumber) {
  const ref = `${bookName} ${chapter}:${verseNumber}`;
  return ref
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Map existing built-in verses by normalized reference so progress stays unified
// across Soul Winning, Whole Book tracks, Review Deck, and Custom Courses.
const EXISTING_BY_REF = new Map();
const EXISTING_BY_ID = new Map();
for (const v of ALL_VERSES) {
  if (!v || !v.id) continue;
  EXISTING_BY_ID.set(v.id, v);
  if (v.reference) {
    const key = normalizeRefKey(v.reference);
    if (!EXISTING_BY_REF.has(key)) {
      EXISTING_BY_REF.set(key, v);
    }
  }
}

export function buildKjvVerseObject(bookName, chapterNum, verseNum, text, testament = null) {
  const reference = `${bookName} ${chapterNum}:${verseNum}`;
  const existing = EXISTING_BY_REF.get(normalizeRefKey(reference));
  const id = existing ? existing.id : makeKjvVerseId(bookName, chapterNum, verseNum);

  return {
    id,
    reference,
    text: String(text || '').trim(),
    topic: `${bookName} Chapter ${chapterNum}`,
    book: bookName,
    chapter: Number(chapterNum),
    verseNumber: Number(verseNum),
    ...(testament ? { testament } : {})
  };
}

export async function loadKjvBible() {
  if (cachedBible) return cachedBible;
  if (loadPromise) return loadPromise;

  const candidateUrls = ['./kjv-bible.json', '/kjv-bible.json'];

  loadPromise = (async () => {
    let lastError = null;
    for (const url of candidateUrls) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && Array.isArray(data.books) && data.books.length > 0) {
          cachedBible = data;
          buildLookupIndexes(data);
          return cachedBible;
        }
      } catch (err) {
        lastError = err;
      }
    }
    loadPromise = null;
    throw lastError || new Error('Could not load KJV Bible dataset');
  })();

  return loadPromise;
}

function buildLookupIndexes(data) {
  const byId = new Map(EXISTING_BY_ID);
  const byRef = new Map(EXISTING_BY_REF);

  for (const book of data.books || []) {
    const chapters = book.chapters || [];
    for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
      const chNum = cIdx + 1;
      const verses = chapters[cIdx] || [];
      for (let vIdx = 0; vIdx < verses.length; vIdx++) {
        const vNum = vIdx + 1;
        const vObj = buildKjvVerseObject(book.name, chNum, vNum, verses[vIdx], book.testament);
        const canonicalId = makeKjvVerseId(book.name, chNum, vNum);
        if (!byId.has(vObj.id)) byId.set(vObj.id, vObj);
        if (!byId.has(canonicalId)) byId.set(canonicalId, vObj);
        const refKey = normalizeRefKey(vObj.reference);
        if (!byRef.has(refKey)) byRef.set(refKey, vObj);
      }
    }
  }

  verseByIdCache = byId;
  verseByRefCache = byRef;
}

export function getCachedKjvBible() {
  return cachedBible;
}

export function resolveVerseByIdSync(verseId, extraVerses = []) {
  if (!verseId) return null;
  if (EXISTING_BY_ID.has(verseId)) return EXISTING_BY_ID.get(verseId);
  if (verseByIdCache && verseByIdCache.has(verseId)) return verseByIdCache.get(verseId);
  for (const v of extraVerses) {
    if (v && v.id === verseId) return v;
  }
  return null;
}

export function resolveVerseByRefSync(reference, extraVerses = []) {
  const key = normalizeRefKey(reference);
  if (!key) return null;
  if (EXISTING_BY_REF.has(key)) return EXISTING_BY_REF.get(key);
  if (verseByRefCache && verseByRefCache.has(key)) return verseByRefCache.get(key);
  for (const v of extraVerses) {
    if (v && normalizeRefKey(v.reference) === key) return v;
  }
  return null;
}

export function getBookChapterVerses(bibleData, bookName, chapterNumber) {
  if (!bibleData || !Array.isArray(bibleData.books)) return [];
  const book = bibleData.books.find(b => b.name === bookName);
  if (!book) return [];
  const chVerses = book.chapters?.[chapterNumber - 1];
  if (!Array.isArray(chVerses)) return [];
  return chVerses.map((text, idx) =>
    buildKjvVerseObject(book.name, chapterNumber, idx + 1, text, book.testament)
  );
}
