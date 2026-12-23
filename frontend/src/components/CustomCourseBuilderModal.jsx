import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  BookOpen,
  ChevronRight,
  ChevronLeft,
  Check,
  Search,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  ChevronDown,
  ChevronUp,
  Layers
} from 'lucide-react';
import { loadKjvBible, getBookChapterVerses, normalizeRefKey } from '../data/kjvBible';
import { splitVersesIntoSections, suggestCustomCourseTitle } from '../utils/customCourses';
import { api } from '../api';
import { sound } from '../utils/sound';

export default function CustomCourseBuilderModal({
  isOpen,
  onClose,
  initialCourse = null,
  onSaved
}) {
  const [step, setStep] = useState(1); // 1: Pick Verses (OT/NT drill-down), 2: Review Mix (Learned & Hard)
  const [bibleData, setBibleData] = useState(null);
  const [loadingBible, setLoadingBible] = useState(false);
  const [bibleError, setBibleError] = useState(null);

  // Drill-down navigation state
  const [selectedTestament, setSelectedTestament] = useState(null); // null | 'OT' | 'NT'
  const [selectedBookName, setSelectedBookName] = useState(null);
  const [selectedChapter, setSelectedChapter] = useState(null);
  const [bookSearch, setBookSearch] = useState('');

  // Course data state
  const [courseTitle, setCourseTitle] = useState('');
  const [selectedVerses, setSelectedVerses] = useState([]);
  const [isTrayOpen, setIsTrayOpen] = useState(false);

  // Step 2: Already Learned & Hard Verses pools + check states
  const [loadingPools, setLoadingPools] = useState(false);
  const [availableLearned, setAvailableLearned] = useState([]);
  const [availableHard, setAvailableHard] = useState([]);

  const [includeLearned, setIncludeLearned] = useState(false);
  const [checkedLearnedRefs, setCheckedLearnedRefs] = useState(new Set());
  const [learnedInitialized, setLearnedInitialized] = useState(false);
  const [learnedSearch, setLearnedSearch] = useState('');

  const [includeHard, setIncludeHard] = useState(false);
  const [checkedHardRefs, setCheckedHardRefs] = useState(new Set());
  const [hardInitialized, setHardInitialized] = useState(false);

  const [saveError, setSaveError] = useState(null);

  // Initialize state whenever modal opens
  useEffect(() => {
    if (!isOpen) return;

    setStep(1);
    setSelectedTestament(null);
    setSelectedBookName(null);
    setSelectedChapter(null);
    setBookSearch('');
    setLearnedSearch('');
    setIsTrayOpen(false);
    setSaveError(null);

    if (initialCourse) {
      setCourseTitle(initialCourse.title || '');
      setSelectedVerses(Array.isArray(initialCourse.selectedVerses) ? initialCourse.selectedVerses : []);
      setIncludeLearned(!!initialCourse.includeLearned);
      setCheckedLearnedRefs(
        new Set((initialCourse.learnedVerses || []).map(v => normalizeRefKey(v.reference)))
      );
      setLearnedInitialized(!!initialCourse.includeLearned);

      setIncludeHard(!!initialCourse.includeHard);
      setCheckedHardRefs(
        new Set((initialCourse.hardVerses || []).map(v => normalizeRefKey(v.reference)))
      );
      setHardInitialized(!!initialCourse.includeHard);
    } else {
      setCourseTitle('');
      setSelectedVerses([]);
      setIncludeLearned(false);
      setCheckedLearnedRefs(new Set());
      setLearnedInitialized(false);
      setIncludeHard(false);
      setCheckedHardRefs(new Set());
      setHardInitialized(false);
    }

    let cancelled = false;
    setLoadingBible(true);
    setBibleError(null);
    loadKjvBible()
      .then(data => {
        if (!cancelled) setBibleData(data);
      })
      .catch(err => {
        if (!cancelled) setBibleError(err?.message || 'Could not load KJV Bible.');
      })
      .finally(() => {
        if (!cancelled) setLoadingBible(false);
      });

    setLoadingPools(true);
    api
      .getUserVersePools()
      .then(({ learnedVerses, hardVerses }) => {
        if (cancelled) return;
        // If editing an existing course, make sure any previously checked learned/hard verses
        // stay visible in the checklist even if their mastery status shifted since creation.
        const mergeExtra = (pool, existingList = []) => {
          const seen = new Set(pool.map(v => normalizeRefKey(v.reference)));
          const merged = [...pool];
          for (const ex of existingList) {
            if (!ex?.reference) continue;
            const k = normalizeRefKey(ex.reference);
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(ex);
            }
          }
          return merged;
        };
        setAvailableLearned(mergeExtra(learnedVerses, initialCourse?.learnedVerses || []));
        setAvailableHard(mergeExtra(hardVerses, initialCourse?.hardVerses || []));
      })
      .finally(() => {
        if (!cancelled) setLoadingPools(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialCourse]);

  // Quick lookup sets for selected verses
  const selectedRefSet = useMemo(
    () => new Set(selectedVerses.map(v => normalizeRefKey(v.reference))),
    [selectedVerses]
  );

  // Counts by testament, book, and chapter for badges
  const countsByTestament = useMemo(() => {
    const counts = { OT: 0, NT: 0 };
    if (!bibleData) return counts;
    const bookTestament = new Map(bibleData.books.map(b => [b.name, b.testament]));
    for (const v of selectedVerses) {
      const t = v.testament || bookTestament.get(v.book);
      if (t === 'OT') counts.OT += 1;
      else if (t === 'NT') counts.NT += 1;
    }
    return counts;
  }, [selectedVerses, bibleData]);

  const countsByBook = useMemo(() => {
    const map = new Map();
    for (const v of selectedVerses) {
      if (!v.book) continue;
      map.set(v.book, (map.get(v.book) || 0) + 1);
    }
    return map;
  }, [selectedVerses]);

  const countsByChapter = useMemo(() => {
    const map = new Map();
    if (!selectedBookName) return map;
    for (const v of selectedVerses) {
      if (v.book === selectedBookName && v.chapter != null) {
        map.set(Number(v.chapter), (map.get(Number(v.chapter)) || 0) + 1);
      }
    }
    return map;
  }, [selectedVerses, selectedBookName]);

  const booksInView = useMemo(() => {
    if (!bibleData?.books) return [];
    const q = bookSearch.trim().toLowerCase();
    return bibleData.books.filter(b => {
      if (selectedTestament && b.testament !== selectedTestament) return false;
      if (q && !b.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [bibleData, selectedTestament, bookSearch]);

  const activeBookObj = useMemo(() => {
    if (!bibleData?.books || !selectedBookName) return null;
    return bibleData.books.find(b => b.name === selectedBookName) || null;
  }, [bibleData, selectedBookName]);

  const chapterVerses = useMemo(() => {
    if (!bibleData || !selectedBookName || !selectedChapter) return [];
    return getBookChapterVerses(bibleData, selectedBookName, selectedChapter);
  }, [bibleData, selectedBookName, selectedChapter]);

  // Filter Already Learned & Hard pools to exclude verses already picked as primary course verses
  const eligibleLearned = useMemo(
    () => availableLearned.filter(v => !selectedRefSet.has(normalizeRefKey(v.reference))),
    [availableLearned, selectedRefSet]
  );

  const eligibleHard = useMemo(
    () => availableHard.filter(v => !selectedRefSet.has(normalizeRefKey(v.reference))),
    [availableHard, selectedRefSet]
  );

  const filteredLearned = useMemo(() => {
    const q = learnedSearch.trim().toLowerCase();
    if (!q) return eligibleLearned;
    return eligibleLearned.filter(
      v =>
        v.reference.toLowerCase().includes(q) ||
        (v.text && v.text.toLowerCase().includes(q))
    );
  }, [eligibleLearned, learnedSearch]);

  const activeCheckedLearnedList = useMemo(
    () => eligibleLearned.filter(v => checkedLearnedRefs.has(normalizeRefKey(v.reference))),
    [eligibleLearned, checkedLearnedRefs]
  );

  const activeCheckedHardList = useMemo(
    () => eligibleHard.filter(v => checkedHardRefs.has(normalizeRefKey(v.reference))),
    [eligibleHard, checkedHardRefs]
  );

  const previewSectionCount = useMemo(
    () => splitVersesIntoSections(selectedVerses).length,
    [selectedVerses]
  );

  if (!isOpen) return null;

  const toggleVerse = (verseObj) => {
    sound.tap();
    const key = normalizeRefKey(verseObj.reference);
    setSelectedVerses(prev => {
      const exists = prev.some(v => normalizeRefKey(v.reference) === key);
      if (exists) {
        return prev.filter(v => normalizeRefKey(v.reference) !== key);
      }
      return [...prev, verseObj];
    });
  };

  const selectAllInChapter = () => {
    sound.tap();
    setSelectedVerses(prev => {
      const existingKeys = new Set(prev.map(v => normalizeRefKey(v.reference)));
      const additions = chapterVerses.filter(v => !existingKeys.has(normalizeRefKey(v.reference)));
      return [...prev, ...additions];
    });
  };

  const clearChapter = () => {
    sound.tap();
    const chapterKeys = new Set(chapterVerses.map(v => normalizeRefKey(v.reference)));
    setSelectedVerses(prev => prev.filter(v => !chapterKeys.has(normalizeRefKey(v.reference))));
  };

  const handleToggleIncludeLearned = () => {
    sound.tap();
    const next = !includeLearned;
    setIncludeLearned(next);
    if (next && !learnedInitialized) {
      setCheckedLearnedRefs(new Set(eligibleLearned.map(v => normalizeRefKey(v.reference))));
      setLearnedInitialized(true);
    }
  };

  const handleToggleIncludeHard = () => {
    sound.tap();
    const next = !includeHard;
    setIncludeHard(next);
    if (next && !hardInitialized) {
      setCheckedHardRefs(new Set(eligibleHard.map(v => normalizeRefKey(v.reference))));
      setHardInitialized(true);
    }
  };

  const toggleLearnedVerse = (ref) => {
    sound.tap();
    const key = normalizeRefKey(ref);
    setCheckedLearnedRefs(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleHardVerse = (ref) => {
    sound.tap();
    const key = normalizeRefKey(ref);
    setCheckedHardRefs(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveCourse = () => {
    setSaveError(null);
    if (selectedVerses.length === 0) {
      setSaveError('Please pick at least 1 verse for your custom course.');
      return;
    }

    try {
      const saved = api.saveCustomCourse({
        id: initialCourse?.id || null,
        title: courseTitle.trim() || suggestCustomCourseTitle(selectedVerses),
        selectedVerses,
        includeLearned: includeLearned && activeCheckedLearnedList.length > 0,
        learnedVerses: includeLearned ? activeCheckedLearnedList : [],
        includeHard: includeHard && activeCheckedHardList.length > 0,
        hardVerses: includeHard ? activeCheckedHardList : []
      });
      sound.tap();
      if (onSaved) onSaved(saved);
    } catch (err) {
      setSaveError(err?.message || 'Could not save custom course.');
    }
  };

  const chapterSelectedCount = chapterVerses.filter(v =>
    selectedRefSet.has(normalizeRefKey(v.reference))
  ).length;
  const allChapterSelected = chapterVerses.length > 0 && chapterSelectedCount === chapterVerses.length;
  const suggestedTitle = suggestCustomCourseTitle(selectedVerses);

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
      <div className="bg-parchment-50 w-full max-w-xl h-[92vh] sm:h-auto sm:max-h-[90vh] rounded-t-3xl sm:rounded-2xl shadow-2xl border border-parchment-300 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95">
        {/* Modal Header */}
        <div className="bg-sanctuary-800 text-parchment-50 px-5 py-4 border-b border-brass-400/35 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sanctuary-700 border border-brass-400/50 text-brass-200 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-display font-bold leading-tight">
                  {initialCourse ? 'Edit Custom Course' : 'Build a Custom Course'}
                </h3>
                <p className="text-[11px] text-sanctuary-200 mt-0.5">
                  {step === 1
                    ? 'Step 1 of 2 — Pick any KJV verses from Old or New Testament'
                    : 'Step 2 of 2 — Optionally weave in Learned or Hard verses'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-sanctuary-200 hover:text-parchment-50 hover:bg-white/10 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Step Indicator Pills */}
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                step === 1
                  ? 'bg-brass-400 text-ink-900 shadow-sm'
                  : 'bg-white/10 text-parchment-100 hover:bg-white/15'
              }`}
            >
              <span>1. Pick Verses</span>
              {selectedVerses.length > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  step === 1 ? 'bg-ink-900/15 text-ink-900' : 'bg-brass-400/25 text-brass-200'
                }`}>
                  {selectedVerses.length}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={selectedVerses.length === 0}
              onClick={() => {
                if (selectedVerses.length > 0) setStep(2);
              }}
              className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                step === 2
                  ? 'bg-brass-400 text-ink-900 shadow-sm'
                  : selectedVerses.length > 0
                    ? 'bg-white/10 text-parchment-100 hover:bg-white/15'
                    : 'bg-white/5 text-sanctuary-200/50 cursor-not-allowed'
              }`}
            >
              <span>2. Review &amp; Difficulty</span>
            </button>
          </div>
        </div>

        {/* BODY */}
        {step === 1 ? (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Course Name + Drill-Down Breadcrumb */}
            <div className="px-4 pt-3.5 pb-2.5 bg-parchment-100/80 border-b border-parchment-200 space-y-2.5 shrink-0">
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-ink-600 block mb-1">
                  Course Name (Optional)
                </label>
                <input
                  type="text"
                  value={courseTitle}
                  onChange={e => setCourseTitle(e.target.value)}
                  maxLength={80}
                  placeholder={suggestedTitle}
                  className="w-full px-3 py-2 text-sm font-semibold bg-white border border-parchment-300 rounded-xl text-ink-900 placeholder:text-ink-400 focus:outline-none focus:border-sanctuary-600 focus:ring-2 focus:ring-sanctuary-500/20"
                />
              </div>

              {/* Breadcrumb Bar */}
              <div className="flex items-center gap-1 text-xs font-bold flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    sound.tap();
                    setSelectedTestament(null);
                    setSelectedBookName(null);
                    setSelectedChapter(null);
                    setBookSearch('');
                  }}
                  className={`px-2 py-1 rounded-lg transition ${
                    !selectedTestament && !selectedBookName
                      ? 'bg-sanctuary-700 text-parchment-50'
                      : 'text-sanctuary-800 hover:bg-parchment-200'
                  }`}
                >
                  OT / NT
                </button>

                {selectedTestament && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() => {
                        sound.tap();
                        setSelectedBookName(null);
                        setSelectedChapter(null);
                      }}
                      className={`px-2 py-1 rounded-lg transition ${
                        !selectedBookName
                          ? 'bg-sanctuary-700 text-parchment-50'
                          : 'text-sanctuary-800 hover:bg-parchment-200'
                      }`}
                    >
                      {selectedTestament === 'OT' ? 'Old Testament' : 'New Testament'}
                    </button>
                  </>
                )}

                {selectedBookName && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() => {
                        sound.tap();
                        setSelectedChapter(null);
                      }}
                      className={`px-2 py-1 rounded-lg transition ${
                        !selectedChapter
                          ? 'bg-sanctuary-700 text-parchment-50'
                          : 'text-sanctuary-800 hover:bg-parchment-200'
                      }`}
                    >
                      {selectedBookName}
                    </button>
                  </>
                )}

                {selectedChapter && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                    <span className="px-2 py-1 rounded-lg bg-sanctuary-700 text-parchment-50">
                      Chapter {selectedChapter}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Drill-Down Scrollable Explorer */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingBible ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-8 h-8 border-4 border-sanctuary-700 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs font-bold text-ink-600">Opening the King James Bible (66 Books)...</p>
                </div>
              ) : bibleError ? (
                <div className="p-4 bg-wax-50 border border-wax-500/30 rounded-xl text-center space-y-2">
                  <p className="text-xs font-bold text-wax-700">{bibleError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setLoadingBible(true);
                      setBibleError(null);
                      loadKjvBible()
                        .then(setBibleData)
                        .catch(e => setBibleError(e?.message || 'Error loading Bible'))
                        .finally(() => setLoadingBible(false));
                    }}
                    className="px-3 py-1.5 btn-sanctuary text-xs font-bold rounded-lg"
                  >
                    Retry
                  </button>
                </div>
              ) : !selectedTestament && !selectedBookName ? (
                /* LEVEL 0: OT or NT Selection (+ Quick Book Search) */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        sound.tap();
                        setSelectedTestament('OT');
                        setBookSearch('');
                      }}
                      className="text-left p-4 rounded-2xl border-2 border-parchment-300 bg-white hover:border-sanctuary-600 hover:bg-sanctuary-50/40 transition shadow-sm group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="w-10 h-10 rounded-xl bg-sanctuary-800 text-brass-200 flex items-center justify-center font-display font-bold text-lg">
                          OT
                        </div>
                        {countsByTestament.OT > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-brass-500 text-ink-900 text-[10px] font-black">
                            {countsByTestament.OT} picked
                          </span>
                        )}
                      </div>
                      <h4 className="font-display font-bold text-base text-ink-900 mt-3 group-hover:text-sanctuary-800">
                        Old Testament
                      </h4>
                      <p className="text-[11px] text-ink-600 mt-0.5">
                        39 Books • Genesis through Malachi
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sanctuary-700 mt-2">
                        Browse Books <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sound.tap();
                        setSelectedTestament('NT');
                        setBookSearch('');
                      }}
                      className="text-left p-4 rounded-2xl border-2 border-parchment-300 bg-white hover:border-sanctuary-600 hover:bg-sanctuary-50/40 transition shadow-sm group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="w-10 h-10 rounded-xl bg-sanctuary-800 text-brass-200 flex items-center justify-center font-display font-bold text-lg">
                          NT
                        </div>
                        {countsByTestament.NT > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-brass-500 text-ink-900 text-[10px] font-black">
                            {countsByTestament.NT} picked
                          </span>
                        )}
                      </div>
                      <h4 className="font-display font-bold text-base text-ink-900 mt-3 group-hover:text-sanctuary-800">
                        New Testament
                      </h4>
                      <p className="text-[11px] text-ink-600 mt-0.5">
                        27 Books • Matthew through Revelation
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sanctuary-700 mt-2">
                        Browse Books <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  </div>

                  {/* Quick Jump Search across all 66 books */}
                  <div className="space-y-2 pt-1">
                    <div className="relative">
                      <Search className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bookSearch}
                        onChange={e => setBookSearch(e.target.value)}
                        placeholder="Quick jump to any book (e.g., Psalms, Romans, John)..."
                        className="w-full pl-9 pr-3 py-2 text-xs font-semibold bg-white border border-parchment-300 rounded-xl text-ink-900 placeholder:text-ink-400 focus:outline-none focus:border-sanctuary-600"
                      />
                    </div>
                    {bookSearch.trim().length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {booksInView.map(b => {
                          const picked = countsByBook.get(b.name) || 0;
                          return (
                            <button
                              key={b.name}
                              type="button"
                              onClick={() => {
                                sound.tap();
                                setSelectedTestament(b.testament);
                                setSelectedBookName(b.name);
                                setSelectedChapter(null);
                                setBookSearch('');
                              }}
                              className="text-left p-2.5 rounded-xl bg-white border border-parchment-300 hover:border-sanctuary-600 transition flex items-center justify-between gap-1.5"
                            >
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-ink-900 block truncate">{b.name}</span>
                                <span className="text-[10px] text-ink-400">{b.testament} • {b.chapters.length} ch</span>
                              </div>
                              {picked > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-brass-500 text-ink-900 text-[10px] font-black shrink-0">
                                  {picked}
                                </span>
                              )}
                            </button>
                          );
                        })}
                        {booksInView.length === 0 && (
                          <p className="col-span-full text-center text-xs text-ink-400 py-3">
                            No books match "{bookSearch}"
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : !selectedBookName ? (
                /* LEVEL 1: Book Picker within OT or NT */
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={bookSearch}
                      onChange={e => setBookSearch(e.target.value)}
                      placeholder={`Filter ${selectedTestament === 'OT' ? 'Old Testament' : 'New Testament'} books...`}
                      className="w-full pl-9 pr-3 py-2 text-xs font-semibold bg-white border border-parchment-300 rounded-xl text-ink-900 placeholder:text-ink-400 focus:outline-none focus:border-sanctuary-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {booksInView.map(b => {
                      const picked = countsByBook.get(b.name) || 0;
                      return (
                        <button
                          key={b.name}
                          type="button"
                          onClick={() => {
                            sound.tap();
                            setSelectedBookName(b.name);
                            setSelectedChapter(b.chapters.length === 1 ? 1 : null);
                          }}
                          className={`text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-1.5 ${
                            picked > 0
                              ? 'bg-sanctuary-50 border-sanctuary-500 shadow-sm'
                              : 'bg-white border-parchment-300 hover:border-sanctuary-500'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-extrabold text-ink-900 block truncate">
                              {b.name}
                            </span>
                            <span className="text-[10px] text-ink-600">
                              {b.chapters.length} {b.chapters.length === 1 ? 'ch' : 'chs'}
                            </span>
                          </div>
                          {picked > 0 ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-brass-500 text-ink-900 text-[10px] font-black shrink-0">
                              {picked}
                            </span>
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-ink-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : !selectedChapter && activeBookObj ? (
                /* LEVEL 2: Chapter Picker */
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-display font-bold text-sm text-ink-900">
                        {activeBookObj.name} — Choose a Chapter
                      </h4>
                      <p className="text-[11px] text-ink-600">
                        {activeBookObj.chapters.length}{' '}
                        {activeBookObj.chapters.length === 1 ? 'chapter' : 'chapters'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sound.tap();
                        setSelectedBookName(null);
                      }}
                      className="text-xs font-bold text-sanctuary-700 hover:underline flex items-center gap-0.5"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" /> Books
                    </button>
                  </div>

                  <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
                    {activeBookObj.chapters.map((_, idx) => {
                      const chNum = idx + 1;
                      const pickedInCh = countsByChapter.get(chNum) || 0;
                      return (
                        <button
                          key={chNum}
                          type="button"
                          onClick={() => {
                            sound.tap();
                            setSelectedChapter(chNum);
                          }}
                          className={`relative py-2.5 rounded-xl border font-extrabold text-sm transition ${
                            pickedInCh > 0
                              ? 'bg-sanctuary-700 text-parchment-50 border-sanctuary-700 shadow-sm'
                              : 'bg-white text-ink-900 border-parchment-300 hover:border-sanctuary-600 hover:bg-sanctuary-50/40'
                          }`}
                        >
                          {chNum}
                          {pickedInCh > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brass-400 text-ink-900 text-[9px] font-black flex items-center justify-center shadow">
                              {pickedInCh}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                /* LEVEL 3: Verse Picker */
                <div className="space-y-3">
                  {/* Chapter Controls Bar */}
                  <div className="sticky top-0 z-10 bg-parchment-50/95 backdrop-blur py-1.5 border-b border-parchment-200 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      {activeBookObj && selectedChapter > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            sound.tap();
                            setSelectedChapter(c => Math.max(1, c - 1));
                          }}
                          className="px-2 py-1 rounded-lg bg-parchment-200 hover:bg-parchment-300 text-ink-800 text-[11px] font-bold flex items-center gap-0.5"
                        >
                          <ChevronLeft className="w-3 h-3" /> Ch {selectedChapter - 1}
                        </button>
                      )}
                      {activeBookObj && selectedChapter < activeBookObj.chapters.length && (
                        <button
                          type="button"
                          onClick={() => {
                            sound.tap();
                            setSelectedChapter(c => Math.min(activeBookObj.chapters.length, c + 1));
                          }}
                          className="px-2 py-1 rounded-lg bg-parchment-200 hover:bg-parchment-300 text-ink-800 text-[11px] font-bold flex items-center gap-0.5"
                        >
                          Ch {selectedChapter + 1} <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!allChapterSelected ? (
                        <button
                          type="button"
                          onClick={selectAllInChapter}
                          className="px-2.5 py-1 rounded-lg bg-sanctuary-100 hover:bg-sanctuary-200 text-sanctuary-800 text-[11px] font-extrabold"
                        >
                          Select All ({chapterVerses.length})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={clearChapter}
                          className="px-2.5 py-1 rounded-lg bg-wax-50 hover:bg-wax-100 text-wax-700 text-[11px] font-extrabold"
                        >
                          Clear Chapter
                        </button>
                      )}
                      {chapterSelectedCount > 0 && !allChapterSelected && (
                        <button
                          type="button"
                          onClick={clearChapter}
                          className="px-2 py-1 rounded-lg bg-parchment-200 hover:bg-parchment-300 text-ink-800 text-[11px] font-bold"
                        >
                          Clear ({chapterSelectedCount})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Verse Checkboxes */}
                  <div className="space-y-2">
                    {chapterVerses.map(v => {
                      const isPicked = selectedRefSet.has(normalizeRefKey(v.reference));
                      return (
                        <button
                          key={v.reference}
                          type="button"
                          onClick={() => toggleVerse(v)}
                          className={`w-full text-left p-3 rounded-xl border transition flex items-start gap-3 ${
                            isPicked
                              ? 'bg-sanctuary-50 border-sanctuary-600 ring-1 ring-sanctuary-500/30 shadow-sm'
                              : 'bg-white border-parchment-300 hover:border-sanctuary-500/60'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 mt-0.5 transition ${
                              isPicked
                                ? 'bg-sanctuary-700 border-sanctuary-700 text-parchment-50'
                                : 'bg-white border-parchment-400'
                            }`}
                          >
                            {isPicked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-[11px] font-black text-sanctuary-800 block">
                              {v.reference}
                            </span>
                            <p className="text-xs font-serif text-ink-800 leading-relaxed mt-0.5">
                              {v.text}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Selected Verses Expandable Tray + Footer */}
            <div className="border-t border-parchment-300 bg-white shrink-0">
              {selectedVerses.length > 0 && (
                <div className="border-b border-parchment-200">
                  <button
                    type="button"
                    onClick={() => setIsTrayOpen(v => !v)}
                    className="w-full px-4 py-2 flex items-center justify-between text-xs font-bold text-ink-800 hover:bg-parchment-50 transition"
                  >
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sanctuary-700" />
                      <span>
                        {selectedVerses.length}{' '}
                        {selectedVerses.length === 1 ? 'verse' : 'verses'} chosen
                      </span>
                      <span className="text-[10px] text-ink-400 font-semibold">
                        ({previewSectionCount} {previewSectionCount === 1 ? 'section' : 'sections'})
                      </span>
                    </span>
                    <span className="text-[11px] text-sanctuary-700 flex items-center gap-0.5">
                      {isTrayOpen ? 'Hide list' : 'Review picked'}
                      {isTrayOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                    </span>
                  </button>

                  {isTrayOpen && (
                    <div className="max-h-40 overflow-y-auto px-4 pb-3 space-y-1.5 bg-parchment-50/70">
                      {selectedVerses.map(v => (
                        <div
                          key={v.reference}
                          className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-parchment-200 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-extrabold text-sanctuary-800 mr-1.5">
                              {v.reference}
                            </span>
                            <span className="text-ink-600 text-[11px] truncate inline-block max-w-[210px] sm:max-w-[300px] align-bottom">
                              {v.text}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleVerse(v)}
                            className="p-1 text-ink-400 hover:text-wax-600 rounded shrink-0"
                            title="Remove verse"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="p-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-ink-600 hover:bg-parchment-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedVerses.length === 0}
                  onClick={() => {
                    sound.tap();
                    setStep(2);
                  }}
                  className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition ${
                    selectedVerses.length > 0
                      ? 'btn-sanctuary shadow-sm'
                      : 'bg-parchment-200 text-ink-400 cursor-not-allowed'
                  }`}
                >
                  <span>Next: Review &amp; Difficulty</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* STEP 2: ALREADY LEARNED & HARD VERSES MIX + INDIVIDUAL UNCHECK */
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Chosen Verses Summary */}
              <div className="p-3.5 rounded-xl bg-sanctuary-50 border border-sanctuary-500/35 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-sanctuary-700 block">
                    Your Picked Verses
                  </span>
                  <p className="text-sm font-display font-bold text-ink-900 truncate">
                    {courseTitle.trim() || suggestedTitle}
                  </p>
                  <p className="text-[11px] text-ink-600 mt-0.5">
                    {selectedVerses.length}{' '}
                    {selectedVerses.length === 1 ? 'verse' : 'verses'} → {previewSectionCount}{' '}
                    {previewSectionCount === 1 ? 'study section' : 'study sections'} (Stages 1–3 + Section Final)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-parchment-300 text-[11px] font-bold text-sanctuary-800 hover:border-sanctuary-600 shrink-0"
                >
                  Edit Verses
                </button>
              </div>

              <p className="text-xs text-ink-600 leading-relaxed">
                Want to reinforce past memory while learning these verses? Toggle on{' '}
                <strong className="text-ink-900">Already Learned</strong> or{' '}
                <strong className="text-ink-900">Hard Verses</strong> below — and uncheck any individual verses to dial in your exact difficulty. Or leave both off to study only the verses you picked!
              </p>

              {loadingPools ? (
                <div className="py-6 text-center text-xs font-bold text-ink-600">
                  Loading your verse history...
                </div>
              ) : (
                <>
                  {/* OPTION 1: ALREADY LEARNED VERSES */}
                  <div
                    className={`rounded-2xl border transition overflow-hidden ${
                      includeLearned
                        ? 'border-sanctuary-600 bg-white shadow-sm'
                        : 'border-parchment-300 bg-white/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={handleToggleIncludeLearned}
                      className="w-full p-3.5 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            includeLearned
                              ? 'bg-sanctuary-700 text-brass-200'
                              : 'bg-parchment-100 text-sanctuary-700'
                          }`}
                        >
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold text-ink-900">
                              Add Already Learned Verses
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-parchment-200 text-ink-800">
                              {eligibleLearned.length} available
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-600 mt-0.5">
                            Weave familiar verses into lessons as quick review drills to keep them sharp.
                          </p>
                        </div>
                      </div>

                      {/* Switch */}
                      <div
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          includeLearned ? 'bg-sanctuary-700' : 'bg-parchment-300'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            includeLearned ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {includeLearned && (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-parchment-200 space-y-2.5 bg-parchment-50/60">
                        {eligibleLearned.length === 0 ? (
                          <p className="text-xs text-ink-600 py-2 text-center">
                            {availableLearned.length > 0
                              ? 'All of your already-learned verses are already in your chosen list above!'
                              : "You haven't completed any other verses yet — once you learn verses in any track, they'll appear here!"}
                          </p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-bold text-sanctuary-800">
                                {activeCheckedLearnedList.length} of {eligibleLearned.length} checked
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.tap();
                                    setCheckedLearnedRefs(
                                      new Set(eligibleLearned.map(v => normalizeRefKey(v.reference)))
                                    );
                                  }}
                                  className="text-[11px] font-bold text-sanctuary-700 hover:underline px-1.5"
                                >
                                  Check All
                                </button>
                                <span className="text-parchment-400">•</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.tap();
                                    setCheckedLearnedRefs(new Set());
                                  }}
                                  className="text-[11px] font-bold text-ink-600 hover:underline px-1.5"
                                >
                                  Uncheck All
                                </button>
                              </div>
                            </div>

                            {eligibleLearned.length > 6 && (
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-ink-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  value={learnedSearch}
                                  onChange={e => setLearnedSearch(e.target.value)}
                                  placeholder="Filter learned verses..."
                                  className="w-full pl-8 pr-2.5 py-1.5 text-[11px] font-semibold bg-white border border-parchment-300 rounded-lg focus:outline-none focus:border-sanctuary-600"
                                />
                              </div>
                            )}

                            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                              {filteredLearned.map(v => {
                                const isChecked = checkedLearnedRefs.has(normalizeRefKey(v.reference));
                                const isMastered = (v.timesCorrect || 0) >= 3;
                                return (
                                  <button
                                    key={v.reference}
                                    type="button"
                                    onClick={() => toggleLearnedVerse(v.reference)}
                                    className={`w-full text-left p-2.5 rounded-xl border transition flex items-start gap-2.5 ${
                                      isChecked
                                        ? 'bg-white border-sanctuary-500 shadow-xs'
                                        : 'bg-parchment-100/50 border-parchment-200 opacity-65'
                                    }`}
                                  >
                                    <div
                                      className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                                        isChecked
                                          ? 'bg-sanctuary-700 border-sanctuary-700 text-parchment-50'
                                          : 'bg-white border-parchment-400'
                                      }`}
                                    >
                                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-ink-900">
                                          {v.reference}
                                        </span>
                                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                          isMastered
                                            ? 'bg-brass-100 text-brass-700'
                                            : 'bg-sanctuary-100 text-sanctuary-800'
                                        }`}>
                                          {isMastered ? 'Mastered' : 'Learned'}
                                        </span>
                                      </div>
                                      <p className="text-[11px] font-serif text-ink-600 line-clamp-1 mt-0.5">
                                        "{v.text}"
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* OPTION 2: HARD VERSES (STRUGGLED WITH) */}
                  <div
                    className={`rounded-2xl border transition overflow-hidden ${
                      includeHard
                        ? 'border-wax-600 bg-white shadow-sm'
                        : 'border-parchment-300 bg-white/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={handleToggleIncludeHard}
                      className="w-full p-3.5 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            includeHard
                              ? 'bg-wax-600 text-parchment-50'
                              : 'bg-wax-50 text-wax-700'
                          }`}
                        >
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold text-ink-900">
                              Add Hard Verses
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-wax-50 text-wax-700 border border-wax-500/30">
                              {eligibleHard.length} available
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-600 mt-0.5">
                            Mix in verses you&apos;ve missed or struggled with for extra sharpening. Uncheck any to keep it lighter.
                          </p>
                        </div>
                      </div>

                      {/* Switch */}
                      <div
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          includeHard ? 'bg-wax-600' : 'bg-parchment-300'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            includeHard ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {includeHard && (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-parchment-200 space-y-2.5 bg-wax-50/30">
                        {eligibleHard.length === 0 ? (
                          <p className="text-xs text-ink-600 py-2 text-center">
                            {availableHard.length > 0
                              ? 'All of your hard verses are already in your chosen list above!'
                              : "Great work — you don't have any missed or hard verses flagged right now!"}
                          </p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-bold text-wax-700">
                                {activeCheckedHardList.length} of {eligibleHard.length} checked
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.tap();
                                    setCheckedHardRefs(
                                      new Set(eligibleHard.map(v => normalizeRefKey(v.reference)))
                                    );
                                  }}
                                  className="text-[11px] font-bold text-wax-700 hover:underline px-1.5"
                                >
                                  Check All
                                </button>
                                <span className="text-parchment-400">•</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.tap();
                                    setCheckedHardRefs(new Set());
                                  }}
                                  className="text-[11px] font-bold text-ink-600 hover:underline px-1.5"
                                >
                                  Uncheck All
                                </button>
                              </div>
                            </div>

                            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                              {eligibleHard.map(v => {
                                const isChecked = checkedHardRefs.has(normalizeRefKey(v.reference));
                                return (
                                  <button
                                    key={v.reference}
                                    type="button"
                                    onClick={() => toggleHardVerse(v.reference)}
                                    className={`w-full text-left p-2.5 rounded-xl border transition flex items-start gap-2.5 ${
                                      isChecked
                                        ? 'bg-white border-wax-500 shadow-xs'
                                        : 'bg-parchment-100/50 border-parchment-200 opacity-65'
                                    }`}
                                  >
                                    <div
                                      className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                                        isChecked
                                          ? 'bg-wax-600 border-wax-600 text-parchment-50'
                                          : 'bg-white border-parchment-400'
                                      }`}
                                    >
                                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-ink-900">
                                          {v.reference}
                                        </span>
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-wax-50 text-wax-700 border border-wax-500/30">
                                          {v.timesIncorrect > 0 ? `Missed ${v.timesIncorrect}x` : 'Needs Review'}
                                        </span>
                                      </div>
                                      <p className="text-[11px] font-serif text-ink-600 line-clamp-1 mt-0.5">
                                        "{v.text}"
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {saveError && (
                <div className="p-3 rounded-xl bg-wax-50 border border-wax-500/40 text-xs font-bold text-wax-700">
                  {saveError}
                </div>
              )}
            </div>

            {/* Step 2 Footer */}
            <div className="border-t border-parchment-300 bg-white p-4 space-y-2.5 shrink-0">
              <div className="text-[11px] font-semibold text-ink-600 flex items-center justify-center gap-1.5 flex-wrap text-center">
                <BookOpen className="w-3.5 h-3.5 text-sanctuary-700 shrink-0" />
                <span>
                  <strong className="text-ink-900">{selectedVerses.length}</strong> chosen{' '}
                  {selectedVerses.length === 1 ? 'verse' : 'verses'}
                  {includeLearned && activeCheckedLearnedList.length > 0 && (
                    <>
                      {' '}• <strong className="text-sanctuary-800">+{activeCheckedLearnedList.length}</strong> learned
                    </>
                  )}
                  {includeHard && activeCheckedHardList.length > 0 && (
                    <>
                      {' '}• <strong className="text-wax-700">+{activeCheckedHardList.length}</strong> hard
                    </>
                  )}
                  {!(includeLearned && activeCheckedLearnedList.length > 0) &&
                    !(includeHard && activeCheckedHardList.length > 0) && (
                      <> • Studying only your chosen verses</>
                    )}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    sound.tap();
                    setStep(1);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-parchment-300 text-xs font-bold text-ink-800 hover:bg-parchment-100 transition flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={handleSaveCourse}
                  className="flex-1 py-2.5 px-4 rounded-xl btn-brass font-black text-xs uppercase tracking-wider shadow-sm flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{initialCourse ? 'Save Course Changes' : 'Create & Start Course'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
