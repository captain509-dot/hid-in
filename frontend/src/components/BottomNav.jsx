import React from 'react';
import { Compass, Sparkles, MessageSquareQuote, Swords, RotateCcw, User } from 'lucide-react';

export default function BottomNav({ activeTab, onSelectTab, weakCount = 0 }) {
  const tabs = [
    { id: 'journey', label: 'Path', icon: Compass },
    { id: 'witness', label: 'Responses', icon: MessageSquareQuote },
    { id: 'duel', label: '1v1 Duel', icon: Swords },
    { 
      id: 'review', 
      label: 'Review', 
      icon: RotateCcw,
      badge: weakCount > 0 ? weakCount : null
    },
    { id: 'profile', label: 'Profile', icon: User }
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 py-1.5 px-2 safe-bottom">
      <div className="max-w-md mx-auto flex items-center justify-around">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-all relative ${
                isActive
                  ? 'text-baptist-700 font-bold scale-105'
                  : 'text-slate-500 hover:text-slate-700 font-medium'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5px]' : 'stroke-2'}`} />
                {tab.badge && (
                  <span className="absolute -top-1.5 -right-2 bg-rose-500 text-white text-[10px] font-black rounded-full w-4 h-4 flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] mt-0.5">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
