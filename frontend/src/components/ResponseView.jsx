import React, { useState, useEffect } from 'react';
import { MessageSquareQuote, Check, Plus, AlertCircle, Sparkles, RefreshCw, Trophy, ArrowRight, Play, Flag, Ban } from 'lucide-react';
import confetti from 'canvas-confetti';
import { api } from '../api';
import { sound } from '../utils/sound';
import { showToast } from '../utils/toast';

export default function ResponseView({ user, onOpenAuth }) {
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Active quiz state
  const [shuffledOptions, setShuffledOptions] = useState([]);
  const [selectedOption, setSelectedOption] = useState(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [score, setScore] = useState(0);
  const [isFinished, setIsFinished] = useState(false);

  // Community Submission Modal State
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [subReference, setSubReference] = useState('');
  const [subText, setSubText] = useState('');
  const [subExplanation, setSubExplanation] = useState('');
  const [subSuccessMsg, setSubSuccessMsg] = useState(null);

  useEffect(() => {
    loadQuestions();
  }, []);

  const loadQuestions = async () => {
    try {
      const data = await api.getResponseQuestions();
      // Shuffle the order of scenarios so every session is dynamic
      const shuffledQ = [...data].sort(() => 0.5 - Math.random());
      setQuestions(shuffledQ);
      setCurrentIndex(0);
      setupScenario(shuffledQ[0]);
    } catch (err) {
      console.error('Error loading response questions:', err);
    } finally {
      setLoading(false);
    }
  };

  const setupScenario = (q) => {
    if (!q) return;
    // CRUCIAL FIX: Shuffle options so the correct answer is NEVER always the first option!
    const randomizedOptions = [...q.options].sort(() => 0.5 - Math.random());
    setShuffledOptions(randomizedOptions);
    setSelectedOption(null);
    setIsAnswered(false);
  };

  const handleSelectOption = (opt) => {
    if (isAnswered) return;
    sound.tap();
    setSelectedOption(opt);
    setIsAnswered(true);

    if (opt.isCorrect) {
      sound.correct();
      setScore(prev => prev + 1);
    }
  };

  const handleNextScenario = () => {
    sound.tap();
    if (currentIndex + 1 < questions.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setupScenario(questions[nextIdx]);
    } else {
      setIsFinished(true);
      sound.victory();
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    }
  };

  const handleOpenSubmitModal = () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubReference('');
    setSubText('');
    setSubExplanation('');
    setSubSuccessMsg(null);
    setIsSubmitModalOpen(true);
  };

  const handleSubmitNewVerse = async (e) => {
    e.preventDefault();
    const activeQ = questions[currentIndex];
    if (!activeQ) return;
    try {
      const res = await api.submitResponse(activeQ.id, subReference, subText, subExplanation);
      const msg = res?.message || 'Scripture submitted for community review!';
      setSubSuccessMsg(msg);
      showToast(msg, 'success');
      loadQuestions();
      setTimeout(() => {
        setIsSubmitModalOpen(false);
      }, 1400);
    } catch (err) {
      showToast(err.message || 'Unable to submit Scripture.', 'error');
    }
  };

  const handleReportSubmission = async (sub) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      const res = await api.reportContent('response', sub.id, 'Inappropriate or inaccurate Scripture submission');
      showToast(res?.message || 'Report submitted for review.', 'success');
      if (res?.autoHidden) loadQuestions();
    } catch (err) {
      showToast(err.message || 'Could not submit report.', 'error');
    }
  };

  const handleBlockAuthor = async (authorUsername) => {
    if (!user || !authorUsername) {
      onOpenAuth();
      return;
    }
    try {
      await api.blockUser(authorUsername);
      showToast(`Blocked @${authorUsername}. Their submissions are now hidden.`, 'info');
      loadQuestions();
    } catch (err) {
      showToast(err.message || 'Could not block user.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Finished Celebration Screen
  if (isFinished) {
    return (
      <div className="space-y-6 pt-10 sm:pt-4 pb-24 text-center max-w-md mx-auto">
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="w-20 h-20 bg-yellow-100 border-4 border-yellow-400 rounded-full flex items-center justify-center mx-auto text-3xl">
            🏆
          </div>
          <h2 className="text-2xl font-black text-slate-900">Defense Drill Completed!</h2>
          <p className="text-xs text-slate-600 font-serif italic max-w-xs mx-auto">
            "Ready always to give an answer to every man that asketh you a reason of the hope that is in you with meekness and fear." — 1 Peter 3:15
          </p>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl">
            <span className="text-xs uppercase font-extrabold text-slate-500 block">Your Score</span>
            <span className="text-3xl font-black text-blue-700">{score} / {questions.length}</span>
            <span className="text-xs text-slate-500 block mt-0.5">Scenarios Answered with KJV Scripture</span>
          </div>

          <button
            onClick={() => {
              setIsFinished(false);
              loadQuestions();
            }}
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-2xl text-sm btn-3d shadow flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> Practice Scenarios Again
          </button>
        </div>
      </div>
    );
  }

  const currentScenario = questions[currentIndex];
  const progressPercent = Math.round(((currentIndex + (isAnswered ? 1 : 0)) / questions.length) * 100);

  return (
    <div className="space-y-5 pt-8 sm:pt-2 pb-24 max-w-md mx-auto">
      {/* Progress & Header */}
      <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-ink-600">
            <span className="flex items-center gap-1.5 text-sanctuary-700 font-extrabold uppercase tracking-wider">
              <MessageSquareQuote className="w-4 h-4" /> What's Your Response?
            </span>
            <span>Scenario {currentIndex + 1} of {questions.length}</span>
          </div>
          <div className="w-full bg-parchment-200 h-2 rounded-full overflow-hidden">
            <div
              className="bg-sanctuary-700 h-full transition-all duration-300 rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
      </div>

      {/* Inquirer Question Card */}
      {currentScenario && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xl flex-shrink-0 shadow-sm">
              🗣️
            </div>
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl rounded-tl-none p-3.5 flex-1">
              <span className="text-[10px] uppercase font-bold text-slate-500 block mb-0.5">
                The Inquirer Asks:
              </span>
              <p className="font-extrabold text-slate-900 text-sm sm:text-base leading-snug">
                "{currentScenario.question}"
              </p>
              <p className="text-xs text-slate-500 mt-1 italic">
                {currentScenario.context}
              </p>
            </div>
          </div>

          {/* Multiple Choice Options (REFERENCES ONLY - Verses Hidden Initially!) */}
          <div className="space-y-2.5 pt-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
              Choose the Scripture Reference to Answer:
            </span>

            {shuffledOptions.map((opt) => {
              const isSelected = selectedOption?.id === opt.id;
              let btnStyle = 'bg-white border-2 border-slate-200 hover:border-slate-300 text-slate-800';

              if (isAnswered) {
                if (opt.isCorrect) {
                  btnStyle = 'bg-emerald-50 border-2 border-emerald-500 text-emerald-950 ring-2 ring-emerald-200';
                } else if (isSelected && !opt.isCorrect) {
                  btnStyle = 'bg-rose-50 border-2 border-rose-500 text-rose-950';
                } else {
                  btnStyle = 'bg-slate-50 border-slate-200 text-slate-400 opacity-60';
                }
              }

              return (
                <button
                  key={opt.id}
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(opt)}
                  className={`w-full p-4 rounded-2xl text-left transition-all ${btnStyle}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm text-slate-900 tracking-tight">
                      {opt.reference}
                    </span>
                    {isAnswered && opt.isCorrect && (
                      <span className="text-emerald-700 text-xs font-black flex items-center gap-1">
                        ✓ Correct
                      </span>
                    )}
                    {isAnswered && isSelected && !opt.isCorrect && (
                      <span className="text-rose-700 text-xs font-black flex items-center gap-1">
                        ✕ Incorrect
                      </span>
                    )}
                  </div>

                  {/* REVEAL VERSE ONLY AFTER USER TAPS AN ANSWER! */}
                  {isAnswered && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 space-y-1.5 animate-in fade-in">
                      <p className="text-xs font-serif italic text-slate-800 leading-relaxed bg-white/70 p-2.5 rounded-xl border border-slate-200/60">
                        "{opt.text}"
                      </p>
                      {opt.isCorrect && (
                        <p className="text-[11px] text-emerald-900 font-sans">
                          💡 <strong>Why:</strong> {opt.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Action Button: Green Next/Continue Button revealed upon answering */}
          {isAnswered && (
            <div className="pt-2">
              <button
                onClick={handleNextScenario}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-sm btn-3d shadow-lg flex items-center justify-center gap-2 animate-in zoom-in-95"
              >
                Continue to Next Scenario <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Community Submissions with Moderation, Report & Block Controls (SEC-09) */}
          {Array.isArray(currentScenario.communitySubmissions) && currentScenario.communitySubmissions.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Community Suggested Verses
              </span>
              {currentScenario.communitySubmissions.map((sub) => (
                <div key={sub.id} className="p-3 bg-parchment-50 border border-parchment-200 rounded-xl space-y-1 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-sanctuary-800">{sub.verse_reference}</span>
                    <div className="flex items-center gap-2">
                      {sub.status === 'pending_review' && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-brass-100 text-ink-800">
                          Pending Review
                        </span>
                      )}
                      {user && !user.isGuest && sub.author_username && sub.author_username.toLowerCase() !== user.username?.toLowerCase() && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReportSubmission(sub)}
                            title="Report submission"
                            className="p-1 text-ink-400 hover:text-wax-700"
                          >
                            <Flag className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBlockAuthor(sub.author_username)}
                            title={`Block @${sub.author_username}`}
                            className="p-1 text-ink-400 hover:text-wax-700"
                          >
                            <Ban className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="text-xs font-serif text-ink-800 italic">"{sub.verse_text}"</p>
                  {sub.explanation && <p className="text-[11px] text-ink-600">{sub.explanation}</p>}
                  <span className="text-[10px] text-ink-400 block">— @{sub.author_username || 'Member'}</span>
                </div>
              ))}
            </div>
          )}

          {/* Suggest a verse button */}
          <div className="pt-2 border-t border-slate-100 text-center">
            <button
              onClick={handleOpenSubmitModal}
              className="text-xs text-blue-700 font-semibold hover:underline flex items-center justify-center gap-1 mx-auto"
            >
              <Plus className="w-3.5 h-3.5" /> Suggest another verse for this objection
            </button>
          </div>
        </div>
      )}

      {/* Community Submission Modal */}
      {isSubmitModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Suggest Scripture for this Question
            </h3>

            {subSuccessMsg ? (
              <div className="p-4 bg-sanctuary-50 text-sanctuary-900 border border-sanctuary-200 rounded-xl text-center font-bold text-sm">
                {subSuccessMsg}
              </div>
            ) : (
              <form onSubmit={handleSubmitNewVerse} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    KJV Verse Reference
                  </label>
                  <input
                    type="text"
                    required
                    value={subReference}
                    onChange={(e) => setSubReference(e.target.value)}
                    placeholder="e.g. 1 Peter 3:15 or James 2:10"
                    className="w-full px-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Verbatim KJV Text
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={subText}
                    onChange={(e) => setSubText(e.target.value)}
                    placeholder="Exact King James Bible text..."
                    className="w-full px-3 py-2 bg-white text-slate-900 font-serif border-2 border-slate-300 rounded-xl text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Brief Soulwinning Explanation
                  </label>
                  <input
                    type="text"
                    value={subExplanation}
                    onChange={(e) => setSubExplanation(e.target.value)}
                    placeholder="How this answers the inquirer's question"
                    className="w-full px-3 py-2 bg-white text-slate-900 border-2 border-slate-300 rounded-xl text-xs"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsSubmitModalOpen(false)}
                    className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 rounded-xl bg-blue-700 text-white font-bold text-xs shadow hover:bg-blue-800"
                  >
                    Submit Verse
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
