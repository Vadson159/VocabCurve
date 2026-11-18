import { useState, useEffect, useMemo } from 'react';
import { apiFsReadJson } from '../apiClient';

export type RawExample = string | { text: string; source?: string };

export interface AnalysisResult {
  meta: {
    source: string;
    language: string;
    totalSections: number;
    totalWords?: number;
    totalTokens: number;
    totalUniqueStems: number;
    stemmer: string;
  };
  sections: Array<{
    index: number;
    title: string;
    totalTokens: number;
    uniqueStems: number;
    newStems: number;
    cumulativeUniqueStems: number;
    newWords: string[];
    newStemKeys?: string[];
  }>;
  vocabulary: Array<{
    stem: string;
    article?: string;
    displayForm: string;
    forms: Record<string, number>;
    totalCount: number;
    sections: number[];
    pos?: 'Noun' | 'Verb' | 'Adjective' | 'Other';
    examples?: RawExample[];
  }>;
  frequencyDistribution: Array<{
    minOccurrences: number;
    stemCount: number;
    percentage: number;
  }>;
}

const analysisCache = new Map<string, AnalysisResult>();
const MAX_CACHED_ANALYSES = 4;
const invalidationListeners = new Set<() => void>();

function normalizeKey(sourceFile: string): string {
  return sourceFile.split('/').pop()?.split('\\').pop() || sourceFile;
}

function rememberAnalysis(key: string, value: AnalysisResult) {
  const norm = normalizeKey(key);
  analysisCache.delete(norm);
  analysisCache.set(norm, value);
  while (analysisCache.size > MAX_CACHED_ANALYSES) {
    const oldest = analysisCache.keys().next().value;
    if (oldest === undefined) break;
    analysisCache.delete(oldest);
  }
}

export function invalidateAnalysisCache(sourceFile?: string) {
  if (sourceFile) {
    analysisCache.delete(normalizeKey(sourceFile));
  } else {
    analysisCache.clear();
  }
  vocabPromiseCache.clear();
  invalidationListeners.forEach((fn) => fn());
}

export interface LexicometerVocabWord {
  stem: string;
  displayForm: string;
  article?: string;
  totalCount: number;
  pos?: string;
  forms: Record<string, number>;
  examples?: RawExample[];
  sections: number[];
  origin?: string;
}

const vocabPromiseCache = new Map<string, Promise<LexicometerVocabWord[]>>();

/**
 * Shared vocabulary loader for LexicometerView — reuses analysisCache so a text
 * already opened in Single Text Analysis is never downloaded/parsed twice.
 */
export function loadVocabFromFile(filePath: string): Promise<LexicometerVocabWord[]> {
  const norm = normalizeKey(filePath);
  const existing = vocabPromiseCache.get(norm);
  if (existing) return existing;

  const promise = (async (): Promise<LexicometerVocabWord[]> => {
    let raw = analysisCache.get(norm) ?? null;
    if (!raw) {
      const normalizedPath = filePath.replace(/^\.\/web\/public\//, 'cache/');
      raw = await apiFsReadJson<AnalysisResult>(normalizedPath);
      if (!raw && normalizedPath !== `cache/${norm}`) {
        raw = await apiFsReadJson<AnalysisResult>(`cache/${norm}`);
      }
      if (raw && raw.meta && raw.vocabulary) {
        rememberAnalysis(norm, raw);
      }
    }
    if (!raw?.vocabulary || !Array.isArray(raw.vocabulary)) {
      vocabPromiseCache.delete(norm);
      return [];
    }
    const origin = raw.meta?.source?.split('/').pop() || norm;
    return raw.vocabulary.map((v) => ({ ...v, origin }));
  })();

  vocabPromiseCache.set(norm, promise);
  return promise;
}

export function useAnalysisData(sourceFile: string = 'analysis.json') {
  const [data, setData] = useState<AnalysisResult | null>(() =>
    sourceFile ? analysisCache.get(normalizeKey(sourceFile)) ?? null : null,
  );
  const [loading, setLoading] = useState(() =>
    Boolean(sourceFile && !analysisCache.has(normalizeKey(sourceFile))),
  );
  const [error, setError] = useState<Error | null>(null);
  const [bustVersion, setBustVersion] = useState(0);

  useEffect(() => {
    const onInvalidate = () => setBustVersion((v) => v + 1);
    invalidationListeners.add(onInvalidate);
    return () => {
      invalidationListeners.delete(onInvalidate);
    };
  }, []);

  useEffect(() => {
    if (!sourceFile) {
      setData(null);
      setLoading(false);
      return;
    }

    const norm = normalizeKey(sourceFile);
    const cached = analysisCache.get(norm);
    if (cached) {
      setData(cached);
      setError(null);
      setLoading(false);
      return;
    }

    let alive = true;
    setLoading(true);

    const load = async () => {
      const direct = await apiFsReadJson<AnalysisResult>(`cache/${norm}`);
      if (!alive) return;
      if (direct && direct.meta && direct.vocabulary) {
        rememberAnalysis(norm, direct);
        setData(direct);
        setError(null);
        setLoading(false);
        return;
      }

      const isHttp = window.location.protocol.startsWith('http');
      const suffix = isHttp ? `?t=${Date.now()}` : '';
      const res = await fetch(`${sourceFile}${suffix}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load data');
      const text = await res.text();
      if (!alive) return;
      if (text.trim().startsWith('<')) {
        throw new Error('Analysis data not found (received HTML instead of JSON). Make sure you have analyzed a text first.');
      }
      const json = JSON.parse(text);
      if (!alive) return;
      rememberAnalysis(norm, json);
      setData(json);
      setError(null);
      setLoading(false);
    };

    load().catch((err) => {
      if (!alive) return;
      setError(err);
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [sourceFile, bustVersion]);

  return { data, loading, error };
}

export function useFilteredSections(data: AnalysisResult | null, threshold: number) {
  return useMemo(() => {
    if (!data) return [];
    if (threshold <= 1) return data.sections;

    const stemsBySection = new Map<number, string[]>();
    for (const v of data.vocabulary) {
      if (v.totalCount < threshold) continue;
      for (const idx of v.sections) {
        let bucket = stemsBySection.get(idx);
        if (!bucket) {
          bucket = [];
          stemsBySection.set(idx, bucket);
        }
        bucket.push(v.stem);
      }
    }

    const seenStems = new Set<string>();
    let cumulative = 0;

    return data.sections.map((section) => {
      const newWords: string[] = [];
      const bucket = stemsBySection.get(section.index);
      if (bucket) {
        for (const stem of bucket) {
          if (!seenStems.has(stem)) {
            seenStems.add(stem);
            newWords.push(stem);
          }
        }
      }

      cumulative += newWords.length;

      return {
        ...section,
        newStems: newWords.length,
        cumulativeUniqueStems: cumulative,
        newWords,
        newStemKeys: newWords,
      };
    });
  }, [data, threshold]);
}
