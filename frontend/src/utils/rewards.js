export const STREAK_KEEP_COST = 100;

/**
 * Calculates XP rewards earned for completing a lesson.
 * XP accumulates forever to rank you against Friends.
 *
 * Rules:
 * - Base XP:
 *   - Already completed lesson (replay): 3 XP
 *   - First lesson of the day (new lesson): 10 XP
 *   - Subsequent new lesson of the day: 5 XP
 * - Speed bonus:
 *   - Under 1 minute (< 60s): +10 XP
 *   - Under 2 minutes (< 120s): +5 XP
 *   - Under 5 minutes (< 300s): +1 XP
 * - Accuracy bonus:
 *   - 100%: +10 XP
 *   - 90%+: +5 XP
 *   - 80%+: +3 XP
 * - Section Final / Unit Exam prize:
 *   - 2x total XP!
 */
export function calculateLessonXpRewards({
  isFirstLessonOfDay = false,
  wasAlreadyCompleted = false,
  elapsedSeconds = 60,
  accuracy = 100,
  isUnitCompletion = false
} = {}) {
  let baseXp = 5;
  let baseLabel = 'Lesson Complete';

  if (wasAlreadyCompleted) {
    baseXp = 3;
    baseLabel = 'Lesson Replay';
  } else if (isFirstLessonOfDay) {
    baseXp = 10;
    baseLabel = 'First Lesson Today';
  }

  let speedBonus = 0;
  let speedLabel = null;
  const safeSec = typeof elapsedSeconds === 'number' && elapsedSeconds >= 0 ? elapsedSeconds : 300;
  if (safeSec < 60) {
    speedBonus = 10;
    speedLabel = 'Speed Bonus (< 1 min)';
  } else if (safeSec < 120) {
    speedBonus = 5;
    speedLabel = 'Speed Bonus (< 2 min)';
  } else if (safeSec < 300) {
    speedBonus = 1;
    speedLabel = 'Speed Bonus (< 5 min)';
  }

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

  const subtotal = baseXp + speedBonus + accuracyBonus;
  const multiplier = isUnitCompletion ? 2 : 1;
  const unitPrizeBonus = isUnitCompletion ? subtotal : 0;
  const totalXp = subtotal * multiplier;

  return {
    baseXp,
    baseLabel,
    speedBonus,
    speedLabel,
    accuracyBonus,
    accuracyLabel,
    subtotal,
    isUnitCompletion: !!isUnitCompletion,
    multiplier,
    unitPrizeBonus,
    totalXp
  };
}

/**
 * Calculates Coins earned for completing a lesson.
 * Coins are earned separately from XP and spent on Streak Shields / Restores (100 coins).
 *
 * Rules:
 * - Regular lesson: 1 coin
 * - First lesson of the day: 5 coins
 * - Final lesson in a section: 10 coins
 * - First lesson of the day AND final lesson in a section: 15 coins (5 + 10)
 */
export function calculateLessonCoinRewards({
  isFirstLessonOfDay = false,
  isSectionFinal = false
} = {}) {
  const firstOfDayCoins = isFirstLessonOfDay ? 5 : 0;
  const sectionFinalCoins = isSectionFinal ? 10 : 0;
  const specialSum = firstOfDayCoins + sectionFinalCoins;
  const totalCoins = specialSum > 0 ? specialSum : 1;

  let coinLabel = 'Lesson Completed';
  if (isFirstLessonOfDay && isSectionFinal) {
    coinLabel = 'First Lesson Today + Section Final';
  } else if (isSectionFinal) {
    coinLabel = 'Section Final Lesson';
  } else if (isFirstLessonOfDay) {
    coinLabel = 'First Lesson Today';
  }

  return {
    baseCoins: specialSum > 0 ? 0 : 1,
    firstOfDayCoins,
    sectionFinalCoins,
    totalCoins,
    coinLabel,
    isFirstLessonOfDay: !!isFirstLessonOfDay,
    isSectionFinal: !!isSectionFinal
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
  isSectionFinal = false
} = {}) {
  const sectionFinal = !!(isSectionFinal || isUnitCompletion);
  const xp = calculateLessonXpRewards({
    isFirstLessonOfDay,
    wasAlreadyCompleted,
    elapsedSeconds,
    accuracy,
    isUnitCompletion: sectionFinal
  });
  const coins = calculateLessonCoinRewards({
    isFirstLessonOfDay,
    isSectionFinal: sectionFinal
  });
  return {
    ...xp,
    ...coins,
    xpBreakdown: xp,
    coinBreakdown: coins
  };
}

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
