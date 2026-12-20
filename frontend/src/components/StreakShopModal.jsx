import React, { useState } from 'react';
import { X, Flame, Coins, Shield, Sparkles, Crown, Zap, CheckCircle } from 'lucide-react';
import { STREAK_KEEP_COST } from '../utils/rewards';
import { api } from '../api';
import { sound } from '../utils/sound';

export default function StreakShopModal({ isOpen, onClose, user, onUserUpdated }) {
  const [busyAction, setBusyAction] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  if (!isOpen || !user) return null;

  const coins = user.coins ?? user.gems ?? 0;
  const streak = user.streak || 0;
  const streakFreezes = user.streak_freezes || 0;
  const lostStreak = user.lost_streak || 0;
  const canRestoreStreak = lostStreak > 0 && lostStreak > streak;
  const hasEnoughCoins = coins >= STREAK_KEEP_COST;

  const handleRestoreStreak = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('repair');
    try {
      const res = await api.repairStreak();
      sound.streakSaved();
      if (res?.user && onUserUpdated) onUserUpdated(res.user);
      setStatusMessage(res?.message || `Your ${lostStreak}-day streak has been restored!`);
    } catch (err) {
      setErrorMessage(err.message || 'Unable to restore streak');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBuyFreeze = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('freeze');
    try {
      const res = await api.buyStreakFreeze();
      sound.streakSaved();
      if (res?.user && onUserUpdated) onUserUpdated(res.user);
      setStatusMessage(res?.message || 'Streak Freeze equipped!');
    } catch (err) {
      setErrorMessage(err.message || 'Unable to get Streak Freeze');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDismissLost = async () => {
    const updated = await api.dismissLostStreak();
    if (updated && onUserUpdated) onUserUpdated(updated);
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
      <div className="bg-parchment-50 w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl border border-parchment-300 space-y-4 max-h-[90vh] overflow-y-auto animate-in slide-in-from-bottom-6">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-parchment-200">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-sanctuary-700 border border-brass-400/50 text-brass-200 flex items-center justify-center shadow-sm">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-display font-bold text-ink-900 leading-tight">
                Coins & Streak Treasury
              </h3>
              <p className="text-[11px] text-ink-600 font-medium">
                {STREAK_KEEP_COST} Coins for a Streak Freeze or Streak Restore
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-parchment-200 text-ink-400 hover:text-ink-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Balances */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-2.5 rounded-xl bg-parchment-100 border border-parchment-300 text-center">
            <Flame className="w-4 h-4 fill-amber-600 text-amber-600 mx-auto mb-0.5" />
            <span className="text-lg font-black text-ink-900 block leading-tight tabular-nums">{streak}</span>
            <span className="text-[9px] font-bold uppercase tracking-wider text-ink-600">Day Streak</span>
          </div>

          <div className="p-2.5 rounded-xl bg-brass-50 border border-brass-200 text-center">
            <Coins className="w-4 h-4 text-brass-600 mx-auto mb-0.5" />
            <span className="text-lg font-black text-brass-700 block leading-tight tabular-nums">
              {coins.toLocaleString()}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-wider text-brass-700">Coins</span>
          </div>

          <div className="p-2.5 rounded-xl bg-sanctuary-50 border border-sanctuary-200 text-center">
            <Shield className="w-4 h-4 text-sanctuary-700 mx-auto mb-0.5" />
            <span className="text-lg font-black text-sanctuary-800 block leading-tight tabular-nums">
              {streakFreezes}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-wider text-sanctuary-700">Freezes</span>
          </div>
        </div>

        {statusMessage && (
          <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 text-sanctuary-900 text-xs font-bold rounded-xl flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-sanctuary-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-wax-50 border border-wax-500/40 text-wax-700 text-xs font-bold rounded-xl">
            {errorMessage}
          </div>
        )}

        {/* Option 1: Restore Lost Streak (100 Coins) */}
        {canRestoreStreak && (
          <div className="p-4 rounded-xl bg-wax-50 border border-wax-500/40 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-wax-600">
                  Streak Expired
                </span>
                <h4 className="text-sm font-display font-bold text-ink-900">
                  Restore Your {lostStreak}-Day Streak
                </h4>
                <p className="text-xs text-ink-600 mt-0.5">
                  Spend {STREAK_KEEP_COST} Coins to restore your {lostStreak}-day streak right now.
                </p>
              </div>
              <span className="text-2xl">🔥</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleRestoreStreak}
                disabled={!hasEnoughCoins || busyAction !== null}
                className={`flex-1 py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition ${
                  hasEnoughCoins
                    ? 'btn-brass shadow'
                    : 'bg-parchment-200 text-ink-400 cursor-not-allowed'
                }`}
              >
                <Coins className="w-3.5 h-3.5" />
                {busyAction === 'repair'
                  ? 'Restoring...'
                  : hasEnoughCoins
                    ? `Restore Streak (${STREAK_KEEP_COST} Coins)`
                    : `Need ${STREAK_KEEP_COST - coins} More Coins`}
              </button>

              <button
                onClick={handleDismissLost}
                className="px-3 py-2.5 rounded-xl bg-parchment-50 border border-parchment-300 text-ink-600 hover:text-ink-900 text-xs font-bold"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Option 2: Equip Proactive Streak Freeze (100 Coins) */}
        <div className="p-4 rounded-xl bg-sanctuary-50/70 border border-sanctuary-200 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-sanctuary-700">
                  Streak Protection
                </span>
                {streakFreezes > 0 && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-sanctuary-700 text-parchment-50">
                    {streakFreezes} Equipped
                  </span>
                )}
              </div>
              <h4 className="text-sm font-display font-bold text-ink-900 mt-0.5">
                Streak Freeze
              </h4>
              <p className="text-xs text-ink-600 mt-0.5">
                Automatically protects your daily streak for 1 missed day so your study rhythm stays unbroken.
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-sanctuary-700 text-brass-200 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
          </div>

          <button
            onClick={handleBuyFreeze}
            disabled={!hasEnoughCoins || busyAction !== null}
            className={`w-full py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition ${
              hasEnoughCoins
                ? 'btn-sanctuary'
                : 'bg-parchment-200 text-ink-400 cursor-not-allowed'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            {busyAction === 'freeze'
              ? 'Equipping...'
              : hasEnoughCoins
                ? `Get Streak Freeze (${STREAK_KEEP_COST} Coins)`
                : `Need ${STREAK_KEEP_COST - coins} More Coins`}
          </button>
        </div>

        {/* How to Earn Coins */}
        <div className="p-3.5 rounded-xl bg-parchment-100 border border-parchment-300 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-brass-700">
            <Coins className="w-3.5 h-3.5 text-brass-600" />
            <span>How to Earn Coins</span>
          </div>

          <div className="space-y-1.5 text-[11px] text-ink-800 font-semibold">
            <div className="flex justify-between">
              <span>Each completed lesson (pass or fail)</span>
              <span className="font-black text-brass-700">+2 Coins</span>
            </div>
            <div className="flex justify-between">
              <span>First lesson of the day</span>
              <span className="font-black text-brass-700">+10 Coins</span>
            </div>
            <div className="flex justify-between">
              <span>Final lesson in a section</span>
              <span className="font-black text-brass-700">+20 Coins</span>
            </div>
            <div className="flex justify-between">
              <span>1v1 Scripture Duel (Win / Compete)</span>
              <span className="font-black text-brass-700">+14 / +8 Coins</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-parchment-300 text-sanctuary-900 font-extrabold">
              <span className="flex items-center gap-1">
                <Crown className="w-3.5 h-3.5 text-brass-600" /> First of Day + Section Final
              </span>
              <span className="font-black text-brass-700">+30 Coins!</span>
            </div>
          </div>
        </div>

        {/* XP Explanation */}
        <div className="p-3 rounded-xl bg-sanctuary-50/50 border border-sanctuary-200/70 flex items-start gap-2.5 text-[11px] text-sanctuary-900">
          <Zap className="w-4 h-4 text-sanctuary-600 fill-sanctuary-600 shrink-0 mt-0.5" />
          <p className="leading-snug">
            <strong>XP is never spent!</strong> Earn more XP for longer active study time, accuracy, 10-min daily study (+25 XP), every 3 lessons/day (+20 XP), and competing in 1v1 Duels.
          </p>
        </div>
      </div>
    </div>
  );
}
