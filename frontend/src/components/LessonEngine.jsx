import React, { useState, useEffect } from 'react';
import { X, ArrowRight, Check, AlertCircle, Sparkles, RefreshCw, Trophy, Flame, Gem, BookOpen, Play } from 'lucide-react';
import confetti from 'canvas-confetti';
import { sound } from '../utils/sound';
import { api } from '../api';

export default function LessonEngine({ lesson, mode = 'lesson', onFinish, onClose, customVerses = null }) {
  const [stage, setStage] = useState('preview'); // 'preview' | 'quiz' | 'completed'
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState(null);

  // Duolingo fixed-bank word scramble state
  const [scrambleBank, setScrambleBank] = useState([]);
  const [scrambleSelected, setScrambleSelected] = useState([]);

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

  const rawVerses = customVerses || (lesson ? lesson.verses : []);
  const chunkMode = lesson ? lesson.chunkMode || 'full' : 'full';

  // Fisher-Yates shuffle that guarantees rearrangement when array length >= 2
  function shuffleArray(arr) {
    if (!arr || arr.length <= 1) return arr ? [...arr] : [];
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = result[i];
      result[i] = result[j];
      result[j] = temp;
    }
    // Guarantee it is not in original order if length >= 2
    if (result.length >= 2 && result.every((item, idx) => item === arr[idx])) {
      const tmp = result[0];
      result[0] = result[1];
      result[1] = tmp;
    }
    return result;
  }

  // Check if verses are consecutive in the same chapter (verse by verse "one by one")
  function areVersesConsecutive(verses) {
    if (!verses || verses.length < 2) return false;
    const first = verses[0];
    if (!first.chapter || !first.verseNumber) return false;
    for (let i = 1; i < verses.length; i++) {
      const prev = verses[i - 1];
      const curr = verses[i];
      if (curr.book !== first.book || curr.chapter !== first.chapter) return false;
      if (curr.verseNumber !== prev.verseNumber + 1) return false;
    }
    return true;
  }

  function getVerseChunk(cleanWords, mode) {
    const len = cleanWords.length;
    if (len <= 5 || mode === 'full') {
      return {
        targetWords: cleanWords,
        prefixText: '',
        suffixText: ''
      };
    }

    const oneThird = Math.max(2, Math.floor(len / 3));
    const twoThirds = Math.max(oneThird + 2, Math.floor((len * 2) / 3));

    if (mode === 'first_third') {
      return {
        targetWords: cleanWords.slice(0, oneThird),
        prefixText: '',
        suffixText: '... ' + cleanWords.slice(oneThird).join(' ')
      };
    } else if (mode === 'second_third') {
      return {
        targetWords: cleanWords.slice(oneThird, twoThirds),
        prefixText: cleanWords.slice(0, oneThird).join(' ') + ' ...',
        suffixText: '... ' + cleanWords.slice(twoThirds).join(' ')
      };
    } else if (mode === 'last_third') {
      return {
        targetWords: cleanWords.slice(twoThirds),
        prefixText: cleanWords.slice(0, twoThirds).join(' ') + ' ...',
        suffixText: ''
      };
    }

    return {
      targetWords: cleanWords,
      prefixText: '',
      suffixText: ''
    };
  }

  function generateReferenceDistractors(correctRef) {
    const pool = [
      'Romans 3:23', 'Romans 6:23', 'Romans 5:8', 'Romans 10:9', 'Romans 10:13',
      'John 3:16', 'John 14:6', 'John 1:1', 'Ephesians 2:8', 'Titus 3:5',
      '1 John 5:13', 'John 10:28', 'Revelation 20:12', 'Proverbs 11:30',
      'James 2:10', 'Romans 5:12', 'Romans 4:5', 'Colossians 2:9',
      'Galatians 2:20', 'Philippians 4:13', '2 Timothy 3:16'
    ].filter(r => r !== correctRef);

    const distractors = shuffleArray(pool).slice(0, 3);
    return shuffleArray([correctRef, ...distractors]);
  }

  // Question Builders
  function makeRefMatch(verse, pool) {
    if (!verse) return null;
    return {
      type: 'reference_match',
      verse,
      prompt: `Where is this verse found in the King James Bible?`,
      verseSnippet: `"${verse.text}"`,
      correctAnswer: verse.reference,
      options: generateReferenceDistractors(verse.reference)
    };
  }

  function makeReverseRef(verse, pool = []) {
    if (!verse) return null;
    const otherTexts = pool.filter(v => v.reference !== verse.reference).map(v => v.text);
    const fallbacks = [
      "For all have sinned, and come short of the glory of God;",
      "For by grace are ye saved through faith; and that not of yourselves: it is the gift of God:",
      "These things have I written unto you that believe on the name of the Son of God;"
    ];
    const distractors = shuffleArray([...otherTexts, ...fallbacks].filter(t => t !== verse.text)).slice(0, 2);
    return {
      type: 'reverse_reference',
      verse,
      prompt: `Which scripture text is found in ${verse.reference}?`,
      correctAnswer: verse.text,
      options: shuffleArray([verse.text, ...distractors])
    };
  }

  function makeFillBlank(verse, blankPosition = 'middle') {
    if (!verse) return null;
    const words = verse.text.split(' ');
    if (words.length <= 4) {
      const target = words[0].replace(/[^a-zA-Z]/g, '');
      return {
        type: 'fill_blank',
        verse,
        prompt: `Fill in the missing words from ${verse.reference}:`,
        blankText: words.map((w, i) => i === 0 ? '___________' : w).join(' '),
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
      prompt: `Fill in the missing word from ${verse.reference}:`,
      blankText: cleanWords.join(' '),
      correctAnswer: targetWord,
      options: shuffleArray([targetWord, ...distractors])
    };
  }

  function makePhraseComplete(verse, pool = []) {
    if (!verse) return null;
    const rawWords = verse.text.replace(/[\u201C\u201D"]/g, '').split(' ');
    if (rawWords.length < 5) return makeFillBlank(verse, 'middle');

    const mid = Math.floor(rawWords.length / 2);
    const prefix = rawWords.slice(0, mid).join(' ');
    const suffix = rawWords.slice(mid).join(' ');

    const otherSuffixes = pool
      .filter(v => v.reference !== verse.reference)
      .map(v => {
        const w = v.text.split(' ');
        return w.slice(Math.floor(w.length / 2)).join(' ');
      });
    const fallbackClauses = [
      "that ye might believe on the name of the Son of God.",
      "and walk in love, as Christ also hath loved us.",
      "according to the glorious gospel of the blessed God."
    ];
    const distractors = shuffleArray([...otherSuffixes, ...fallbackClauses].filter(s => s !== suffix)).slice(0, 2);

    return {
      type: 'clause_complete',
      verse,
      prompt: `Fill in the blank phrase (not the entire verse):`,
      clausePrefix: prefix,
      correctAnswer: suffix,
      options: shuffleArray([suffix, ...distractors])
    };
  }

  function makeWordScramble(verse, chunkSetting = 'first_third') {
    if (!verse) return null;
    const rawWords = verse.text.replace(/[\u201C\u201D"]/g, '').split(' ');
    const cleanWords = rawWords.map(w => w.replace(/[.,;:!?—()]/g, '').trim()).filter(Boolean);
    const chunkData = getVerseChunk(cleanWords, chunkSetting);

    let promptText = `Arrange the words for this phrase (${verse.reference}):`;
    if (chunkSetting === 'first_third') promptText = `Arrange the OPENING phrase of ${verse.reference}:`;
    else if (chunkSetting === 'second_third') promptText = `Arrange the MIDDLE phrase of ${verse.reference}:`;
    else if (chunkSetting === 'last_third') promptText = `Arrange the CLOSING phrase of ${verse.reference}:`;
    else if (chunkSetting === 'full') promptText = `Assemble the complete verse for ${verse.reference}:`;

    return {
      type: 'word_scramble',
      verse,
      prompt: promptText,
      cleanWords: chunkData.targetWords,
      prefixText: chunkData.prefixText,
      suffixText: chunkData.suffixText
    };
  }

  function makeRecitation(verse) {
    if (!verse) return null;
    return {
      type: 'full_recitation',
      verse,
      prompt: `Recite ${verse.reference} from memory (First-letter typing):`,
      firstLetters: verse.text.split(' ').map(w => w.replace(/[^a-zA-Z]/g, '')[0]?.toLowerCase()).filter(Boolean).join('')
    };
  }

  function makeVerseOrder(verses) {
    if (!verses || verses.length < 2) return null;
    const refStart = verses[0].reference;
    const refEnd = verses[verses.length - 1].reference;
    const refRange = refStart === refEnd ? refStart : `${refStart} – ${refEnd}`;
    const chName = verses[0].reference.split(':')[0];

    return {
      type: 'verse_order',
      prompt: `Arrange these scriptures in their exact biblical sequence:`,
      chapter: chName,
      referenceRange: refRange,
      correctSequence: verses.map(v => v.reference),
      verses: verses
    };
  }

  // Generate exercises for this lesson (5 to 8 questions, distinct game order per lesson)
  useEffect(() => {
    if (!rawVerses || rawVerses.length === 0) return;

    const lessonIdx = lesson?.lessonIndex || 1;
    const isExam = !!(lesson?.isUnitReview || lesson?.isExam);
    const verses = rawVerses;
    const pool = rawVerses;

    const v0 = verses[0];
    const v1 = verses[1] || v0;
    const v2 = verses[2] || v0;
    const v3 = verses[3] || v1;
    const v4 = verses[4] || v2;
    const v5 = verses[5] || v3;

    let drillList = [];

    if (isExam) {
      // UNIT EXAM: Exactly 8 comprehensive questions across all unit verses
      drillList = [
        makeRefMatch(v0, pool),
        makeReverseRef(v1, pool),
        makeFillBlank(v2, 'middle'),
        makePhraseComplete(v3, pool),
        makeWordScramble(v0, 'full'),
        (areVersesConsecutive(verses) && verses.length >= 3)
          ? makeVerseOrder(verses.slice(0, Math.min(3, verses.length)))
          : makeWordScramble(v1, 'full'),
        makeRecitation(v2),
        makeRecitation(v3)
      ];
    } else {
      // 7 Progressive Lessons with distinct game sequences (5 to 7 questions each)
      switch (lessonIdx % 7) {
        case 1:
          // Lesson 1: Discovery & Recognition (Reverse Ref, Fill Word, Where Found, Phrase Complete, Scramble Open, Fill Word)
          drillList = [
            makeReverseRef(v0, pool),
            makeFillBlank(v0, 'middle'),
            makeRefMatch(v1, pool),
            makePhraseComplete(v0, pool),
            makeWordScramble(v1, 'first_third'),
            makeFillBlank(v1, 'end')
          ];
          break;

        case 2:
          // Lesson 2: Phrases & Middle Clauses (Word Scramble Mid, Phrase Complete, Where Found, Scramble Mid, Fill Word, Reverse Ref)
          drillList = [
            makeWordScramble(v0, 'second_third'),
            makePhraseComplete(v1, pool),
            makeRefMatch(v0, pool),
            makeWordScramble(v1, 'second_third'),
            makeFillBlank(v0, 'start'),
            makeReverseRef(v1, pool)
          ];
          break;

        case 3:
          // Lesson 3: Next Verses Intro + Spaced Review (Where Found, Fill Word, Phrase Complete, Spaced Reverse, Scramble Open, Spaced Phrase)
          drillList = [
            makeRefMatch(v2, pool),
            makeFillBlank(v3, 'middle'),
            makePhraseComplete(v2, pool),
            makeReverseRef(v0, pool),
            makeWordScramble(v3, 'first_third'),
            makePhraseComplete(v1, pool)
          ];
          break;

        case 4:
          // Lesson 4: Cross-Passage Phrase Mastery (Phrase Complete, Scramble Mid, Reverse Ref, Fill Word, Scramble Last, Where Found)
          drillList = [
            makePhraseComplete(v3, pool),
            makeWordScramble(v2, 'second_third'),
            makeReverseRef(v2, pool),
            makeFillBlank(v1, 'start'),
            makeWordScramble(v0, 'last_third'),
            makeRefMatch(v3, pool)
          ];
          break;

        case 5:
          // Lesson 5: Full Verse Debut (Where Found, Phrase Complete, Full Scramble, Recitation, Order/Scramble, Reverse Ref)
          drillList = [
            makeRefMatch(v4, pool),
            makePhraseComplete(v5, pool),
            makeWordScramble(v0, 'full'),
            makeRecitation(v1),
            areVersesConsecutive([v0, v1]) ? makeVerseOrder([v0, v1]) : makeWordScramble(v1, 'full'),
            makeReverseRef(v4, pool)
          ];
          break;

        case 6:
          // Lesson 6: Cumulative Full Assembly (Full Scramble, Recitation, Reverse Ref, Phrase Complete, Full Scramble, Recitation)
          drillList = [
            makeWordScramble(v2, 'full'),
            makeRecitation(v3),
            makeReverseRef(v0, pool),
            makePhraseComplete(v4, pool),
            makeWordScramble(v3, 'full'),
            makeRecitation(v0)
          ];
          break;

        case 0:
        default:
          // Lesson 7: Complete Passage Flow & Synthesis
          drillList = [
            areVersesConsecutive(verses.slice(0, 3))
              ? makeVerseOrder(verses.slice(0, 3))
              : makeRefMatch(v0, pool),
            makeRecitation(v2),
            makeWordScramble(v4, 'full'),
            makeRecitation(v4),
            makeReverseRef(v2, pool),
            makeWordScramble(v5, 'full')
          ];
          break;
      }
    }

    // Filter out nulls and trim to 5-8 questions max
    const validQuestions = drillList.filter(Boolean).slice(0, 8);
    setQuestions(validQuestions);
    setCurrentIndex(0);
    resetQuestionState(validQuestions[0]);
  }, [lesson, customVerses]);

  function resetQuestionState(q) {
    setSelectedAnswer(null);
    setIsAnswerChecked(false);
    setIsCorrect(false);
    setFirstLetterInput('');

    if (q && q.type === 'word_scramble') {
      const targetWords = q.cleanWords || [];
      const lowerTargets = new Set(targetWords.map(w => w.toLowerCase()));

      // Candidate distractor words from other lesson verses
      const otherWords = (rawVerses || [])
        .flatMap(v => v.text.replace(/[\u201C\u201D",.;:!?—()]/g, '').split(' '))
        .map(w => w.trim())
        .filter(w => w.length >= 3 && !lowerTargets.has(w.toLowerCase()));

      // Biblical fallback words that don't belong in this phrase
      const bibleFallbacks = [
        'grace', 'faith', 'righteousness', 'glory', 'Christ', 'Lord', 'God',
        'everlasting', 'mercy', 'peace', 'saved', 'heart', 'spirit', 'truth',
        'light', 'love', 'hope', 'life', 'unto', 'shall', 'behold', 'power',
        'holy', 'commandment', 'works', 'gospel', 'blood'
      ].filter(w => !lowerTargets.has(w.toLowerCase()));

      const combinedPool = Array.from(new Set([...otherWords, ...bibleFallbacks]));
      // Pick 2 or 3 extra words that don't belong
      const pickedDistractors = shuffleArray(combinedPool).slice(0, 3);

      // Target word tiles
      const targetTiles = targetWords.map((word, idx) => ({
        id: `tile-${idx}-${word}-${Math.random().toString(36).slice(2, 6)}`,
        word,
        isUsed: false,
        isDistractor: false
      }));

      // Extra distractor tiles
      const distractorTiles = pickedDistractors.map((word, idx) => ({
        id: `distractor-${idx}-${word}-${Math.random().toString(36).slice(2, 6)}`,
        word,
        isUsed: false,
        isDistractor: true
      }));

      // Combine and shuffle thoroughly with Fisher-Yates
      let shuffledTiles = shuffleArray([...targetTiles, ...distractorTiles]);
      if (targetTiles.length >= 2 && shuffledTiles[0].word === targetTiles[0].word && shuffledTiles[1].word === targetTiles[1].word) {
        shuffledTiles = shuffleArray(shuffledTiles);
      }
      setScrambleBank(shuffledTiles);
      setScrambleSelected([]);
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

  function generateReferenceDistractors(correctRef) {
    const pool = [
      'Romans 3:23', 'Romans 6:23', 'Romans 5:8', 'Romans 10:9', 'Romans 10:13',
      'John 3:16', 'John 14:6', 'John 1:1', 'Ephesians 2:8', 'Titus 3:5',
      '1 John 5:13', 'John 10:28', 'Revelation 20:12', 'Proverbs 11:30',
      'James 2:10', 'Romans 5:12', 'Romans 4:5', 'Colossians 2:9'
    ].filter(r => r !== correctRef);

    const distractors = pool.sort(() => 0.5 - Math.random()).slice(0, 3);
    return [correctRef, ...distractors].sort(() => 0.5 - Math.random());
  }

  function createFillInBlank(text) {
    const words = text.split(' ');
    if (words.length <= 4) {
      return {
        blankText: text,
        correctOption: words[0].replace(/[.,;:!?]/g, ''),
        options: [words[0].replace(/[.,;:!?]/g, ''), 'God', 'grace', 'faith'].sort(() => 0.5 - Math.random())
      };
    }

    const targetIdx = Math.floor(words.length / 2);
    const targetWord = words[targetIdx].replace(/[^a-zA-Z]/g, '');
    const cleanWords = [...words];
    cleanWords[targetIdx] = '___________';

    const distractorWords = ['righteousness', 'saved', 'grace', 'commandeth', 'glory', 'mercy', 'eternal', 'faith', 'truth', 'Lord']
      .filter(w => w.toLowerCase() !== targetWord.toLowerCase());

    const options = [targetWord, ...distractorWords.sort(() => 0.5 - Math.random()).slice(0, 2)]
      .sort(() => 0.5 - Math.random());

    return {
      blankText: cleanWords.join(' '),
      correctOption: targetWord,
      options
    };
  }

  // Check Answer Handler
  const handleCheck = () => {
    sound.init();
    let correct = false;

    if (currentQ.type === 'reference_match' || currentQ.type === 'fill_blank' || currentQ.type === 'reverse_reference' || currentQ.type === 'clause_complete') {
      correct = selectedAnswer === currentQ.correctAnswer;
    } else if (currentQ.type === 'word_scramble') {
      const formedWords = scrambleSelected.map(s => s.word.toLowerCase());
      const targetWords = currentQ.cleanWords.map(w => w.toLowerCase());
      correct = formedWords.length === targetWords.length && formedWords.every((w, i) => w === targetWords[i]);
    } else if (currentQ.type === 'verse_order') {
      const selectedRefs = orderSelected.map(s => s.reference);
      const targetRefs = currentQ.correctSequence;
      correct = selectedRefs.length === targetRefs.length && selectedRefs.every((ref, i) => ref === targetRefs[i]);
    } else if (currentQ.type === 'full_recitation') {
      const cleanInput = firstLetterInput.replace(/[^a-zA-Z]/g, '').toLowerCase();
      correct = cleanInput.startsWith(currentQ.firstLetters.slice(0, Math.min(10, currentQ.firstLetters.length)));
    }

    setIsCorrect(correct);
    setIsAnswerChecked(true);

    if (correct) {
      sound.correct();
    }

    setResultsLog(prev => [
      ...prev,
      { verseId: currentQ.verse ? currentQ.verse.id : (currentQ.verses?.[0]?.id || 'order-drill'), isCorrect: correct }
    ]);

    // If incorrect: No penalty in lesson mode, loop back to end of session.
    // In duel mode: wrong answers STAY wrong! Mistakes are not retried.
    if (!correct && mode !== 'duel') {
      setQuestions(prev => [...prev, currentQ]);
    }
  };

  const handleNext = async () => {
    sound.tap();
    if (currentIndex + 1 < questions.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      resetQuestionState(questions[nextIdx]);
    } else {
      setStage('completed');
      const elapsed = startTime ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : 25;
      setFinalElapsedSec(elapsed);

      const totalAttempted = Math.max(1, resultsLog.length);
      const correctCount = resultsLog.filter(r => r.isCorrect).length;
      const accuracy = Math.round((correctCount / totalAttempted) * 100);
      const isPassed = !lesson?.isUnitReview || accuracy >= 80;

      if (isPassed) {
        sound.victory();
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 }
        });
      } else {
        sound.incorrect();
      }

      if (mode === 'duel') {
        const totalQ = questions.length;
        const duelStats = {
          accuracy,
          timeSeconds: elapsed,
          correctCount,
          totalQuestions: totalQ
        };
        setFinalDuelStats(duelStats);
      } else if (lesson) {
        if (isPassed) {
          try {
            await api.completeLesson(lesson.id, accuracy, resultsLog);
          } catch (err) {
            console.error('Error saving lesson score:', err);
          }
        }
      }
    }
  };

  // Duolingo Fixed Bank: Tap tile in bank -> greys out, added to selected
  const handleSelectBankWord = (tile) => {
    if (tile.isUsed) return;
    sound.tap();
    setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: true } : t));
    setScrambleSelected(prev => [...prev, tile]);
  };

  // Tap word in answer sentence -> ungreys original tile in fixed bank
  const handleUnselectWord = (tile) => {
    sound.tap();
    setScrambleSelected(prev => prev.filter(t => t.id !== tile.id));
    setScrambleBank(prev => prev.map(t => t.id === tile.id ? { ...t, isUsed: false } : t));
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
      <div className="fixed inset-0 z-50 bg-slate-900 text-white flex flex-col justify-between p-5 pt-11 sm:pt-6 max-w-xl mx-auto overflow-hidden animate-in fade-in">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-yellow-400 text-slate-950 rounded-xl font-black">
              ✝
            </div>
            <div>
              <h2 className="text-base font-black leading-tight">
                {lesson ? lesson.title : 'Scripture Study'}
              </h2>
              <p className="text-xs text-yellow-400 font-semibold">
                Read these {rawVerses.length} verses before starting your drill
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Verses Scroll Area */}
        <div className="flex-1 overflow-y-auto py-4 space-y-3.5 my-2">
          {rawVerses.map((verse, idx) => (
            <div
              key={verse.id || idx}
              className="p-4 bg-slate-800/80 border border-slate-700 rounded-2xl space-y-1.5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-sm text-yellow-400">
                  {verse.reference}
                </span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-slate-700 text-slate-300 rounded-md">
                  {verse.topic}
                </span>
              </div>
              <p className="text-slate-100 text-sm sm:text-base font-serif italic leading-relaxed">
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
            className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-2xl text-sm uppercase tracking-wider btn-3d shadow-lg flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-current" /> Begin Practice Drills ({rawVerses.length} Verses)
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
              <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3 flex flex-col items-center">
                <span className="text-[11px] uppercase font-extrabold text-emerald-700 flex items-center gap-1">
                  <Check className="w-4 h-4 stroke-[3]" /> Accuracy
                </span>
                <span className="text-2xl font-black text-emerald-800">{accuracy}%</span>
                <span className="text-[10px] text-emerald-600 font-bold">{correctCount}/{totalQ} Correct</span>
              </div>

              <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 flex flex-col items-center">
                <span className="text-[11px] uppercase font-extrabold text-amber-700 flex items-center gap-1">
                  ⏱️ Speed
                </span>
                <span className="text-2xl font-black text-amber-800">{elapsed}s</span>
                <span className="text-[10px] text-amber-600 font-bold">Tie-Breaker Time</span>
              </div>
            </div>

            <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-[11px] text-blue-900 font-medium max-w-xs">
              Your accuracy and time have been submitted. Once both players complete their round, the victor is crowned and wins 25 Gems!
            </div>
          </div>

          <div className="pt-2">
            <button
              onClick={() => onFinish && onFinish(finalDuelStats || { accuracy, timeSeconds: elapsed })}
              className="w-full py-3.5 bg-blue-700 hover:bg-blue-800 text-white font-extrabold rounded-2xl text-base btn-3d shadow-lg"
            >
              Submit Score & Continue
            </button>
          </div>
        </div>
      );
    }

    const elapsedSec = finalElapsedSec != null ? finalElapsedSec : (startTime ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : 30);
    const timeFormatted = elapsedSec < 60 ? `${elapsedSec}s` : `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;
    const correctCount = resultsLog.filter(r => r.isCorrect).length;
    const totalAttempted = Math.max(1, resultsLog.length);
    const accuracy = Math.round((correctCount / totalAttempted) * 100);
    const streakTotal = (api.getUser()?.streak || 1);
    const isPassed = !lesson?.isUnitReview || accuracy >= 80;

    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between p-6 pt-11 sm:pt-6 max-w-xl mx-auto animate-in zoom-in-95">
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
          <div className={`w-24 h-24 rounded-full flex items-center justify-center shadow-lg text-4xl ${
            isPassed ? 'bg-yellow-100 border-4 border-yellow-400 animate-bounce' : 'bg-rose-100 border-4 border-rose-400'
          }`}>
            {isPassed ? (lesson?.isUnitReview ? '👑' : '🏆') : '📖'}
          </div>
          <h2 className="text-2xl font-black text-slate-800">
            {isPassed 
              ? (lesson?.isUnitReview ? 'Unit Review Mastered! Next Unit Unlocked!' : 'Lesson Completed!')
              : 'Review Required to Advance'}
          </h2>
          <p className="text-sm text-slate-600 max-w-xs font-serif italic">
            {isPassed
              ? '"Thy word have I hid in mine heart, that I might not sin against God." — Psalm 119:11'
              : `You scored ${accuracy}%. You must score at least 80% on this unit review to unlock the next unit.`}
          </p>

          <div className="grid grid-cols-3 gap-2 w-full max-w-sm pt-4">
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-2.5 flex flex-col items-center">
              <span className="text-[10px] uppercase font-black text-amber-700 flex items-center gap-1">
                ⏱️ Time
              </span>
              <span className="text-lg font-black text-amber-900 mt-0.5">{timeFormatted}</span>
              <span className="text-[9px] text-amber-600 font-semibold">Duration</span>
            </div>

            <div className={`border-2 rounded-2xl p-2.5 flex flex-col items-center ${
              isPassed ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'
            }`}>
              <span className={`text-[10px] uppercase font-black flex items-center gap-1 ${
                isPassed ? 'text-emerald-700' : 'text-rose-700'
              }`}>
                🎯 Accuracy
              </span>
              <span className={`text-lg font-black mt-0.5 ${
                isPassed ? 'text-emerald-900' : 'text-rose-900'
              }`}>{accuracy}%</span>
              <span className={`text-[9px] font-semibold ${
                isPassed ? 'text-emerald-600' : 'text-rose-600'
              }`}>
                {isPassed ? `${correctCount}/${totalAttempted} Right` : 'Need 80% to Pass'}
              </span>
            </div>

            <div className="bg-orange-50 border-2 border-orange-300 rounded-2xl p-2.5 flex flex-col items-center">
              <span className="text-[10px] uppercase font-black text-orange-700 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 fill-orange-500 text-orange-500" /> Streak
              </span>
              <span className="text-lg font-black text-orange-900 mt-0.5">{streakTotal} {streakTotal === 1 ? 'Day' : 'Days'}</span>
              <span className="text-[9px] text-orange-600 font-semibold">Daily Total</span>
            </div>
          </div>

          {isPassed && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 border border-blue-200 rounded-full text-xs font-bold text-blue-700">
              <Gem className="w-3.5 h-3.5 fill-blue-500 text-blue-500" /> +5 Talents Earned
            </div>
          )}
        </div>

        <div className="space-y-2">
          <button
            onClick={() => {
              setStage('preview');
              setFinalElapsedSec(null);
              const shuffled = shuffleArray(questions);
              setQuestions(shuffled);
              setCurrentIndex(0);
              resetQuestionState(shuffled[0]);
            }}
            className={`w-full py-3.5 font-extrabold rounded-2xl text-sm flex items-center justify-center gap-2 transition ${
              isPassed ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-rose-600 hover:bg-rose-700 text-white btn-3d shadow-lg'
            }`}
          >
            <RefreshCw className="w-4 h-4" /> {isPassed ? 'Practice Again' : 'Retake Unit Exam (80% to Pass)'}
          </button>

          <button
            onClick={() => onFinish && onFinish()}
            className={`w-full py-3.5 font-extrabold rounded-2xl text-base transition ${
              isPassed 
                ? 'bg-blue-700 hover:bg-blue-800 text-white btn-3d shadow-lg' 
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            {isPassed ? 'Continue' : 'Return to Path'}
          </button>
        </div>
      </div>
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
      <div className="flex-1 overflow-y-auto p-5 flex flex-col justify-center">
        <div className="max-w-md mx-auto w-full space-y-4">
          <div className="inline-block px-2.5 py-1 bg-blue-100 text-blue-900 rounded-lg text-xs font-bold uppercase tracking-wider">
            {currentQ.type === 'reference_match'
              ? 'SCRIPTURE MEMORY • KJV'
              : currentQ.type === 'verse_order'
                ? `${currentQ.chapter} • BIBLICAL ORDER`
                : `${currentQ.verse?.reference || 'KJV'} • KJV`}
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
                    className={`w-full p-3.5 rounded-2xl text-left font-bold text-sm border-2 transition-all ${
                      selectedAnswer === opt
                        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    {opt}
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
                    className={`w-full p-3.5 rounded-2xl text-left font-serif text-xs leading-relaxed border-2 transition-all ${
                      selectedAnswer === opt
                        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-sm font-semibold'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    "{opt}"
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1c. Missing Clause Completion */}
          {currentQ.type === 'clause_complete' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-2xl font-serif text-sm italic text-slate-900 leading-relaxed">
                "{currentQ.clausePrefix} <span className="font-sans not-italic font-bold text-blue-600">[ ... ]</span>"
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((opt, i) => (
                  <button
                    key={i}
                    disabled={isAnswerChecked}
                    onClick={() => { sound.tap(); setSelectedAnswer(opt); }}
                    className={`w-full p-3.5 rounded-2xl text-left font-serif text-xs leading-relaxed border-2 transition-all ${
                      selectedAnswer === opt
                        ? 'border-blue-600 bg-blue-50 text-blue-950 shadow-sm font-semibold'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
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
                    className={`px-4 py-2.5 rounded-xl font-bold text-sm border-2 transition-all ${
                      selectedAnswer === opt
                        ? 'border-blue-600 bg-blue-50 text-blue-950'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3. Word Scramble Bank (Chunked or Full) */}
          {currentQ.type === 'word_scramble' && (
            <div className="space-y-3">
              {/* Context Prefix (for 2nd and last third drills) */}
              {currentQ.prefixText && (
                <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-serif text-slate-600 italic">
                  "{currentQ.prefixText}"
                </div>
              )}

              {/* Upper Assembly Target Area */}
              <div className="min-h-24 p-3 bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl flex flex-wrap gap-1.5 items-center content-start">
                {scrambleSelected.map((tile) => (
                  <button
                    key={tile.id}
                    disabled={isAnswerChecked}
                    onClick={() => handleUnselectWord(tile)}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl font-bold text-sm text-slate-900 shadow-sm hover:bg-rose-50 active:scale-95 transition"
                  >
                    {tile.word}
                  </button>
                ))}
                {scrambleSelected.length === 0 && (
                  <span className="text-xs text-slate-400 italic mx-auto">
                    Tap word tiles below to form the phrase
                  </span>
                )}
              </div>

              {/* Context Suffix (for 1st and 2nd third drills) */}
              {currentQ.suffixText && (
                <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-serif text-slate-600 italic">
                  "{currentQ.suffixText}"
                </div>
              )}

              {/* Lower Fixed Bank: Tiles Stay Fixed In Place, Greyed Out When Used */}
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

          {/* 4. Full Verse Recitation (Gated) */}
          {currentQ.type === 'full_recitation' && (
            <div className="space-y-3">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
                Type the first letter of each word to recite this verse from memory!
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
                Letters typed: {firstLetterInput.length} / {currentQ.firstLetters.length}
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

      {/* Bottom Action Footer (Feedback banner) */}
      <div className={`p-4 border-t ${
        !isAnswerChecked 
          ? 'bg-white border-slate-200' 
          : isCorrect 
            ? 'bg-emerald-50 border-emerald-300' 
            : 'bg-amber-50 border-amber-300'
      }`}>
        <div className="max-w-md mx-auto flex items-center justify-between gap-4">
          {isAnswerChecked && (
            <div className="flex items-center gap-2.5">
              {isCorrect ? (
                <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold">
                  ✓
                </div>
              ) : (
                <div className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold">
                  !
                </div>
              )}
              <div>
                <p className={`font-extrabold text-sm ${isCorrect ? 'text-emerald-800' : 'text-amber-900'}`}>
                  {isCorrect ? 'Amen! Well done.' : 'Review this passage:'}
                </p>
                {!isCorrect && (
                  <p className="text-xs text-amber-900 font-serif line-clamp-2">
                    {currentQ.verse ? `"${currentQ.verse.text}"` : `Correct Sequence: ${currentQ.correctSequence.join(' ➔ ')}`}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="ml-auto">
            {!isAnswerChecked ? (
              <button
                onClick={handleCheck}
                disabled={
                  (currentQ.type === 'reference_match' || currentQ.type === 'fill_blank' || currentQ.type === 'reverse_reference' || currentQ.type === 'clause_complete') && !selectedAnswer ||
                  currentQ.type === 'word_scramble' && scrambleSelected.length === 0 ||
                  currentQ.type === 'verse_order' && orderSelected.length < currentQ.correctSequence.length ||
                  currentQ.type === 'full_recitation' && !firstLetterInput.trim()
                }
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-2xl text-sm btn-3d disabled:opacity-40"
              >
                Check
              </button>
            ) : (
              <button
                onClick={handleNext}
                className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-extrabold rounded-2xl text-sm btn-3d"
              >
                Continue
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
