// Word-by-word phrase chunking and 3+ consecutive word freezing engine (Duolingo-style)

export const MIN_FREEZE_RUN = 3;

// Fisher-Yates shuffle that guarantees rearrangement when array length >= 2
export function shuffleArray(arr) {
  if (!arr || arr.length <= 1) return arr ? [...arr] : [];
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  if (result.length >= 2 && result.every((item, idx) => item === arr[idx])) {
    const tmp = result[0];
    result[0] = result[1];
    result[1] = tmp;
  }
  return result;
}

export function tokenizeVerseText(verseText) {
  if (!verseText || typeof verseText !== 'string') return [];
  const rawTokens = verseText
    .replace(/[\u201C\u201D"]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  return rawTokens
    .map((raw) => ({
      raw,
      clean: raw.replace(/[.,;:!?—()[\]]/g, '').trim()
    }))
    .filter((pair) => pair.clean.length > 0);
}

/**
 * Splits a verse into the requested chunk mode while preserving original KJV
 * punctuation on prefixText / suffixText and returning clean targetWords for assembly.
 *
 * Supported modes:
 * - 'first_third'  (opening part)
 * - 'second_third' (middle part)
 * - 'last_third'   (closing part)
 * - 'first_half'   (first half)
 * - 'second_half'  (second half)
 * - 'full'         (entire verse)
 */
export function getVerseChunk(verseText, mode = 'full') {
  const pairs = tokenizeVerseText(verseText);
  const len = pairs.length;

  if (len <= 3 || mode === 'full') {
    return {
      targetWords: pairs.map((p) => p.clean),
      prefixText: '',
      suffixText: '',
      chunkMode: 'full',
      startIdx: 0,
      endIdx: len
    };
  }

  let startIdx = 0;
  let endIdx = len;

  if (mode === 'first_third' || mode === 'second_third' || mode === 'last_third') {
    const oneThird = Math.max(1, Math.round(len / 3));
    let twoThirds = Math.max(oneThird + 1, Math.round((len * 2) / 3));
    if (twoThirds >= len) twoThirds = len - 1;

    if (mode === 'first_third') {
      startIdx = 0;
      endIdx = oneThird;
    } else if (mode === 'second_third') {
      startIdx = oneThird;
      endIdx = twoThirds;
    } else {
      startIdx = twoThirds;
      endIdx = len;
    }
  } else if (mode === 'first_half' || mode === 'second_half') {
    const mid = Math.ceil(len / 2);
    if (mode === 'first_half') {
      startIdx = 0;
      endIdx = mid;
    } else {
      startIdx = mid;
      endIdx = len;
    }
  }

  const targetWords = pairs.slice(startIdx, endIdx).map((p) => p.clean);
  const prefixText = startIdx > 0 ? pairs.slice(0, startIdx).map((p) => p.raw).join(' ') : '';
  const suffixText = endIdx < len ? pairs.slice(endIdx).map((p) => p.raw).join(' ') : '';

  return {
    targetWords,
    prefixText,
    suffixText,
    chunkMode: mode,
    startIdx,
    endIdx
  };
}

/**
 * Aligns submittedWords against targetWords using order-preserving contiguous-run DP.
 * Every contiguous run of >= minRunLength (default 5) matching words in proper order
 * in that part of the verse is frozen for the next retry.
 *
 * Preserves previously frozen indices and guards against freezing 100% of targetWords
 * on an incorrect attempt (e.g. when an extra distractor word was inserted).
 */
export function computeFrozenIndices(
  targetWords,
  submittedWords,
  prevFrozenIndices = [],
  minRunLength = MIN_FREEZE_RUN
) {
  const M = targetWords.length;
  const K = submittedWords.length;
  const T = targetWords.map((w) => w.toLowerCase());
  const S = submittedWords.map((w) => w.toLowerCase());

  const isExactMatch = M === K && T.every((w, i) => w === S[i]);
  const prevSet = new Set(prevFrozenIndices.filter((idx) => idx >= 0 && idx < M));

  if (isExactMatch) {
    const allIndices = Array.from({ length: M }, (_, i) => i);
    return {
      frozenIndices: allIndices,
      matchedSubmittedIndices: Array.from({ length: K }, (_, i) => i),
      newlyFrozenCount: M - prevSet.size,
      frozenRuns: M > 0 ? [{ start: 0, end: M - 1 }] : [],
      isExactMatch: true
    };
  }

  // runLen[i][j] = length of exact contiguous match ending at T[i-1] and S[j-1]
  const runLen = Array.from({ length: M + 1 }, () => new Int16Array(K + 1));
  for (let i = 1; i <= M; i++) {
    for (let j = 1; j <= K; j++) {
      if (T[i - 1] === S[j - 1]) {
        runLen[i][j] = runLen[i - 1][j - 1] + 1;
      }
    }
  }

  // dp[i][j] = max target words covered by non-overlapping, order-preserving runs of length >= minRunLength
  const dp = Array.from({ length: M + 1 }, () => new Int16Array(K + 1));
  // choice encodes backtracking: 0 = none, 1 = up (skip T), 2 = left (skip S), >= 3 => run of length (choice - 2)
  const choice = Array.from({ length: M + 1 }, () => new Int16Array(K + 1));

  for (let i = 1; i <= M; i++) {
    for (let j = 1; j <= K; j++) {
      let best = dp[i - 1][j];
      let bestChoice = 1; // up

      if (dp[i][j - 1] > best) {
        best = dp[i][j - 1];
        bestChoice = 2; // left
      }

      const maxL = runLen[i][j];
      if (maxL >= minRunLength) {
        for (let L = minRunLength; L <= maxL; L++) {
          const cand = dp[i - L][j - L] + L;
          if (cand > best || (cand === best && bestChoice < 3)) {
            best = cand;
            bestChoice = L + 2;
          }
        }
      }

      dp[i][j] = best;
      choice[i][j] = bestChoice;
    }
  }

  // Backtrack to retrieve matched runs
  const matchedRuns = [];
  let ci = M;
  let cj = K;
  while (ci > 0 && cj > 0) {
    const ch = choice[ci][cj];
    if (ch >= 3) {
      const L = ch - 2;
      matchedRuns.push({
        tStart: ci - L,
        tEnd: ci - 1,
        sStart: cj - L,
        sEnd: cj - 1,
        len: L
      });
      ci -= L;
      cj -= L;
    } else if (ch === 1) {
      ci -= 1;
    } else if (ch === 2) {
      cj -= 1;
    } else {
      break;
    }
  }
  matchedRuns.reverse();

  const frozenSet = new Set(prevSet);
  const matchedSubSet = new Set();
  for (const run of matchedRuns) {
    for (let idx = run.tStart; idx <= run.tEnd; idx++) {
      frozenSet.add(idx);
    }
    for (let sIdx = run.sStart; sIdx <= run.sEnd; sIdx++) {
      matchedSubSet.add(sIdx);
    }
  }

  // Guard: If the attempt was wrong (e.g., an extra distractor was inserted between two 5+ runs
  // or at the very beginning/end), never freeze 100% of targetWords so the retry isn't empty.
  if (frozenSet.size === M && M > 0) {
    let unfroze = false;
    for (let r = 0; r < matchedRuns.length - 1; r++) {
      const curr = matchedRuns[r];
      const next = matchedRuns[r + 1];
      if (next.sStart > curr.sEnd + 1) {
        // Extra word(s) inserted between curr and next
        if (!prevSet.has(next.tStart)) {
          frozenSet.delete(next.tStart);
          unfroze = true;
        } else if (!prevSet.has(curr.tEnd)) {
          frozenSet.delete(curr.tEnd);
          unfroze = true;
        }
      }
    }
    if (!unfroze && matchedRuns.length > 0) {
      const first = matchedRuns[0];
      const last = matchedRuns[matchedRuns.length - 1];
      if (first.sStart > 0 && !prevSet.has(first.tStart)) {
        frozenSet.delete(first.tStart);
        unfroze = true;
      } else if (last.sEnd < K - 1 && !prevSet.has(last.tEnd)) {
        frozenSet.delete(last.tEnd);
        unfroze = true;
      }
    }
    if (!unfroze) {
      // Ultimate fallback: unfreeze last index not already previously frozen (or last index)
      for (let idx = M - 1; idx >= 0; idx--) {
        if (!prevSet.has(idx)) {
          frozenSet.delete(idx);
          unfroze = true;
          break;
        }
      }
      if (!unfroze) frozenSet.delete(M - 1);
    }
  }

  const frozenIndices = Array.from(frozenSet).sort((a, b) => a - b);

  // Merge contiguous frozen indices into runs for UI rendering
  const frozenRuns = [];
  for (const idx of frozenIndices) {
    const last = frozenRuns[frozenRuns.length - 1];
    if (last && idx === last.end + 1) {
      last.end = idx;
    } else {
      frozenRuns.push({ start: idx, end: idx });
    }
  }

  const newlyFrozenCount = frozenIndices.filter((idx) => !prevSet.has(idx)).length;

  return {
    frozenIndices,
    matchedSubmittedIndices: Array.from(matchedSubSet).sort((a, b) => a - b),
    newlyFrozenCount,
    frozenRuns,
    isExactMatch: false
  };
}

/**
 * Converts targetWords + frozenIndices into an alternating sequence of:
 * - { type: 'frozen', id, start, end, words, text } (joined Duolingo-style locked text)
 * - { type: 'gap', id, start, end, expectedCount } (blank space where user drops tiles)
 */
export function buildSegments(targetWords, frozenIndices = []) {
  const M = targetWords.length;
  if (M === 0) return [];
  const frozenSet = new Set(frozenIndices);
  const segments = [];

  let i = 0;
  while (i < M) {
    const isFrozen = frozenSet.has(i);
    const start = i;
    while (i < M && frozenSet.has(i) === isFrozen) {
      i++;
    }
    const end = i - 1;
    if (isFrozen) {
      const words = targetWords.slice(start, end + 1);
      segments.push({
        type: 'frozen',
        id: `frozen-${start}-${end}`,
        start,
        end,
        words,
        text: words.join(' ')
      });
    } else {
      segments.push({
        type: 'gap',
        id: `gap-${start}-${end}`,
        start,
        end,
        expectedCount: end - start + 1
      });
    }
  }

  return segments;
}

/**
 * Builds the shuffled word bank tiles for a word-by-word phrase/verse drill.
 * Frozen words are REMOVED from the word bank so only remaining needed words + distractors appear.
 */
export function buildWordBankTiles(targetWords, frozenIndices = [], rawVerses = []) {
  const frozenSet = new Set(frozenIndices);
  const remainingTargetWords = targetWords.filter((_, idx) => !frozenSet.has(idx));
  const lowerAllTargets = new Set(targetWords.map((w) => w.toLowerCase()));

  const otherWords = (rawVerses || [])
    .flatMap((v) => (v?.text || '').replace(/[\u201C\u201D",.;:!?—()[\]]/g, '').split(/\s+/))
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !lowerAllTargets.has(w.toLowerCase()));

  const bibleFallbacks = [
    'grace', 'faith', 'righteousness', 'glory', 'Christ', 'Lord', 'God',
    'everlasting', 'mercy', 'peace', 'saved', 'heart', 'spirit', 'truth',
    'light', 'love', 'hope', 'life', 'unto', 'shall', 'behold', 'power',
    'holy', 'commandment', 'works', 'gospel', 'blood'
  ].filter((w) => !lowerAllTargets.has(w.toLowerCase()));

  const combinedPool = Array.from(new Set([...otherWords, ...bibleFallbacks]));
  const distractorCount = remainingTargetWords.length <= 2 ? 2 : 3;
  const pickedDistractors = shuffleArray(combinedPool).slice(0, distractorCount);

  const targetTiles = remainingTargetWords.map((word, idx) => ({
    id: `tile-${idx}-${word}-${Math.random().toString(36).slice(2, 6)}`,
    word,
    isUsed: false,
    isDistractor: false
  }));

  const distractorTiles = pickedDistractors.map((word, idx) => ({
    id: `distractor-${idx}-${word}-${Math.random().toString(36).slice(2, 6)}`,
    word,
    isUsed: false,
    isDistractor: true
  }));

  let shuffledTiles = shuffleArray([...targetTiles, ...distractorTiles]);
  if (
    targetTiles.length >= 2 &&
    shuffledTiles[0].word === targetTiles[0].word &&
    shuffledTiles[1].word === targetTiles[1].word
  ) {
    shuffledTiles = shuffleArray(shuffledTiles);
  }

  return shuffledTiles;
}

function formatWordList(words, maxShow = 4) {
  if (!words || words.length === 0) return '';
  const shown = words.slice(0, maxShow).map((w) => `"${w}"`).join(', ');
  if (words.length > maxShow) {
    return `${shown} (+${words.length - maxShow} more)`;
  }
  return shown;
}

/**
 * Produces specific human-readable error messages for an incorrect word_scramble submission:
 * - Wrong / extra words that don't belong
 * - Missing words
 * - Words placed out of order
 */
export function analyzeWordScrambleError(
  targetWords,
  submittedWords,
  frozenIndices = [],
  matchedSubmittedIndices = []
) {
  const frozenSet = new Set(frozenIndices);
  const matchedSubSet = new Set(matchedSubmittedIndices);

  const unmatchedTargets = [];
  for (let i = 0; i < targetWords.length; i++) {
    if (!frozenSet.has(i)) unmatchedTargets.push(targetWords[i]);
  }

  const unmatchedSubmitted = [];
  for (let j = 0; j < submittedWords.length; j++) {
    if (!matchedSubSet.has(j)) unmatchedSubmitted.push(submittedWords[j]);
  }

  // Count multisets (case-insensitive)
  const targetCounts = new Map();
  for (const w of unmatchedTargets) {
    const key = w.toLowerCase();
    targetCounts.set(key, (targetCounts.get(key) || 0) + 1);
  }

  const subCounts = new Map();
  for (const w of unmatchedSubmitted) {
    const key = w.toLowerCase();
    subCounts.set(key, (subCounts.get(key) || 0) + 1);
  }

  const missingWords = [];
  const tempSubCounts = new Map(subCounts);
  for (const w of unmatchedTargets) {
    const key = w.toLowerCase();
    const avail = tempSubCounts.get(key) || 0;
    if (avail > 0) {
      tempSubCounts.set(key, avail - 1);
    } else {
      missingWords.push(w);
    }
  }

  const wrongWords = [];
  const outOfOrderWords = [];
  const tempTargetCounts = new Map(targetCounts);
  for (const w of unmatchedSubmitted) {
    const key = w.toLowerCase();
    const avail = tempTargetCounts.get(key) || 0;
    if (avail > 0) {
      tempTargetCounts.set(key, avail - 1);
      outOfOrderWords.push(w);
    } else {
      wrongWords.push(w);
    }
  }

  const errors = [];
  if (wrongWords.length > 0) {
    errors.push(`Wrong word${wrongWords.length > 1 ? 's' : ''} used: ${formatWordList(wrongWords)}`);
  }
  if (missingWords.length > 0) {
    errors.push(`Missing word${missingWords.length > 1 ? 's' : ''}: ${formatWordList(missingWords)}`);
  }
  if (outOfOrderWords.length > 0) {
    errors.push(`Words out of order: ${formatWordList(outOfOrderWords)}`);
  }
  if (errors.length === 0) {
    errors.push('Words are not in the exact KJV order.');
  }

  return {
    wrongWords,
    missingWords,
    outOfOrderWords,
    errors
  };
}

export function calculateWordScrambleAccuracy(targetWords, submittedWords) {
  const target = Array.isArray(targetWords) ? targetWords : [];
  const submitted = Array.isArray(submittedWords) ? submittedWords : [];
  const M = target.length;
  const K = submitted.length;

  if (M === 0) {
    return { scoreRatio: 1, matchedWords: 0, totalWords: 0, percent: 100 };
  }
  if (K === 0) {
    return { scoreRatio: 0, matchedWords: 0, totalWords: M, percent: 0 };
  }

  const T = target.map((w) => String(w || '').toLowerCase());
  const S = submitted.map((w) => String(w || '').toLowerCase());
  const isExact = M === K && T.every((w, i) => w === S[i]);
  if (isExact) {
    return { scoreRatio: 1, matchedWords: M, totalWords: M, percent: 100 };
  }

  // LCS length counts words matched in the right relative order without collapsing to 0 on a single omission
  const dp = Array.from({ length: M + 1 }, () => new Int16Array(K + 1));
  for (let i = 1; i <= M; i++) {
    for (let j = 1; j <= K; j++) {
      if (T[i - 1] === S[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
      }
    }
  }

  const lcsMatched = dp[M][K];
  const denominator = Math.max(M, K);
  const rawRatio = denominator > 0 ? lcsMatched / denominator : 0;
  // An incorrect answer should never round up to 100%
  const scoreRatio = Math.min(0.99, Math.max(0, rawRatio));
  const percent = Math.min(99, Math.round(scoreRatio * 100));

  return {
    scoreRatio,
    matchedWords: lcsMatched,
    totalWords: denominator,
    percent
  };
}

/**
 * Exact full-verse grading and LCS-based error analysis for first-letter recitation.
 * Requires ALL words' first letters to match in exact order (never partial prefix).
 */
export function analyzeRecitationError(recitationWords, rawInput) {
  const cleanInput = (rawInput || '').replace(/[^a-zA-Z]/g, '').toLowerCase();
  const targetLetters = recitationWords.map((w) => w.letter);
  const typedLetters = cleanInput.split('');
  const N = targetLetters.length;
  const K = typedLetters.length;

  const isExactMatch = N === K && targetLetters.every((ch, i) => ch === typedLetters[i]);
  if (isExactMatch) {
    return {
      isExactMatch: true,
      matchedWordIndices: Array.from({ length: N }, (_, i) => i),
      missedWordIndices: [],
      scoreRatio: 1,
      matchedWords: N,
      totalWords: N,
      percent: 100,
      errors: []
    };
  }

  // 1. Greedily match exact prefix & suffix first so contiguous runs like "Father" vs "from" stay natural
  let prefixLen = 0;
  while (prefixLen < N && prefixLen < K && targetLetters[prefixLen] === typedLetters[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  while (
    suffixLen < N - prefixLen &&
    suffixLen < K - prefixLen &&
    targetLetters[N - 1 - suffixLen] === typedLetters[K - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const matchedWordIndices = [];
  for (let i = 0; i < prefixLen; i++) matchedWordIndices.push(i);

  // 2. LCS alignment on the remaining middle slice
  const midTStart = prefixLen;
  const midTEnd = N - suffixLen;
  const midSStart = prefixLen;
  const midSEnd = K - suffixLen;
  const midN = midTEnd - midTStart;
  const midK = midSEnd - midSStart;

  if (midN > 0 && midK > 0) {
    const dp = Array.from({ length: midN + 1 }, () => new Int16Array(midK + 1));
    for (let i = 1; i <= midN; i++) {
      for (let j = 1; j <= midK; j++) {
        if (targetLetters[midTStart + i - 1] === typedLetters[midSStart + j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
        }
      }
    }

    const midMatched = [];
    let ci = midN;
    let cj = midK;
    while (ci > 0 && cj > 0) {
      if (targetLetters[midTStart + ci - 1] === typedLetters[midSStart + cj - 1]) {
        midMatched.push(midTStart + ci - 1);
        ci--;
        cj--;
      } else if (dp[ci - 1][cj] >= dp[ci][cj - 1]) {
        ci--;
      } else {
        cj--;
      }
    }
    midMatched.reverse();
    matchedWordIndices.push(...midMatched);
  }

  for (let i = N - suffixLen; i < N; i++) matchedWordIndices.push(i);

  const matchedSet = new Set(matchedWordIndices);
  const missedWordIndices = [];
  const missedWords = [];
  for (let i = 0; i < N; i++) {
    if (!matchedSet.has(i)) {
      missedWordIndices.push(i);
      missedWords.push(recitationWords[i].clean);
    }
  }

  const errors = [];
  if (K < N) {
    errors.push(`Typed ${K} of ${N} letters (${N - K} missing).`);
  } else if (K > N) {
    errors.push(`Typed ${K} of ${N} letters (${K - N} extra).`);
  } else {
    const mismatchCount = targetLetters.filter((ch, i) => ch !== typedLetters[i]).length;
    errors.push(`Typed ${K} of ${N} letters, but ${mismatchCount} ${mismatchCount === 1 ? 'letter was' : 'letters were'} wrong.`);
  }

  if (missedWords.length > 0) {
    errors.push(`Missed / wrong word${missedWords.length > 1 ? 's' : ''}: ${formatWordList(missedWords, 5)}`);
  }

  const denominator = Math.max(N, K, 1);
  const rawRatio = matchedWordIndices.length / denominator;
  const scoreRatio = Math.min(0.99, Math.max(0, rawRatio));
  const percent = Math.min(99, Math.round(scoreRatio * 100));

  return {
    isExactMatch: false,
    matchedWordIndices,
    missedWordIndices,
    scoreRatio,
    matchedWords: matchedWordIndices.length,
    totalWords: denominator,
    percent,
    errors
  };
}
