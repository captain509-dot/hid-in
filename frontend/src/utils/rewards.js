export const STREAK_KEEP_COST = 100;
export const UNIT_EXAM_PASS_SCORE = 80;
export const UNIT_EXAM_MAX_FAIL_ATTEMPTS = 3;

// Daily milestone constants
export const DAILY_STUDY_GOAL_SECONDS = 600; // 10 minutes of active screen-on learning per day
export const DAILY_STUDY_GOAL_BONUS_XP = 25;
export const DAILY_LESSON_MILESTONE_STEP = 3; // Bonus every 3 lessons completed in a day
export const DAILY_THREE_LESSON_BONUS_XP = 20;

// Duel rewards (doubled coins + points for competing even in defeat)
export const DUEL_REWARDS = {
  PARTICIPATION_XP: 15,
  PARTICIPATION_COINS: 4,
  WINNER_BONUS_XP: 25,
  WINNER_BONUS_COINS: 10,
  TIE_BONUS_XP: 15,
  TIE_BONUS_COINS: 6,
  LOSER_BONUS_XP: 10,
  LOSER_BONUS_COINS: 4
};

// Community Scripture Response submission rewards (doubled coins)
export const RESPONSE_SUBMISSION_XP = 30;
export const RESPONSE_SUBMISSION_COINS = 10;

/**
 * Helper to format cumulative study time cleanly (e.g. "1h 24m", "18m 30s", "45s").
 */
