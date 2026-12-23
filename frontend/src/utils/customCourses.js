// Custom Course builder: turns user-selected verses + optional Learned & Hard recap pools
// into a full Study Track (sections of 2-4 verses, Stages 1-3 + Section Final Exam).

import { normalizeRefKey } from '../data/kjvBible.js';

export function splitVersesIntoSections(verses, target = 3, minSize = 2, maxSize = 4) {
  const list = Array.isArray(verses) ? verses.filter(Boolean) : [];
  const total = list.length;
  if (total === 0) return [];
  if (total <= maxSize) return [list];

  let numUnits = Math.round(total / target);
  if (numUnits < 2) numUnits = 2;
  while (total / numUnits > maxSize) {
    numUnits += 1;
  }
  while (numUnits > 1 && Math.floor(total / numUnits) < minSize) {
    numUnits -= 1;
  }

  const sections = [];
  const baseSize = Math.floor(total / numUnits);
  const remainder = total % numUnits;
  let start = 0;
  for (let i = 0; i < numUnits; i++) {
    const size = baseSize + (i < remainder ? 1 : 0);
    sections.push(list.slice(start, start + size));
    start += size;
  }
  return sections;
}

export function dedupeVerses(verses) {
  const out = [];
  const seenIds = new Set();
  const seenRefs = new Set();
  for (const v of verses || []) {
    if (!v || !v.reference || !v.text) continue;
    const idKey = String(v.id || '').toLowerCase();
    const refKey = normalizeRefKey(v.reference);
    if ((idKey && seenIds.has(idKey)) || (refKey && seenRefs.has(refKey))) continue;
    if (idKey) seenIds.add(idKey);
    if (refKey) seenRefs.add(refKey);
    out.push({
      id: v.id || refKey.replace(/[^a-z0-9]+/g, '-'),
      reference: v.reference,
      text: v.text,
      topic: v.topic || (v.book && v.chapter ? `${v.book} Chapter ${v.chapter}` : 'Custom Course'),
      book: v.book || parseBookFromRef(v.reference),
      chapter: v.chapter != null ? Number(v.chapter) : parseChapterFromRef(v.reference),
      verseNumber: v.verseNumber != null ? Number(v.verseNumber) : parseVerseNumFromRef(v.reference),
      ...(v.testament ? { testament: v.testament } : {}),
      ...(v.recapSource ? { recapSource: v.recapSource } : {})
    });
  }
  return out;
}

function parseBookFromRef(ref) {
  const m = String(ref || '').trim().match(/^(.+?)\s+\d+:\d+/);
  return m ? m[1].trim() : '';
}

function parseChapterFromRef(ref) {
  const m = String(ref || '').trim().match(/\s+(\d+):\d+/);
  return m ? Number(m[1]) : null;
}

function parseVerseNumFromRef(ref) {
  const m = String(ref || '').trim().match(/:(\d+)/);
  return m ? Number(m[1]) : null;
}

export function suggestCustomCourseTitle(selectedVerses = []) {
  const list = dedupeVerses(selectedVerses);
  if (list.length === 0) return 'My Custom Course';
  if (list.length === 1) return list[0].reference;

  const uniqueBooks = Array.from(new Set(list.map(v => v.book).filter(Boolean)));
  if (uniqueBooks.length === 1) {
    const chapters = Array.from(new Set(list.map(v => v.chapter).filter(c => c != null)));
    if (chapters.length === 1) {
      const nums = list.map(v => v.verseNumber).filter(n => n != null);
      if (nums.length === list.length) {
        const minV = Math.min(...nums);
        const maxV = Math.max(...nums);
        return `${uniqueBooks[0]} ${chapters[0]}:${minV === maxV ? minV : `${minV}-${maxV}`}`;
      }
      return `${uniqueBooks[0]} Chapter ${chapters[0]}`;
    }
    return `${uniqueBooks[0]} Study (${list.length} Verses)`;
  }

  if (uniqueBooks.length === 2) {
    return `${uniqueBooks[0]} & ${uniqueBooks[1]}`;
  }

  return `Custom Course (${list.length} Verses)`;
}

