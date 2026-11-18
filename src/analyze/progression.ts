import type { Document, SectionStats, FrequencyBucket } from "../types.js";
import type { SectionTokenData } from "./frequency.js";

export function buildProgression(
  doc: Document,
  sectionData: SectionTokenData[],
): SectionStats[] {
  const seenStems = new Set<string>();
  const stats: SectionStats[] = [];

  for (let i = 0; i < sectionData.length; i++) {
    const section = sectionData[i];
    const docSection = doc.sections[i];
    const newStems: string[] = [];

    for (const stem of section.stemmedTokens.keys()) {
      if (!seenStems.has(stem)) {
        newStems.push(stem);
        seenStems.add(stem);
      }
    }

    const newWords = newStems.map((stem) => {
      const tokens = section.stemmedTokens.get(stem)!;
      return mostFrequent(tokens);
    });

    stats.push({
      index: docSection.index,
      title: docSection.title,
      totalWords: section.rawWordCount,
      totalTokens: section.tokens.length,
      uniqueStems: section.stemmedTokens.size,
      newStems: newStems.length,
      cumulativeUniqueStems: seenStems.size,
      newWords,
      newStemKeys: newStems,
    });
  }

  return stats;
}

export function buildFrequencyDistribution(
  totalUniqueStems: number,
  vocabulary: { totalCount: number }[],
): FrequencyBucket[] {
  // Avoid Math.max(...spread) which overflows the V8 call stack above ~65k items.
  let maxCount = 0;
  for (let i = 0; i < vocabulary.length; i++) {
    if (vocabulary[i].totalCount > maxCount) {
      maxCount = vocabulary[i].totalCount;
    }
  }

  const baseThresholds = [1, 2, 3, 5, 10, 20, 50];
  const thresholds = baseThresholds.filter((t) => t <= maxCount || t === 1);

  if (thresholds[thresholds.length - 1] === 50) {
    let next = 100;
    while (next <= maxCount) {
      thresholds.push(next);
      const str = next.toString();
      if (str.startsWith("1")) {
        next *= 2; // 100 -> 200
      } else if (str.startsWith("2")) {
        next = next * 2.5; // 200 -> 500
      } else {
        next *= 2; // 500 -> 1000
      }
    }
  }

  // Single pass over vocabulary to populate all threshold buckets.
  const counts = new Array<number>(thresholds.length).fill(0);
  for (let i = 0; i < vocabulary.length; i++) {
    const c = vocabulary[i].totalCount;
    for (let t = 0; t < thresholds.length; t++) {
      if (c >= thresholds[t]) counts[t]++;
      else break; // thresholds are strictly ascending
    }
  }

  return thresholds.map((minOccurrences, idx) => {
    const stemCount = counts[idx];
    return {
      minOccurrences,
      stemCount,
      percentage:
        totalUniqueStems > 0
          ? Math.round((stemCount / totalUniqueStems) * 1000) / 10
          : 0,
    };
  });
}

function mostFrequent(tokens: string[]): string {
  if (tokens.length === 1) return tokens[0];
  const counts = new Map<string, number>();
  let best = tokens[0];
  let bestCount = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = (counts.get(t) ?? 0) + 1;
    counts.set(t, next);
    if (next > bestCount) {
      bestCount = next;
      best = t;
    }
  }
  return best;
}
