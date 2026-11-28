import React, { useState, useEffect } from 'react';
import { Check, Star, Lock, Sparkles, BookOpen, Flame, Play, RefreshCw, Trophy, Crown, X, ArrowRight } from 'lucide-react';
import { api } from '../api';
import { sound } from '../utils/sound';

export default function JourneyView({ onStartLesson, user, onOpenReview, curriculumVersion }) {
  const [curriculum, setCurriculum] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCircle, setSelectedCircle] = useState(null); // Node details modal

  useEffect(() => {
    loadCurriculum();
  }, [user, curriculumVersion]);

  const loadCurriculum = async () => {
    try {
      const data = await api.getCurriculum();
      setCurriculum(data.units || []);
    } catch (err) {
      console.error('Error fetching curriculum:', err);
    } finally {
      setLoading(false);
    }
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

  // Group a unit's 12 lessons into 4 compact circles (Skill Nodes)
  function getUnitCircles(unit) {
    const lessons = unit.lessons || [];
    
    // Group into 4 logical circles:
    // Circle 1: Lessons 1-4 (Foundations)
    // Circle 2: Lessons 5-8 (Expansion)
    // Circle 3: Lessons 9-11 (Capstone)
    // Circle 4: Lesson 12 (Unit Review)
    const groups = [
      {
        id: `${unit.id}-circle-1`,
        title: "Part 1: Scripture Foundations",
        subtitle: "Thirds & Full Verse Mastery",
        icon: "BookOpen",
        lessons: lessons.slice(0, 4)
      },
      {
        id: `${unit.id}-circle-2`,
        title: "Part 2: Scripture Expansion",
        subtitle: "New Passages & Spaced Review",
        icon: "Star",
        lessons: lessons.slice(4, 8)
      },
      {
        id: `${unit.id}-circle-3`,
        title: "Part 3: Capstone Passages",
        subtitle: "Advanced Recall Drills",
        icon: "Sparkles",
        lessons: lessons.slice(8, 11)
      },
      {
        id: `${unit.id}-circle-4`,
        title: `${unit.title.split(':')[0]} Review & Exam`,
        subtitle: "Comprehensive Unit Mastery",
        icon: "Trophy",
        isReviewCircle: true,
        lessons: lessons.slice(11, 12)
      }
    ];

    let foundCurrentActive = false;

    return groups.map((circle, idx) => {
      const completedCount = circle.lessons.filter(l => l.isCompleted).length;
      const totalCount = circle.lessons.length;
      const isCompleted = totalCount > 0 && completedCount === totalCount;
      
      // Determine if locked or active
      let isLocked = false;
      let isActive = false;

      if (!isCompleted && !foundCurrentActive) {
        isActive = true;
        foundCurrentActive = true;
      } else if (!isCompleted && foundCurrentActive) {
        isLocked = true;
      }

      // Find the next incomplete lesson within this circle
      const nextLesson = circle.lessons.find(l => !l.isCompleted) || circle.lessons[0];

      return {
        ...circle,
        completedCount,
        totalCount,
        isCompleted,
        isActive,
        isLocked,
        nextLesson,
        progressPercent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
      };
    });
  }

  return (
    <div className="space-y-6 pt-4 sm:pt-1 pb-24">
      {/* Daily Challenge Card (Duolingo Style Banner) */}
      <div className="bg-gradient-to-r from-amber-500 to-amber-600 rounded-3xl p-5 text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-[-10px] bottom-[-20px] opacity-15 text-8xl font-black">
          ✝
        </div>

        <div className="flex items-center gap-2 mb-1.5">
          <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-xs font-black uppercase tracking-wider">
            Daily Challenge
          </span>
          <span className="flex items-center gap-1 text-xs font-bold text-amber-100">
            <Flame className="w-3.5 h-3.5 fill-current" /> Keep your streak alive
          </span>
        </div>

        <h2 className="text-xl font-black leading-tight mb-2">
          Today's Scripture Drill
        </h2>
        <p className="text-xs text-amber-100 font-medium mb-4 max-w-xs">
          A focused 4-verse memory workout covering foundational King James Bible passages.
        </p>

        <button
          onClick={handleDailyChallenge}
          className="px-5 py-2.5 bg-white text-amber-900 rounded-2xl font-black text-xs uppercase tracking-wider btn-3d shadow flex items-center gap-2 hover:bg-amber-50 active:scale-95"
        >
          <Play className="w-3.5 h-3.5 fill-current" /> Start Daily Challenge
        </button>
      </div>

      {/* Pathway Map */}
      <div className="space-y-8">
        {curriculum.map((unit) => {
          const circles = getUnitCircles(unit);

          return (
            <div key={unit.id} className="space-y-5">
              {/* Unit Header Box */}
              <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider text-yellow-400">
                    {unit.badge}
                  </span>
                  <h3 className="text-base font-extrabold leading-tight">
                    {unit.title}
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 line-clamp-1">
                    {unit.description}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center font-bold text-yellow-300">
                  ★
                </div>
              </div>

              {/* Unit Desert Trail Container */}
              <div className="relative bg-gradient-to-b from-[#fbf6ec] via-[#f5ebcf] to-[#fbf6ec] border-2 border-[#e6d3ad] rounded-3xl p-6 py-10 shadow-sm overflow-hidden">
                {/* Decorative Desert Art Background */}
                <div className="absolute inset-0 pointer-events-none opacity-70">
                  <svg className="w-full h-full" viewBox="0 0 300 480" preserveAspectRatio="none">
                    {/* Winding Desert Sand Trail */}
                    <path
                      d="M 150,0 C 150,80 185,100 185,145 C 185,205 150,225 150,275 C 150,335 115,355 115,405 C 115,445 150,465 150,480"
                      fill="none"
                      stroke="#d8bf8d"
                      strokeWidth="52"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 150,0 C 150,80 185,100 185,145 C 185,205 150,225 150,275 C 150,335 115,355 115,405 C 115,445 150,465 150,480"
                      fill="none"
                      stroke="#edd6a6"
                      strokeWidth="42"
                      strokeLinecap="round"
                    />
                    {/* Central Stepping Stones / Dashed Track */}
                    <path
                      d="M 150,0 C 150,80 185,100 185,145 C 185,205 150,225 150,275 C 150,335 115,355 115,405 C 115,445 150,465 150,480"
                      fill="none"
                      stroke="#b59458"
                      strokeWidth="3.5"
                      strokeDasharray="6 10"
                    />
                    {/* Desert Pebbles & Stones */}
                    <circle cx="85" cy="70" r="4.5" fill="#c4a56a" />
                    <circle cx="92" cy="74" r="2.5" fill="#a8894e" />
                    <circle cx="218" cy="210" r="5" fill="#c4a56a" />
                    <circle cx="225" cy="214" r="3" fill="#a8894e" />
                    <circle cx="68" cy="330" r="4.5" fill="#c4a56a" />
                    <circle cx="74" cy="334" r="2" fill="#a8894e" />
                    <circle cx="205" cy="425" r="3.5" fill="#c4a56a" />
                  </svg>
                </div>

                {/* 3 to 4 Consolidated Duolingo Circles per Unit */}
                <div className="relative z-10 flex flex-col items-center space-y-12">
                  {circles.map((circle, cIdx) => {
                    // Alternating positions matching the desert curve: center, right, center, left
                    const offsets = ['translate-x-0', 'translate-x-9', 'translate-x-0', '-translate-x-9'];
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
                              setSelectedCircle(circle);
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
                              circle.isReviewCircle ? (
                                <Crown className="w-7 h-7 fill-slate-900" />
                              ) : (
                                <Check className="w-8 h-8 stroke-[3.5]" />
                              )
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
                Lessons in this Circle:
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
                      <span className="font-semibold line-clamp-1">{lesson.title}</span>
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
                {selectedCircle.isCompleted ? "Practice / Replay Circle" : `Start Lesson (${selectedCircle.completedCount + 1}/${selectedCircle.totalCount})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
