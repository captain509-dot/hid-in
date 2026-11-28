import React from 'react';
import { X, Swords, Check, Ban, Bell, Flame } from 'lucide-react';

export default function NotificationsModal({ isOpen, onClose, pendingInvites, onAccept, onDecline }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 leading-tight">
                Duel Notifications
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                Incoming Head-to-Head Verse Invites
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        {pendingInvites.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Swords className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-600">No Pending Duel Invites</p>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
              When a brother or sister in Christ challenges you to a scripture duel, you'll see their request here!
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {pendingInvites.map((invite) => (
              <div 
                key={invite.id}
                className="p-4 bg-gradient-to-r from-blue-50/70 to-indigo-50/50 border border-blue-200 rounded-2xl space-y-3 shadow-sm"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-black text-sm flex items-center justify-center uppercase shadow-sm">
                      {invite.challenger_username.charAt(0)}
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900">
                        {invite.challenger_username}
                      </h4>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                        Challenged you to a 1v1 Scripture Memory Duel!
                      </p>
                    </div>
                  </div>
                  <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 bg-blue-200/80 text-blue-900 rounded-md">
                    Invite
                  </span>
                </div>

                <div className="text-[11px] text-slate-500 bg-white/70 p-2 rounded-xl border border-blue-100 flex items-center gap-1.5">
                  <Swords className="w-3.5 h-3.5 text-blue-600" />
                  <span>Length: Standard 6-exercise Scripture drill (same as a lesson)</span>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => onAccept(invite)}
                    className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95"
                  >
                    <Check className="w-4 h-4 stroke-[3]" /> Accept & Duel
                  </button>
                  <button
                    onClick={() => onDecline(invite.id)}
                    className="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs transition"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
