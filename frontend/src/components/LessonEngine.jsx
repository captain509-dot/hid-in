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

  const [firstLetterInput, setFirstLetterInput] = useState('');
  const [isAnswerChecked, setIsAnswerChecked] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [resultsLog, setResultsLog] = useState([]);
  const [startTime, setStartTime] = useState(null);
  const [finalDuelStats, setFinalDuelStats] = useState(null);

  const rawVerses = customVerses || (lesson ? lesson.verses : []);
  const chunkMode = lesson ? lesson.chunkMode || 'full' : 'full';

  // Generate exercises for this lesson
  useEffect(() => {
    if (!rawVerses || rawVerses.length === 0) return;

    const generated = [];
    let fullRecitationCount = 0;

    rawVerses.forEach((verse, vIdx) => {
      // 1. Where is this verse? (Reference matching)
      generated.push({
        type: 'reference_match',
        verse,
        prompt: `Where is this verse found in the King James Bible?`,
        verseSnippet: `"${verse.text}"`,
        correctAnswer: verse.reference,
        options: generateReferenceDistractors(verse.reference)
      });

      // 2. Fill in the blank
      const fibData = createFillInBlank(verse.text);
      generated.push({
        type: 'fill_blank',
        verse,
        prompt: `Fill in the missing words from ${verse.reference}:`,
        blankText: fibData.blankText,
        missingWords: fibData.missingWords,
        correctAnswer: fibData.correctOption,
        options: fibData.options
      });

      // 3. Word Scramble (Chunked by thirds or full verse)
      const rawWords = verse.text.replace(/[\u201C\u201D"]/g, '').split(' ');
      const cleanWords = rawWords.map(w => w.replace(/[.,;:!?—()]/g, '').trim()).filter(Boolean);

      // Determine chunking for this specific verse in this lesson
      const chunkData = getVerseChunk(cleanWords, chunkMode);

      let promptText = `Arrange the words for ${verse.reference}:`;
      if (chunkMode === 'first_third') promptText = `Arrange the FIRST part of ${verse.reference}:`;
      else if (chunkMode === 'second_third') promptText = `Arrange the MIDDLE part of ${verse.reference}:`;
      else if (chunkMode === 'last_third') promptText = `Arrange the FINAL part of ${verse.reference}:`;
      else if (chunkMode === 'full') promptText = `Assemble the FULL verse for ${verse.reference}:`;

      generated.push({
        type: 'word_scramble',
        verse,
        prompt: promptText,
        cleanWords: chunkData.targetWords,
        prefixText: chunkData.prefixText,
        suffixText: chunkData.suffixText
      });

      // 4. Repeat Entire Verse (gated: only if daysLearned >= 2 or if full mastery review)
      const days = verse.daysLearned || 0;
      if ((days >= 2 || lesson?.isUnitReview) && fullRecitationCount < 1) {
        fullRecitationCount++;
        generated.push({
          type: 'full_recitation',
          verse,
          prompt: `Recite ${verse.reference} from memory (First-letter typing):`,
          firstLetters: verse.text.split(' ').map(w => w.replace(/[^a-zA-Z]/g, '')[0]?.toLowerCase()).filter(Boolean).join('')
        });
      }
    });

    // Shuffle questions
    const shuffled = [...generated].sort(() => 0.5 - Math.random());
    setQuestions(shuffled);
    setCurrentIndex(0);
    resetQuestionState(shuffled[0]);
  }, [lesson, customVerses]);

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

  function resetQuestionState(q) {
    setSelectedAnswer(null);
    setIsAnswerChecked(false);
    setIsCorrect(false);
    setFirstLetterInput('');

    if (q && q.type === 'word_scramble') {
      // Build fixed word bank tiles with unique IDs
      const tiles = q.cleanWords.map((word, idx) => ({
        id: `tile-${idx}-${word}`,
        word,
        isUsed: false
      }));
      // Initial shuffle, but positions stay fixed in bank during exercise
      const shuffledTiles = [...tiles].sort(() => 0.5 - Math.random());
      setScrambleBank(shuffledTiles);
      setScrambleSelected([]);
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

    if (currentQ.type === 'reference_match' || currentQ.type === 'fill_blank') {
      correct = selectedAnswer === currentQ.correctAnswer;
    } else if (currentQ.type === 'word_scramble') {
      const formedWords = scrambleSelected.map(s => s.word.toLowerCase());
      const targetWords = currentQ.cleanWords.map(w => w.toLowerCase());
      correct = formedWords.length === targetWords.length && formedWords.every((w, i) => w === targetWords[i]);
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
      { verseId: currentQ.verse.id, isCorrect: correct }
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
      sound.victory();
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.6 }
      });

      if (mode === 'duel') {
        const totalQ = questions.length;
        const correctQ = resultsLog.filter(r => r.isCorrect).length;
        const accuracy = Math.round((correctQ / Math.max(1, totalQ)) * 100);
        const elapsed = startTime ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : 25;
        const duelStats = {
          accuracy,
          timeSeconds: elapsed,
          correctCount: correctQ,
          totalQuestions: totalQ
        };
        setFinalDuelStats(duelStats);
      } else if (lesson) {
        try {
          await api.completeLesson(lesson.id, 100, resultsLog);
        } catch (err) {
          console.error('Error saving lesson score:', err);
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

    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between p-6 pt-11 sm:pt-6 max-w-xl mx-auto animate-in zoom-in-95">
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-24 h-24 rounded-full bg-yellow-100 border-4 border-yellow-400 flex items-center justify-center shadow-lg text-4xl animate-bounce">
            🏆
          </div>
          <h2 className="text-2xl font-black text-slate-800">
            {lesson?.isUnitReview ? 'Unit Review Mastered!' : 'Lesson Completed!'}
          </h2>
          <p className="text-sm text-slate-600 max-w-xs font-serif italic">
            "Thy word have I hid in mine heart, that I might not sin against God." — Psalm 119:11
          </p>

          <div className="grid grid-cols-2 gap-3 w-full max-w-xs pt-4">
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 flex flex-col items-center">
              <span className="text-xs uppercase font-extrabold text-amber-600 flex items-center gap-1">
                <Flame className="w-4 h-4 fill-amber-500 text-amber-500" /> Streak
              </span>
              <span className="text-xl font-black text-amber-800">+1 Day</span>
            </div>

            <div className="bg-blue-50 border-2 border-blue-300 rounded-2xl p-3 flex flex-col items-center">
              <span className="text-xs uppercase font-extrabold text-blue-600 flex items-center gap-1">
                <Gem className="w-4 h-4 fill-blue-500 text-blue-500" /> Talents
              </span>
              <span className="text-xl font-black text-blue-800">+5 Gems</span>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <button
            onClick={() => {
              setStage('preview');
              const shuffled = [...questions].sort(() => 0.5 - Math.random());
              setQuestions(shuffled);
              setCurrentIndex(0);
              resetQuestionState(shuffled[0]);
            }}
            className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold rounded-2xl text-sm flex items-center justify-center gap-2 transition"
          >
            <RefreshCw className="w-4 h-4" /> Practice Again
          </button>

          <button
            onClick={() => onFinish && onFinish()}
            className="w-full py-3.5 bg-blue-700 hover:bg-blue-800 text-white font-extrabold rounded-2xl text-base btn-3d shadow-lg"
          >
            Continue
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
            {currentQ.type === 'reference_match' ? 'SCRIPTURE MEMORY • KJV' : `${currentQ.verse.reference} • KJV`}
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
                    "{currentQ.verse.text}"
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
                  (currentQ.type === 'reference_match' || currentQ.type === 'fill_blank') && !selectedAnswer ||
                  currentQ.type === 'word_scramble' && scrambleSelected.length === 0 ||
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
