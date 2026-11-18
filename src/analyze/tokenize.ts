import { getStopWords } from "./stop-words.js";

export interface TokenizeOptions {
  minWordLength: number;
  filterStopWords: boolean;
  language: string;
}

export interface TokenizeResult {
  tokens: string[];
  rawWordCount: number;
  originalForms: Map<string, string>;
}

const WHITESPACE_RE = /[\s\n]+/;
const HAS_LETTER_RE = /\p{L}/u;
const SCRIPT_LATIN_RE = /\p{Script=Latin}/u;
const SCRIPT_CYRILLIC_RE = /\p{Script=Cyrillic}/u;
const LEAD_NON_LETTER_RE = /^[^\p{L}]+/u;
const TRAIL_NON_LETTER_RE = /[^\p{L}]+$/u;

export function tokenize(text: string, options: TokenizeOptions): TokenizeResult {
  const isCyrillic = options.language === 'ru' || options.language === 'russian';
  const forbiddenScriptRe = isCyrillic ? SCRIPT_LATIN_RE : SCRIPT_CYRILLIC_RE;
  const stopWords = options.filterStopWords ? getStopWords(options.language) : null;
  const minLen = options.minWordLength;

  const rawParts = text.split(WHITESPACE_RE);
  const tokens: string[] = [];
  const capCounts = new Map<string, number>();
  const lowerCounts = new Map<string, number>();
  const firstCapForm = new Map<string, string>();
  let rawWordCount = 0;

  // Single pass over raw whitespace-separated tokens instead of 6 chained array
  // allocations and 3 separate scans.
  for (let i = 0; i < rawParts.length; i++) {
    const raw = rawParts[i];
    if (!raw) continue;

    const word = raw.replace(LEAD_NON_LETTER_RE, "").replace(TRAIL_NON_LETTER_RE, "");
    if (word.length === 0) continue;
    if (!HAS_LETTER_RE.test(word) || forbiddenScriptRe.test(word)) continue;

    rawWordCount++;

    const lower = word.toLowerCase();
    const firstChar = word[0];
    if (firstChar !== firstChar.toLowerCase()) {
      capCounts.set(lower, (capCounts.get(lower) ?? 0) + 1);
      if (!firstCapForm.has(lower)) {
        firstCapForm.set(lower, word);
      }
    } else {
      lowerCounts.set(lower, (lowerCounts.get(lower) ?? 0) + 1);
    }

    if (lower.length >= minLen && (!stopWords || !stopWords.has(lower))) {
      tokens.push(lower);
    }
  }

  const originalForms = new Map<string, string>();
  for (const [lower, capCount] of capCounts) {
    const lowerCount = lowerCounts.get(lower) ?? 0;
    if (capCount > lowerCount) {
      originalForms.set(lower, firstCapForm.get(lower)!);
    } else {
      originalForms.set(lower, lower);
    }
  }
  for (const lower of lowerCounts.keys()) {
    if (!originalForms.has(lower)) {
      originalForms.set(lower, lower);
    }
  }

  return { tokens, rawWordCount, originalForms };
}
