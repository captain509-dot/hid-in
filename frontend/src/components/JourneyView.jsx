import React, { useState, useEffect } from 'react';
import { Check, Star, Lock, Sparkles, BookOpen, Flame, Play, RefreshCw, Trophy, Crown, X, ArrowRight } from 'lucide-react';
import { api } from '../api';
import { sound } from '../utils/sound';

export default function JourneyView({ onStartLesson, user, onOpenReview, curriculumVersion }) {
  const [curriculum, setCurriculum] = useState([]);
  const [activeJourney, setActiveJourney] = useState(null);
  const [journeysList, setJourneysList] = useState([]);
  const [isJourneyPickerOpen, setIsJourneyPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedCircle, setSelectedCircle] = useState(null); // Node details modal

  useEffect(() => {
    loadCurriculum(api.getActiveJourneyId());
  }, [user, curriculumVersion]);

  const loadCurriculum = async (targetJourneyId = null) => {
    try {
      const [data, jList] = await Promise.all([
        api.getCurriculum(targetJourneyId),
        api.getJourneys()
      ]);
      setCurriculum(data.units || []);
      setActiveJourney(data.journey || null);
      setJourneysList(jList || []);
    } catch (err) {
      console.error('Error fetching curriculum:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchJourney = async (journeyId) => {
    sound.tap();
    api.setActiveJourneyId(journeyId);
    setIsJourneyPickerOpen(false);
    setLoading(true);
    await loadCurriculum(journeyId);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-500">Loading Scripture Pathway...</p>
      </div>
    );
  }

  // Daily Challenge Quick Action
  const handleDailyChallenge = () => {
    const allUnitVerses = curriculum.flatMap(u => u.lessons.flatMap(l => l.verses));
    const randomVerses = [...allUnitVerses].sort(() => 0.5 - Math.random()).slice(0, 4);
    const mockLesson = {
      id: 'daily-challenge',
      title: 'Daily Scripture Drill',
      verses: randomVerses
    };
    onStartLesson(mockLesson);
  };

  // Group a unit's lessons into regular circles (1-4 lessons per circle) and a separate 1-lesson Unit Review
  function getUnitPlan(unit, isUnitUnlocked) {
    const lessons = unit.lessons || [];
    if (lessons.length === 0) return { regularCircles: [], reviewCircle: null };

    const regularLessons = lessons.filter(l => !l.isUnitReview);
    const reviewLesson = lessons.find(l => l.isUnitReview) || null;

    // Group regular lessons into circles 1, 2, 3
    const regularCircleIndices = [1, 2, 3];
    let regularCircles = [];
    let priorCircleCompleted = isUnitUnlocked;

    for (let c of regularCircleIndices) {
      let circleLessons = regularLessons.filter(l => l.circleIndex === c);
      if (circleLessons.length === 0) {
        // Fallback: chunk regularLessons into 3 circles
        const base = Math.floor(regularLessons.length / 3);
        const rem = regularLessons.length % 3;
        const start = (c - 1) * base + Math.min(c - 1, rem);
        const count = Math.max(1, base + (c - 1 < rem ? 1 : 0));
        circleLessons = regularLessons.slice(start, start + count);
      }

      if (circleLessons.length === 0) continue;

      const circleTitles = [
        "Opening Passages",
        "Passage Expansion",
        "Synthesis & Assembly"
      ];
      const circleSubtitles = [
        "Intro Drills & Phrase Fill-Ins",
        "Next Verses & Spaced Drills",
        "Cumulative Recall & Ordering"
      ];
      const circleIcons = ["BookOpen", "Sparkles", "Star"];

      const completedCount = circleLessons.filter(l => l.isCompleted).length;
      const totalCount = circleLessons.length;
      const isCompleted = totalCount > 0 && completedCount === totalCount;
      const isLocked = !priorCircleCompleted;
      const isActive = priorCircleCompleted && !isCompleted;

      const nextLesson = circleLessons.find(l => !l.isCompleted) || circleLessons[0];

      regularCircles.push({
        id: `${unit.id}-circle-${c}`,
        title: circleTitles[c - 1] || `Skill ${c}`,
        subtitle: circleSubtitles[c - 1] || `${circleLessons.length} Lessons`,
        icon: circleIcons[c - 1] || "BookOpen",
        lessons: circleLessons,
        completedCount,
        totalCount,
        isCompleted,
        isActive,
        isLocked,
        nextLesson,
        progressPercent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
      });

      if (!isCompleted) {
        priorCircleCompleted = false;
      }
    }

    // Unit Review Circle (exactly 1 lesson testing all unit verses, requires 80% to pass)
    let reviewCircle = null;
    if (reviewLesson) {
      const allRegularDone = regularCircles.length > 0 && regularCircles.every(c => c.isCompleted);
      const isPassed = reviewLesson.isCompleted && (reviewLesson.score == null || reviewLesson.score >= 80);
      const isLocked = !isUnitUnlocked || !allRegularDone;
      const isActive = isUnitUnlocked && allRegularDone && !isPassed;

      reviewCircle = {
        id: `${unit.id}-review`,
        title: reviewLesson.title || `${unit.badge || 'Unit'} Review Exam`,
        lesson: reviewLesson,
        score: reviewLesson.score,
        isCompleted: isPassed,
        isActive,
        isLocked,
        totalCount: 1,
        completedCount: isPassed ? 1 : 0
      };
    }

    return { regularCircles, reviewCircle };
  }

  return (
    <div className="space-y-6 pt-4 sm:pt-1 pb-24">
      {/* Active Journey Switcher Bar */}
      <div className="flex items-center justify-between p-3.5 bg-white border border-slate-200 rounded-3xl shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-lg">
            📖
          </div>
          <div>
            <span className="text-[10px] uppercase font-black tracking-wider text-slate-400 block leading-tight">
              Current Memory Track
            </span>
            <h3 className="text-sm font-black text-slate-900 leading-tight">
              {activeJourney?.shortName || activeJourney?.title || 'Soul Winning'}
            </h3>
            <span className="text-[10px] text-slate-500 font-medium">
              {activeJourney?.category || 'Scripture Track'} • {curriculum.length} {curriculum.length === 1 ? 'Chapter' : 'Chapters / Units'}
            </span>
          </div>
        </div>

        <button
          onClick={() => setIsJourneyPickerOpen(true)}
          className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 font-extrabold text-xs rounded-2xl border border-blue-200 transition active:scale-95 flex items-center gap-1 shadow-sm"
        >
          Change Path ▾
        </button>
      </div>

      {/* Pathway Map */}
      <div className="space-y-8">
        {curriculum.map((unit, uIdx) => {
          const prevUnit = uIdx > 0 ? curriculum[uIdx - 1] : null;
          const prevReview = prevUnit?.lessons?.find(l => l.isUnitReview);
          const isUnitUnlocked = uIdx === 0 || (
            prevReview
              ? (prevReview.isCompleted && (prevReview.score == null || prevReview.score >= 80))
              : (prevUnit?.lessons?.every(l => l.isCompleted) ?? false)
          );

          const { regularCircles, reviewCircle } = getUnitPlan(unit, isUnitUnlocked);

          return (
            <div key={unit.id} className="space-y-4">
              {/* Unit Header Box */}
              <div className={`text-white rounded-2xl p-4 shadow-sm flex items-center justify-between ${
                isUnitUnlocked ? 'bg-slate-900' : 'bg-slate-800 opacity-80'
              }`}>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-yellow-400">
                      {unit.badge}
                    </span>
                    {!isUnitUnlocked && (
                      <span className="text-[10px] uppercase font-bold bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Locked
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-extrabold leading-tight mt-0.5">
                    {unit.title}
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 line-clamp-1">
                    {unit.description}
                  </p>
                </div>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
                  isUnitUnlocked ? 'bg-white/10 text-yellow-300' : 'bg-slate-700 text-slate-400'
                }`}>
                  {isUnitUnlocked ? '★' : <Lock className="w-5 h-5" />}
                </div>
              </div>

              {/* Unit Desert Trail Container */}
              <div className="relative bg-gradient-to-b from-[#fbf6ec] via-[#f5ebcf] to-[#fbf6ec] border-2 border-[#e6d3ad] rounded-3xl p-6 py-10 shadow-sm overflow-hidden">
                {/* Decorative Desert Art Background */}
                <div className="absolute inset-0 pointer-events-none opacity-70">
                  <svg className="w-full h-full" viewBox="0 0 300 400" preserveAspectRatio="none">
                    {/* Winding Desert Sand Trail */}
                    <path
                      d="M 150,0 C 150,70 190,90 190,140 C 190,200 110,230 110,290 C 110,340 150,360 150,400"
                      fill="none"
                      stroke="#d8bf8d"
                      strokeWidth="52"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 150,0 C 150,70 190,90 190,140 C 190,200 110,230 110,290 C 110,340 150,360 150,400"
                      fill="none"
                      stroke="#edd6a6"
                      strokeWidth="42"
                      strokeLinecap="round"
                    />
                    {/* Central Stepping Stones / Dashed Track */}
                    <path
                      d="M 150,0 C 150,70 190,90 190,140 C 190,200 110,230 110,290 C 110,340 150,360 150,400"
                      fill="none"
                      stroke="#b59458"
                      strokeWidth="3.5"
                      strokeDasharray="6 10"
                    />
                    {/* Desert Pebbles & Stones */}
                    <circle cx="85" cy="70" r="4.5" fill="#c4a56a" />
                    <circle cx="92" cy="74" r="2.5" fill="#a8894e" />
                    <circle cx="218" cy="180" r="5" fill="#c4a56a" />
                    <circle cx="225" cy="184" r="3" fill="#a8894e" />
                    <circle cx="68" cy="280" r="4.5" fill="#c4a56a" />
                    <circle cx="74" cy="284" r="2" fill="#a8894e" />
                  </svg>
                </div>

                {/* Regular Practice Circles per Unit */}
                <div className="relative z-10 flex flex-col items-center space-y-12">
                  {regularCircles.map((circle, cIdx) => {
                    const offsets = ['translate-x-0', 'translate-x-9', '-translate-x-9', 'translate-x-0'];
                    const offsetClass = offsets[cIdx % offsets.length];

                    return (
                      <div key={circle.id} className={`flex flex-col items-center ${offsetClass}`}>
                        {/* Whole Circle Node + SVG Ring + Status Pill bounces together as one piece */}
                        <div className={`relative group ${circle.isActive ? 'animate-bounce' : ''}`}>
                          {/* SVG Progress Ring */}
                          <svg className="w-20 h-20 -rotate-90 filter drop-shadow-sm">
                            <circle
                              cx="40"
                              cy="40"
                              r="34"
                              stroke="currentColor"
                              strokeWidth="5"
                              className="text-stone-300/80"
                              fill="transparent"
                            />
                            {circle.progressPercent > 0 && (
                              <circle
                                cx="40"
                                cy="40"
                                r="34"
                                stroke="currentColor"
                                strokeWidth="5"
                                strokeDasharray={213.6}
                                strokeDashoffset={213.6 - (213.6 * circle.progressPercent) / 100}
                                strokeLinecap="round"
                                className={circle.isCompleted ? "text-amber-500" : "text-emerald-500"}
                                fill="transparent"
                              />
                            )}
                          </svg>

                          {/* Central Button */}
                          <button
                            disabled={circle.isLocked}
                            onClick={() => {
                              sound.tap();
                              if (!circle.isCompleted) {
                                const targetLesson = circle.nextLesson || circle.lessons[0];
                                onStartLesson(targetLesson);
                              } else {
                                setSelectedCircle(circle);
                              }
                            }}
                            className={`absolute inset-2 rounded-full flex items-center justify-center shadow-md transition-all transform active:scale-90 ${
                              circle.isCompleted
                                ? 'bg-amber-400 border-4 border-amber-500 text-slate-900 shadow-amber-200'
                                : circle.isActive
                                  ? 'bg-blue-600 border-4 border-blue-700 text-white shadow-lg ring-4 ring-blue-200'
                                  : 'bg-stone-200 border-4 border-stone-300 text-stone-400'
                            }`}
                          >
                            {circle.isCompleted ? (
                              <Check className="w-8 h-8 stroke-[3.5]" />
                            ) : circle.isActive ? (
                              <Play className="w-7 h-7 fill-white ml-0.5" />
                            ) : (
                              <Lock className="w-6 h-6" />
                            )}
                          </button>

                          {/* Level Progress Pill (e.g. 1/4) - Part of the bouncing unit */}
                          <div className={`absolute -bottom-2 left-1/2 -translate-x-1/2 font-black text-[10px] uppercase px-2 py-0.5 rounded-full shadow border whitespace-nowrap flex items-center gap-1 ${
                            circle.isCompleted
                              ? 'bg-amber-100 border-amber-300 text-amber-900'
                              : circle.isActive
                                ? 'bg-blue-600 border-blue-700 text-white'
                                : 'bg-stone-100 border-stone-300 text-stone-500'
                          }`}>
                            {circle.isCompleted ? (
                              <span>Mastered</span>
                            ) : (
                              <span>{circle.completedCount}/{circle.totalCount}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Visually Separate Unit Review Exam on the Path */}
              {reviewCircle && (
                <div className="pt-1">
                  <div className={`p-4 rounded-3xl border-2 transition-all flex items-center justify-between shadow-sm ${
                    reviewCircle.isCompleted
                      ? 'bg-gradient-to-r from-amber-50 to-yellow-50 border-amber-300 ring-2 ring-amber-200'
                      : reviewCircle.isActive
                        ? 'bg-gradient-to-r from-blue-50 to-indigo-50 border-blue-400 ring-2 ring-blue-300'
                        : 'bg-stone-50 border-stone-200 opacity-80'
                  }`}>
                    <div className="flex items-center gap-3">
                      {/* Exam Badge Button */}
                      <button
                        disabled={reviewCircle.isLocked}
                        onClick={() => {
                          sound.tap();
                          onStartLesson(reviewCircle.lesson);
                        }}
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-md transition-all active:scale-95 ${
                          reviewCircle.isCompleted
                            ? 'bg-amber-400 border-2 border-amber-500 text-slate-950 shadow-amber-200'
                            : reviewCircle.isActive
                              ? 'bg-blue-600 border-2 border-blue-700 text-white shadow-blue-200 ring-4 ring-blue-200 animate-pulse'
                              : 'bg-stone-200 border-2 border-stone-300 text-stone-400'
                        }`}
                      >
                        {reviewCircle.isCompleted ? (
                          <Crown className="w-7 h-7 fill-slate-950 text-slate-950" />
                        ) : reviewCircle.isActive ? (
                          <Trophy className="w-7 h-7 fill-white text-white" />
                        ) : (
                          <Lock className="w-5 h-5 text-stone-400" />
                        )}
                      </button>

                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] uppercase font-black px-2 py-0.5 rounded-full ${
                            reviewCircle.isCompleted
                              ? 'bg-amber-200 text-amber-900'
                              : reviewCircle.isActive
                                ? 'bg-blue-200 text-blue-900'
                                : 'bg-stone-200 text-stone-600'
                          }`}>
                            👑 Unit Gatekeeper Exam (80% Required)
                          </span>
                          {reviewCircle.score != null && (
                            <span className="text-[10px] font-bold text-slate-500">
                              Score: {reviewCircle.score}%
                            </span>
                          )}
                        </div>
                        <h4 className="font-black text-sm text-slate-900 mt-1">
                          {reviewCircle.lesson.title || `${unit.badge} Comprehensive Review`}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {reviewCircle.isCompleted
                            ? 'Passed! Next unit unlocked.'
                            : reviewCircle.isLocked
                              ? 'Complete all prior circles to unlock this exam.'
                              : 'Score 80%+ on all unit verses to unlock the next unit.'}
                        </p>
                      </div>
                    </div>

                    <button
                      disabled={reviewCircle.isLocked}
                      onClick={() => {
                        sound.tap();
                        onStartLesson(reviewCircle.lesson);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-black shrink-0 transition ${
                        reviewCircle.isCompleted
                          ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                          : reviewCircle.isActive
                            ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md btn-3d'
                            : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                      }`}
                    >
                      {reviewCircle.isCompleted ? 'Review' : reviewCircle.isActive ? 'Start Exam' : 'Locked'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Duolingo Style Skill Node Modal Popover */}
      {selectedCircle && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 animate-in slide-in-from-bottom-6">
            {/* Modal Header */}
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] uppercase font-black tracking-wider text-blue-700 block">
                  {selectedCircle.isCompleted ? "Skill Completed" : `Skill Level ${selectedCircle.completedCount + 1} of ${selectedCircle.totalCount}`}
                </span>
                <h3 className="text-lg font-black text-slate-900 leading-tight">
                  {selectedCircle.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedCircle.subtitle}
                </p>
              </div>
              <button
                onClick={() => setSelectedCircle(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* List of 1-4 lessons inside this circle */}
            <div className="space-y-2 py-1">
              <span className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider block">
                Choose Level to Replay:
              </span>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {selectedCircle.lessons.map((lesson, lIdx) => (
                  <div
                    key={lesson.id}
                    onClick={() => {
                      setSelectedCircle(null);
                      onStartLesson(lesson);
                    }}
                    className={`p-2.5 rounded-xl border flex items-center justify-between text-xs cursor-pointer transition ${
                      lesson.isCompleted
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100'
                        : lesson.id === selectedCircle.nextLesson?.id
                          ? 'bg-blue-50 border-blue-300 text-blue-950 font-bold ring-2 ring-blue-200'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                        lesson.isCompleted ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                      }`}>
                        {lesson.isCompleted ? "✓" : lIdx + 1}
                      </div>
                      <span className="font-semibold line-clamp-1">Level {lIdx + 1}: {lesson.title}</span>
                    </div>

                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                ))}
              </div>
            </div>

            {/* Big Action Button */}
            <div className="pt-2">
              <button
                onClick={() => {
                  const targetLesson = selectedCircle.nextLesson || selectedCircle.lessons[0];
                  setSelectedCircle(null);
                  onStartLesson(targetLesson);
                }}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-sm btn-3d shadow-lg flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                {selectedCircle.isCompleted ? "Replay Level 1" : `Start Lesson (${selectedCircle.completedCount + 1}/${selectedCircle.totalCount})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Journey Selection & Switcher Modal */}
      {isJourneyPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-lg rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                  📖
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 leading-tight">
                    Scripture Memory Paths
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Choose Whole Books or Doctrinal Soul Winning Tracks
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsJourneyPickerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-[11px] text-amber-900 font-medium leading-relaxed">
              💡 <strong>Multiple Journeys Supported:</strong> You can study multiple books simultaneously! Completing any lesson in any journey maintains your daily memory streak.
            </div>

            {/* List of Journeys */}
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {journeysList.map((j) => {
                const isActive = activeJourney?.id === j.id;
                return (
                  <div
                    key={j.id}
                    className={`p-3.5 rounded-2xl border transition-all ${
                      isActive
                        ? 'bg-blue-50/80 border-blue-500 shadow-sm ring-1 ring-blue-400'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-base shrink-0 mt-0.5 ${
                          isActive ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {j.category?.includes('Soul') ? '✝' : '📜'}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-black text-xs text-slate-900">{j.title}</h4>
                            <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                              {j.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                            {j.description}
                          </p>
                          <span className="text-[10px] text-slate-400 font-semibold mt-1 block">
                            {j.totalUnits} {j.totalUnits === 1 ? 'Chapter' : 'Chapters / Units'} • Verse by Verse
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleSwitchJourney(j.id)}
                        disabled={isActive}
                        className={`px-3 py-1.5 rounded-xl font-bold text-xs shrink-0 transition ${
                          isActive
                            ? 'bg-emerald-600 text-white cursor-default'
                            : 'bg-blue-600 hover:bg-blue-700 text-white btn-3d'
                        }`}
                      >
                        {isActive ? 'Active' : 'Select'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
