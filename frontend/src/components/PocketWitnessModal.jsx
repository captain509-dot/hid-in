import React, { useState, useEffect } from 'react';
import { X, Search, Copy, Check, ExternalLink, ShieldCheck } from 'lucide-react';
import { api } from '../api';

export default function PocketWitnessModal({ isOpen, onClose }) {
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [activeCategory, setActiveCategory] = useState('All');

  useEffect(() => {
    if (isOpen) {
      api.getPocketWitness()
        .then(data => setCategories(data))
        .catch(err => console.error(err));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopy = (verse) => {
    const textToCopy = `"${verse.text}" — ${verse.reference} (KJV)`;
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(verse.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const allVerses = categories.flatMap(c => c.verses.map(v => ({ ...v, category: c.topic })));
  const filtered = allVerses.filter(v => {
    const matchCategory = activeCategory === 'All' || v.category === activeCategory;
    const matchSearch = !search || 
      v.reference.toLowerCase().includes(search.toLowerCase()) || 
      v.text.toLowerCase().includes(search.toLowerCase()) ||
      v.topic.toLowerCase().includes(search.toLowerCase());
    return matchCategory && matchSearch;
  });

  const categoryNames = ['All', ...categories.map(c => c.topic)];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-xl h-[88vh] sm:h-[82vh] rounded-t-3xl sm:rounded-2xl flex flex-col shadow-2xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="bg-baptist-900 text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-yellow-400 text-baptist-950 rounded-xl font-black">
              ✝
            </div>
            <div>
              <h2 className="font-extrabold text-base leading-tight">Soulwinner's Pocket Witness</h2>
              <p className="text-xs text-baptist-200">Strictly King James Version Scriptures</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-white/80 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Topic Tabs */}
        <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search reference or phrase (e.g. sin, grace, heaven)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-baptist-500"
            />
          </div>

          {/* Quick topic pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {categoryNames.map(name => (
              <button
                key={name}
                onClick={() => setActiveCategory(name)}
                className={`text-xs px-2.5 py-1 rounded-full whitespace-nowrap font-medium transition ${
                  activeCategory === name
                    ? 'bg-baptist-700 text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>

        {/* Scripture List with Large Readable Text for Personal Witnessing */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm">
              No verses found matching your query.
            </div>
          ) : (
            filtered.map((verse) => (
              <div key={verse.id} className="pt-3 first:pt-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-extrabold text-baptist-800 text-sm">
                    {verse.reference}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-slate-100 text-slate-500 rounded-md">
                      {verse.topic}
                    </span>
                    <button
                      onClick={() => handleCopy(verse)}
                      title="Copy verse"
                      className="p-1.5 text-slate-400 hover:text-baptist-700 rounded-md transition"
                    >
                      {copiedId === verse.id ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
                <p className="text-slate-800 text-base sm:text-lg font-serif leading-relaxed italic bg-amber-50/40 p-3 rounded-xl border border-amber-100/60">
                  "{verse.text}"
                </p>
              </div>
            ))
          )}
        </div>

        {/* Footer info */}
        <div className="p-3 bg-slate-100 border-t border-slate-200 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Scripture Memory Reference • Pure King James Version</span>
        </div>
      </div>
    </div>
  );
}
