import React from 'react';
import { Flame, Coins, Zap, Bell, Shield } from 'lucide-react';

export default function Navbar({
  user,
  onOpenAuth,
  onOpenNotifications,
  onOpenStreakShop,
  pendingNotificationCount = 0,
  onSelectTab,
  activeTab
}) {
  const hasLostStreak = !!(user && (user.lost_streak || 0) > 0 && (user.streak || 0) === 0);
  const streakFreezes = user?.streak_freezes || 0;
  const userCoins = user ? (user.coins ?? user.gems ?? 100) : 100;
  const userXp = user ? (user.xp || 0) : 0;

  return (
    <header className="sticky top-0 z-40 bg-[#FFFDF8]/95 backdrop-blur-md border-b border-parchment-300 px-4 pt-9 pb-2.5 sm:pt-3 max-w-xl mx-auto w-full shadow-[0_1px_0_rgba(196,139,35,0.18)]">
      <div className="flex items-center justify-between gap-2">
        {/* Brand Emblem */}
        <button
          type="button"
          onClick={() => onSelectTab('journey')}
          className="flex items-center gap-2 text-left hover:opacity-90 transition-opacity shrink-0"
        >
          <div className="w-8 h-8 rounded-lg bg-sanctuary-700 border border-brass-400/60 flex items-center justify-center text-brass-200 shadow-sm font-display font-bold text-sm">
            ✝
          </div>
          <div className="leading-none">
            <h1 className="font-display font-bold text-ink-900 text-base tracking-tight">
              Hid In
            </h1>
            <span className="text-[9px] font-bold uppercase tracking-widest text-sanctuary-600 block mt-0.5">
              KJV
            </span>
          </div>
        </button>

        {/* Stats Strip: Streak, Cumulative XP (Friends Rank), Coins (100 = Freeze/Restore) */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Daily Streak */}
          <button
            type="button"
            onClick={onOpenStreakShop}
            title="Daily Streak & Streak Freeze (100 Coins)"
            className={`relative flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-extrabold border transition active:scale-95 ${
              hasLostStreak
                ? 'bg-wax-50 border-wax-500/40 text-wax-700 ring-2 ring-wax-100'
                : 'bg-parchment-100 border-parchment-300 text-ink-800 hover:bg-parchment-200'
            }`}
          >
            <Flame className={`w-3.5 h-3.5 ${hasLostStreak ? 'text-wax-600' : 'fill-amber-600 text-amber-600'}`} />
            <span className="tabular-nums">{user ? user.streak : 0}</span>
            {streakFreezes > 0 && (
              <Shield className="w-3 h-3 text-sanctuary-600 fill-sanctuary-100" />
            )}
            {hasLostStreak && (
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-wax-600 animate-ping" />
            )}
          </button>

          {/* Cumulative XP (taps straight to Friends Rankings) */}
          <button
            type="button"
            onClick={() => onSelectTab('duel')}
            title="Total XP — Tap to see your rank against Friends"
            className="flex items-center gap-1 bg-sanctuary-50 hover:bg-sanctuary-100 border border-sanctuary-200 px-2 py-1 rounded-lg text-xs font-extrabold text-sanctuary-800 transition active:scale-95"
          >
            <Zap className="w-3.5 h-3.5 fill-sanctuary-600 text-sanctuary-600" />
            <span className="tabular-nums">{userXp.toLocaleString()}</span>
            <span className="text-[9px] uppercase font-black text-sanctuary-600">XP</span>
          </button>

          {/* Coins Purse (taps to Streak Freeze & Restore Treasury) */}
          <button
            type="button"
            onClick={onOpenStreakShop}
            title="Coins — 100 Coins for Streak Freeze or Restore"
            className="flex items-center gap-1 bg-brass-50 hover:bg-brass-100 border border-brass-200 px-2 py-1 rounded-lg text-xs font-extrabold text-brass-700 transition active:scale-95"
          >
            <Coins className="w-3.5 h-3.5 text-brass-600" />
            <span className="tabular-nums">{userCoins.toLocaleString()}</span>
          </button>

          {/* Notifications Bell */}
          <button
            type="button"
            onClick={onOpenNotifications}
            title="Duel Invitations & Notifications"
            className="relative p-1.5 rounded-lg bg-parchment-100 border border-parchment-300 text-ink-600 hover:bg-parchment-200 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {pendingNotificationCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-wax-600 text-white font-black text-[9px] flex items-center justify-center animate-pulse shadow-sm">
                {pendingNotificationCount}
              </span>
            )}
          </button>

          {/* User Avatar or Sign In */}
          {user ? (
            <button
              type="button"
              onClick={() => onSelectTab('profile')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center font-display font-bold text-xs uppercase border transition ${
                activeTab === 'profile'
                  ? 'border-brass-500 bg-sanctuary-700 text-brass-100'
                  : 'border-parchment-300 bg-parchment-100 text-ink-800 hover:bg-parchment-200'
              }`}
            >
              {user.username.charAt(0)}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-2.5 py-1 text-xs font-bold rounded-lg bg-sanctuary-700 text-parchment-50 hover:bg-sanctuary-800"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