function formatSectionLabel(chunk, sectionIdx) {
  if (!chunk || chunk.length === 0) return `Section ${sectionIdx + 1}`;
  if (chunk.length === 1) return chunk[0].reference;
  if (chunk.length === 2) return `${chunk[0].reference} & ${chunk[1].reference}`;

  const firstBook = chunk[0].book;
  const firstChapter = chunk[0].chapter;
  const allSameChapter =
    firstBook &&
    firstChapter != null &&
    chunk.every(v => v.book === firstBook && v.chapter === firstChapter);

  if (allSameChapter) {
    const nums = chunk.map(v => v.verseNumber).filter(n => n != null);
    if (nums.length === chunk.length) {
      const consecutive = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
      if (consecutive) {
        return `${firstBook} ${firstChapter}:${nums[0]}-${nums[nums.length - 1]}`;
      }
      return `${firstBook} ${firstChapter}:${nums.join(', ')}`;
    }
  }

  return `${chunk[0].reference} – ${chunk[chunk.length - 1].reference}`;
}

// Interleave checked Hard verses and checked Learned verses so both are woven
// steadily into lessons, giving Hard verses a slight rotation edge.
function buildInterleavedRecapPool(course, excludeVerses = []) {
  const excludedRefs = new Set((excludeVerses || []).map(v => normalizeRefKey(v.reference)));
  const excludedIds = new Set((excludeVerses || []).map(v => String(v.id || '').toLowerCase()));

  const keep = (v) => {
    if (!v || !v.reference || !v.text) return false;
    if (excludedRefs.has(normalizeRefKey(v.reference))) return false;
    if (v.id && excludedIds.has(String(v.id).toLowerCase())) return false;
    return true;
  };

  const hardList = course?.includeHard
    ? dedupeVerses(course.hardVerses || [])
        .filter(keep)
        .map(v => ({ ...v, recapSource: 'hard' }))
    : [];

  const hardRefSet = new Set(hardList.map(v => normalizeRefKey(v.reference)));
  const learnedList = course?.includeLearned
    ? dedupeVerses(course.learnedVerses || [])
        .filter(v => keep(v) && !hardRefSet.has(normalizeRefKey(v.reference)))
        .map(v => ({ ...v, recapSource: 'learned' }))
    : [];

  const combined = [];
  let hIdx = 0;
  let lIdx = 0;
  while (hIdx < hardList.length || lIdx < learnedList.length) {
    if (hIdx < hardList.length) combined.push(hardList[hIdx++]);
    if (lIdx < learnedList.length) combined.push(learnedList[lIdx++]);
  }
  return combined;
}

