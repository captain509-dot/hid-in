import React, { useState, useEffect } from 'react';
import {
  Check,
  Star,
  Lock,
  BookOpen,
  Play,
  Crown,
  X,
  ArrowRight,
  Coins,
  Zap,
  ChevronRight,
  ScrollText,
  RefreshCw,
  Clock,
  Plus,
  Pencil,
  Trash2,
  Sparkles
} from 'lucide-react';
import { api } from '../api';
import { sound } from '../utils/sound';
import CustomCourseBuilderModal from './CustomCourseBuilderModal';
import {
  DAILY_STUDY_GOAL_SECONDS,
  DAILY_STUDY_GOAL_BONUS_XP,
  DAILY_LESSON_MILESTONE_STEP,
  DAILY_THREE_LESSON_BONUS_XP,
  formatStudyTime
} from '../utils/rewards';

export default function JourneyView({ onStartLesson, user, onOpenReview, curriculumVersion }) {
  const [curriculum, setCurriculum] = useState([]);
  const [activeJourney, setActiveJourney] = useState(null);
  const [journeysList, setJourneysList] = useState([]);
  const [isJourneyPickerOpen, setIsJourneyPickerOpen] = useState(false);
  const [isCustomBuilderOpen, setIsCustomBuilderOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedStage, setSelectedStage] = useState(null);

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
    setConfirmDeleteId(null);
    setLoading(true);
    await loadCurriculum(journeyId);
  };

  const handleOpenNewCustomCourse = () => {
    sound.tap();
    setEditingCourse(null);
    setIsJourneyPickerOpen(false);
    setIsCustomBuilderOpen(true);
  };

  const handleEditCustomCourse = (courseObj) => {
    sound.tap();
    setEditingCourse(courseObj || null);
    setIsJourneyPickerOpen(false);
    setIsCustomBuilderOpen(true);
  };

  const handleDeleteCustomCourse = async (courseId) => {
    sound.tap();
    const wasActive = activeJourney?.id === courseId;
    api.deleteCustomCourse(courseId);
    setConfirmDeleteId(null);
    if (wasActive) {
      setLoading(true);
      await loadCurriculum('soulwinning');
    } else {
      const jList = await api.getJourneys();
      setJourneysList(jList || []);
    }
  };

  const handleCustomCourseSaved = async (savedCourse) => {
    setIsCustomBuilderOpen(false);
    setEditingCourse(null);
    if (savedCourse?.id) {
      api.setActiveJourneyId(savedCourse.id);
      setLoading(true);
      await loadCurriculum(savedCourse.id);
    } else {
      await loadCurriculum(api.getActiveJourneyId());
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <div className="w-10 h-10 border-4 border-sanctuary-700 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-bold text-ink-600">Opening Scripture Study...</p>
      </div>
    );
  }

  // Helper: collect unique verses from a list of units
  function collectUniqueVerses(unitsList) {
    const out = [];
    const seen = new Set();
    for (const u of unitsList || []) {
      const firstLesson = u?.lessons?.[0];
      const verses = firstLesson?.verses || [];
      for (const v of verses) {
        const key = v?.id || v?.reference;
        if (key && !seen.has(key)) {
          seen.add(key);
          out.push(v);
        }
      }
    }
    return out;
  }

  function isUnitMastered(unit) {
    if (!unit?.lessons || unit.lessons.length === 0) return false;
    const rev = unit.lessons.find(l => l.isUnitReview);
    if (rev) {
      return !!(rev.isCompleted && (rev.passedByAttempts || rev.score == null || rev.score >= 80));
    }
    return unit.lessons.every(l => l.isCompleted);
  }

  // Enrich any lesson with same-chapter distractor pool & earlier-in-chapter recap verses
  function enrichLessonContext(lesson, unit, uIdx) {
    if (!lesson) return lesson;
    if (unit?.chapter != null) {
      const sameChapterUnits = curriculum.filter(
        u => u.book === unit.book && u.chapter === unit.chapter
      );
      const priorSameChapterUnits = curriculum.filter(
        (u, idx) => idx < uIdx && u.book === unit.book && u.chapter === unit.chapter
      );
      return {
        ...lesson,
        chapterVerses: collectUniqueVerses(sameChapterUnits),
        recapVerses: collectUniqueVerses(priorSameChapterUnits)
      };
    }

    // Doctrinal / custom / non-book tracks: preserve custom course Learned & Hard recap verses,
    // and also gently include prior section verses for multi-section courses.
    const currentUnitVerses = collectUniqueVerses([unit]);
    const prevUnitVerses = uIdx > 0 ? collectUniqueVerses([curriculum[uIdx - 1]]) : [];
    const allTrackVerses = collectUniqueVerses(curriculum);
    const customRecaps = Array.isArray(lesson.customRecapVerses) ? lesson.customRecapVerses : [];

    const mergedRecaps = [];
    const seenRecap = new Set();
    for (const rv of [...customRecaps, ...prevUnitVerses]) {
      const k = rv?.id || rv?.reference;
      if (!k || seenRecap.has(k)) continue;
      seenRecap.add(k);
      mergedRecaps.push(rv);
    }

    return {
      ...lesson,
      chapterVerses: allTrackVerses.length > 0 ? allTrackVerses : currentUnitVerses,
      recapVerses: mergedRecaps
    };
  }

  // Build the 3 optional Chapter Recap lessons unlocked after completing a chapter
  function buildOptionalChapterRecaps(unit, uIdx) {
    if (unit?.chapter == null) return null;
    const isLastOfChapter =
      uIdx === curriculum.length - 1 ||
      curriculum[uIdx + 1]?.chapter !== unit.chapter ||
      curriculum[uIdx + 1]?.book !== unit.book;
    if (!isLastOfChapter) return null;

    const chapterUnits = curriculum.filter(
      u => u.book === unit.book && u.chapter === unit.chapter
    );
    const allChapterVerses = collectUniqueVerses(chapterUnits);
    if (allChapterVerses.length < 2) return null;

    const isChapterMastered = chapterUnits.every(u => isUnitMastered(u));
    const journeyId = activeJourney?.id || 'book';
    const chapterLabel = `${unit.book || activeJourney?.shortName || 'Chapter'} Chapter ${unit.chapter}`;

    const recapLessons = [
      {
        id: `chapter-recap-${journeyId}-ch${unit.chapter}-1`,
        title: `${chapterLabel}: Verses & Sequence`,
        subtitle: 'Which verse is it & biblical order across the whole chapter',
        chapterRecapMode: 'sequence_and_ref',
        isChapterRecap: true,
        isOptional: true,
        verses: allChapterVerses,
        chapterVerses: allChapterVerses,
        recapVerses: allChapterVerses,
        isCompleted: api.isLessonAlreadyCompleted(`chapter-recap-${journeyId}-ch${unit.chapter}-1`)
      },
      {
        id: `chapter-recap-${journeyId}-ch${unit.chapter}-2`,
        title: `${chapterLabel}: Phrases & Recall`,
        subtitle: 'Fill-in-the-blank, phrase completion & half-verse drills',
        chapterRecapMode: 'phrases',
        isChapterRecap: true,
        isOptional: true,
        verses: allChapterVerses,
        chapterVerses: allChapterVerses,
        recapVerses: allChapterVerses,
        isCompleted: api.isLessonAlreadyCompleted(`chapter-recap-${journeyId}-ch${unit.chapter}-2`)
      },
      {
        id: `chapter-recap-${journeyId}-ch${unit.chapter}-3`,
        title: `${chapterLabel}: Full Chapter Mastery`,
        subtitle: 'Mixed phrase, half-verse, full-verse & sequence drills across the chapter',
        chapterRecapMode: 'mastery',
        isChapterRecap: true,
        isOptional: true,
        verses: allChapterVerses,
        chapterVerses: allChapterVerses,
        recapVerses: allChapterVerses,
        isCompleted: api.isLessonAlreadyCompleted(`chapter-recap-${journeyId}-ch${unit.chapter}-3`)
      }
    ];

    return {
      chapterNumber: unit.chapter,
      chapterLabel,
      verseCount: allChapterVerses.length,
      isUnlocked: isChapterMastered,
      lessons: recapLessons,
      completedCount: recapLessons.filter(l => l.isCompleted).length
    };
  }

  // Group a section's lessons into 3 study stages + 1 Section Final capstone
  function getSectionPlan(unit, isUnitUnlocked, uIdx) {
    const lessons = unit.lessons || [];
    if (lessons.length === 0) return { stages: [], finalStage: null, completedLessons: 0, totalLessons: 0 };

    const regularLessons = lessons.filter(l => !l.isUnitReview);
    const reviewLesson = lessons.find(l => l.isUnitReview) || null;
    const lastLessonId = reviewLesson ? reviewLesson.id : lessons[lessons.length - 1]?.id;

    const stageIndices = [1, 2, 3];
    const stageTitles = ['Phrase Foundations', 'Half-Verse Recall', 'Full Verse Assembly'];
    const stageSubtitles = ['Opening & Middle Parts', 'Closing & Halves', 'Mixed Halves & Full Text'];

    let stages = [];
    let priorStageCompleted = isUnitUnlocked;

    for (let c of stageIndices) {
      let stageLessons = regularLessons.filter(l => l.circleIndex === c);
      if (stageLessons.length === 0) {
        const base = Math.floor(regularLessons.length / 3);
        const rem = regularLessons.length % 3;
        const start = (c - 1) * base + Math.min(c - 1, rem);
        const count = Math.max(1, base + (c - 1 < rem ? 1 : 0));
        stageLessons = regularLessons.slice(start, start + count);
      }
      if (stageLessons.length === 0) continue;

      const enrichedLessons = stageLessons.map(l =>
        enrichLessonContext(
          {
            ...l,
            isSectionFinal: l.id === lastLessonId
          },
          unit,
          uIdx
        )
      );

      const completedCount = enrichedLessons.filter(l => l.isCompleted).length;
      const totalCount = enrichedLessons.length;
      const isCompleted = totalCount > 0 && completedCount === totalCount;
      const isLocked = !priorStageCompleted;
      const isActive = priorStageCompleted && !isCompleted;
      const nextLesson = enrichedLessons.find(l => !l.isCompleted) || enrichedLessons[0];

      stages.push({
        id: `${unit.id}-stage-${c}`,
        stepNumber: c,
        title: stageTitles[c - 1] || `Stage ${c}`,
        subtitle: stageSubtitles[c - 1] || `${enrichedLessons.length} Lessons`,
        lessons: enrichedLessons,
        completedCount,
        totalCount,
        isCompleted,
        isActive,
        isLocked,
        nextLesson,
        progressPercent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
      });

      if (!isCompleted) priorStageCompleted = false;
    }

    let finalStage = null;
    if (reviewLesson) {
      const allRegularDone = stages.length > 0 && stages.every(s => s.isCompleted);
      const isPassed =
        reviewLesson.isCompleted &&
        (reviewLesson.passedByAttempts || reviewLesson.score == null || reviewLesson.score >= 80);
      const isLocked = !isUnitUnlocked || !allRegularDone;
      const isActive = isUnitUnlocked && allRegularDone && !isPassed;
      const finalLesson = enrichLessonContext({ ...reviewLesson, isSectionFinal: true }, unit, uIdx);

      finalStage = {
        id: `${unit.id}-final`,
        title: reviewLesson.title || `${unit.badge || 'Section'} Final Exam`,
        subtitle: 'Score 80%+ to master this section & unlock the next',
        lesson: finalLesson,
        lessons: [finalLesson],
        nextLesson: finalLesson,
        score: reviewLesson.score,
        passedByAttempts: !!reviewLesson.passedByAttempts,
        isExamCircle: true,
        isCompleted: isPassed,
        isActive,
        isLocked
      };
    }

    const totalLessons = lessons.length;
    const completedLessons = lessons.filter(l => l.isCompleted).length;

    return { stages, finalStage, completedLessons, totalLessons };
  }

  // Overall progress across active journey
  const allLessonsFlat = curriculum.flatMap(u => u.lessons || []);
  const overallDone = allLessonsFlat.filter(l => l.isCompleted).length;
  const overallTotal = Math.max(1, allLessonsFlat.length);
  const overallPercent = Math.round((overallDone / overallTotal) * 100);
  const lessonsCompletedToday = api.getLessonsCompletedToday();
  const isFirstLessonTodayAvailable = lessonsCompletedToday === 0;
  const dailyStudy = api.getDailyStudyStatus();
  const lessonsIntoTriple = lessonsCompletedToday % DAILY_LESSON_MILESTONE_STEP;

  return (
    <div className="space-y-5 pt-2 pb-24">
      {/* Illuminated Study Track Header */}
      <div className="bg-sanctuary-800 text-parchment-50 rounded-2xl p-4 shadow-md border border-brass-400/35 relative overflow-hidden">
        <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-brass-400/10 pointer-events-none" />
        <div className="flex items-start justify-between gap-3 relative z-10">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-sanctuary-700 border border-brass-400/50 text-brass-200 flex items-center justify-center shrink-0 shadow-sm">
              {activeJourney?.isCustom ? <Sparkles className="w-5 h-5" /> : <BookOpen className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase font-bold tracking-[0.18em] text-brass-200 block">
                {activeJourney?.isCustom ? 'Custom Study Track' : 'Active Study Track'}
              </span>
              <h2 className="text-lg font-display font-bold text-parchment-50 leading-tight truncate mt-0.5">
                {activeJourney?.shortName || activeJourney?.title || 'Soul Winning'}
              </h2>
              <p className="text-[11px] text-sanctuary-200 mt-0.5">
                {curriculum.length} {curriculum.length === 1 ? 'Section' : 'Sections'} • {overallDone}/{overallTotal} Lessons Mastered
              </p>
              {activeJourney?.isCustom && (
                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-parchment-100">
                    {activeJourney.verseCount} {activeJourney.verseCount === 1 ? 'Verse' : 'Verses'}
                  </span>
                  {activeJourney.learnedRecapCount > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brass-400/20 text-brass-200">
                      +{activeJourney.learnedRecapCount} Learned
                    </span>
                  )}
                  {activeJourney.hardRecapCount > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-wax-600/40 text-parchment-100">
                      +{activeJourney.hardRecapCount} Hard
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeJourney?.isCustom && activeJourney?.courseData ? (
              <button
                type="button"
                onClick={() => handleEditCustomCourse(activeJourney.courseData)}
                className="px-2.5 py-1.5 bg-parchment-50/15 hover:bg-parchment-50/25 text-brass-200 font-bold text-xs rounded-xl border border-brass-200/35 transition active:scale-95 flex items-center gap-1"
                title="Edit Custom Course"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenNewCustomCourse}
                className="px-2.5 py-1.5 bg-brass-400/20 hover:bg-brass-400/30 text-brass-200 font-bold text-xs rounded-xl border border-brass-400/45 transition active:scale-95 flex items-center gap-1"
                title="Build a Custom Course"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Custom</span>
              </button>
            )}
            <button
              onClick={() => setIsJourneyPickerOpen(true)}
              className="px-3 py-1.5 bg-parchment-50/15 hover:bg-parchment-50/25 text-parchment-50 font-bold text-xs rounded-xl border border-brass-200/35 transition active:scale-95 shrink-0"
            >
              Switch ▾
            </button>
          </div>
        </div>

        {/* Track Completion Bar + Daily Coin Callout */}
        <div className="mt-3.5 pt-3 border-t border-white/10 space-y-2 relative z-10">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-sanctuary-200 font-semibold">Track Progress</span>
            <span className="font-black text-brass-200 tabular-nums">{overallPercent}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-sanctuary-900/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-brass-400 to-brass-200 transition-all duration-500"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
          {isFirstLessonTodayAvailable && (
            <div className="flex items-center justify-between pt-1 text-[11px] text-brass-200 font-semibold">
              <span className="flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5 text-brass-400" />
                First lesson today earns +10 Coins (+30 on a Section Final)
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-sanctuary-100/90 font-semibold flex-wrap">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-brass-300" />
              Today: {dailyStudy.secondsToday >= DAILY_STUDY_GOAL_SECONDS
                ? `10m Goal Reached (+${DAILY_STUDY_GOAL_BONUS_XP} XP ✓)`
                : `${formatStudyTime(dailyStudy.secondsToday)} / 10m (+${DAILY_STUDY_GOAL_BONUS_XP} XP)`}
            </span>
            <span className="inline-flex items-center gap-1 text-brass-200">
              <Zap className="w-3 h-3 fill-current" />
              {lessonsCompletedToday} Done ({lessonsIntoTriple}/{DAILY_LESSON_MILESTONE_STEP} for +{DAILY_THREE_LESSON_BONUS_XP} XP)
            </span>
          </div>
        </div>
      </div>

      {/* Structured Chapter Folio Sections (Distinct from Duolingo winding circles!) */}
      <div className="space-y-5">
        {curriculum.map((unit, uIdx) => {
          const prevUnit = uIdx > 0 ? curriculum[uIdx - 1] : null;
          const prevReview = prevUnit?.lessons?.find(l => l.isUnitReview);
          const isUnitUnlocked = uIdx === 0 || (
            prevReview
              ? (prevReview.isCompleted && (prevReview.passedByAttempts || prevReview.score == null || prevReview.score >= 80))
              : (prevUnit?.lessons?.every(l => l.isCompleted) ?? false)
          );

          const { stages, finalStage, completedLessons, totalLessons } = getSectionPlan(unit, isUnitUnlocked, uIdx);
          const sectionPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
          const isSectionMastered = finalStage ? finalStage.isCompleted : (totalLessons > 0 && completedLessons === totalLessons);
          const optionalChapterRecap = buildOptionalChapterRecaps(unit, uIdx);

          return (
            <React.Fragment key={unit.id}>
            <section
              className={`card-heirloom rounded-2xl overflow-hidden transition-opacity ${
                isUnitUnlocked ? 'opacity-100' : 'opacity-75'
              }`}
            >
              {/* Chapter Folio Header Strip */}
              <div className={`px-4 py-3.5 border-b border-parchment-200 flex items-center justify-between gap-3 ${
                isSectionMastered
                  ? 'bg-brass-50/90'
                  : isUnitUnlocked
                    ? 'bg-parchment-100/85'
                    : 'bg-parchment-200/60'
              }`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-sanctuary-700">
                      {unit.badge || `Section ${uIdx + 1}`}
                    </span>
                    {isSectionMastered && (
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-brass-500 text-ink-900">
                        Mastered
                      </span>
                    )}
                    {!isUnitUnlocked && (
                      <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-parchment-300 text-ink-600 flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" /> Locked
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-display font-bold text-ink-900 leading-snug mt-0.5">
                    {unit.title}
                  </h3>
                  <p className="text-[11px] text-ink-600 line-clamp-1 mt-0.5">
                    {unit.description}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-xs font-black text-sanctuary-800 tabular-nums block">
                    {completedLessons}/{totalLessons}
                  </span>
                  <span className="text-[9px] uppercase font-bold text-ink-400">Lessons</span>
                </div>
              </div>

              {/* Thin Gold Progress Hairline */}
              <div className="w-full h-1 bg-parchment-200">
                <div
                  className={`h-full transition-all duration-500 ${
                    isSectionMastered ? 'bg-brass-500' : 'bg-sanctuary-600'
                  }`}
                  style={{ width: `${sectionPct}%` }}
                />
              </div>

              {/* Study Stage Rows (Clean Structured Checklist Layout) */}
              <div className="p-3.5 space-y-2.5">
                {stages.map((stage) => {
                  const isCurrent = stage.isActive;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      disabled={stage.isLocked}
                      onClick={() => {
                        sound.tap();
                        if (!stage.isCompleted) {
                          const targetLesson = stage.nextLesson || stage.lessons[0];
                          onStartLesson(targetLesson);
                        } else {
                          setSelectedStage(stage);
                        }
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                        isCurrent
                          ? 'bg-sanctuary-50 border-sanctuary-600 ring-1 ring-sanctuary-500/30 shadow-sm active:scale-[0.99]'
                          : stage.isCompleted
                            ? 'bg-parchment-50 border-parchment-300 hover:border-brass-400 active:scale-[0.99]'
                            : 'bg-parchment-100/60 border-parchment-200 text-ink-400 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-black text-xs ${
                          stage.isCompleted
                            ? 'bg-brass-100 border border-brass-400 text-brass-700'
                            : isCurrent
                              ? 'bg-sanctuary-700 text-parchment-50 shadow-sm'
                              : 'bg-parchment-200 text-ink-400'
                        }`}>
                          {stage.isCompleted ? (
                            <Check className="w-4 h-4 stroke-[3]" />
                          ) : isCurrent ? (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-extrabold truncate ${
                              stage.isLocked ? 'text-ink-400' : 'text-ink-900'
                            }`}>
                              {stage.stepNumber}. {stage.title}
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] uppercase font-black px-1.5 py-0.5 rounded bg-sanctuary-700 text-parchment-50 shrink-0">
                                Up Next
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-ink-400 truncate mt-0.5">
                            {stage.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span className={`text-xs font-black tabular-nums block ${
                            stage.isCompleted ? 'text-brass-700' : isCurrent ? 'text-sanctuary-700' : 'text-ink-400'
                          }`}>
                            {stage.completedCount}/{stage.totalCount}
                          </span>
                          <span className="text-[9px] font-bold text-ink-400 uppercase">
                            {stage.isCompleted ? 'Replay' : 'Done'}
                          </span>
                        </div>
                        {!stage.isLocked && (
                          <ChevronRight className="w-4 h-4 text-ink-400" />
                        )}
                      </div>
                    </button>
                  );
                })}

                {/* Golden Section Final Capstone Card (20 Coins — or 30 if 1st lesson today + 2x XP) */}
                {finalStage && (
                  <button
                    type="button"
                    disabled={finalStage.isLocked}
                    onClick={() => {
                      sound.tap();
                      onStartLesson(finalStage.lesson);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition flex items-center justify-between gap-3 ${
                      finalStage.isActive
                        ? 'bg-gradient-to-r from-brass-50 via-brass-100/80 to-brass-50 border-brass-500 ring-1 ring-brass-400/50 shadow-sm active:scale-[0.99]'
                        : finalStage.isCompleted
                          ? 'bg-brass-50/60 border-brass-300 hover:border-brass-500 active:scale-[0.99]'
                          : 'bg-parchment-100/70 border-dashed border-parchment-300 text-ink-400 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        finalStage.isCompleted
                          ? 'bg-brass-500 text-ink-900'
                          : finalStage.isActive
                            ? 'bg-sanctuary-800 text-brass-200 border border-brass-400'
                            : 'bg-parchment-200 text-ink-400'
                      }`}>
                        {finalStage.isLocked ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Crown className="w-5 h-5" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`text-xs font-display font-bold truncate ${
                            finalStage.isLocked ? 'text-ink-400' : 'text-ink-900'
                          }`}>
                            {finalStage.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-brass-700 bg-brass-100/90 border border-brass-300 px-1.5 py-0.5 rounded-md">
                            <Coins className="w-3 h-3" />
                            {isFirstLessonTodayAvailable ? '+30 Coins (1st today)' : '+20 Coins'}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-sanctuary-800 bg-sanctuary-100 border border-sanctuary-200 px-1.5 py-0.5 rounded-md">
                            <Zap className="w-3 h-3 fill-current" /> 2× XP
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {finalStage.isCompleted ? (
                        <span className="text-[11px] font-black text-brass-700 block">
                          {finalStage.score != null ? `${finalStage.score}%` : 'Passed'}
                        </span>
                      ) : finalStage.isActive ? (
                        <span className="px-2.5 py-1 rounded-lg bg-sanctuary-700 text-parchment-50 text-[11px] font-black">
                          Begin
                        </span>
                      ) : (
                        <Star className="w-4 h-4 text-ink-400 ml-auto" />
                      )}
                    </div>
                  </button>
                )}
              </div>
            </section>

            {/* Optional Chapter Recap Block (Unlocks when chapter completes; never blocks next chapter or other books) */}
            {optionalChapterRecap && (
              <section
                className={`rounded-2xl border-2 border-dashed overflow-hidden transition ${
                  optionalChapterRecap.isUnlocked
                    ? 'bg-sanctuary-50/75 border-sanctuary-500/45 shadow-sm'
                    : 'bg-parchment-100/60 border-parchment-300 opacity-75'
                }`}
              >
                <div className="px-4 py-3 border-b border-parchment-200/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      optionalChapterRecap.isUnlocked
                        ? 'bg-sanctuary-700 text-brass-200'
                        : 'bg-parchment-200 text-ink-400'
                    }`}>
                      {optionalChapterRecap.isUnlocked ? (
                        <RefreshCw className="w-4 h-4" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-[0.14em] text-sanctuary-700">
                          {optionalChapterRecap.chapterLabel} Recap
                        </span>
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-parchment-200 text-ink-700">
                          Optional
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-600 mt-0.5">
                        {optionalChapterRecap.isUnlocked
                          ? `Review all ${optionalChapterRecap.verseCount} verses anytime — won't block the next chapter.`
                          : `Finish Chapter ${optionalChapterRecap.chapterNumber} to unlock optional review drills.`}
                      </p>
                    </div>
                  </div>
                  {optionalChapterRecap.isUnlocked && (
                    <span className="text-[11px] font-black text-sanctuary-700 tabular-nums shrink-0">
                      {optionalChapterRecap.completedCount}/{optionalChapterRecap.lessons.length}
                    </span>
                  )}
                </div>

                {optionalChapterRecap.isUnlocked && (
                  <div className="p-3 space-y-2">
                    {optionalChapterRecap.lessons.map((recapLesson, rIdx) => (
                      <button
                        key={recapLesson.id}
                        type="button"
                        onClick={() => {
                          sound.tap();
                          onStartLesson(recapLesson);
                        }}
                        className="w-full text-left p-2.5 rounded-xl border bg-parchment-50 border-parchment-300 hover:border-sanctuary-600 transition flex items-center justify-between gap-2.5 active:scale-[0.99]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs font-black ${
                            recapLesson.isCompleted
                              ? 'bg-brass-100 border border-brass-400 text-brass-700'
                              : 'bg-sanctuary-100 text-sanctuary-800'
                          }`}>
                            {recapLesson.isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : rIdx + 1}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-ink-900 truncate">
                              {recapLesson.title}
                            </p>
                            <p className="text-[10px] text-ink-500 truncate">
                              {recapLesson.subtitle}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-ink-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Stage Level Replay Sheet */}
      {selectedStage && (
        <div className="fixed inset-0 z-50 bg-ink-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
          <div className="bg-parchment-50 w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl border border-parchment-300 space-y-4 animate-in slide-in-from-bottom-6">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] uppercase font-black tracking-widest text-sanctuary-700 block">
                  Stage Mastered
                </span>
                <h3 className="text-lg font-display font-bold text-ink-900 leading-tight mt-0.5">
                  {selectedStage.title}
                </h3>
                <p className="text-xs text-ink-600 mt-0.5">{selectedStage.subtitle}</p>
              </div>
              <button
                onClick={() => setSelectedStage(null)}
                className="p-1.5 rounded-lg hover:bg-parchment-200 text-ink-400 hover:text-ink-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {selectedStage.lessons.map((lesson, lIdx) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => {
                    setSelectedStage(null);
                    onStartLesson(lesson);
                  }}
                  className="w-full p-3 rounded-xl border bg-parchment-100/70 border-parchment-300 hover:border-sanctuary-600 flex items-center justify-between text-xs transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-sanctuary-700 text-parchment-50 flex items-center justify-center text-[10px] font-bold shrink-0">
                      ✓
                    </div>
                    <span className="font-bold text-ink-900 truncate">
                      Level {lIdx + 1}: {lesson.title}
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                const targetLesson = selectedStage.nextLesson || selectedStage.lessons[0];
                setSelectedStage(null);
                onStartLesson(targetLesson);
              }}
              className="w-full py-3 btn-sanctuary font-black rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" /> Replay Level 1
            </button>
          </div>
        </div>
      )}

      {/* Study Track Switcher Modal */}
      {isJourneyPickerOpen && (
        <div className="fixed inset-0 z-50 bg-ink-900/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-parchment-50 w-full max-w-lg rounded-2xl p-5 shadow-2xl border border-parchment-300 space-y-4 animate-in zoom-in-95 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-parchment-200">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sanctuary-700 text-brass-200 flex items-center justify-center">
                  <ScrollText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-900 leading-tight">
                    Scripture Study Tracks
                  </h3>
                  <p className="text-[11px] text-ink-600 font-medium">
                    Choose Whole Books or Doctrinal Soul Winning Tracks
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsJourneyPickerOpen(false)}
                className="p-1.5 text-ink-400 hover:text-ink-800 rounded-lg hover:bg-parchment-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {/* Build Your Own Custom Course CTA Card */}
              <button
                type="button"
                onClick={handleOpenNewCustomCourse}
                className="w-full text-left p-3.5 rounded-xl bg-gradient-to-r from-sanctuary-800 to-sanctuary-700 text-parchment-50 border border-brass-400/60 shadow-sm hover:brightness-105 transition active:scale-[0.99] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-brass-400 text-ink-900 flex items-center justify-center shrink-0 shadow-sm">
                    <Plus className="w-5 h-5 stroke-[2.75]" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-brass-200 block">
                      Custom Course
                    </span>
                    <h4 className="font-display font-bold text-sm text-parchment-50 leading-tight">
                      Build Your Own Course
                    </h4>
                    <p className="text-[11px] text-sanctuary-100/90 mt-0.5 leading-snug">
                      Pick any OT or NT verses + mix in Learned or Hard verses
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-brass-200 shrink-0" />
              </button>

              {/* User's Saved Custom Courses */}
              {journeysList.some(j => j.isCustom) && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.16em] text-ink-600 px-1 block">
                    Your Custom Courses
                  </span>
                  {journeysList
                    .filter(j => j.isCustom)
                    .map(j => {
                      const isActive = activeJourney?.id === j.id;
                      const isConfirmingDelete = confirmDeleteId === j.id;
                      return (
                        <div
                          key={j.id}
                          className={`p-3.5 rounded-xl border transition-all ${
                            isActive
                              ? 'bg-sanctuary-50 border-sanctuary-600 shadow-sm'
                              : 'bg-white border-parchment-300 hover:border-sanctuary-500/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                isActive ? 'bg-sanctuary-700 text-brass-200' : 'bg-brass-100 text-brass-700'
                              }`}>
                                <Sparkles className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="font-display font-bold text-sm text-ink-900 truncate">
                                    {j.title}
                                  </h4>
                                  <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-brass-100 text-brass-700">
                                    Custom
                                  </span>
                                </div>
                                <p className="text-[11px] text-ink-600 mt-1 leading-snug">{j.description}</p>
                                <span className="text-[10px] text-ink-400 font-semibold mt-1 block">
                                  {j.totalUnits} {j.totalUnits === 1 ? 'Section' : 'Sections'} • Personalized Track
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleEditCustomCourse(j.courseData)}
                                className="p-1.5 rounded-lg border border-parchment-300 text-ink-600 hover:text-sanctuary-700 hover:border-sanctuary-500 transition"
                                title="Edit course"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : j.id)}
                                className="p-1.5 rounded-lg border border-parchment-300 text-ink-600 hover:text-wax-600 hover:border-wax-500 transition"
                                title="Delete course"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleSwitchJourney(j.id)}
                                disabled={isActive}
                                className={`px-3 py-1.5 rounded-lg font-bold text-xs shrink-0 transition ${
                                  isActive
                                    ? 'bg-brass-500 text-ink-900 cursor-default'
                                    : 'btn-sanctuary'
                                }`}
                              >
                                {isActive ? 'Active' : 'Select'}
                              </button>
                            </div>
                          </div>

                          {isConfirmingDelete && (
                            <div className="mt-2.5 pt-2.5 border-t border-parchment-200 flex items-center justify-between gap-2 text-xs">
                              <span className="text-wax-700 font-bold">Delete "{j.title}"?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-parchment-200 text-ink-800 font-bold text-[11px]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomCourse(j.id)}
                                  className="px-2.5 py-1 rounded-lg bg-wax-600 text-parchment-50 font-bold text-[11px]"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}

              {/* Built-In Study Tracks */}
              <div className="space-y-2">
                {journeysList.some(j => j.isCustom) && (
                  <span className="text-[10px] font-black uppercase tracking-[0.16em] text-ink-600 px-1 block">
                    Built-In Study Tracks
                  </span>
                )}
                {journeysList
                  .filter(j => !j.isCustom)
                  .map((j) => {
                    const isActive = activeJourney?.id === j.id;
                    return (
                      <div
                        key={j.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          isActive
                            ? 'bg-sanctuary-50 border-sanctuary-600 shadow-sm'
                            : 'bg-white border-parchment-300 hover:border-sanctuary-500/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-base shrink-0 mt-0.5 ${
                              isActive ? 'bg-sanctuary-700 text-brass-200' : 'bg-parchment-100 text-ink-800'
                            }`}>
                              {j.category?.includes('Soul') ? '✝' : '📜'}
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-display font-bold text-sm text-ink-900">{j.title}</h4>
                                <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-parchment-200 text-ink-600">
                                  {j.category}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-600 mt-1 leading-snug">{j.description}</p>
                              <span className="text-[10px] text-ink-400 font-semibold mt-1 block">
                                {j.totalUnits} {j.totalUnits === 1 ? 'Section' : 'Sections'} • Verse by Verse
                              </span>
                            </div>
                          </div>

                          <button
                            onClick={() => handleSwitchJourney(j.id)}
                            disabled={isActive}
                            className={`px-3 py-1.5 rounded-lg font-bold text-xs shrink-0 transition ${
                              isActive
                                ? 'bg-brass-500 text-ink-900 cursor-default'
                                : 'btn-sanctuary'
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
        </div>
      )}

      {/* Custom Course Builder Modal */}
      <CustomCourseBuilderModal
        isOpen={isCustomBuilderOpen}
        onClose={() => {
          setIsCustomBuilderOpen(false);
          setEditingCourse(null);
        }}
        initialCourse={editingCourse}
        onSaved={handleCustomCourseSaved}
      />
    </div>
  );
}
