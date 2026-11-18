import { toIsoLang } from './languageRules';

const wordTranslationCache = new Map<string, string>();
const inFlightWords = new Set<string>();

export interface YandexLookupResult {
  mainTranslation: string | null;
  stemTranslation: string | null;
  synonyms: { word: string; translation?: string }[];
  error: string | null;
}

const yandexCache = new Map<string, YandexLookupResult>();

function makeWordKey(srcLang: string, tgtLang: string, text: string): string {
  return `${toIsoLang(srcLang)}|${toIsoLang(tgtLang)}|${text.trim().toLowerCase()}`;
}

export function getCachedWordTranslation(
  srcLang: string,
  tgtLang: string,
  text: string,
): string | undefined {
  return wordTranslationCache.get(makeWordKey(srcLang, tgtLang, text));
}

export function clearFrontendTranslationCache() {
  wordTranslationCache.clear();
  inFlightWords.clear();
  yandexCache.clear();
}

/**
 * Batch-translate words through the backend, sharing results across
 * VocabularyView, LexicometerView, Panel4, WordDetailPanel, and AnkiExportUI.
 */
export async function fetchBatchWordTranslations(
  words: string[],
  srcLang: string,
  tgtLang: string,
): Promise<Record<string, string>> {
  const srcIso = toIsoLang(srcLang);
  const tgtIso = toIsoLang(tgtLang);
  const out: Record<string, string> = {};

  if (srcIso === tgtIso) {
    for (const w of words) out[w] = w;
    return out;
  }

  const pending: string[] = [];
  const pendingKeys: string[] = [];
  const seen = new Set<string>();

  for (const raw of words) {
    if (!raw) continue;
    const key = makeWordKey(srcIso, tgtIso, raw);
    const hit = wordTranslationCache.get(key);
    if (hit !== undefined) {
      out[raw] = hit;
      continue;
    }
    if (seen.has(key) || inFlightWords.has(key)) continue;
    seen.add(key);
    inFlightWords.add(key);
    pending.push(raw);
    pendingKeys.push(key);
  }

  if (pending.length === 0) return out;

  try {
    const res = await fetch('http://localhost:8000/api/translate/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentences: pending,
        src_lang: srcIso,
        tgt_lang: tgtIso,
        is_word: true,
      }),
    });
    const json = await res.json();
    if (res.ok && json.status === 'success' && Array.isArray(json.translations)) {
      for (let i = 0; i < pending.length; i++) {
        const val = json.translations[i];
        if (val) {
          const normalized = String(val).trim();
          wordTranslationCache.set(pendingKeys[i], normalized);
          out[pending[i]] = normalized;
        }
      }
    }
  } catch {
    // Allow retry on next scroll/open
  } finally {
    for (const k of pendingKeys) inFlightWords.delete(k);
  }

  // Fill any duplicate words in input from cache
  for (const raw of words) {
    if (!out[raw]) {
      const hit = wordTranslationCache.get(makeWordKey(srcIso, tgtIso, raw));
      if (hit) out[raw] = hit;
    }
  }

  return out;
}

/**
 * Look up dictionary translation + synonyms via Yandex Dictionary if configured,
 * otherwise seamlessly fall back to Groq dictionary translation via backend.
 */