export function buildCustomJourney(course) {
  if (!course || !course.id) return null;
  const selectedVerses = dedupeVerses(course.selectedVerses || []);
  const sections = splitVersesIntoSections(selectedVerses, 3, 2, 4);

  const hardCount = course.includeHard ? (course.hardVerses || []).length : 0;
  const learnedCount = course.includeLearned ? (course.learnedVerses || []).length : 0;

  const mixParts = [`${selectedVerses.length} ${selectedVerses.length === 1 ? 'chosen verse' : 'chosen verses'}`];
  if (learnedCount > 0) mixParts.push(`+${learnedCount} learned`);
  if (hardCount > 0) mixParts.push(`+${hardCount} hard`);

  const units = sections.map((chunk, idx) => {
    const unitNum = idx + 1;
    const unitId = `${course.id}-u${unitNum}`;
    const refSummary = formatSectionLabel(chunk, idx);
    const title = sections.length === 1 ? refSummary : `Section ${unitNum}: ${refSummary}`;
    const badge = sections.length === 1 ? 'Custom Section' : `Section ${unitNum} of ${sections.length}`;
    const customRecapVerses = buildInterleavedRecapPool(course, chunk);

    const isSameChapterConsecutive =
      chunk.length >= 2 &&
      chunk.every(
        (v, i) =>
          v.book &&
          v.chapter != null &&
          v.verseNumber != null &&
          v.book === chunk[0].book &&
          v.chapter === chunk[0].chapter &&
          (i === 0 || v.verseNumber === chunk[i - 1].verseNumber + 1)
      );

    const lessons = [
      {
        id: `${unitId}-l1`,
        lessonIndex: 1,
        circleIndex: 1,
        title: `${refSummary}: Opening Part`,
        description: `Learn the opening third of ${refSummary} with phrase fill-ins and recognition.`,
        chunkMode: 'first_third',
        allowFullVerse: false,
        orderChallenge: false,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l2`,
        lessonIndex: 2,
        circleIndex: 1,
        title: `${refSummary}: Middle Part`,
        description: `Build the middle third of ${refSummary} word by word with phrase completion drills.`,
        chunkMode: 'second_third',
        allowFullVerse: false,
        orderChallenge: false,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l3`,
        lessonIndex: 3,
        circleIndex: 2,
        title: `${refSummary}: Closing Part`,
        description: `Master the final third of ${refSummary} before advancing to verse halves.`,
        chunkMode: 'last_third',
        allowFullVerse: false,
        orderChallenge: false,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l4`,
        lessonIndex: 4,
        circleIndex: 2,
        title: `${refSummary}: First Half`,
        description: `Assemble the entire first half of ${refSummary} word by word from memory.`,
        chunkMode: 'first_half',
        allowFullVerse: false,
        orderChallenge: false,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l5`,
        lessonIndex: 5,
        circleIndex: 2,
        title: `${refSummary}: Second Half`,
        description: `Assemble the second half of ${refSummary} word by word from memory.`,
        chunkMode: 'second_half',
        allowFullVerse: false,
        orderChallenge: isSameChapterConsecutive,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l6`,
        lessonIndex: 6,
        circleIndex: 3,
        title: `${refSummary}: Halves Mastery`,
        description: `Mix first-half and second-half word assembly across ${refSummary}.`,
        chunkMode: 'halves',
        allowFullVerse: false,
        orderChallenge: isSameChapterConsecutive,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-l7`,
        lessonIndex: 7,
        circleIndex: 3,
        title: `${refSummary}: Full Verse`,
        description: `Assemble the entire text of ${refSummary} word by word from memory.`,
        chunkMode: 'full',
        allowFullVerse: true,
        orderChallenge: isSameChapterConsecutive,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      },
      {
        id: `${unitId}-review`,
        lessonIndex: 8,
        circleIndex: 4,
        title: `${refSummary} Section Final`,
        description: `Comprehensive section final exam testing ${refSummary}. Score 80%+ to master this section!`,
        chunkMode: 'full',
        isUnitReview: true,
        isExam: true,
        passingScore: 80,
        allowFullVerse: true,
        orderChallenge: isSameChapterConsecutive,
        verses: chunk,
        reviewVerses: customRecapVerses,
        customRecapVerses
      }
    ];

    return {
      id: unitId,
      unitNumber: unitNum,
      title,
      description: `${chunk.length} ${chunk.length === 1 ? 'verse' : 'verses'}${
        customRecapVerses.length > 0
          ? ` • Woven with ${customRecapVerses.length} review ${customRecapVerses.length === 1 ? 'verse' : 'verses'}`
          : ''
      }`,
      badge,
      isCustomUnit: true,
      totalVerses: chunk.length,
      lessons
    };
  });

  const cleanTitle = (course.title || '').trim() || suggestCustomCourseTitle(selectedVerses);

  return {
    id: course.id,
    title: cleanTitle,
    shortName: cleanTitle,
    category: 'Custom Course',
    description: mixParts.join(' • '),
    icon: 'Sparkles',
    isCustom: true,
    verseCount: selectedVerses.length,
    learnedRecapCount: learnedCount,
    hardRecapCount: hardCount,
    totalUnits: units.length,
    updatedAt: course.updatedAt || course.createdAt,
    courseData: course,
    units
  };
}
