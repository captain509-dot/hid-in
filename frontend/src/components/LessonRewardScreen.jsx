import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Coins,
  Flame,
  BookOpen,
  RefreshCw,
  SkipForward,
  Zap,
  Target,
  Crown,
  Sparkles,
  ArrowRight,
  Check
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { sound } from '../utils/sound';

export default function LessonRewardScreen({
  lesson,
  isPassed,
  elapsedSec,
  accuracy,
  streakTotal,
  dailyCompletionSummary,
  rewardData,
  onPracticeAgain,
  onContinue
}) {
  const reward = rewardData?.reward || {
    baseXp: 5,
    baseLabel: 'Lesson Complete',
    speedBonus: 0,
    speedLabel: null,
    accuracyBonus: 0,
    accuracyLabel: null,
    subtotal: 5,
    isUnitCompletion: false,
    isSectionFinal: false,
    multiplier: 1,
    unitPrizeBonus: 0,
    totalXp: 5,
    baseCoins: 1,
    firstOfDayCoins: 0,
    sectionFinalCoins: 0,
    totalCoins: 1,
    coinLabel: 'Lesson Completed'
  };

  const xpBefore = rewardData?.xpBefore ?? 0;
  const xpAfter = rewardData?.xpAfter ?? (xpBefore + (reward.totalXp || 0));
  const coinsBefore = rewardData?.coinsBefore ?? 0;
  const coinsAfter = rewardData?.coinsAfter ?? (coinsBefore + (reward.totalCoins || 1));

  const [screen, setScreen] = useState(isPassed ? 'animating' : 'summary');

  const steps = useMemo(() => {
    const list = [
      {
        id: 'base_xp',
        kind: 'xp',
        label: reward.baseLabel || 'Lesson Complete',
        sublabel:
          reward.baseXp === 10
            ? 'First lesson bonus today'
            : reward.baseXp === 3
              ? 'Lesson replay practice'
              : 'New lesson mastered',
        amount: reward.baseXp || 5,
        icon: 'sparkle',
        theme: 'sanctuary'
      }
    ];

    if ((reward.speedBonus || 0) > 0) {
      list.push({
        id: 'speed_xp',
        kind: 'xp',
        label: reward.speedLabel || 'Speed Bonus',
        sublabel:
          elapsedSec < 60
            ? 'Finished in under 1 minute'
            : elapsedSec < 120
              ? 'Finished in under 2 minutes'
              : 'Finished in under 5 minutes',
        amount: reward.speedBonus,
        icon: 'speed',
        theme: 'amber'
      });
    }

    if ((reward.accuracyBonus || 0) > 0) {
      list.push({
        id: 'accuracy_xp',
        kind: 'xp',
        label: reward.accuracyLabel || 'Accuracy Bonus',
        sublabel: accuracy >= 100 ? 'Flawless scripture recall' : `${accuracy}% lesson accuracy`,
        amount: reward.accuracyBonus,
        icon: 'accuracy',
        theme: 'emerald'
      });
    }

    if (reward.isUnitCompletion && (reward.unitPrizeBonus || 0) > 0) {
      list.push({
        id: 'section_xp',
        kind: 'xp',
        label: 'Section Final — 2× XP!',
        sublabel: 'End-of-section capstone doubles all XP earned',
        amount: reward.unitPrizeBonus,
        icon: 'crown',
        theme: 'gold',
        isDouble: true
      });
    }

    // Final dedicated step: Coins earned under the distinct Coins rules (1 / 5 / 10 / 15)
    list.push({
      id: 'coins_earned',
      kind: 'coins',
      label: reward.coinLabel || 'Coins Earned',
      sublabel:
        reward.totalCoins === 15
          ? '5 Coins (1st Today) + 10 Coins (Section Final)'
          : reward.totalCoins === 10
            ? 'Final lesson in this section'
            : reward.totalCoins === 5
              ? 'First lesson of the day bonus'
              : '1 Coin earned for completing a lesson',
      amount: reward.totalCoins || 1,
      icon: 'coins',
      theme: 'coins',
      isDouble: reward.totalCoins >= 10
    });

    return list;
  }, [
    reward.baseXp,
    reward.baseLabel,
    reward.speedBonus,
    reward.speedLabel,
    reward.accuracyBonus,
    reward.accuracyLabel,
    reward.isUnitCompletion,
    reward.unitPrizeBonus,
    reward.totalCoins,
    reward.coinLabel,
    elapsedSec,
    accuracy
  ]);

  const [revealedCount, setRevealedCount] = useState(0);
  const [displayedXpEarned, setDisplayedXpEarned] = useState(0);
  const [displayedTotalXp, setDisplayedTotalXp] = useState(xpBefore);
  const [displayedCoinsEarned, setDisplayedCoinsEarned] = useState(0);
  const [displayedCoinBank, setDisplayedCoinBank] = useState(coinsBefore);
  const [xpPulseKey, setXpPulseKey] = useState(0);
  const [coinPulseKey, setCoinPulseKey] = useState(0);
  const [floatingDelta, setFloatingDelta] = useState(null);
  const [animFinished, setAnimFinished] = useState(false);

  const cancelledRef = useRef(false);
  const timersRef = useRef([]);

  const clearAllTimers = () => {
    cancelledRef.current = true;
    for (const t of timersRef.current) {
      clearTimeout(t);
      clearInterval(t);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    if (!isPassed || screen !== 'animating') return;

    cancelledRef.current = false;
    setRevealedCount(0);
    setDisplayedXpEarned(0);
    setDisplayedTotalXp(xpBefore);
    setDisplayedCoinsEarned(0);
    setDisplayedCoinBank(coinsBefore);
    setAnimFinished(false);

    let runningXp = 0;
    let runningXpBank = xpBefore;
    let runningCoins = 0;
    let runningCoinBank = coinsBefore;

    const runStep = (idx) => {
      if (cancelledRef.current) return;
      if (idx >= steps.length) {
        setDisplayedXpEarned(reward.totalXp || 0);
        setDisplayedTotalXp(xpAfter);
        setDisplayedCoinsEarned(reward.totalCoins || 1);
        setDisplayedCoinBank(coinsAfter);
        setAnimFinished(true);
        return;
      }

      const step = steps[idx];
      setRevealedCount(idx + 1);
      setFloatingDelta({
        key: Date.now() + idx,
        amount: step.amount,
        kind: step.kind,
        isDouble: !!step.isDouble
      });

      if (step.kind === 'coins') {
        setCoinPulseKey((k) => k + 1);
      } else {
        setXpPulseKey((k) => k + 1);
      }

      try {
        if (step.isDouble) {
          sound.doublePrize();
          confetti({
            particleCount: 100,
            spread: 90,
            origin: { y: 0.5 },
            colors: ['#D9A441', '#2D6A4F', '#F4D58D', '#FFFDF8']
          });
        } else {
          sound.bonusPop();
        }
      } catch {}

      const tickSteps = Math.max(1, Math.min(step.amount, 12));
      const tickIntervalMs = Math.max(28, Math.round(380 / tickSteps));
      let currentTick = 0;

      const startVal = step.kind === 'coins' ? runningCoins : runningXp;
      const startBank = step.kind === 'coins' ? runningCoinBank : runningXpBank;

      const intervalId = setInterval(() => {
        if (cancelledRef.current) {
          clearInterval(intervalId);
          return;
        }
        currentTick += 1;
        const progress = Math.min(1, currentTick / tickSteps);
        const nextVal = Math.round(startVal + step.amount * progress);
        const nextBank = Math.round(startBank + step.amount * progress);

        if (step.kind === 'coins') {
          setDisplayedCoinsEarned(nextVal);
          setDisplayedCoinBank(nextBank);
        } else {
          setDisplayedXpEarned(nextVal);
          setDisplayedTotalXp(nextBank);
        }

        if (currentTick % 2 === 1 || progress === 1) {
          try {
            sound.gemTick(currentTick);
          } catch {}
        }

        if (progress >= 1) {
          clearInterval(intervalId);
          if (step.kind === 'coins') {
            runningCoins = startVal + step.amount;
            runningCoinBank = startBank + step.amount;
            setCoinPulseKey((k) => k + 1);
          } else {
            runningXp = startVal + step.amount;
            runningXpBank = startBank + step.amount;
            setXpPulseKey((k) => k + 1);
          }
          const nextDelay = step.isDouble ? 750 : 480;
          const nextTimer = setTimeout(() => runStep(idx + 1), nextDelay);
          timersRef.current.push(nextTimer);
        }
      }, tickIntervalMs);
      timersRef.current.push(intervalId);
    };

    const startTimer = setTimeout(() => runStep(0), 300);
    timersRef.current.push(startTimer);

    return () => clearAllTimers();
  }, [isPassed, screen, steps, xpBefore, xpAfter, coinsBefore, coinsAfter, reward.totalXp, reward.totalCoins]);

  const handleSkipAnimation = () => {
    sound.tap();
    clearAllTimers();
    setDisplayedXpEarned(reward.totalXp || 0);
    setDisplayedTotalXp(xpAfter);
    setDisplayedCoinsEarned(reward.totalCoins || 1);
    setDisplayedCoinBank(coinsAfter);
    setAnimFinished(true);
    setScreen('summary');
  };

  const timeFormatted =
    elapsedSec < 60 ? `${elapsedSec}s` : `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

  // ---------------- SCREEN 1: ANIMATED XP & COINS COUNT-UP ----------------
  if (screen === 'animating' && isPassed) {
    return (
      <div className="fixed inset-0 z-50 bg-gradient-to-b from-sanctuary-900 via-sanctuary-800 to-[#0B1B14] text-parchment-50 flex flex-col justify-between p-5 pt-11 sm:pt-6 max-w-xl mx-auto overflow-hidden animate-in fade-in">
        {/* Top Row: Live Rolling XP + Rolling Coin Purse + Skip */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              key={xpPulseKey}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-sanctuary-200/40 animate-bank-pulse"
            >
              <Zap className="w-4 h-4 fill-emerald-300 text-emerald-300" />
              <div className="leading-none">
                <span className="text-[8px] uppercase font-bold tracking-wider text-sanctuary-200 block">
                  Total XP
                </span>
                <span className="text-sm font-black text-white tabular-nums">
                  {displayedTotalXp.toLocaleString()}
                </span>
              </div>
              {floatingDelta && floatingDelta.kind === 'xp' && (
                <span
                  key={floatingDelta.key}
                  className="absolute -top-3 -right-2 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-300 text-sanctuary-900 shadow pointer-events-none animate-float-gem"
                >
                  +{floatingDelta.amount} XP
                </span>
              )}
            </div>

            <div
              key={coinPulseKey}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brass-500/20 border border-brass-400/60 animate-bank-pulse"
            >
              <Coins className="w-4 h-4 text-brass-200" />
              <div className="leading-none">
                <span className="text-[8px] uppercase font-bold tracking-wider text-brass-200 block">
                  Coins
                </span>
                <span className="text-sm font-black text-brass-100 tabular-nums">
                  {displayedCoinBank.toLocaleString()}
                </span>
              </div>
              {floatingDelta && floatingDelta.kind === 'coins' && (
                <span
                  key={floatingDelta.key}
                  className="absolute -top-3 -right-2 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-brass-400 text-ink-900 shadow pointer-events-none animate-float-gem"
                >
                  +{floatingDelta.amount} 🪙
                </span>
              )}
            </div>
          </div>

          <button
            onClick={handleSkipAnimation}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-parchment-100 flex items-center gap-1 transition active:scale-95"
          >
            <span>Skip</span>
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center Hero Counters + Itemized Breakdown */}
        <div className="flex-1 flex flex-col items-center justify-center py-4 space-y-5 overflow-y-auto">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-3 px-5 py-3 rounded-2xl bg-white/10 border border-brass-400/40 shadow-xl">
              <div className="text-center pr-3 border-r border-white/15">
                <span className="text-[10px] uppercase font-bold tracking-widest text-sanctuary-200 block">
                  XP Earned
                </span>
                <div className="flex items-center justify-center gap-1 mt-0.5">
                  <span className="text-3xl font-black text-white tabular-nums">
                    +{displayedXpEarned}
                  </span>
                  <Zap className="w-5 h-5 fill-emerald-300 text-emerald-300" />
                </div>
              </div>

              <div className="text-center pl-1">
                <span className="text-[10px] uppercase font-bold tracking-widest text-brass-200 block">
                  Coins Earned
                </span>
                <div className="flex items-center justify-center gap-1 mt-0.5">
                  <span className="text-3xl font-black text-brass-200 tabular-nums">
                    +{displayedCoinsEarned}
                  </span>
                  <Coins className="w-5 h-5 text-brass-400" />
                </div>
              </div>
            </div>
          </div>

          <div className="w-full max-w-sm space-y-2">
            {steps.slice(0, revealedCount).map((step) => {
              const isCoins = step.kind === 'coins';
              const isGold = step.theme === 'gold';
              return (
                <div
                  key={step.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 shadow animate-gem-pop ${
                    isCoins
                      ? 'bg-brass-500/25 border-brass-400 text-brass-50'
                      : isGold
                        ? 'bg-amber-400/20 border-brass-200 text-parchment-50'
                        : 'bg-white/10 border-white/15 text-parchment-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isCoins || isGold
                          ? 'bg-brass-400 text-ink-900'
                          : 'bg-sanctuary-500 text-white'
                      }`}
                    >
                      {step.icon === 'coins' ? (
                        <Coins className="w-4 h-4" />
                      ) : step.icon === 'crown' ? (
                        <Crown className="w-4 h-4" />
                      ) : step.icon === 'speed' ? (
                        <Zap className="w-4 h-4 fill-current" />
                      ) : step.icon === 'accuracy' ? (
                        <Target className="w-4 h-4" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white leading-tight truncate">
                        {step.label}
                      </p>
                      <p className="text-[10px] text-sanctuary-200 leading-tight truncate mt-0.5">
                        {step.sublabel}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-lg font-black text-xs shrink-0 flex items-center gap-1 ${
                      isCoins
                        ? 'bg-brass-400 text-ink-900'
                        : 'bg-white/15 text-emerald-200'
                    }`}
                  >
                    +{step.amount} {isCoins ? (step.amount === 1 ? 'Coin' : 'Coins') : 'XP'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="pt-2">
          {animFinished ? (
            <button
              onClick={handleSkipAnimation}
              className="w-full py-3.5 btn-brass font-black rounded-xl text-sm shadow-xl flex items-center justify-center gap-2 animate-gem-pop"
            >
              <span>View Summary & Totals</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleSkipAnimation}
              className="w-full py-3 bg-white/10 hover:bg-white/15 text-parchment-200 font-bold rounded-xl text-xs uppercase tracking-wider border border-white/15 transition"
            >
              Tap to Skip & View Summary
            </button>
          )}
        </div>
      </div>
    );
  }

  // ---------------- SCREEN 2: FINAL LESSON SUMMARY ----------------
  return (
    <div className="fixed inset-0 z-50 bg-[#F6F1E6] flex flex-col justify-between p-5 pt-11 sm:pt-6 max-w-xl mx-auto animate-in zoom-in-95 overflow-y-auto">
      <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
        <div
          className={`w-16 h-16 rounded-2xl flex items-center justify-center shadow-md text-3xl border-2 ${
            isPassed
              ? 'bg-sanctuary-800 border-brass-400 text-brass-200'
              : 'bg-wax-50 border-wax-500 text-wax-700'
          }`}
        >
          {isPassed ? (lesson?.isUnitReview || lesson?.isSectionFinal ? '👑' : '📖') : '📜'}
        </div>

        <div className="space-y-1">
          <h2 className="text-2xl font-display font-bold text-ink-900 leading-tight">
            {isPassed
              ? lesson?.isUnitReview || lesson?.isSectionFinal
                ? 'Section Mastered!'
                : 'Lesson Completed'
              : 'Review Needed to Advance'}
          </h2>
          <p className="text-xs text-ink-600 max-w-xs mx-auto font-display italic">
            {isPassed
              ? '"Thy word have I hid in mine heart, that I might not sin against God." — Psalm 119:11'
              : `You scored ${accuracy}%. Score at least 80% on this section final to unlock the next section.`}
          </p>
        </div>

        {/* 3-Card Performance Summary */}
        <div className="grid grid-cols-3 gap-2 w-full max-w-sm">
          <div className="card-heirloom rounded-xl p-2.5 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase font-bold text-ink-400">Time</span>
            <span className="text-base font-black text-ink-900 mt-0.5 tabular-nums">{timeFormatted}</span>
          </div>

          <div
            className={`rounded-xl p-2.5 flex flex-col items-center justify-center border ${
              isPassed ? 'bg-sanctuary-50 border-sanctuary-200' : 'bg-wax-50 border-wax-500/40'
            }`}
          >
            <span className={`text-[10px] uppercase font-bold ${isPassed ? 'text-sanctuary-700' : 'text-wax-700'}`}>
              Accuracy
            </span>
            <span className={`text-base font-black mt-0.5 tabular-nums ${isPassed ? 'text-sanctuary-900' : 'text-wax-700'}`}>
              {accuracy}%
            </span>
          </div>

          {dailyCompletionSummary?.streakContinuedEarlierToday ? (
            <div className="card-heirloom rounded-xl p-2.5 flex flex-col items-center justify-center">
              <span className="text-[10px] uppercase font-bold text-ink-400 flex items-center gap-1">
                <BookOpen className="w-3 h-3 text-sanctuary-700" /> Today
              </span>
              <span className="text-base font-black text-ink-900 mt-0.5 tabular-nums">
                {dailyCompletionSummary.lessonsToday} {dailyCompletionSummary.lessonsToday === 1 ? 'Done' : 'Done'}
              </span>
            </div>
          ) : (
            <div className="bg-brass-50 border border-brass-200 rounded-xl p-2.5 flex flex-col items-center justify-center">
              <span className="text-[10px] uppercase font-bold text-brass-700 flex items-center gap-1">
                <Flame className="w-3 h-3 fill-amber-600 text-amber-600" /> Streak
              </span>
              <span className="text-base font-black text-ink-900 mt-0.5 tabular-nums">
                {streakTotal}d
              </span>
            </div>
          )}
        </div>

        {/* Dual Reward Cards: XP (Friends Rank) + Coins (Treasury) */}
        {isPassed && (
          <div className="w-full max-w-sm space-y-2.5 text-left">
            {/* XP Card */}
            <div className="card-heirloom rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between pb-2 border-b border-parchment-200">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-sanctuary-700 text-emerald-200 flex items-center justify-center">
                    <Zap className="w-4 h-4 fill-current" />
                  </div>
                  <div>
                    <span className="text-[9px] uppercase font-extrabold text-sanctuary-700 block leading-none">
                      XP Added to Friends Rank
                    </span>
                    <span className="text-base font-black text-ink-900 leading-tight">
                      +{reward.totalXp} XP
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[9px] uppercase font-bold text-ink-400 block leading-none">
                    Total XP
                  </span>
                  <span className="text-sm font-black text-sanctuary-800 tabular-nums">
                    {xpAfter.toLocaleString()} XP
                  </span>
                </div>
              </div>

              <div className="space-y-1 text-[11px] text-ink-600 font-semibold">
                <div className="flex justify-between">
                  <span className="flex items-center gap-1"><Check className="w-3 h-3 text-sanctuary-600" /> {reward.baseLabel}</span>
                  <span className="font-black text-ink-900">+{reward.baseXp} XP</span>
                </div>
                {reward.speedBonus > 0 && (
                  <div className="flex justify-between">
                    <span>{reward.speedLabel}</span>
                    <span className="font-black text-ink-900">+{reward.speedBonus} XP</span>
                  </div>
                )}
                {reward.accuracyBonus > 0 && (
                  <div className="flex justify-between">
                    <span>{reward.accuracyLabel}</span>
                    <span className="font-black text-ink-900">+{reward.accuracyBonus} XP</span>
                  </div>
                )}
                {reward.isUnitCompletion && reward.unitPrizeBonus > 0 && (
                  <div className="flex justify-between text-brass-700 font-extrabold pt-0.5">
                    <span>Section Final 2× Bonus</span>
                    <span>+{reward.unitPrizeBonus} XP</span>
                  </div>
                )}
              </div>
            </div>

            {/* Coins Card */}
            <div className="bg-brass-50 border border-brass-300 rounded-xl p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brass-500 text-ink-900 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[9px] uppercase font-extrabold text-brass-700 block leading-none">
                    {reward.coinLabel}
                  </span>
                  <span className="text-base font-black text-ink-900 leading-tight">
                    +{reward.totalCoins} {reward.totalCoins === 1 ? 'Coin' : 'Coins'}
                  </span>
                </div>
              </div>
              <div className="text-right bg-parchment-50 px-2.5 py-1 rounded-lg border border-brass-200">
                <span className="text-[9px] uppercase font-bold text-ink-400 block leading-none">
                  Purse
                </span>
                <span className="text-sm font-black text-brass-700 tabular-nums">
                  {coinsAfter.toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 pt-3">
        <button
          onClick={onPracticeAgain}
          className={`w-full py-3 font-extrabold rounded-xl text-sm flex items-center justify-center gap-2 transition ${
            isPassed
              ? 'bg-parchment-200 hover:bg-parchment-300 text-ink-800'
              : 'bg-wax-600 hover:bg-wax-700 text-white shadow'
          }`}
        >
          <RefreshCw className="w-4 h-4" />{' '}
          {isPassed ? 'Practice Again' : 'Retake Section Final (80% to Pass)'}
        </button>

        <button
          onClick={onContinue}
          className={`w-full py-3.5 font-black rounded-xl text-sm transition ${
            isPassed
              ? 'btn-sanctuary'
              : 'bg-parchment-200 hover:bg-parchment-300 text-ink-800'
          }`}
        >
          {isPassed ? 'Continue Study' : 'Return to Study'}
        </button>
      </div>
    </div>
  );
}
