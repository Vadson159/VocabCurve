import { useState, useEffect, useCallback } from 'react';
import { apiFsReadJson } from '../apiClient';
import type { RawExample } from './useAnalysisData';

export interface ComparisonResult {
  texts: Array<{
    id: string;
    label: string;
    totalTokens: number;
    totalUniqueStems: number;
    sections: number;
    topWords: Array<{ displayForm: string; count: number }>;
    curve: Array<{ section: number; newStems: number; cumulative: number }>;
  }>;
  coverage: Array<{
    sourceId: string;
    sourceLabel: string;
    targetId: string;
    targetLabel: string;
    targetTotalStems: number;
    coveredStems: number;
    coveragePercent: number;
    bridgeWords: Array<{ displayForm: string; stem: string; countInTarget: number }>;
    bridgeWordsTotal: number;
  }>;
  cumulativeLadder: {
    steps: Array<{
      id: string;
      label: string;
      stemsAdded: number;
      cumulativeStems: number;
      coverageOfNext: number | null;
    }>;
    finalVocabulary: number;
  };
  globalDictionary: Record<string, {
    stem: string;
    article?: string;
    displayForm: string;
    forms: Record<string, number>;
    totalCount: number;
    pos: string;
    examples: RawExample[];
    sections: Array<{ sourceId: string; indexes: number[] }>;
  }>;
}

let cachedData: ComparisonResult | null = null;
let inFlight: Promise<ComparisonResult | null> | null = null;
const subscribers = new Set<(d: ComparisonResult | null) => void>();

export function clearComparisonCache() {
  cachedData = null;
  inFlight = null;
  subscribers.forEach((fn) => fn(null));
}

async function loadComparison(): Promise<ComparisonResult | null> {
  const fromCache = await apiFsReadJson<ComparisonResult>('cache/comparison.json');
  if (fromCache) return fromCache;

  const legacy = await apiFsReadJson<ComparisonResult>('web/public/comparison.json');
  if (legacy) return legacy;

  const res = await fetch(`cache/comparison.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load comparison data');
  const text = await res.text();
  if (text.trim().startsWith('<')) {
    throw new Error('Comparison data not found (received HTML format).');
  }
  return JSON.parse(text);
}

function fetchShared(force: boolean): Promise<ComparisonResult | null> {
  if (force) {
    cachedData = null;
    inFlight = null;
  }
  if (cachedData) return Promise.resolve(cachedData);
  if (inFlight) return inFlight;

  inFlight = loadComparison()
    .then((data) => {
      cachedData = data;
      inFlight = null;
      subscribers.forEach((fn) => fn(data));
      return data;
    })
    .catch((err) => {
      inFlight = null;
      throw err;
    });
  return inFlight;
}

export function useComparisonData() {
  const [data, setData] = useState<ComparisonResult | null>(cachedData);
  const [loading, setLoading] = useState(!cachedData);
  const [error, setError] = useState<Error | null>(null);

  const fetchData = useCallback(async (force = true) => {
    setLoading(true);
    try {
      const result = await fetchShared(force);
      setData(result);
      setError(null);
    } catch (err: any) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;

    const onUpdate = (d: ComparisonResult | null) => {
      if (alive) setData(d);
    };
    subscribers.add(onUpdate);

    if (cachedData) {
      setData(cachedData);
      setLoading(false);
    } else {
      fetchShared(false)
        .then((result) => {
          if (alive) {
            setData(result);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (alive) {
            setError(err);
            setLoading(false);
          }
        });
    }

    return () => {
      alive = false;
      subscribers.delete(onUpdate);
    };
  }, []);

  return { data, loading, error, refetch: fetchData };
}
