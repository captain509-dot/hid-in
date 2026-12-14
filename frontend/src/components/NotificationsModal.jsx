import React from 'react';
import { X, Swords, Check, Ban, Bell, Flame, Trophy, Play, ArrowRight } from 'lucide-react';

export default function NotificationsModal({
  isOpen,
  onClose,
  currentUsername = '',
  pendingInvites = [],
  readyDuels = [],
  declinedNotices = [],
  completedNotices = [],
  onAccept,
  onDecline,
  onPlayReady,
  onOpenDuelTab
}) {
  if (!isOpen) return null;

  const totalNotifs = pendingInvites.length + readyDuels.length + declinedNotices.length + completedNotices.length;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 max-h-[85vh] flex flex-col">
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
                1v1 Scripture Memory Alerts & Challenges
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

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto space-y-3.5 pr-1">
          {totalNotifs === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Swords className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-600">No New Notifications</p>
              <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                When a believer challenges you or finishes a duel round, you'll see instant alerts here!
              </p>
            </div>
          ) : (
            <>
              {/* 1. Incoming Invites (Pending Acceptance) */}
              {pendingInvites.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-blue-700 block">
                    Incoming Invites ({pendingInvites.length})
                  </span>
                  {pendingInvites.map((invite) => (
                    <div 
                      key={invite.id}
                      className="p-3.5 bg-gradient-to-r from-blue-50/80 to-indigo-50/60 border border-blue-200 rounded-2xl space-y-2.5 shadow-sm"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-blue-600 text-white font-black text-xs flex items-center justify-center uppercase shadow-sm">
                            {invite.challenger_username.charAt(0)}
                          </div>
                          <div>
                            <h4 className="text-xs font-black text-slate-900">
                              {invite.challenger_username}
                            </h4>
                            <p className="text-[11px] text-slate-600 leading-tight">
                              Challenged you to a 1v1 Scripture Duel!
                            </p>
                          </div>
                        </div>
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-blue-200/80 text-blue-900 rounded-md">
                          Invite
                        </span>
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => onAccept(invite)}
                          className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1 shadow-sm transition active:scale-95"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" /> Accept & Play
                        </button>
                        <button
                          onClick={() => onDecline(invite.id)}
                          className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Ready Duels (Opponent Finished Turn -> Challenger Plays in Response) */}
              {readyDuels.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 block">
                    Ready to Play ({readyDuels.length})
                  </span>
                  {readyDuels.map((duel) => {
                    const meLower = (currentUsername || '').toLowerCase();
                    const isMeChallenger = duel.challenger_username?.toLowerCase() === meLower;
                    const otherName = isMeChallenger ? duel.opponent_username : duel.challenger_username;
                    const otherScore = isMeChallenger ? duel.opponent_score : duel.challenger_score;
                    const otherTime = isMeChallenger ? duel.opponent_time : duel.challenger_time;
                    return (
                    <div 
                      key={duel.id}
                      className="p-3.5 bg-gradient-to-r from-emerald-50/80 to-teal-50/60 border border-emerald-300 rounded-2xl space-y-2 shadow-sm"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center uppercase shadow-sm">
                            {(otherName || '?').charAt(0)}
                          </div>
                          <div>
                            <h4 className="text-xs font-black text-slate-900">
                              {otherName} completed their turn!
                            </h4>
                            <p className="text-[11px] text-emerald-800 font-semibold leading-tight">
                              Score: {otherScore}% ({otherTime || 0}s). Play in response!
                            </p>
                          </div>
                        </div>
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-emerald-500 text-white rounded-md animate-pulse">
                          Ready
                        </span>
                      </div>

                      <button
                        onClick={() => onPlayReady(duel)}
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play Your Turn Now
                      </button>
                    </div>
                    );
                  })}
                </div>
              )}

              {/* 3. Declined Challenges (Sender Notified) */}
              {declinedNotices.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 block">
                    Declined Challenges ({declinedNotices.length})
                  </span>
                  {declinedNotices.map((c) => (
                    <div 
                      key={c.id}
                      className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between gap-2 shadow-sm"
                    >
                      <div>
                        <span className="text-xs font-black text-rose-900 block">
                          {c.opponent_username} declined challenge
                        </span>
                        <span className="text-[10px] text-rose-700 font-medium">
                          You can send them another challenge anytime!
                        </span>
                      </div>
                      <button
                        onClick={() => onOpenDuelTab()}
                        className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shrink-0 transition"
                      >
                        Send Another
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* 4. Completed Duels (Results In) */}
              {completedNotices.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 block">
                    Finished Duels ({completedNotices.length})
                  </span>
                  {completedNotices.map((c) => {
                    const meLower = (currentUsername || '').toLowerCase();
                    const otherName = c.challenger_username?.toLowerCase() === meLower
                      ? c.opponent_username
                      : c.challenger_username;
                    return (
                    <div 
                      key={c.id}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-2 shadow-sm"
                    >
                      <div className="flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-yellow-500 shrink-0" />
                        <div>
                          <span className="text-xs font-black text-slate-800 block">
                            Duel vs {otherName} Finished!
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium">
                            Winner: {c.winner_username === 'Tie' ? 'Draw' : c.winner_username}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => onOpenDuelTab()}
                        className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold shrink-0 transition flex items-center gap-1"
                      >
                        View <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