export async function lookupWordDetails(
  displayForm: string,
  stem: string,
  srcLang: string,
  tgtLang: string,
  yandexApiKey?: string,
): Promise<YandexLookupResult> {
  const srcIso = toIsoLang(srcLang);
  const tgtIso = toIsoLang(tgtLang);
  const trText = displayForm || stem;
  const cacheKey = `${yandexApiKey ? 'ydx' : 'groq'}|${srcIso}|${tgtIso}|${trText.toLowerCase()}|${stem.toLowerCase()}`;

  const cached = yandexCache.get(cacheKey);
  if (cached) return cached;

  if (yandexApiKey) {
    try {
      const url = `https://dictionary.yandex.net/api/v1/dicservice.json/lookup?key=${encodeURIComponent(yandexApiKey)}&lang=${srcIso}-${tgtIso}&text=${encodeURIComponent(trText)}`;
      const res = await fetch(url);
      const json = await res.json();

      const newSynonyms: { word: string; translation: string }[] = [];
      const seenSyn = new Set<string>();
      let mainTr: string | null = null;

      if (Array.isArray(json.def) && json.def.length > 0) {
        for (const def of json.def) {
          if (Array.isArray(def.tr) && def.tr.length > 0) {
            if (!mainTr) mainTr = def.tr[0].text;
            for (const trItem of def.tr) {
              if (Array.isArray(trItem.mean)) {
                for (const mItem of trItem.mean) {
                  if (mItem.text && !seenSyn.has(mItem.text)) {
                    seenSyn.add(mItem.text);
                    newSynonyms.push({ word: mItem.text, translation: trItem.text });
                  }
                }
              }
            }
          }
        }
      }

      let stemTr: string | null = null;
      if (stem && stem.toLowerCase() !== trText.toLowerCase()) {
        const stemUrl = `https://dictionary.yandex.net/api/v1/dicservice.json/lookup?key=${encodeURIComponent(yandexApiKey)}&lang=${srcIso}-${tgtIso}&text=${encodeURIComponent(stem)}`;
        const sRes = await fetch(stemUrl);
        const sJson = await sRes.json();
        if (sJson.def?.[0]?.tr?.[0]?.text) {
          stemTr = sJson.def[0].tr[0].text;
        }
      }

      // If Yandex didn't know a rare inflected form, fall back to Groq for mainTr
      if (!mainTr && srcIso !== tgtIso) {
        const fallback = await fetchSingleGroqWord(trText, srcIso, tgtIso);
        if (fallback) mainTr = fallback;
      }

      if (mainTr) {
        wordTranslationCache.set(makeWordKey(srcIso, tgtIso, trText), mainTr);
      }

      const result: YandexLookupResult = {
        mainTranslation: mainTr,
        stemTranslation: stemTr,
        synonyms: newSynonyms.slice(0, 10),
        error: null,
      };
      yandexCache.set(cacheKey, result);
      return result;
    } catch {
      // Fall through to Groq backend fallback if Yandex request fails
    }
  }

  // Groq backend fallback when Yandex API key is not configured
  if (srcIso === tgtIso) {
    return { mainTranslation: trText, stemTranslation: null, synonyms: [], error: null };
  }

  const mainTr = await fetchSingleGroqWord(trText, srcIso, tgtIso);
  let stemTr: string | null = null;
  if (stem && stem.toLowerCase() !== trText.toLowerCase()) {
    stemTr = await fetchSingleGroqWord(stem, srcIso, tgtIso);
  }

  if (!mainTr) {
    return {
      mainTranslation: null,
      stemTranslation: null,
      synonyms: [],
      error: tgtIso === 'ru' ? 'Перевод недоступен (проверьте Groq/Yandex ключ в настройках)' : 'Translation unavailable (check Groq/Yandex key in Settings)',
    };
  }

  const result: YandexLookupResult = {
    mainTranslation: mainTr,
    stemTranslation: stemTr,
    synonyms: [],
    error: null,
  };
  yandexCache.set(cacheKey, result);
  return result;
}

async function fetchSingleGroqWord(word: string, srcIso: string, tgtIso: string): Promise<string | null> {
  const key = makeWordKey(srcIso, tgtIso, word);
  const hit = wordTranslationCache.get(key);
  if (hit) return hit;

  try {
    const res = await fetch('http://localhost:8000/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentence: word,
        src_lang: srcIso,
        tgt_lang: tgtIso,
        is_word: true,
      }),
    });
    const json = await res.json();
    if (res.ok && json.status === 'success' && json.translation) {
      const val = String(json.translation).trim();
      wordTranslationCache.set(key, val);
      return val;
    }
  } catch {}
  return null;
}
