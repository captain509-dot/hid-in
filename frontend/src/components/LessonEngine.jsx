import React, { useState, useEffect } from 'react';
import { X, ArrowRight, Check, AlertCircle, Sparkles, RefreshCw, Trophy, Flame, Coins, BookOpen, Play } from 'lucide-react';
import confetti from 'canvas-confetti';
import { sound } from '../utils/sound';
import { api } from '../api';
import { calculateLessonRewards } from '../utils/rewards';
import LessonRewardScreen from './LessonRewardScreen';
import {
  shuffleArray,
  tokenizeVerseText,
  getVerseChunk,
  computeFrozenIndices,
  buildSegments,
  buildWordBankTiles,
  analyzeWordScrambleError,
  analyzeRecitationError,
  MIN_FREEZE_RUN
} from '../utils/wordFreeze';

const CHUNK_MODE_LABELS = {
  first_third: 'First Part',
  second_third: 'Middle Part',
  last_third: 'Last Part',
  first_half: 'First Half',
  second_half: 'Second Half',
  full: 'Entire Verse'
};

export default function LessonEngine({ lesson, mode = 'lesson', onFinish, onClose, customVerses = null }) {
  const [stage, setStage] = useState('preview'); // 'preview' | 'quiz' | 'completed'
  const [questions, setQuestions] = useState([]);
  const [baseQuestions, setBaseQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState(null);

  // Duolingo fixed-bank word-by-word fill-in-the-phrase / verse assembly state
  const [scrambleBank, setScrambleBank] = useState([]);
  const [scrambleSegments, setScrambleSegments] = useState([]);
  const [gapSelections, setGapSelections] = useState({});
  const [activeGapId, setActiveGapId] = useState(null);
  const [slotSelections, setSlotSelections] = useState({});
  const [activeSlotId, setActiveSlotId] = useState(null);
  const [lastFreezeSummary, setLastFreezeSummary] = useState(null);
  const [wrongTileIds, setWrongTileIds] = useState([]);
  const [errorDetails, setErrorDetails] = useState(null);

  // Verse ordering challenge state
  const [orderBank, setOrderBank] = useState([]);
  const [orderSelected, setOrderSelected] = useState([]);

  const [firstLetterInput, setFirstLetterInput] = useState('');
  const [isAnswerChecked, setIsAnswerChecked] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [resultsLog, setResultsLog] = useState([]);
  const [startTime, setStartTime] = useState(null);
  const [finalElapsedSec, setFinalElapsedSec] = useState(null);
  const [finalDuelStats, setFinalDuelStats] = useState(null);
  const [completedStreak, setCompletedStreak] = useState(null);
  const [dailyCompletionSummary, setDailyCompletionSummary] = useState(null);
  const [rewardData, setRewardData] = useState(null);

  const rawVerses = customVerses || (lesson ? lesson.verses : []);
  const chapterVerses = lesson?.chapterVerses || rawVerses;
  const recapVerses = lesson?.recapVerses || [];

  // Parse book, chapter, and verse number from either structured fields or reference string (e.g. "1 John 1:4")
  function parseVerseRef(verse) {
    if (!verse) return null;
    if (verse.book && verse.chapter != null && verse.verseNumber != null) {
      return {
        book: String(verse.book).trim(),
        chapter: Number(verse.chapter),
        verseNumber: Number(verse.verseNumber)
      };
    }
    const ref = String(verse.reference || '').trim();
    const m = ref.match(/^(.+?)\s+(\d+):(\d+)(?:-\d+)?$/);
    if (!m) return null;
    return {
      book: m[1].trim(),
      chapter: Number(m[2]),
      verseNumber: Number(m[3])
    };
  }

  function isSameChapter(v1, v2) {
    const p1 = parseVerseRef(v1);
    const p2 = parseVerseRef(v2);
    if (!p1 || !p2) return false;
    return p1.book.toLowerCase() === p2.book.toLowerCase() && p1.chapter === p2.chapter;
  }

  function sortVersesByOrder(list) {
    return [...(list || [])].sort((a, b) => {
      const pa = parseVerseRef(a);
      const pb = parseVerseRef(b);
      if (pa && pb && pa.book.toLowerCase() === pb.book.toLowerCase() && pa.chapter === pb.chapter) {
        return pa.verseNumber - pb.verseNumber;
      }
      return 0;
    });
  }

  // Check if verses are in ascending order within the same chapter
  function areVersesSameChapterOrdered(verses) {
    if (!verses || verses.length < 2) return false;
    const first = parseVerseRef(verses[0]);
    if (!first) return false;
    let prevNum = first.verseNumber;
    for (let i = 1; i < verses.length; i++) {
      const curr = parseVerseRef(verses[i]);
      if (!curr || curr.book.toLowerCase() !== first.book.toLowerCase() || curr.chapter !== first.chapter) {
        return false;
      }
      if (curr.verseNumber <= prevNum) return false;
      prevNum = curr.verseNumber;
    }
    return true;
  }

  // Check if verses are consecutive in the same chapter (verse by verse "one by one")
  function areVersesConsecutive(verses) {
    if (!verses || verses.length < 2) return false;
    const first = parseVerseRef(verses[0]);
    if (!first) return false;
    let prevNum = first.verseNumber;
    for (let i = 1; i < verses.length; i++) {
      const curr = parseVerseRef(verses[i]);
      if (!curr || curr.book.toLowerCase() !== first.book.toLowerCase() || curr.chapter !== first.chapter) {
        return false;
      }
      if (curr.verseNumber !== prevNum + 1) return false;
      prevNum = curr.verseNumber;
    }
    return true;
  }

  // Always pick "Which verse is it?" distractors from the SAME chapter (never random other books!)
  function generateReferenceDistractors(correctVerse, candidatePool = []) {
    const correctRef = typeof correctVerse === 'string' ? correctVerse : correctVerse?.reference;
    const parsedCorrect = typeof correctVerse === 'string'
      ? parseVerseRef({ reference: correctVerse })
      : parseVerseRef(correctVerse);

    const combinedPool = [...candidatePool, ...chapterVerses, ...recapVerses, ...rawVerses].filter(Boolean);

    // 1. Prefer real verses from the exact same book & chapter
    const sameChapterRefs = Array.from(
      new Set(
        combinedPool
          .filter(v => v?.reference && v.reference !== correctRef && isSameChapter(v, parsedCorrect ? { ...parsedCorrect, reference: correctRef } : correctVerse))
          .map(v => v.reference)
      )
    );

    const distractors = shuffleArray(sameChapterRefs).slice(0, 3);

    // 2. If the chapter pool had fewer than 3 other verses (e.g. a 2-verse doctrinal unit),
    // generate plausible nearby verse references in the EXACT SAME book & chapter
    if (distractors.length < 3 && parsedCorrect) {
      const offsets = shuffleArray([-3, -2, -1, 1, 2, 3, 4, 5, -4, 6]);
      for (const off of offsets) {
        if (distractors.length >= 3) break;
        const candidateNum = parsedCorrect.verseNumber + off;
        if (candidateNum < 1) continue;
        const candidateRef = `${parsedCorrect.book} ${parsedCorrect.chapter}:${candidateNum}`;
        if (candidateRef !== correctRef && !distractors.includes(candidateRef)) {
          distractors.push(candidateRef);
        }
      }
    }

    // 3. Final fallback only if reference couldn't be parsed at all: use other verses in current lesson pool
    if (distractors.length < 3) {
      const otherLessonRefs = Array.from(
        new Set(combinedPool.map(v => v.reference).filter(r => r && r !== correctRef && !distractors.includes(r)))
      );
      for (const r of shuffleArray(otherLessonRefs)) {
        if (distractors.length >= 3) break;
        distractors.push(r);
      }
    }

    return shuffleArray([correctRef, ...distractors.slice(0, 3)]);
  }

  // Question Builders
  function makeRefMatch(verse, pool = [], isRecap = false) {
    if (!verse) return null;
    return {
      type: 'reference_match',
      verse,
      isRecap,
      prompt: `Where is this verse found in the King James Bible?`,
      verseSnippet: `"${verse.text}"`,
      correctAnswer: verse.reference,
      options: generateReferenceDistractors(verse, pool)
    };
  }

  function makeReverseRef(verse, pool = [], isRecap = false) {
    if (!verse) return null;
    const allCandidates = [...pool, ...chapterVerses, ...recapVerses, ...rawVerses].filter(Boolean);
    const sameChapterTexts = Array.from(
      new Set(
        allCandidates
          .filter(v => v.reference !== verse.reference && v.text !== verse.text && isSameChapter(v, verse))
          .map(v => v.text)
      )
    );
    const otherPoolTexts = Array.from(
      new Set(
        allCandidates
          .filter(v => v.reference !== verse.reference && v.text !== verse.text && !sameChapterTexts.includes(v.text))
          .map(v => v.text)
      )
    );
    const fallbacks = [
      "For all have sinned, and come short of the glory of God;",
      "For by grace are ye saved through faith; and that not of yourselves: it is the gift of God:",
      "These things have I written unto you that believe on the name of the Son of God;"
    ].filter(t => t !== verse.text);

    const pickedSameChapter = shuffleArray(sameChapterTexts).slice(0, 2);
    const needed = 2 - pickedSameChapter.length;
    const extras = needed > 0
      ? shuffleArray(otherPoolTexts.length >= needed ? otherPoolTexts : [...otherPoolTexts, ...fallbacks]).slice(0, needed)
      : [];

    return {
      type: 'reverse_reference',
      verse,
      isRecap,
      prompt: `Which scripture text is found in ${verse.reference}?`,
      correctAnswer: verse.text,
      options: shuffleArray([verse.text, ...pickedSameChapter, ...extras])
    };
  }

  function makeFillBlank(verse, blankPosition = 'middle', isRecap = false) {
    if (!verse) return null;
    const words = verse.text.split(' ');
    if (words.length <= 4) {
      const target = words[0].replace(/[^a-zA-Z]/g, '');
      return {
        type: 'fill_blank',
        verse,
        isRecap,
        prompt: `Fill in the missing words from ${verse.reference}:`,
        blankText: words.map((w, i) => i === 0 ? '___________' : w).join(' '),
        verseWords: words,
        targetIdx: 0,
        correctAnswer: target,
        options: shuffleArray([target, 'God', 'grace', 'faith'])
      };
    }

    let targetIdx = Math.floor(words.length / 2);
    if (blankPosition === 'start') {
      targetIdx = Math.max(1, Math.min(3, Math.floor(words.length * 0.25)));
    } else if (blankPosition === 'end') {
      targetIdx = Math.max(words.length - 3, Math.floor(words.length * 0.75));
    }

    const targetWord = words[targetIdx].replace(/[^a-zA-Z]/g, '') || words[targetIdx];
    const cleanWords = [...words];
    cleanWords[targetIdx] = '___________';

    const pool = ['righteousness', 'saved', 'grace', 'commandeth', 'glory', 'mercy', 'eternal', 'faith', 'truth', 'Lord', 'Christ', 'believeth', 'heart']
      .filter(w => w.toLowerCase() !== targetWord.toLowerCase());
    const distractors = shuffleArray(pool).slice(0, 2);

    return {
      type: 'fill_blank',
      verse,
      isRecap,
      prompt: `Fill in the missing word from ${verse.reference}:`,
      blankText: cleanWords.join(' '),
      verseWords: words,
      targetIdx,
      correctAnswer: targetWord,
      options: shuffleArray([targetWord, ...distractors])
    };
  }

  function makePhraseComplete(verse, pool = [], chunkSetting = 'second_half', isRecap = false) {
    if (!verse) return null;
    const chunkData = getVerseChunk(verse.text, chunkSetting);
    if (chunkData.targetWords.length < 2) return makeFillBlank(verse, 'middle', isRecap);

    const targetPhrase = chunkData.targetWords.join(' ');
    const allCandidates = [...pool, ...chapterVerses, ...recapVerses, ...rawVerses].filter(Boolean);
    const sameChapterPhrases = Array.from(
      new Set(
        allCandidates
          .filter(v => v.reference !== verse.reference && isSameChapter(v, verse))
          .map(v => getVerseChunk(v.text, chunkSetting).targetWords.join(' '))
          .filter(p => p && p.toLowerCase() !== targetPhrase.toLowerCase())
      )
    );
    const otherPhrases = Array.from(
      new Set(
        allCandidates
          .filter(v => v.reference !== verse.reference && !isSameChapter(v, verse))
          .map(v => getVerseChunk(v.text, chunkSetting).targetWords.join(' '))
          .filter(p => p && p.toLowerCase() !== targetPhrase.toLowerCase())
      )
    );

    const fallbackClauses = [
      "that ye might believe on the name of the Son of God",
      "and walk in love as Christ also hath loved us",
      "according to the glorious gospel of the blessed God",
      "for the wages of sin is death but the gift of God"
    ].filter(p => p.toLowerCase() !== targetPhrase.toLowerCase());

    const pickedSame = shuffleArray(sameChapterPhrases).slice(0, 2);
    const needed = 2 - pickedSame.length;
    const extras = needed > 0
      ? shuffleArray(otherPhrases.length >= needed ? otherPhrases : [...otherPhrases, ...fallbackClauses]).slice(0, needed)
      : [];

    const partLabel = CHUNK_MODE_LABELS[chunkData.chunkMode] || 'Phrase';
    return {
      type: 'clause_complete',
      verse,
      isRecap,
      chunkMode: chunkData.chunkMode,
      prompt: `Fill in the missing ${partLabel.toLowerCase()} of ${verse.reference}:`,
      clausePrefix: chunkData.prefixText,
      clauseSuffix: chunkData.suffixText,
      correctAnswer: targetPhrase,
      options: shuffleArray([targetPhrase, ...pickedSame, ...extras])
    };
  }

  function makeWordScramble(verse, chunkSetting = 'first_third', isRecap = false) {
    if (!verse) return null;
    const chunkData = getVerseChunk(verse.text, chunkSetting);

    let promptText = `Put the words in order to fill in this phrase (${verse.reference}):`;
    if (chunkData.chunkMode === 'first_third') {
      promptText = `Fill in the FIRST PART of ${verse.reference} word by word:`;
    } else if (chunkData.chunkMode === 'second_third') {
      promptText = `Fill in the MIDDLE PART of ${verse.reference} word by word:`;
    } else if (chunkData.chunkMode === 'last_third') {
      promptText = `Fill in the LAST PART of ${verse.reference} word by word:`;
    } else if (chunkData.chunkMode === 'first_half') {
      promptText = `Fill in the FIRST HALF of ${verse.reference} word by word:`;
    } else if (chunkData.chunkMode === 'second_half') {
      promptText = `Fill in the SECOND HALF of ${verse.reference} word by word:`;
    } else if (chunkData.chunkMode === 'full') {
      promptText = `Put the ENTIRE VERSE in order for ${verse.reference}:`;
    }

    return {
      type: 'word_scramble',
      verse,
      isRecap,
      chunkMode: chunkData.chunkMode,
      prompt: promptText,
      cleanWords: chunkData.targetWords,
      prefixText: chunkData.prefixText,
      suffixText: chunkData.suffixText,
      frozenIndices: [],
      retryAttempt: 0
    };
  }

  function makeRecitation(verse, isRecap = false) {
    if (!verse) return null;
    const pairs = tokenizeVerseText(verse.text);
    const recitationWords = pairs
      .map((p) => {
        const alpha = p.clean.replace(/[^a-zA-Z]/g, '');
        return alpha ? { raw: p.raw, clean: p.clean, letter: alpha[0].toLowerCase() } : null;
      })
      .filter(Boolean);
    const firstLetters = recitationWords.map((w) => w.letter).join('');

    return {
      type: 'full_recitation',
      verse,
      isRecap,
      prompt: `Recite ${verse.reference} from memory (First-letter typing):`,
      recitationWords,
      firstLetters,
      retryAttempt: 0
    };
  }

  function makeVerseOrder(verses, isRecap = false) {
    const ordered = sortVersesByOrder(verses).filter(Boolean);
    // Deduplicate by reference
    const unique = [];
    const seen = new Set();
    for (const v of ordered) {
      if (!seen.has(v.reference)) {
        seen.add(v.reference);
        unique.push(v);
      }
    }
    if (unique.length < 2) return null;
    const refStart = unique[0].reference;
    const refEnd = unique[unique.length - 1].reference;
    const refRange = refStart === refEnd ? refStart : `${refStart} – ${refEnd}`;
    const chName = unique[0].reference.split(':')[0];

    return {
      type: 'verse_order',
      isRecap,
      prompt: isRecap
        ? `Recap: Arrange these verses from ${chName} in their exact biblical sequence:`
        : `Arrange these scriptures in their exact biblical sequence:`,
      chapter: chName,
      referenceRange: refRange,
      correctSequence: unique.map(v => v.reference),
      verses: unique
    };
  }

  // Build a blended sequence question combining earlier verses + current verses from the same chapter
  function buildRecapSequence(prevVerses, currVerses) {
    const firstCurr = currVerses[0];
    if (!firstCurr) return null;
    const sameChPrev = sortVersesByOrder(prevVerses.filter(pv => isSameChapter(pv, firstCurr)));
    const sameChCurr = sortVersesByOrder(currVerses.filter(cv => isSameChapter(cv, firstCurr)));
    if (sameChPrev.length === 0 || sameChCurr.length === 0) return null;

    // Take up to 2 most recent or representative earlier verses + up to 2 current verses (3-4 total)
    const pickedPrev = sameChPrev.length <= 2
      ? sameChPrev
      : [sameChPrev[0], sameChPrev[sameChPrev.length - 1]];
    const pickedCurr = sameChCurr.slice(0, Math.min(2, 4 - pickedPrev.length));
    const combined = sortVersesByOrder([...pickedPrev, ...pickedCurr]);
    if (!areVersesSameChapterOrdered(combined)) return null;
    return makeVerseOrder(combined, true);
  }

  // Generate exercises for this lesson (2-4 verses per unit, 8 progressive lessons, plus optional Chapter Recaps)
  // Every lesson includes built-in Recap drills from previously learned verses + same-chapter reference matching.
  useEffect(() => {
    if (!rawVerses || rawVerses.length === 0) return;

    const lessonIdx = lesson?.lessonIndex || 1;
    const isExam = !!(lesson?.isUnitReview || lesson?.isExam);
    const isChapterRecap = !!lesson?.isChapterRecap;
    const verses = rawVerses;
    const pool = chapterVerses.length > 0 ? chapterVerses : rawVerses;
    const n = verses.length;
    const v = (i) => verses[i % n];
    const consecutive = areVersesConsecutive(verses);

    // Pick previous verses for in-lesson recap (rotated cleanly per lesson index)
    const prevList = Array.isArray(recapVerses) ? recapVerses.filter(Boolean) : [];
    const pickRecapVerse = (offset = 0) => {
      if (prevList.length === 0) return null;
      return prevList[(lessonIdx - 1 + offset) % prevList.length];
    };

    let drillList = [];

    if (mode === 'duel') {
      drillList = [
        makeRefMatch(v(0), pool),
        makeReverseRef(v(1), pool),
        makeFillBlank(v(0), 'middle'),
        makePhraseComplete(v(1), pool, 'second_half'),
        makeWordScramble(v(0), 'first_half'),
        makeWordScramble(v(1), 'second_half')
      ];
    } else if (isChapterRecap) {
      // OPTIONAL CHAPTER RECAP LESSONS (unlocked after completing a chapter; never blocks next chapter)
      const orderedChapter = sortVersesByOrder(verses);
      const sampled = shuffleArray(orderedChapter);
      const sv = (i) => sampled[i % sampled.length];
      const seqSlice1 = orderedChapter.length >= 4
        ? sortVersesByOrder(shuffleArray(orderedChapter).slice(0, 4))
        : orderedChapter;
      const seqSlice2 = orderedChapter.length >= 4
        ? orderedChapter.slice(Math.max(0, orderedChapter.length - 4))
        : orderedChapter;

      const recapMode = lesson?.chapterRecapMode || 'sequence_and_ref';
      if (recapMode === 'sequence_and_ref') {
        drillList = [
          makeRefMatch(sv(0), pool, true),
          makeVerseOrder(seqSlice1, true),
          makeReverseRef(sv(1), pool, true),
          makeRefMatch(sv(2), pool, true),
          makeFillBlank(sv(3), 'middle', true),
          makeVerseOrder(seqSlice2, true),
          makeReverseRef(sv(4), pool, true),
          makeRefMatch(sv(5), pool, true)
        ];
      } else if (recapMode === 'phrases') {
        drillList = [
          makeFillBlank(sv(0), 'start', true),
          makePhraseComplete(sv(1), pool, 'first_half', true),
          makeWordScramble(sv(2), 'first_half', true),
          makeVerseOrder(seqSlice1, true),
          makePhraseComplete(sv(3), pool, 'second_half', true),
          makeWordScramble(sv(4), 'second_half', true),
          makeFillBlank(sv(5), 'end', true),
          makeRefMatch(sv(6), pool, true)
        ];
      } else {
        // 'mastery': Full Chapter Mastery Challenge
        drillList = [
          makeVerseOrder(seqSlice1, true),
          makeWordScramble(sv(0), 'full', true),
          makeRefMatch(sv(1), pool, true),
          makeWordScramble(sv(2), 'full', true),
          makeVerseOrder(seqSlice2, true),
          makeRecitation(sv(3), true),
          makeRecitation(sv(4), true),
          makeReverseRef(sv(5), pool, true)
        ];
      }
    } else if (isExam) {
      // LESSON 8: UNIT GATEKEEPER EXAM (Entire verses + previous-verse recap, 80% to pass)
      const recapV = pickRecapVerse(0);
      const recapSeq = prevList.length > 0 ? buildRecapSequence(prevList, verses) : null;
      drillList = [
        makeRefMatch(v(0), pool),
        makeWordScramble(v(0), 'full'),
        makeWordScramble(v(1), 'full'),
        recapSeq || (consecutive ? makeVerseOrder(verses) : makeReverseRef(v(1), pool)),
        n >= 3 ? makeWordScramble(v(2), 'full') : makeFillBlank(v(0), 'middle'),
        recapV ? makeRefMatch(recapV, pool, true) : (n >= 4 ? makeWordScramble(v(3), 'full') : makePhraseComplete(v(1), pool, 'second_half')),
        makeRecitation(v(0)),
        makeRecitation(v(n >= 2 ? 1 : 0))
      ];
    } else {
      // REGULAR LESSONS 1-7: Progressive drills + built-in Recap of previously learned verses & sequence
      const recapV1 = pickRecapVerse(0);
      const recapV2 = pickRecapVerse(1);
      const recapSeq = prevList.length > 0 ? buildRecapSequence(prevList, verses) : null;

      switch (lessonIdx) {
        case 1:
          drillList = [
            makeReverseRef(v(0), pool),
            makeWordScramble(v(0), 'first_third'),
            makeFillBlank(v(1), 'start'),
            makeWordScramble(v(1), 'first_third'),
            n >= 3 ? makeWordScramble(v(2), 'first_third') : makePhraseComplete(v(0), pool, 'first_third'),
            n >= 4 ? makeWordScramble(v(3), 'first_third') : makeRefMatch(v(1), pool),
            // Built-in recap of previous verses in this chapter/track
            recapV1 ? makeRefMatch(recapV1, pool, true) : makeRefMatch(v(0), pool),
            recapSeq || (recapV2 ? makeFillBlank(recapV2, 'middle', true) : (consecutive ? makeVerseOrder(verses) : null))
          ];
          break;

        case 2:
          drillList = [
            makeRefMatch(v(0), pool),
            makeWordScramble(v(0), 'second_third'),
            makePhraseComplete(v(1), pool, 'second_third'),
            makeWordScramble(v(1), 'second_third'),
            n >= 3 ? makeWordScramble(v(2), 'second_third') : makeFillBlank(v(0), 'middle'),
            n >= 4 ? makeWordScramble(v(3), 'second_third') : makeReverseRef(v(1), pool),
            // Recap previous verses (or opening-part recap if on first section of chapter)
            recapV1 ? makePhraseComplete(recapV1, pool, 'second_half', true) : makeWordScramble(v(0), 'first_third', true),
            recapSeq || (consecutive ? makeVerseOrder(verses, true) : makeFillBlank(v(1), 'start', true))
          ];
          break;

        case 3:
          drillList = [
            makeWordScramble(v(0), 'last_third'),
            makeReverseRef(v(1), pool),
            makeWordScramble(v(1), 'last_third'),
            makeFillBlank(v(0), 'end'),
            n >= 3 ? makeWordScramble(v(2), 'last_third') : makePhraseComplete(v(1), pool, 'last_third'),
            n >= 4 ? makeWordScramble(v(3), 'last_third') : makeRefMatch(v(1), pool),
            recapV1 ? makeReverseRef(recapV1, pool, true) : makeWordScramble(v(1), 'second_third', true),
            recapSeq || (consecutive ? makeVerseOrder(verses, true) : makeRefMatch(v(0), pool, true))
          ];
          break;

        case 4:
          drillList = [
            makeWordScramble(v(0), 'first_half'),
            makeFillBlank(v(1), 'start'),
            makeWordScramble(v(1), 'first_half'),
            makePhraseComplete(v(0), pool, 'first_half'),
            n >= 3 ? makeWordScramble(v(2), 'first_half') : makeReverseRef(v(0), pool),
            n >= 4 ? makeWordScramble(v(3), 'first_half') : makeRefMatch(v(1), pool),
            recapV1 ? makeWordScramble(recapV1, 'first_half', true) : makePhraseComplete(v(n - 1), pool, 'first_half'),
            recapSeq || (consecutive ? makeVerseOrder(verses, true) : null)
          ];
          break;

        case 5:
          drillList = [
            makeWordScramble(v(0), 'second_half'),
            makePhraseComplete(v(1), pool, 'second_half'),
            makeWordScramble(v(1), 'second_half'),
            recapSeq || (consecutive ? makeVerseOrder(verses) : makeRefMatch(v(0), pool)),
            n >= 3 ? makeWordScramble(v(2), 'second_half') : makeFillBlank(v(0), 'end'),
            n >= 4 ? makeWordScramble(v(3), 'second_half') : makeReverseRef(v(1), pool),
            recapV1 ? makeRefMatch(recapV1, pool, true) : makeFillBlank(v(n - 1), 'end'),
            recapV2 ? makeFillBlank(recapV2, 'middle', true) : null
          ];
          break;

        case 6:
          drillList = [
            makeWordScramble(v(0), 'first_half'),
            makeWordScramble(v(1), 'second_half'),
            makePhraseComplete(v(0), pool, 'second_half'),
            n >= 3 ? makeWordScramble(v(2), 'first_half') : makeWordScramble(v(0), 'second_half'),
            n >= 4 ? makeWordScramble(v(3), 'second_half') : makeWordScramble(v(1), 'first_half'),
            recapSeq || (consecutive ? makeVerseOrder(verses) : makeReverseRef(v(n - 1), pool)),
            recapV1 ? makeWordScramble(recapV1, 'second_half', true) : (n >= 3 ? makeWordScramble(v(2), 'second_half') : makeRefMatch(v(0), pool)),
            recapV2 ? makeReverseRef(recapV2, pool, true) : null
          ];
          break;

        case 7:
        default:
          drillList = [
            makeWordScramble(v(0), 'full'),
            makeWordScramble(v(1), 'full'),
            recapSeq || (consecutive ? makeVerseOrder(verses) : makeRefMatch(v(0), pool)),
            n >= 3 ? makeWordScramble(v(2), 'full') : makeRecitation(v(0)),
            n >= 4 ? makeWordScramble(v(3), 'full') : makeRecitation(v(1)),
            recapV1 ? makeRefMatch(recapV1, pool, true) : makeRecitation(v(0)),
            recapV2 ? makePhraseComplete(recapV2, pool, 'second_half', true) : null,
            makeRecitation(v(n - 1))
          ];
          break;
      }
    }

    const validQuestions = drillList.filter(Boolean).slice(0, 9);
    setBaseQuestions(validQuestions);
    setQuestions(validQuestions);
    setCurrentIndex(0);
    resetQuestionState(validQuestions[0]);
  }, [lesson, customVerses, mode]);

  function resetQuestionState(q) {
    setSelectedAnswer(null);
    setIsAnswerChecked(false);
    setIsCorrect(false);
    setFirstLetterInput('');
    setLastFreezeSummary(null);
    setWrongTileIds([]);
    setErrorDetails(null);

    if (q && q.type === 'word_scramble') {
      const targetWords = q.cleanWords || [];
      const frozenIndices = q.frozenIndices || [];
      const segments = buildSegments(targetWords, frozenIndices);
      const initialGaps = {};
      let firstGapId = null;
      const initialSlots = {};
      let firstSlotId = null;

      for (const seg of segments) {
        if (seg.type === 'gap') {
          initialGaps[seg.id] = [];
          if (!firstGapId) firstGapId = seg.id;
          for (let idx = seg.start; idx <= seg.end; idx++) {
            const sid = `slot-${idx}`;
            initialSlots[sid] = null;
            if (!firstSlotId) firstSlotId = sid;
          }
        }
      }

      const bankTiles = buildWordBankTiles(targetWords, frozenIndices, [...rawVerses, ...recapVerses]);
      setScrambleSegments(segments);
      setGapSelections(initialGaps);
      setActiveGapId(firstGapId);
      setSlotSelections(initialSlots);
      setActiveSlotId(firstSlotId);
      setScrambleBank(bankTiles);
    } else {
      setScrambleSegments([]);
      setGapSelections({});
      setActiveGapId(null);
      setSlotSelections({});
      setActiveSlotId(null);
      setScrambleBank([]);
    }

    if (q && q.type === 'verse_order') {
      const tiles = q.verses.map((v, idx) => ({
        id: `otile-${idx}-${v.id}-${Math.random().toString(36).slice(2, 6)}`,
        reference: v.reference,
        text: v.text,
        isUsed: false
      }));
      const shuffledTiles = shuffleArray(tiles);
      setOrderBank(shuffledTiles);
      setOrderSelected([]);
    }
  }

  // Check Answer Handler
  const handleCheck = () => {
    if (isAnswerChecked) return;
    sound.init();
    let correct = false;
    let nextQuestionForRetry = {
      ...currentQ,
      retryAttempt: (currentQ.retryAttempt || 0) + 1
    };
    let freezeSummary = null;
    let nextWrongTileIds = [];
    let nextErrorDetails = null;

    if (currentQ.type === 'reference_match') {
      correct = selectedAnswer === currentQ.correctAnswer;
      if (!correct) {
        nextErrorDetails = {
          messages: [`You chose ${selectedAnswer}, but this verse is ${currentQ.correctAnswer}.`]
        };
      }
    } else if (currentQ.type === 'reverse_reference') {
      correct = selectedAnswer === currentQ.correctAnswer;
      if (!correct) {
        nextErrorDetails = {
          messages: [`The passage you picked belongs to a different verse—not ${currentQ.verse?.reference || 'this reference'}.`]
        };
      }
    } else if (currentQ.type === 'fill_blank') {
      correct = selectedAnswer === currentQ.correctAnswer;
      if (!correct) {
        nextErrorDetails = {
          messages: [`You chose "${selectedAnswer}" — the missing word is "${currentQ.correctAnswer}".`]
        };
      }
    } else if (currentQ.type === 'clause_complete') {
      correct = selectedAnswer === currentQ.correctAnswer;
      if (!correct) {
        const partName = (CHUNK_MODE_LABELS[currentQ.chunkMode] || 'phrase').toLowerCase();
        nextErrorDetails = {
          messages: [`That phrase does not match the ${partName} of ${currentQ.verse?.reference || 'this verse'}.`]
        };
      }
    } else if (currentQ.type === 'word_scramble') {
      // Assemble full submitted word list combining locked phrases + user selections in order
      const submittedWords = [];
      const placedTilePositions = [];
      const usingIndividualSlots = (currentQ.frozenIndices?.length || 0) > 0;
      for (const seg of scrambleSegments) {
        if (seg.type === 'frozen') {
          submittedWords.push(...seg.words);
        } else if (usingIndividualSlots) {
          for (let idx = seg.start; idx <= seg.end; idx++) {
            const t = slotSelections[`slot-${idx}`];
            if (t) {
              placedTilePositions.push({ tileId: t.id, subIdx: submittedWords.length });
              submittedWords.push(t.word);
            }
          }
        } else {
          const placed = gapSelections[seg.id] || [];
          for (const t of placed) {
            placedTilePositions.push({ tileId: t.id, subIdx: submittedWords.length });
            submittedWords.push(t.word);
          }
        }
      }

      const prevFrozen = currentQ.frozenIndices || [];
      const freezeResult = computeFrozenIndices(currentQ.cleanWords, submittedWords, prevFrozen, MIN_FREEZE_RUN);
      correct = freezeResult.isExactMatch;

      if (!correct) {
        const matchedSubSet = new Set(freezeResult.matchedSubmittedIndices || []);
        nextWrongTileIds = placedTilePositions
          .filter((p) => !matchedSubSet.has(p.subIdx))
          .map((p) => p.tileId);

        freezeSummary = {
          frozenIndices: freezeResult.frozenIndices,
          frozenCount: freezeResult.frozenIndices.length,
          newlyFrozenCount: freezeResult.newlyFrozenCount
        };

        const analysis = analyzeWordScrambleError(
          currentQ.cleanWords,
          submittedWords,
          freezeResult.frozenIndices,
          freezeResult.matchedSubmittedIndices
        );
        nextErrorDetails = {
          messages: analysis.errors
        };

        if (mode !== 'duel') {
          nextQuestionForRetry = {
            ...currentQ,
            frozenIndices: freezeResult.frozenIndices,
            retryAttempt: (currentQ.retryAttempt || 0) + 1
          };
        }
      }
    } else if (currentQ.type === 'verse_order') {
      const selectedRefs = orderSelected.map(s => s.reference);
      const targetRefs = currentQ.correctSequence;
      correct = selectedRefs.length === targetRefs.length && selectedRefs.every((ref, i) => ref === targetRefs[i]);
      if (!correct) {
        const mismatches = [];
        for (let i = 0; i < targetRefs.length; i++) {
          if (selectedRefs[i] !== targetRefs[i]) {
            mismatches.push(`#${i + 1} should be ${targetRefs[i]} (you placed ${selectedRefs[i] || 'none'}).`);
          }
        }
        nextErrorDetails = {
          messages: mismatches.slice(0, 3)
        };
      }
    } else if (currentQ.type === 'full_recitation') {
      const recitationWords = currentQ.recitationWords || tokenizeVerseText(currentQ.verse?.text || '').map((p) => ({
        raw: p.raw,
        clean: p.clean,
        letter: (p.clean.replace(/[^a-zA-Z]/g, '')[0] || '').toLowerCase()
      })).filter((w) => w.letter);

      const recAnalysis = analyzeRecitationError(recitationWords, firstLetterInput);
      correct = recAnalysis.isExactMatch;
      if (!correct) {
        nextErrorDetails = {
          messages: recAnalysis.errors,
          recitationMatchedIndices: recAnalysis.matchedWordIndices
        };
      }
    }

    setWrongTileIds(nextWrongTileIds);
    setLastFreezeSummary(freezeSummary);
    setErrorDetails(nextErrorDetails);
    setIsCorrect(correct);
    setIsAnswerChecked(true);

    setResultsLog(prev => [
      ...prev,
      { verseId: currentQ.verse ? currentQ.verse.id : (currentQ.verses?.[0]?.id || 'order-drill'), isCorrect: correct }
    ]);

    // If incorrect: No penalty in lesson mode, loop back to end of session to fix mistakes!
    // In duel mode: wrong answers STAY wrong! Mistakes are not retried.
    if (!correct && mode !== 'duel') {
      setQuestions(prev => [...prev, nextQuestionForRetry]);
    }

    try {
      if (correct) {
        sound.correct();
      } else {
        sound.incorrect();
      }
    } catch {
      // Never allow audio errors to interrupt lesson state updates
    }
  };

  const handleNext = async () => {
    sound.tap();
    if (currentIndex + 1 < questions.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      resetQuestionState(questions[nextIdx]);
    } else {
      const elapsed = startTime ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : 25;
      setFinalElapsedSec(elapsed);

      const totalAttempted = Math.max(1, resultsLog.length);
      const correctCount = resultsLog.filter(r => r.isCorrect).length;
      const accuracy = Math.round((correctCount / totalAttempted) * 100);
      const isPassed = !lesson?.isUnitReview || accuracy >= 80;

      if (mode === 'duel') {
        const totalQ = questions.length;
        const duelStats = {
          accuracy,
          timeSeconds: elapsed,
          correctCount,
          totalQuestions: totalQ
        };
        setFinalDuelStats(duelStats);
        setStage('completed');
        try {
          sound.victory();
          confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
        } catch {}
        const updatedUser = api.recordDailyActivity();
        if (updatedUser) setCompletedStreak(updatedUser.streak);
      } else if (lesson) {
        if (isPassed) {
          const isFirstLessonOfDay = api.getLessonsCompletedToday() === 0;
          const wasAlreadyCompleted =
            !!lesson.isCompleted || api.isLessonAlreadyCompleted(lesson.id);
          const isSectionFinal = !!(lesson.isUnitReview || lesson.isSectionFinal);
          const currUser = api.getUser();
          const xpBefore = currUser?.xp ?? 0;
          const coinsBefore = currUser ? (currUser.coins ?? currUser.gems ?? 0) : 0;

          const previewReward = calculateLessonRewards({
            isFirstLessonOfDay,
            wasAlreadyCompleted,
            elapsedSeconds: elapsed,
            accuracy,
            isUnitCompletion: isSectionFinal,
            isSectionFinal
          });
          setRewardData({
            reward: previewReward,
            xpBefore,
            xpAfter: xpBefore + previewReward.totalXp,
            coinsBefore,
            coinsAfter: coinsBefore + previewReward.totalCoins
          });

          // Record daily lesson count BEFORE completeLesson updates last_active_date
          const dailyInfo = api.recordLessonCompletedToday();
          setDailyCompletionSummary(dailyInfo);

          setStage('completed');

          try {
            sound.victory();
            confetti({
              particleCount: isSectionFinal ? 150 : 90,
              spread: isSectionFinal ? 95 : 70,
              origin: { y: 0.6 },
              colors: ['#D9A441', '#1B4332', '#2D6A4F', '#F4D58D']
            });
          } catch {}

          try {
            const completePromise = api.completeLesson(lesson.id, accuracy, resultsLog, {
              elapsedSeconds: elapsed,
              isUnitCompletion: isSectionFinal,
              isSectionFinal,
              wasAlreadyCompleted,
              isFirstLessonOfDay
            });
            const immediateUser = api.getUser();
            if (immediateUser) setCompletedStreak(immediateUser.streak);
            const res = await completePromise;
            if (res?.user?.streak != null) {
              setCompletedStreak(res.user.streak);
            }
            if (res?.reward) {
              setRewardData({
                reward: res.reward,
                xpBefore: res.xpBefore ?? xpBefore,
                xpAfter: res.xpAfter ?? (xpBefore + res.reward.totalXp),
                coinsBefore: res.coinsBefore ?? coinsBefore,
                coinsAfter: res.coinsAfter ?? (coinsBefore + res.reward.totalCoins)
              });
            }
          } catch (err) {
            console.error('Error saving lesson score:', err);
          }
        } else {
          setRewardData(null);
          setStage('completed');
          try {
            sound.incorrect();
          } catch {}
          const updatedUser = api.recordDailyActivity();
          if (updatedUser) setCompletedStreak(updatedUser.streak);
        }
      } else {
        const isFirstLessonOfDay = api.getLessonsCompletedToday() === 0;
        const currUser = api.getUser();
        const xpBefore = currUser?.xp ?? 0;
        const coinsBefore = currUser ? (currUser.coins ?? currUser.gems ?? 0) : 0;
        const previewReward = calculateLessonRewards({
          isFirstLessonOfDay,
          wasAlreadyCompleted: true,
          elapsedSeconds: elapsed,
          accuracy,
          isUnitCompletion: false,
          isSectionFinal: false
        });
        setRewardData({
          reward: previewReward,
          xpBefore,
          xpAfter: xpBefore + previewReward.totalXp,
          coinsBefore,
          coinsAfter: coinsBefore + previewReward.totalCoins
        });
        const dailyInfo = api.recordLessonCompletedToday();
        setDailyCompletionSummary(dailyInfo);
        setStage('completed');
        try {
          sound.victory();
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        } catch {}
        const updatedUser = api.recordDailyActivity();
        if (updatedUser) {
          const nextCoins = coinsBefore + previewReward.totalCoins;
          const withRewards = {
            ...updatedUser,
            xp: xpBefore + previewReward.totalXp,
            coins: nextCoins,
            gems: nextCoins,
            coins_updated_at: Date.now(),
            gems_updated_at: Date.now()
          };
          api.setUser(withRewards);
          setCompletedStreak(withRewards.streak);
        }
      }
    }
  };

  // Helper to list all individual missing-word slot IDs in left-to-right order
  const getOrderedSlotIds = () => {
    const ids = [];
    for (const seg of scrambleSegments) {
      if (seg.type === 'gap') {
        for (let idx = seg.start; idx <= seg.end; idx++) {
          ids.push(`slot-${idx}`);
        }
      }
    }
    return ids;
  };

  // Duolingo Fixed Bank: Tap tile in bank -> greys out, fills active underline slot or gap
  const handleSelectBankWord = (tile) => {
    if (tile.isUsed || isAnswerChecked) return;

    const usingIndividualSlots = currentQ?.type === 'word_scramble' && (currentQ.frozenIndices?.length || 0) > 0;
    if (usingIndividualSlots) {
      const orderedIds = getOrderedSlotIds();
      if (orderedIds.length === 0) return;

      const targetSlotId =
        activeSlotId && !slotSelections[activeSlotId]
          ? activeSlotId
          : orderedIds.find((sid) => !slotSelections[sid]);
      if (!targetSlotId) return; // All missing-word underlines are already filled

      sound.tap();
      setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: true } : t));

      const updatedSlots = { ...slotSelections, [targetSlotId]: tile };
      setSlotSelections(updatedSlots);

      // Advance focus to the next empty underline (forward first, then wrap around)
      const currPos = orderedIds.indexOf(targetSlotId);
      const nextOrder = [
        ...orderedIds.slice(currPos + 1),
        ...orderedIds.slice(0, currPos)
      ];
      const nextEmpty = nextOrder.find((sid) => !updatedSlots[sid]);
      setActiveSlotId(nextEmpty || targetSlotId);
      return;
    }

    const gapSegs = scrambleSegments.filter(s => s.type === 'gap');
    const targetGapId = activeGapId || gapSegs[0]?.id;
    if (!targetGapId) return;

    sound.tap();
    setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: true } : t));

    const updatedGaps = {
      ...gapSelections,
      [targetGapId]: [...(gapSelections[targetGapId] || []), tile]
    };
    setGapSelections(updatedGaps);
  };

  // Tap word in an individual underline slot -> returns tile to bank and focuses that underline
  const handleUnselectSlotWord = (slotId, tile) => {
    if (isAnswerChecked || !tile) return;
    sound.tap();
    setSlotSelections(prev => ({ ...prev, [slotId]: null }));
    setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: false } : t));
    setActiveSlotId(slotId);
  };

  // Tap word in a blank gap -> ungreys original tile in fixed bank and focuses that gap
  const handleUnselectWord = (gapId, tile) => {
    if (isAnswerChecked) return;
    sound.tap();
    setGapSelections(prev => ({
      ...prev,
      [gapId]: (prev[gapId] || []).filter(t => t.id !== tile.id)
    }));
    setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: false } : t));
    setActiveGapId(gapId);
  };

  // Verse Order: Tap verse card in bank -> place into next sequential slot
  const handleSelectOrderVerse = (tile) => {
    if (tile.isUsed) return;
    sound.tap();
    setOrderBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: true } : t));
    setOrderSelected(prev => [...prev, tile]);
  };

  // Tap placed verse in sequence -> returns to available bank
  const handleUnselectOrderVerse = (tile) => {
    sound.tap();
    setOrderSelected(prev => prev.filter(t => t.id !== tile.id));
    setOrderBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: false } : t));
  };

  // ---------------- STAGE 1: SCRIPTURE PREVIEW / STUDY FIRST ----------------
  if (stage === 'preview') {
    return (
      <div className="fixed inset-0 z-50 bg-gradient-to-b from-sanctuary-900 via-sanctuary-800 to-[#0C1D16] text-parchment-50 flex flex-col justify-between p-5 pt-11 sm:pt-6 max-w-xl mx-auto overflow-hidden animate-in fade-in">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 bg-sanctuary-700 border border-brass-400/60 text-brass-200 rounded-xl flex items-center justify-center font-display font-bold">
              ✝
            </div>
            <div>
              <h2 className="text-base font-display font-bold leading-tight">
                {lesson ? lesson.title : 'Scripture Study'}
              </h2>
              <p className="text-xs text-brass-200 font-semibold">
                Read these {rawVerses.length} verses before starting your drill
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-sanctuary-200 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Verses Scroll Area */}
        <div className="flex-1 overflow-y-auto py-4 space-y-3.5 my-2">
          {recapVerses.length > 0 && !lesson?.isChapterRecap && (
            <div className="p-3 bg-brass-400/15 border border-brass-400/40 rounded-2xl flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-brass-200 shrink-0" />
              <p className="text-[11px] text-parchment-100 leading-snug">
                <span className="font-bold text-brass-200">Includes Recap:</span>{' '}
                Also reviews earlier verses ({recapVerses.map(rv => rv.reference).slice(0, 4).join(', ')}
                {recapVerses.length > 4 ? ` +${recapVerses.length - 4} more` : ''}) &amp; verse sequence.
              </p>
            </div>
          )}
          {rawVerses.map((verse, idx) => (
            <div
              key={verse.id || idx}
              className="p-4 bg-white/5 border border-brass-400/25 rounded-2xl space-y-1.5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-sm text-brass-200">
                  {verse.reference}
                </span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-sanctuary-700 text-parchment-200 rounded-md">
                  {verse.topic}
                </span>
              </div>
              <p className="text-parchment-50 text-sm sm:text-base font-display italic leading-relaxed">
                "{verse.text}"
              </p>
            </div>
          ))}
        </div>

        {/* Action Button */}
        <div className="pt-2">
          <button
            onClick={() => {
              sound.tap();
              setStage('quiz');
              setStartTime(Date.now());
            }}
            className="w-full py-3.5 btn-brass font-black rounded-xl text-sm uppercase tracking-wider shadow-lg flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-current" /> Begin Practice ({rawVerses.length} Verses)
          </button>
        </div>
      </div>
    );
  }

  // ---------------- STAGE 3: COMPLETED CELEBRATION ----------------
  if (stage === 'completed') {
    if (mode === 'duel') {
      const accuracy = finalDuelStats?.accuracy ?? 100;
      const elapsed = finalDuelStats?.timeSeconds ?? 25;
      const correctCount = finalDuelStats?.correctCount ?? 0;
      const totalQ = finalDuelStats?.totalQuestions ?? questions.length;

      return (
        <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between p-6 pt-11 sm:pt-6 max-w-xl mx-auto animate-in zoom-in-95">
          <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-24 h-24 rounded-full bg-blue-100 border-4 border-blue-500 flex items-center justify-center shadow-lg text-4xl animate-bounce">
              ⚔️
            </div>
            <h2 className="text-2xl font-black text-slate-800">
              Duel Round Completed!
            </h2>
            <p className="text-xs text-slate-600 max-w-xs font-semibold">
              Accuracy is primary — fastest completion time breaks any tie!
            </p>

            <div className="grid grid-cols-2 gap-3 w-full max-w-xs pt-4">
              <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3 flex flex-col items-center justify-center">
                <span className="text-[11px] uppercase font-extrabold text-emerald-700 flex items-center gap-1">
                  <Check className="w-4 h-4 stroke-[3]" /> Accuracy
                </span>
                <span className="text-2xl font-black text-emerald-800">{accuracy}%</span>
              </div>

              <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 flex flex-col items-center justify-center">
                <span className="text-[11px] uppercase font-extrabold text-amber-700 flex items-center gap-1">
                  ⏱️ Speed
                </span>
                <span className="text-2xl font-black text-amber-800">{elapsed}s</span>
                <span className="text-[10px] text-amber-600 font-bold">Tie-Breaker Time</span>
              </div>
            </div>

            <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 rounded-xl text-[11px] text-sanctuary-900 font-medium max-w-xs">
              Your accuracy and time have been submitted. Once both players complete their round, the victor wins +25 XP &amp; +5 Coins!
            </div>
          </div>

          <div className="pt-2">
            <button
              onClick={() => onFinish && onFinish(finalDuelStats || { accuracy, timeSeconds: elapsed })}
              className="w-full py-3.5 btn-sanctuary font-extrabold rounded-xl text-base shadow-lg"
            >
              Submit Score & Continue
            </button>
          </div>
        </div>
      );
    }

    const elapsedSec = finalElapsedSec != null ? finalElapsedSec : (startTime ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : 30);
    const correctCount = resultsLog.filter(r => r.isCorrect).length;
    const totalAttempted = Math.max(1, resultsLog.length);
    const accuracy = Math.round((correctCount / totalAttempted) * 100);
    const streakTotal = completedStreak ?? (api.getUser()?.streak || 1);
    const isPassed = !lesson?.isUnitReview || accuracy >= 80;

    return (
      <LessonRewardScreen
        lesson={lesson}
        isPassed={isPassed}
        elapsedSec={elapsedSec}
        accuracy={accuracy}
        streakTotal={streakTotal}
        dailyCompletionSummary={dailyCompletionSummary}
        rewardData={rewardData}
        onPracticeAgain={() => {
          setStage('preview');
          setFinalElapsedSec(null);
          setCompletedStreak(null);
          setDailyCompletionSummary(null);
          setRewardData(null);
          setResultsLog([]);
          const fresh = shuffleArray(baseQuestions.length > 0 ? baseQuestions : questions).map(q =>
            q.type === 'word_scramble'
              ? { ...q, frozenIndices: [], retryAttempt: 0 }
              : { ...q, retryAttempt: 0 }
          );
          setQuestions(fresh);
          setCurrentIndex(0);
          resetQuestionState(fresh[0]);
        }}
        onContinue={() => onFinish && onFinish()}
      />
    );
  }

  // ---------------- STAGE 2: INTERACTIVE EXERCISE ENGINE ----------------
  if (questions.length === 0) {
    return (
      <div className="fixed inset-0 z-50 bg-white flex items-center justify-center">
        <div className="animate-spin text-blue-700">✝</div>
      </div>
    );
  }

  const currentQ = questions[currentIndex];
  const progressPercent = Math.round((currentIndex / questions.length) * 100);
  const hasFrozenChunks = currentQ.type === 'word_scramble' && (currentQ.frozenIndices?.length || 0) > 0;
  const totalScramblePlaced = hasFrozenChunks
    ? Object.values(slotSelections).filter(Boolean).length
    : Object.values(gapSelections).reduce((sum, list) => sum + list.length, 0);
  const gapSegmentsList = scrambleSegments.filter(s => s.type === 'gap');

  const getOptionStyle = (opt) => {
    if (!isAnswerChecked) {
      return selectedAnswer === opt
        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-sm'
        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800';
    }
    if (opt === currentQ.correctAnswer) {
      return 'border-emerald-500 bg-emerald-50 text-emerald-950 shadow-sm ring-2 ring-emerald-200';
    }
    if (selectedAnswer === opt) {
      return 'border-rose-400 bg-rose-50 text-rose-950';
    }
    return 'border-slate-200 bg-slate-50 text-slate-400 opacity-65';
  };

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between max-w-xl mx-auto">
      {/* Top Bar with Progress (padded down for status bar / notch) */}
      <div className="px-4 pt-10 pb-3 sm:pt-4 flex items-center gap-4 border-b border-slate-100">
        <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
          <X className="w-6 h-6" />
        </button>
        <div className="flex-1 bg-slate-200 h-3 rounded-full overflow-hidden">
          <div
            className="bg-emerald-500 h-full transition-all duration-300 rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <span className="text-xs font-bold text-slate-400">
          {currentIndex + 1}/{questions.length}
        </span>
      </div>

      {/* Main Question Body */}
      <div className="flex-1 overflow-y-auto p-5 flex flex-col">
        <div className="max-w-md mx-auto w-full my-auto space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-block px-2.5 py-1 bg-blue-100 text-blue-900 rounded-lg text-xs font-bold uppercase tracking-wider">
              {currentQ.type === 'reference_match'
                ? 'WHICH VERSE IS IT • KJV'
                : currentQ.type === 'verse_order'
                  ? `${currentQ.chapter} • BIBLICAL ORDER`
                  : `${currentQ.verse?.reference || 'KJV'} • KJV`}
            </div>
            {currentQ.isRecap && (
              <div className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-900 rounded-lg text-[11px] font-extrabold uppercase tracking-wider">
                <RefreshCw className="w-3 h-3" /> Recap
              </div>
            )}
            {(currentQ.type === 'word_scramble' || currentQ.type === 'clause_complete') && currentQ.chunkMode && (
              <div className="inline-block px-2.5 py-1 bg-amber-100 text-amber-900 rounded-lg text-[11px] font-extrabold uppercase tracking-wider">
                {CHUNK_MODE_LABELS[currentQ.chunkMode] || currentQ.chunkMode}
              </div>
            )}
            {currentQ.retryAttempt > 0 && (
              <div className="inline-block px-2.5 py-1 bg-rose-100 text-rose-800 rounded-lg text-[11px] font-extrabold uppercase tracking-wider">
                Fixing Mistake
              </div>
            )}
          </div>

          <h3 className="text-lg font-extrabold text-slate-900 leading-snug">
            {currentQ.prompt}
          </h3>

          {/* 1. Reference Matching Screen */}
          {currentQ.type === 'reference_match' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-2xl font-serif text-base italic text-slate-900">
                {currentQ.verseSnippet}
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((opt, i) => (
                  <button
                    key={i}
                    disabled={isAnswerChecked}
                    onClick={() => { sound.tap(); setSelectedAnswer(opt); }}
                    className={`w-full p-3.5 rounded-2xl text-left font-bold text-sm border-2 transition-all flex items-center justify-between gap-2 ${getOptionStyle(opt)}`}
                  >
                    <span>{opt}</span>
                    {isAnswerChecked && opt === currentQ.correctAnswer && (
                      <span className="text-emerald-700 font-black text-xs shrink-0">✓ Correct</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1b. Reverse Reference Drill: What does this passage say? */}
          {currentQ.type === 'reverse_reference' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((opt, i) => (
                  <button
                    key={i}
                    disabled={isAnswerChecked}
                    onClick={() => { sound.tap(); setSelectedAnswer(opt); }}
                    className={`w-full p-3.5 rounded-2xl text-left font-serif text-xs leading-relaxed border-2 transition-all ${getOptionStyle(opt)} ${
                      selectedAnswer === opt || (isAnswerChecked && opt === currentQ.correctAnswer) ? 'font-semibold' : ''
                    }`}
                  >
                    "{opt}"
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1c. Missing Clause Completion (Multiple Choice) */}
          {currentQ.type === 'clause_complete' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-2xl font-serif text-sm italic text-slate-900 leading-relaxed">
                "
                {currentQ.clausePrefix && <span>{currentQ.clausePrefix} </span>}
                <span className="font-sans not-italic font-extrabold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md">[ ... ]</span>
                {currentQ.clauseSuffix && <span> {currentQ.clauseSuffix}</span>}
                "
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((opt, i) => (
                  <button
                    key={i}
                    disabled={isAnswerChecked}
                    onClick={() => { sound.tap(); setSelectedAnswer(opt); }}
                    className={`w-full p-3.5 rounded-2xl text-left font-serif text-xs leading-relaxed border-2 transition-all ${getOptionStyle(opt)} ${
                      selectedAnswer === opt || (isAnswerChecked && opt === currentQ.correctAnswer) ? 'font-semibold' : ''
                    }`}
                  >
                    "{opt}"
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. Fill in the Blank */}
          {currentQ.type === 'fill_blank' && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl font-serif text-base text-slate-900 leading-relaxed">
                "{currentQ.blankText}"
              </div>

              <div className="flex flex-wrap gap-2 justify-center">
                {currentQ.options.map((opt, i) => (
                  <button
                    key={i}
                    disabled={isAnswerChecked}
                    onClick={() => { sound.tap(); setSelectedAnswer(opt); }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-sm border-2 transition-all ${getOptionStyle(opt)}`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3. Word-by-Word Fill in the Phrase / Verse Assembly (with 3+ Consecutive Word Freezing) */}
          {currentQ.type === 'word_scramble' && (
            <div className="space-y-3">
              {/* Context Prefix (for middle part, last part, and second half drills) */}
              {currentQ.prefixText && (
                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-sm font-serif text-slate-700 italic leading-relaxed">
                  "{currentQ.prefixText} ...
                </div>
              )}

              {/* Upper Assembly Target Area */}
              <div className={`min-h-24 p-4 rounded-2xl flex flex-wrap gap-x-2.5 gap-y-2.5 items-center content-start ${
                hasFrozenChunks
                  ? 'bg-white border-2 border-slate-200 shadow-xs'
                  : 'bg-slate-50 border-2 border-dashed border-slate-300'
              }`}>
                {scrambleSegments.map((seg) => {
                  if (seg.type === 'frozen') {
                    // Clean naturally spaced inline text (Duolingo style — no bubble, no lock icon)
                    return (
                      <span
                        key={seg.id}
                        className="text-[15px] sm:text-base font-medium text-slate-800 tracking-wide leading-relaxed select-none"
                        style={{ wordSpacing: '0.2em' }}
                      >
                        {seg.text}
                      </span>
                    );
                  }

                  const placed = gapSelections[seg.id] || [];
                  const isActiveGap = activeGapId === seg.id;

                  const getPlacedTileClass = (tileId, compact = false) => {
                    const sizeClass = compact ? 'px-2.5 py-1 rounded-lg' : 'px-3 py-1.5 rounded-xl';
                    if (isAnswerChecked && !isCorrect && wrongTileIds.includes(tileId)) {
                      return `${sizeClass} bg-rose-100 border-2 border-rose-300 text-rose-700 font-bold text-sm shadow-xs`;
                    }
                    if (isAnswerChecked && isCorrect) {
                      return `${sizeClass} bg-emerald-50 border-2 border-emerald-400 text-emerald-900 font-bold text-sm shadow-xs`;
                    }
                    return `${sizeClass} bg-white border-2 border-slate-300 font-bold text-sm text-slate-900 shadow-xs hover:bg-rose-50 active:scale-95 transition`;
                  };

                  // Single unfrozen gap (standard fresh attempt): show tiles cleanly directly in container
                  if (!hasFrozenChunks && gapSegmentsList.length === 1) {
                    return (
                      <React.Fragment key={seg.id}>
                        {placed.map((tile) => (
                          <button
                            key={tile.id}
                            disabled={isAnswerChecked}
                            onClick={() => handleUnselectWord(seg.id, tile)}
                            className={getPlacedTileClass(tile.id, false)}
                          >
                            {tile.word}
                          </button>
                        ))}
                        {placed.length === 0 && (
                          <span className="text-xs text-slate-400 italic mx-auto py-4">
                            Tap word tiles below in order to fill in the {(CHUNK_MODE_LABELS[currentQ.chunkMode] || 'phrase').toLowerCase()}
                          </span>
                        )}
                      </React.Fragment>
                    );
                  }

                  // One individual underline per missing word (staged ~4 chars wide, auto-sizes up/down to placed word)
                  const slotIndices = Array.from({ length: seg.expectedCount }, (_, offset) => seg.start + offset);
                  return (
                    <React.Fragment key={seg.id}>
                      {slotIndices.map((wordIdx) => {
                        const sid = `slot-${wordIdx}`;
                        const placedTile = slotSelections[sid];
                        const isActiveSlot = activeSlotId === sid;

                        if (placedTile) {
                          const isWrong = isAnswerChecked && !isCorrect && wrongTileIds.includes(placedTile.id);
                          const isRight = isAnswerChecked && isCorrect;
                          return (
                            <button
                              key={sid}
                              type="button"
                              disabled={isAnswerChecked}
                              onClick={() => handleUnselectSlotWord(sid, placedTile)}
                              className={`inline-flex items-center justify-center h-8 px-1.5 border-b-2 rounded-t-md font-bold text-[15px] sm:text-base transition active:scale-95 ${
                                isWrong
                                  ? 'bg-rose-100 border-rose-500 text-rose-700'
                                  : isRight
                                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                                    : 'bg-blue-50/40 border-blue-500 text-slate-900 hover:bg-rose-50'
                              }`}
                            >
                              {placedTile.word}
                            </button>
                          );
                        }

                        return (
                          <button
                            key={sid}
                            type="button"
                            disabled={isAnswerChecked}
                            aria-label={`Missing word ${wordIdx + 1}`}
                            onClick={() => setActiveSlotId(sid)}
                            className={`inline-flex items-end justify-center w-[4.5ch] h-8 border-b-2 transition cursor-pointer ${
                              isActiveSlot
                                ? 'border-blue-500 bg-blue-50/50 rounded-t-md'
                                : 'border-slate-300 hover:border-blue-400'
                            }`}
                          >
                            <span className="sr-only">Blank</span>
                          </button>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Context Suffix (for first part, middle part, and first half drills) */}
              {currentQ.suffixText && (
                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-sm font-serif text-slate-700 italic leading-relaxed">
                  ... {currentQ.suffixText}"
                </div>
              )}

              {/* Lower Fixed Bank: Kept words are removed; remaining tiles grey out when placed */}
              <div className="flex flex-wrap gap-1.5 justify-center pt-2">
                {scrambleBank.map((tile) => (
                  <button
                    key={tile.id}
                    disabled={tile.isUsed || isAnswerChecked}
                    onClick={() => handleSelectBankWord(tile)}
                    className={`px-3 py-1.5 rounded-xl font-bold text-sm transition-all shadow-sm ${
                      tile.isUsed
                        ? 'bg-slate-200 text-slate-400 border border-transparent opacity-25 cursor-not-allowed scale-95'
                        : 'bg-white border-2 border-slate-200 text-slate-900 hover:border-blue-400 active:scale-95'
                    }`}
                  >
                    {tile.word}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. Full Verse Recitation (Exact full-verse first-letter typing) */}
          {currentQ.type === 'full_recitation' && (
            <div className="space-y-3">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
                Type the first letter of <strong>all {currentQ.firstLetters.length} words</strong> to recite this entire verse from memory!
              </div>

              <input
                type="text"
                autoFocus
                disabled={isAnswerChecked}
                value={firstLetterInput}
                onChange={(e) => setFirstLetterInput(e.target.value)}
                placeholder="Type first letters e.g. f g s l..."
                className="w-full p-3 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-2xl text-base font-mono tracking-widest focus:outline-none focus:border-blue-600 uppercase"
              />

              <p className="text-[11px] text-slate-500 font-semibold">
                Letters typed: {firstLetterInput.replace(/[^a-zA-Z]/g, '').length} / {currentQ.firstLetters.length}
              </p>
            </div>
          )}

          {/* 5. Sequential Verse Ordering Challenge */}
          {currentQ.type === 'verse_order' && (
            <div className="space-y-3">
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 font-semibold">
                Tap each scripture card in biblical order for {currentQ.referenceRange || currentQ.chapter}:
              </div>

              {/* Upper Selected Sequence Area */}
              <div className="min-h-24 p-2.5 bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl space-y-2">
                {orderSelected.map((tile, idx) => (
                  <div
                    key={tile.id}
                    onClick={() => !isAnswerChecked && handleUnselectOrderVerse(tile)}
                    className="p-3 bg-white border border-slate-300 rounded-xl flex items-start gap-2.5 cursor-pointer shadow-sm hover:bg-rose-50 transition"
                  >
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-900 font-serif italic leading-relaxed">"{tile.text}"</p>
                    </div>
                  </div>
                ))}
                {orderSelected.length === 0 && (
                  <div className="py-5 text-center text-xs text-slate-400 italic">
                    Tap scripture cards below to place them in 1st, 2nd, 3rd sequence
                  </div>
                )}
              </div>

              {/* Lower Deck of Available Verses */}
              <div className="space-y-2 pt-1">
                {orderBank.map((tile) => (
                  <button
                    key={tile.id}
                    disabled={tile.isUsed || isAnswerChecked}
                    onClick={() => handleSelectOrderVerse(tile)}
                    className={`w-full p-3 rounded-xl text-left border-2 transition shadow-sm ${
                      tile.isUsed
                        ? 'bg-slate-100 text-slate-300 border-transparent opacity-30 cursor-not-allowed scale-[0.98]'
                        : 'bg-white border-slate-200 hover:border-blue-500 text-slate-900 active:scale-95'
                    }`}
                  >
                    <p className="text-xs text-slate-900 font-serif italic leading-relaxed">"{tile.text}"</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Action Footer (Duolingo-style clear Green Correct / Red Incorrect feedback) */}
      <div className={`p-4 pb-6 sm:pb-4 border-t-2 shrink-0 transition-colors ${
        !isAnswerChecked
          ? 'bg-white border-slate-200'
          : isCorrect
            ? 'bg-emerald-100 border-emerald-200'
            : 'bg-rose-100 border-rose-200'
      }`}>
        {isAnswerChecked && !isCorrect ? (
          <div className="max-w-md mx-auto flex flex-col gap-3">
            {/* Duolingo-style Red Incorrect Header */}
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <X className="w-4 h-4 stroke-[3.5]" />
              </div>
              <p className="font-black text-lg text-rose-600 tracking-tight">
                Incorrect
              </p>
            </div>

            {/* Specific Error Messages + Entire Verse Pulled Up with Generous Blank Space */}
            <div className="max-h-[52vh] overflow-y-auto space-y-3 text-left pr-1 pb-5">
              {/* High-Contrast Specific Error Callout */}
              {errorDetails?.messages?.length > 0 && (
                <div className="bg-rose-200/75 border border-rose-300 rounded-xl px-3.5 py-2.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-rose-800">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>What Went Wrong</span>
                  </div>
                  {errorDetails.messages.map((msg, idx) => (
                    <p key={idx} className="text-xs sm:text-sm font-extrabold text-rose-950 leading-snug">
                      • {msg}
                    </p>
                  ))}
                </div>
              )}

              {/* Airy Full-Verse Card with Extra Bottom Blank Space so Nothing Looks Cut Off */}
              <div className="bg-white border border-rose-200 rounded-2xl p-4 pb-8 space-y-2 shadow-xs">
                <p className="font-black text-xs uppercase tracking-wider text-rose-600">
                  Correct Answer{currentQ.verse?.reference ? ` — ${currentQ.verse.reference}` : ''}
                </p>

                {currentQ.type === 'reference_match' && (
                  <div className="space-y-2.5">
                    <p className="inline-block text-base font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded-lg underline decoration-rose-600 decoration-2 underline-offset-4">
                      {currentQ.correctAnswer}
                    </p>
                    {currentQ.verse && (
                      <p className="text-[15px] sm:text-base text-slate-700 leading-8" style={{ wordSpacing: '0.16em' }}>
                        "{currentQ.verse.text}"
                      </p>
                    )}
                  </div>
                )}

                {currentQ.type === 'fill_blank' && (
                  <div>
                    {Array.isArray(currentQ.verseWords) && currentQ.targetIdx != null ? (
                      <p className="text-[15px] sm:text-base text-slate-700 leading-8" style={{ wordSpacing: '0.16em' }}>
                        {currentQ.verseWords.map((w, idx) => (
                          <React.Fragment key={idx}>
                            {idx > 0 ? ' ' : ''}
                            {idx === currentQ.targetIdx ? (
                              <span className="bg-rose-100 text-rose-800 font-black underline decoration-rose-600 decoration-2 underline-offset-4 px-1 py-0.5 rounded-md">
                                {w}
                              </span>
                            ) : (
                              <span>{w}</span>
                            )}
                          </React.Fragment>
                        ))}
                      </p>
                    ) : (
                      <p className="text-[15px] text-slate-700 leading-8">
                        "{currentQ.verse?.text || currentQ.correctAnswer}"
                      </p>
                    )}
                  </div>
                )}

                {currentQ.type === 'clause_complete' && (
                  <p className="text-[15px] sm:text-base text-slate-700 leading-8" style={{ wordSpacing: '0.16em' }}>
                    {currentQ.clausePrefix && <span>{currentQ.clausePrefix} </span>}
                    <span className="bg-rose-100 text-rose-800 font-black underline decoration-rose-600 decoration-2 underline-offset-4 px-1 py-0.5 rounded-md">
                      {currentQ.correctAnswer}
                    </span>
                    {currentQ.clauseSuffix && <span> {currentQ.clauseSuffix}</span>}
                  </p>
                )}

                {currentQ.type === 'word_scramble' && (
                  <div className="space-y-3">
                    {/* Entire Verse with calm slate for correct/context words and bold red highlight for mistakes */}
                    <p
                      className="text-[15px] sm:text-base text-slate-600 leading-8 tracking-wide"
                      style={{ wordSpacing: '0.18em' }}
                    >
                      {currentQ.prefixText && (
                        <span>{currentQ.prefixText} </span>
                      )}
                      {buildSegments(currentQ.cleanWords, lastFreezeSummary?.frozenIndices || []).map((seg, idx) => (
                        <React.Fragment key={seg.id}>
                          {idx > 0 ? ' ' : ''}
                          {seg.type === 'frozen' ? (
                            <span className="font-semibold text-slate-800">{seg.text}</span>
                          ) : (
                            <span className="bg-rose-100 text-rose-800 font-black underline decoration-rose-600 decoration-2 underline-offset-4 px-1 py-0.5 rounded-md">
                              {currentQ.cleanWords.slice(seg.start, seg.end + 1).join(' ')}
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                      {currentQ.suffixText && (
                        <span> {currentQ.suffixText}</span>
                      )}
                    </p>
                    {lastFreezeSummary && lastFreezeSummary.frozenCount > 0 && mode !== 'duel' && (
                      <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        {lastFreezeSummary.frozenCount} words in the right order will stay filled in when you retry this verse.
                      </p>
                    )}
                  </div>
                )}

                {currentQ.type === 'full_recitation' && currentQ.verse && (
                  <div>
                    {Array.isArray(currentQ.recitationWords) && errorDetails?.recitationMatchedIndices ? (
                      <p
                        className="text-[15px] sm:text-base text-slate-600 leading-8 tracking-wide"
                        style={{ wordSpacing: '0.18em' }}
                      >
                        {(() => {
                          const matchedSet = new Set(errorDetails.recitationMatchedIndices);
                          return currentQ.recitationWords.map((w, idx) => (
                            <React.Fragment key={idx}>
                              {idx > 0 ? ' ' : ''}
                              {matchedSet.has(idx) ? (
                                <span className="font-medium text-slate-700">{w.raw}</span>
                              ) : (
                                <span className="bg-rose-100 text-rose-800 font-black underline decoration-rose-600 decoration-2 underline-offset-4 px-1 py-0.5 rounded-md">
                                  {w.raw}
                                </span>
                              )}
                            </React.Fragment>
                          ));
                        })()}
                      </p>
                    ) : (
                      <p className="text-[15px] text-slate-700 font-medium leading-8" style={{ wordSpacing: '0.16em' }}>
                        "{currentQ.verse.text}"
                      </p>
                    )}
                  </div>
                )}

                {currentQ.type === 'reverse_reference' && currentQ.verse && (
                  <p className="text-[15px] sm:text-base text-slate-800 font-medium leading-8" style={{ wordSpacing: '0.16em' }}>
                    "{currentQ.verse.text}"
                  </p>
                )}

                {currentQ.type === 'verse_order' && (
                  <div className="space-y-2.5">
                    {(currentQ.verses || []).map((v, idx) => (
                      <div key={v.id || idx} className="flex items-start gap-2">
                        <span className="w-5 h-5 rounded-full bg-rose-600 text-white font-black text-[10px] flex items-center justify-center shrink-0 mt-1">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <span className="text-xs font-extrabold text-rose-700 block">
                            {v.reference}
                          </span>
                          <p className="text-sm text-slate-700 leading-relaxed">
                            "{v.text}"
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={handleNext}
              className="w-full py-3.5 bg-wax-600 hover:bg-wax-700 text-white font-black uppercase tracking-wider rounded-xl text-sm shadow-sm transition active:scale-[0.98]"
            >
              Got It
            </button>
          </div>
        ) : isAnswerChecked && isCorrect ? (
          <div className="max-w-md mx-auto flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-sanctuary-700 text-brass-200 flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[3.5]" />
              </div>
              <p className="font-display font-bold text-lg text-sanctuary-800 tracking-tight">
                Correct — Amen!
              </p>
            </div>

            <button
              onClick={handleNext}
              className="w-full py-3.5 btn-sanctuary font-black uppercase tracking-wider rounded-xl text-sm"
            >
              Continue
            </button>
          </div>
        ) : (
          <div className="max-w-md mx-auto">
            <button
              onClick={handleCheck}
              disabled={
                (currentQ.type === 'reference_match' || currentQ.type === 'fill_blank' || currentQ.type === 'reverse_reference' || currentQ.type === 'clause_complete') && !selectedAnswer ||
                currentQ.type === 'word_scramble' && totalScramblePlaced === 0 ||
                currentQ.type === 'verse_order' && orderSelected.length < currentQ.correctSequence.length ||
                currentQ.type === 'full_recitation' && !firstLetterInput.trim()
              }
              className="w-full py-3.5 btn-sanctuary font-black uppercase tracking-wider rounded-xl text-sm disabled:bg-parchment-200 disabled:bg-none disabled:text-ink-400 disabled:shadow-none disabled:cursor-not-allowed transition"
            >
              Check Answer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
