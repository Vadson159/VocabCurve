import fs from 'fs';
import path from 'path';

export interface MorphInfo {
  article?: string;
  pos?: 'Noun' | 'Verb' | 'Adjective' | 'Other';
}

const SUPPORTED_LANGS = new Set(['de', 'es', 'pl', 'ru', 'en']);

export async function enhanceGenders(nouns: string[], lang: string): Promise<Record<string, MorphInfo>> {
  const normalizedLang = lang.toLowerCase();
  if (!SUPPORTED_LANGS.has(normalizedLang)) return {};

  const cacheFile = path.resolve('cache', `morphology-${normalizedLang}.json`);
  let localCache: Record<string, MorphInfo> = {};

  if (fs.existsSync(cacheFile)) {
    try {
      localCache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch {}
  }

  const missingSet = new Set<string>();
  for (let i = 0; i < nouns.length; i++) {
    const lower = nouns[i].toLowerCase();
    if (!localCache[lower]) missingSet.add(lower);
  }

  if (missingSet.size > 0) {
    const missingWords = Array.from(missingSet);
    try {
      const res = await fetch('http://localhost:8000/api/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ words: missingWords, lang: normalizedLang }),
        signal: AbortSignal.timeout(30_000),
      });
      const json = await res.json();
      if (json.status === 'success' && json.data) {
        const data = json.data;
        for (const word of Object.keys(data)) {
          const entry = data[word];
          const info: MorphInfo = {};

          if (entry.pos === 'VERB' || entry.pos === 'AUX') info.pos = 'Verb';
          else if (entry.pos === 'NOUN' || entry.pos === 'PROPN') info.pos = 'Noun';
          else if (entry.pos === 'ADJ') info.pos = 'Adjective';
          else info.pos = 'Other';

          const gender = entry.gender;
          if (normalizedLang === 'de' && (entry.pos === 'NOUN' || entry.pos === 'PROPN')) {
            if (gender === 'Masc') info.article = 'der';
            else if (gender === 'Fem') info.article = 'die';
            else if (gender === 'Neut') info.article = 'das';
          } else if (normalizedLang === 'es' && (entry.pos === 'NOUN' || entry.pos === 'PROPN')) {
            if (gender === 'Masc') info.article = 'el';
            else if (gender === 'Fem') info.article = 'la';
          }

          localCache[word] = info;
        }

        const cacheDir = path.resolve('cache');
        if (!fs.existsSync(cacheDir)) {
          fs.mkdirSync(cacheDir, { recursive: true });
        }
        const tmpFile = `${cacheFile}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(localCache));
        fs.renameSync(tmpFile, cacheFile);
      }
    } catch {
      console.warn('Backend lookup skipped (local NLP server offline or timed out).');
    }
  }

  return localCache;
}
