import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import JourneyView from './components/JourneyView';
import ResponseView from './components/ResponseView';
import ReviewDeckView from './components/ReviewDeckView';
import HeadToHeadView from './components/HeadToHeadView';
import ProfileView from './components/ProfileView';
import LessonEngine from './components/LessonEngine';
import PocketWitnessModal from './components/PocketWitnessModal';
import AuthModal from './components/AuthModal';
import NotificationsModal from './components/NotificationsModal';
import { Swords } from 'lucide-react';
import { api } from './api';

export default function App() {
  const [activeTab, setActiveTab] = useState('journey');
  const [user, setUser] = useState(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const [activeLesson, setActiveLesson] = useState(null);
  const [activeDuelId, setActiveDuelId] = useState(null);
  const [isPocketWitnessOpen, setIsPocketWitnessOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [incomingChallenges, setIncomingChallenges] = useState([]);
  const [inviteToast, setInviteToast] = useState(null);
  const [weakCount, setWeakCount] = useState(0);
  const [curriculumVersion, setCurriculumVersion] = useState(0);

  // Persistent login: Reads permanent local auth session on startup
  useEffect(() => {
    const cachedUser = api.getUser();
    if (cachedUser) {
      setUser(cachedUser);
      // Silently refresh server profile if online
      api.getMe().then(fresh => {
        if (fresh) setUser(fresh);
      });
      api.getReviewDeck().then(deck => {
        if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
      });
    }
    setIsInitialized(true);
  }, []);

  // Pull Notifications Engine: Poll for incoming 1v1 challenges every 5s
  useEffect(() => {
    if (!user || !user.username) return;

    const pullNotifications = async () => {
      try {
        const allChallenges = await api.getChallenges(user.username);
        const pending = allChallenges.filter(
          c => c.status === 'pending' && c.opponent_username?.toLowerCase() === user.username?.toLowerCase()
        );

        // Check if there's a new challenge we haven't toasted yet
        if (pending.length > 0) {
          const newest = pending[0];
          setIncomingChallenges(prev => {
            const hasNew = !prev.some(p => p.id === newest.id);
            if (hasNew) {
              setInviteToast(newest);
              setTimeout(() => setInviteToast(null), 8000);
            }
            return pending;
          });
        } else {
          setIncomingChallenges([]);
        }
      } catch (e) {
        console.warn('Pull notification error:', e);
      }
    };

    pullNotifications();
    const timer = setInterval(pullNotifications, 5000); // 5s pull interval
    return () => clearInterval(timer);
  }, [user]);

  const handleAuthSuccess = (freshUser) => {
    setUser(freshUser);
    setIsAuthOpen(false);
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  const handleLogout = () => {
    api.logout();
    setUser(null);
    setActiveTab('journey');
  };

  const handleStartLesson = (lesson) => {
    setActiveLesson(lesson);
  };

  const handleStartDuelLesson = (duelLesson, challengeId) => {
    setActiveDuelId(challengeId);
    setActiveLesson(duelLesson);
  };

  const handleAcceptInvite = async (invite) => {
    try {
      await api.respondToChallenge(invite.id, 'accept');
      setIsNotificationsOpen(false);
      setInviteToast(null);
      setIncomingChallenges(prev => prev.filter(p => p.id !== invite.id));

      // Launch duel directly
      handleStartDuelLesson({
        id: `challenge-${invite.id}`,
        title: `1v1 Duel vs ${invite.challenger_username}`,
        verses: invite.verses && invite.verses.length > 0 ? invite.verses : null
      }, invite.id);
    } catch (err) {
      alert(err.message || 'Error accepting challenge');
    }
  };

  const handleDeclineInvite = async (challengeId) => {
    try {
      await api.respondToChallenge(challengeId, 'decline');
      setIncomingChallenges(prev => prev.filter(p => p.id !== challengeId));
      if (inviteToast?.id === challengeId) setInviteToast(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleFinishLesson = async (duelResult) => {
    if (activeDuelId) {
      try {
        const score = typeof duelResult?.accuracy === 'number' ? duelResult.accuracy : (duelResult?.score ?? 100);
        const timeSeconds = typeof duelResult?.timeSeconds === 'number' ? duelResult.timeSeconds : 30;
        await api.completeChallenge(activeDuelId, score, timeSeconds);
      } catch (err) {
        console.error('Error completing challenge:', err);
      }
      setActiveDuelId(null);
    }

    setActiveLesson(null);
    setCurriculumVersion(prev => prev + 1); // Refresh journey progress rings immediately
    // Refresh user stats
    api.getMe().then(fresh => {
      if (fresh) setUser(fresh);
    });
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 bg-yellow-400 text-slate-900 rounded-2xl flex items-center justify-center mx-auto text-2xl font-black animate-pulse">
            ✝
          </div>
          <p className="text-xs font-bold tracking-wider uppercase text-slate-400">Hid In</p>
        </div>
      </div>
    );
  }

  // If user is not yet logged in / registered, start directly with the Registration / Sign In screen!
  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-900 via-slate-900 to-slate-950 text-white flex flex-col justify-between p-6 max-w-md mx-auto">
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-5">
          <div className="w-20 h-20 rounded-3xl bg-yellow-400 text-slate-950 flex items-center justify-center text-4xl font-black shadow-xl border-4 border-yellow-300">
            ✝
          </div>

          <div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight">
              Hid In
            </h1>
            <p className="text-xs uppercase font-extrabold text-yellow-400 tracking-widest mt-1">
              King James Version • Scripture Memory
            </p>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 max-w-xs leading-relaxed font-serif italic">
            "Thy word have I hid in mine heart, that I might not sin against God."
            <span className="block not-italic font-sans text-slate-400 font-bold mt-1 text-[11px]">
              — Psalm 119:11 (KJV)
            </span>
          </p>
        </div>

        <div className="space-y-3 pt-6">
          <button
            onClick={() => setIsAuthOpen(true)}
            className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-2xl text-sm uppercase tracking-wider btn-3d shadow-lg"
          >
            Create Your Account
          </button>

          <button
            onClick={() => setIsAuthOpen(true)}
            className="w-full py-3.5 bg-white/10 hover:bg-white/20 text-white font-extrabold rounded-2xl text-sm border border-white/20 transition"
          >
            I Already Have An Account
          </button>

          <button
            onClick={() => {
              // Quick guest start: registers local profile without forcing input
              api.login('Soulwinner', 'guest123').then(res => {
                setUser(res.user);
              });
            }}
            className="w-full py-2 text-slate-400 hover:text-white text-xs font-semibold"
          >
            Continue as Guest &rarr;
          </button>
        </div>

        {/* Auth Modal */}
        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf7ef] flex flex-col font-sans">
      {/* Top Navbar */}
      <Navbar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenPocketWitness={() => setIsPocketWitnessOpen(true)}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        pendingNotificationCount={incomingChallenges.length}
      />

      {/* Floating Incoming Challenge Pull Notification Toast */}
      {inviteToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-md bg-slate-900 text-white p-3 rounded-2xl shadow-2xl border-2 border-yellow-400 flex items-center justify-between gap-3 animate-in slide-in-from-top-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-yellow-400 text-slate-950 font-black flex items-center justify-center text-xs">
              ⚔️
            </div>
            <div>
              <p className="text-xs font-black leading-tight">{inviteToast.challenger_username} challenged you!</p>
              <p className="text-[10px] text-slate-300">1v1 Scripture Memory Duel</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handleAcceptInvite(inviteToast)}
              className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-xl shadow-sm"
            >
              Accept
            </button>
            <button
              onClick={() => setInviteToast(null)}
              className="p-1 text-slate-400 hover:text-white text-xs"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Content */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 pt-4">
        {activeTab === 'journey' && (
          <JourneyView
            key={`journey-${curriculumVersion}`}
            user={user}
            onStartLesson={handleStartLesson}
            onOpenReview={() => setActiveTab('review')}
            curriculumVersion={curriculumVersion}
          />
        )}

        {activeTab === 'witness' && (
          <ResponseView
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}

        {activeTab === 'duel' && (
          <HeadToHeadView
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
            onStartDuelLesson={handleStartDuelLesson}
          />
        )}

        {activeTab === 'review' && (
          <ReviewDeckView
            user={user}
            onStartReview={handleStartLesson}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            user={user}
            onLogout={handleLogout}
            onOpenAuth={() => setIsAuthOpen(true)}
            onStartDuelLesson={handleStartDuelLesson}
          />
        )}
      </main>

      {/* Duolingo Style Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        weakCount={weakCount}
      />

      {/* Active Challenge / Lesson Runner Overlay */}
      {activeLesson && (
        <LessonEngine
          lesson={activeLesson}
          mode={activeDuelId ? 'duel' : 'lesson'}
          onClose={() => {
            setActiveLesson(null);
            setActiveDuelId(null);
          }}
          onFinish={handleFinishLesson}
        />
      )}

      {/* Soulwinner's Pocket Witness Modal */}
      <PocketWitnessModal
        isOpen={isPocketWitnessOpen}
        onClose={() => setIsPocketWitnessOpen(false)}
      />

      {/* Notifications Modal */}
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        pendingInvites={incomingChallenges}
        onAccept={handleAcceptInvite}
        onDecline={handleDeclineInvite}
      />

      {/* Login & Register Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