export function formatStudyTime(totalSeconds = 0) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) {
    return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/**
 * Calculates XP rewards earned for completing a lesson (pass OR fail).
 * XP accumulates forever to rank you against Friends.
 *
 * Rules:
 * - Base XP:
 *   - Already completed lesson (replay): 3 XP
 *   - First lesson of the day (new lesson): 10 XP
 *   - Subsequent new lesson of the day (or review lesson / failed attempt): 5 XP
 * - Study Time Bonus (more XP for longer active screen-on time spent learning):
 *   - +1 XP for every 20 seconds of active learning (+3 XP / min), capped at +45 XP (15 min) per lesson
 * - Accuracy Bonus:
 *   - 100%: +10 XP
 *   - 90%+: +5 XP
 *   - 80%+: +3 XP
 * - Section Final / Unit Exam passed prize:
 *   - 2x lesson XP!
 * - Daily Milestone Bonuses (added on top):
 *   - 10 minutes of active learning in a day: +25 XP (once per day)
 *   - Every 3 lessons completed in a day (including review lessons): +20 XP (3rd, 6th, 9th...)
 */
export function calculateLessonXpRewards({
  isFirstLessonOfDay = false,
  wasAlreadyCompleted = false,
  elapsedSeconds = 60,
  accuracy = 100,
  isUnitCompletion = false,
  isPassed = true,
  hitDailyTenMinBonus = false,
  hitThreeLessonBonus = false,
  lessonsTodayCount = 0
} = {}) {
  let baseXp = 5;
  let baseLabel = isPassed ? 'Lesson Complete' : 'Lesson Effort & Practice';

  if (wasAlreadyCompleted && isPassed) {
    baseXp = 3;
    baseLabel = 'Lesson Replay';
  } else if (isFirstLessonOfDay) {
    baseXp = 10;
    baseLabel = 'First Lesson Today';
  }

  // More points the longer the user actively studies with the app open & screen on
  const safeSec = typeof elapsedSeconds === 'number' && elapsedSeconds > 0 ? Math.round(elapsedSeconds) : 0;
  const studyTimeBonus = Math.min(45, Math.floor(safeSec / 20));
  const studyTimeLabel = studyTimeBonus > 0 ? `Study Time Bonus (${formatStudyTime(safeSec)})` : null;

  let accuracyBonus = 0;
  let accuracyLabel = null;
  const safeAcc = typeof accuracy === 'number' ? accuracy : 0;
  if (safeAcc >= 100) {
    accuracyBonus = 10;
    accuracyLabel = 'Perfect 100% Accuracy';
  } else if (safeAcc >= 90) {
    accuracyBonus = 5;
    accuracyLabel = '90%+ Accuracy Bonus';
  } else if (safeAcc >= 80) {
    accuracyBonus = 3;
    accuracyLabel = '80%+ Accuracy Bonus';
  }

  const subtotal = baseXp + studyTimeBonus + accuracyBonus;
  const earnedUnitMultiplier = !!(isUnitCompletion && isPassed);
  const multiplier = earnedUnitMultiplier ? 2 : 1;
  const unitPrizeBonus = earnedUnitMultiplier ? subtotal : 0;

  const dailyStudyTimeBonus = hitDailyTenMinBonus ? DAILY_STUDY_GOAL_BONUS_XP : 0;
  const dailyStudyTimeLabel = hitDailyTenMinBonus ? '10-Min Daily Study Bonus' : null;

  const threeLessonBonus = hitThreeLessonBonus ? DAILY_THREE_LESSON_BONUS_XP : 0;
  const threeLessonLabel = hitThreeLessonBonus
    ? `3-Lesson Daily Bonus${lessonsTodayCount > 0 ? ` (${lessonsTodayCount} Today)` : ''}`
    : null;

  const totalXp = subtotal * multiplier + dailyStudyTimeBonus + threeLessonBonus;

  return {
    baseXp,
    baseLabel,
    studyTimeBonus,
    studyTimeLabel,
    // Keep speedBonus as 0 for any legacy consumers
    speedBonus: 0,
    speedLabel: null,
    accuracyBonus,
    accuracyLabel,
    subtotal,
    isUnitCompletion: earnedUnitMultiplier,
    multiplier,
    unitPrizeBonus,
    dailyStudyTimeBonus,
    dailyStudyTimeLabel,
    threeLessonBonus,
    threeLessonLabel,
    totalXp
  };
}

/**
 * Calculates Coins earned for completing a lesson (DOUBLED coin earnings, pass OR fail).
 * Coins are earned separately from XP and spent on Streak Shields / Restores (100 coins).
 *
 * Rules (Doubled):
 * - Regular lesson (or failed exam attempt): 2 coins
 * - First lesson of the day: 10 coins
 * - Final lesson in a section (when passed): 20 coins
 * - First lesson of the day AND final lesson in a section (when passed): 30 coins (10 + 20)
 */
export function calculateLessonCoinRewards({
  isFirstLessonOfDay = false,
  isSectionFinal = false,
  isPassed = true
} = {}) {
  const earnedSectionFinal = !!(isSectionFinal && isPassed);
  const firstOfDayCoins = isFirstLessonOfDay ? 10 : 0;
  const sectionFinalCoins = earnedSectionFinal ? 20 : 0;
  const specialSum = firstOfDayCoins + sectionFinalCoins;
  const totalCoins = specialSum > 0 ? specialSum : 2;

  let coinLabel = isPassed ? 'Lesson Completed' : 'Lesson Effort Reward';
  if (isFirstLessonOfDay && earnedSectionFinal) {
    coinLabel = 'First Lesson Today + Section Final';
  } else if (earnedSectionFinal) {
    coinLabel = 'Section Final Lesson';
  } else if (isFirstLessonOfDay) {
    coinLabel = 'First Lesson Today';
  }

  return {
    baseCoins: specialSum > 0 ? 0 : 2,
    firstOfDayCoins,
    sectionFinalCoins,
    totalCoins,
    coinLabel,
    isFirstLessonOfDay: !!isFirstLessonOfDay,
    isSectionFinal: earnedSectionFinal
  };
}

/**
 * Combined lesson reward calculation (both XP and Coins).
 */
export function calculateLessonRewards({
  isFirstLessonOfDay = false,
  wasAlreadyCompleted = false,
  elapsedSeconds = 60,
  accuracy = 100,
  isUnitCompletion = false,
  isSectionFinal = false,
  isPassed = true,
  hitDailyTenMinBonus = false,
  hitThreeLessonBonus = false,
  lessonsTodayCount = 0
} = {}) {
  const sectionFinal = !!(isSectionFinal || isUnitCompletion);
  const xp = calculateLessonXpRewards({
    isFirstLessonOfDay,
    wasAlreadyCompleted,
    elapsedSeconds,
    accuracy,
    isUnitCompletion: sectionFinal,
    isPassed,
    hitDailyTenMinBonus,
    hitThreeLessonBonus,
    lessonsTodayCount
  });
  const coins = calculateLessonCoinRewards({
    isFirstLessonOfDay,
    isSectionFinal: sectionFinal,
    isPassed
  });
  return {
    ...xp,
    ...coins,
    xpBreakdown: xp,
    coinBreakdown: coins
  };
}
