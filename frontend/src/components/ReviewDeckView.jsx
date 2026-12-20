import React, { useState, useEffect } from 'react';
import { RotateCcw, AlertTriangle, CheckCircle, BookOpen, Sparkles, Play } from 'lucide-react';
import { api } from '../api';

export default function ReviewDeckView({ user, onStartReview, onOpenAuth }) {
  const [weakVerses, setWeakVerses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user) {
      loadReviewDeck();
    } else {
      setLoading(false);
    }
  }, [user]);

  const loadReviewDeck = async () => {
    try {
      const data = await api.getReviewDeck();
      setWeakVerses(data.weakVerses || []);
    } catch (err) {
      console.error('Error fetching review deck:', err);
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    return (
      <div className="p-8 text-center bg-white rounded-3xl border border-slate-200 space-y-3">
        <RotateCcw className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="font-extrabold text-slate-800 text-base">Custom Review Deck</h3>
        <p className="text-xs text-slate-500 max-w-xs mx-auto">
          Sign in to automatically track verses you've struggled with and practice them until perfected!
        </p>
        <button
          onClick={onOpenAuth}
          className="px-5 py-2.5 bg-baptist-700 text-white rounded-2xl font-bold text-xs"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center p-12">
        <div className="w-8 h-8 border-4 border-baptist-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const handleStartPractice = () => {
    if (weakVerses.length === 0) return;
    const mockLesson = {
      id: 'review-session',
      title: 'Weak Verses Practice Session',
      isReviewLesson: true,
      verses: weakVerses.slice(0, 4)
    };
    onStartReview(mockLesson);
  };

  return (
    <div className="space-y-6 pt-4 sm:pt-1 pb-24">
      {/* Header */}
      <div className="bg-wax-700 text-parchment-50 rounded-2xl p-4 shadow-md border border-brass-400/25">
        <div className="flex items-center gap-2 mb-1">
          <RotateCcw className="w-4 h-4 text-brass-200" />
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-brass-200">
            Personal Mastery Deck
          </span>
        </div>
        <h2 className="text-xl font-display font-bold">Weak Verses &amp; Spaced Review</h2>
        <p className="text-xs text-parchment-200 mt-1">
          Whenever you miss a verse in study, it is saved here so you can sharpen it without losing progress. Review sessions also count toward your daily 3-lesson &amp; 10-minute XP bonuses!
        </p>
      </div>

      {weakVerses.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto text-2xl font-bold">
            ✓
          </div>
          <h3 className="text-base font-extrabold text-slate-800">Your Memory Deck is Sharp!</h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            You currently have zero weak verses flagged. Keep conquering lessons on the Pathway to challenge yourself!
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {weakVerses.length} {weakVerses.length === 1 ? 'Verse' : 'Verses'} Needing Review
            </span>
            <button
              onClick={handleStartPractice}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow btn-3d"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Practice Weak Verses
            </button>
          </div>

          <div className="space-y-3">
            {weakVerses.map((verse) => (
              <div
                key={verse.id}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-baptist-900">
                    {verse.reference}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-rose-50 text-rose-700 rounded-md">
                    Missed {verse.timesIncorrect}x
                  </span>
                </div>
                <p className="text-xs font-serif italic text-slate-700">
                  "{verse.text}"
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
