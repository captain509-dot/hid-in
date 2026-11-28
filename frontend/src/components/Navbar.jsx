import React from 'react';
import { Flame, Gem, Zap, BookOpen, User, BookCheck, Bell } from 'lucide-react';

export default function Navbar({ 
  user, 
  onOpenAuth, 
  onOpenPocketWitness, 
  onOpenNotifications,
  pendingNotificationCount = 0,
  onSelectTab, 
  activeTab 
}) {
  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 pt-9 pb-2.5 sm:pt-3 max-w-xl mx-auto w-full">
      <div className="flex items-center justify-between">
        {/* App Title & Badge */}
        <div 
          onClick={() => onSelectTab('journey')}
          className="flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
        >
          <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-white shadow-sm font-black text-sm">
            <span className="text-yellow-400">✝</span>
          </div>
          <div>
            <h1 className="font-extrabold text-slate-800 text-sm leading-tight tracking-tight">
              Hid In
            </h1>
            <p className="text-[10px] font-semibold text-blue-600 uppercase tracking-wider">
              KJV Scripture Memory
            </p>
          </div>
        </div>

        {/* Gamified Stats Header */}
        <div className="flex items-center gap-3">
          {/* Streak Flame */}
          <div 
            title="Daily Memorization Streak"
            className="flex items-center gap-1 bg-amber-50 border border-amber-200 px-2 py-1 rounded-full text-xs font-bold text-amber-700"
          >
            <Flame className="w-4 h-4 fill-amber-500 text-amber-500 animate-pulse" />
            <span>{user ? user.streak : 0}</span>
          </div>

          {/* Talents / Gems */}
          <div 
            title="Talents (Gems)"
            className="flex items-center gap-1 bg-blue-50 border border-blue-200 px-2 py-1 rounded-full text-xs font-bold text-blue-700"
          >
            <Gem className="w-4 h-4 fill-blue-500 text-blue-500" />
            <span>{user ? user.gems : 100}</span>
          </div>

          {/* XP */}
          <div 
            title="Scripture XP"
            className="hidden sm:flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-full text-xs font-bold text-emerald-700"
          >
            <Zap className="w-4 h-4 fill-emerald-500 text-emerald-500" />
            <span>{user ? user.xp : 0}</span>
          </div>

          {/* Quick Soulwinner's Pocket Witness Button */}
          <button
            onClick={onOpenPocketWitness}
            title="Soulwinner's Pocket Witness Tool"
            className="p-1.5 rounded-lg bg-blue-100 text-blue-800 hover:bg-blue-200 transition-colors"
          >
            <BookOpen className="w-4 h-4" />
          </button>

          {/* Pull Notifications Bell */}
          <button
            onClick={onOpenNotifications}
            title="Duel Invitations & Notifications"
            className="relative p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {pendingNotificationCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white font-black text-[9px] flex items-center justify-center animate-pulse shadow-sm">
                {pendingNotificationCount}
              </span>
            )}
          </button>

          {/* User Profile or Login */}
          {user ? (
            <button
              onClick={() => onSelectTab('profile')}
              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs uppercase border-2 ${
                activeTab === 'profile' ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {user.username.charAt(0)}
            </button>
          ) : (
            <button
              onClick={onOpenAuth}
              className="px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
