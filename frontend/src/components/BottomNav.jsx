import React from 'react';
import { BookOpen, MessageSquareQuote, Trophy, RotateCcw, User } from 'lucide-react';

export default function BottomNav({ activeTab, onSelectTab, weakCount = 0 }) {
  const tabs = [
    { id: 'journey', label: 'Study', icon: BookOpen },
    { id: 'witness', label: 'Defend', icon: MessageSquareQuote },
    { id: 'duel', label: 'Friends', icon: Trophy },
    {
      id: 'review',
      label: 'Review',
      icon: RotateCcw,
      badge: weakCount > 0 ? weakCount : null
    },
    { id: 'profile', label: 'Profile', icon: User }
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-[#FFFDF8]/95 backdrop-blur-md border-t border-parchment-300 py-1.5 px-2 safe-bottom shadow-[0_-4px_16px_rgba(24,22,20,0.06)]">
      <div className="max-w-md mx-auto flex items-center justify-around">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col items-center justify-center py-1.5 px-3 rounded-xl transition-all relative ${
                isActive
                  ? 'bg-sanctuary-700 text-parchment-50 font-bold shadow-sm'
                  : 'text-ink-400 hover:text-ink-800 font-medium'
              }`}
            >
              <div className="relative">
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.4px] text-brass-200' : 'stroke-2'}`} />
                {tab.badge && (
                  <span className="absolute -top-1.5 -right-2 bg-wax-600 text-white text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className={`text-[10px] mt-0.5 tracking-wide ${isActive ? 'text-parchment-50' : ''}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
