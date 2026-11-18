import { basename } from "node:path";
import type { Document, WordEntry, ExampleEntry } from "../types.js";
import { enhanceGenders } from "./wiktionary-gender.js";
import type { StemFunction } from "./stem.js";
import { tokenize, type TokenizeOptions, type TokenizeResult } from "./tokenize.js";

// Keep aligned with compare.ts: the UI paginates 3 contexts per page, so 60
// examples (20 pages) gives plenty of variety without multi-MB JSON bloat.
const MAX_EXAMPLES = 60;
const SENTENCE_SPLIT_RE = /(?<=[.?!…])\s+|\r?\n+/;
const UNICODE_WORD_RE = /\p{L}+/gu;

export interface SectionTokenData {
  sectionIndex: number;
  tokens: string[];
  rawWordCount: number;
  originalForms: Map<string, string>;
  stemmedTokens: Map<string, string[]>;
}

export function buildSectionTokenData(
  doc: Document,
  stem: StemFunction,
  tokenOpts: TokenizeOptions,
  preTokenized?: TokenizeResult[],
): SectionTokenData[] {
  return doc.sections.map((section, idx) => {
    const result: TokenizeResult = preTokenized?.[idx] ?? tokenize(section.text, tokenOpts);
    const stemmedTokens = new Map<string, string[]>();

    for (const token of result.tokens) {
      const stemKey = stem(token);
      const existing = stemmedTokens.get(stemKey);
      if (existing) {
        existing.push(token);
      } else {
        stemmedTokens.set(stemKey, [token]);
      }
    }

    return {
      sectionIndex: section.index,
      tokens: result.tokens,
      rawWordCount: result.rawWordCount,
      originalForms: result.originalForms,
      stemmedTokens,
    };
  });
}

function inferPosHeuristic(
  stem: string,
  displayForm: string,
  lang: string,
): 'Noun' | 'Verb' | 'Adjective' | 'Other' {
  if (lang === 'spanish' || lang === 'es') {
    if (stem.endsWith('ar') || stem.endsWith('er') || stem.endsWith('ir')) return 'Verb';
    if (/(mente|ísimo|osa|oso|ico|ica)$/.test(stem)) return 'Adjective';
    if (/(ción|sión|dad|tad|tud|aje|ero|era)$/.test(stem)) return 'Noun';
    return 'Other';
  }
  if (lang === 'polish' || lang === 'pl') {
    if (stem.endsWith('ć') || stem.endsWith('c')) return 'Verb';
    if (/(ość|nie|cie|ar|er|or)$/.test(stem)) return 'Noun';
    if (/(owy|owa|owe|ny|na|ne|ski|ska|ske)$/.test(stem)) return 'Adjective';
    return 'Other';
  }
  if (lang === 'russian' || lang === 'ru') {
    if (/(ть|ти|ться|тись)$/.test(stem)) return 'Verb';
    if (/(ий|ый|ая|ое|ые|ие|ой|ее)$/.test(stem)) return 'Adjective';
    if (/(ость|ство|ние|тие|ик|ка|ия|ие)$/.test(stem)) return 'Noun';
    return 'Other';
  }
  if (lang === 'english' || lang === 'en') {
    if (stem.length > 4 && /(ing|ize|ify|en)$/.test(stem)) return 'Verb';
    if (stem.length > 3 && /(able|ible|ous|ive|ful|less|al|ic|ish|y)$/.test(stem)) return 'Adjective';
    if (/(ion|ity|ment|ness|nce|ery|ship|ism)$/.test(stem)) return 'Noun';
    return 'Other';
  }
  // German and fallback
  if (displayForm && displayForm.length > 1 && displayForm[0] === displayForm[0].toUpperCase()) {
    return 'Noun';
  }
  if (stem.endsWith('en') || stem.endsWith('t') || stem.endsWith('st')) return 'Verb';
  if (/(ig|lich|bar|isch|sam|haft)$/.test(stem)) return 'Adjective';
  return 'Other';
}

export async function buildVocabulary(
  doc: Document,
  sectionData: SectionTokenData[],
  lemmaDisplayForms?: Map<string, string>,
): Promise<WordEntry[]> {
  const globalStems = new Map<
    string,
    { forms: Map<string, number>; sections: Set<number> }
  >();
  const formToStem = new Map<string, string>();

  for (const section of sectionData) {
    for (const [stemKey, tokens] of section.stemmedTokens) {
      let entry = globalStems.get(stemKey);
      if (!entry) {
        entry = { forms: new Map(), sections: new Set() };
        globalStems.set(stemKey, entry);
        formToStem.set(stemKey.toLowerCase(), stemKey);
      }

      entry.sections.add(section.sectionIndex);
      for (const token of tokens) {
        entry.forms.set(token, (entry.forms.get(token) ?? 0) + 1);
        formToStem.set(token, stemKey);
      }
    }
  }

  if (lemmaDisplayForms) {
    for (const [stemKey, display] of lemmaDisplayForms) {
      if (globalStems.has(stemKey)) {
        formToStem.set(display.toLowerCase(), stemKey);
      }
    }
  }

  // Clean source name (remove directory and -analyzed.md suffix if present)
  const sourceName = basename(doc.source)
    .replace(/-analyzed\.md$/i, '')
    .replace(/\.(docx|pdf|md|txt|json|epub|fb2)$/i, '');

  // Single-pass O(totalWords) inverted sentence index instead of O(V * S)
  // per-word regex scans. Also fixes Cyrillic / accented word boundaries where
  // JS's ASCII-only \b matched zero sentences.
  const examplesByStem = new Map<string, ExampleEntry[]>();

  for (const section of doc.sections) {
    const rawSentences = section.text.split(SENTENCE_SPLIT_RE);
    for (let i = 0; i < rawSentences.length; i++) {
      const sent = rawSentences[i].trim();
      if (!sent) continue;

      const words = sent.match(UNICODE_WORD_RE);
      if (!words) continue;

      const seenInSentence = new Set<string>();
      for (let w = 0; w < words.length; w++) {
        const stemKey = formToStem.get(words[w].toLowerCase());
        if (!stemKey || seenInSentence.has(stemKey)) continue;
        seenInSentence.add(stemKey);

        let list = examplesByStem.get(stemKey);
        if (!list) {
          list = [];
          examplesByStem.set(stemKey, list);
        }
        if (list.length < MAX_EXAMPLES) {
          list.push({ text: sent, source: sourceName });
        }
      }
    }
  }

  const vocabulary: WordEntry[] = [];
  const lang = doc.language.toLowerCase();

  for (const [stem, entry] of globalStems) {
    const forms: Record<string, number> = {};
    let totalCount = 0;
    let maxCount = 0;
    let mostFrequentForm = stem;

    for (const [form, count] of entry.forms) {
      forms[form] = count;
      totalCount += count;
      if (count > maxCount) {
        maxCount = count;
        mostFrequentForm = form;
      }
    }

    const displayForm = lemmaDisplayForms?.get(stem) ?? mostFrequentForm;
    const pos = inferPosHeuristic(stem, displayForm, lang);
    const examples = examplesByStem.get(stem) ?? [];

    vocabulary.push({
      stem,
      displayForm,
      forms,
      totalCount,
      sections: Array.from(entry.sections).sort((a, b) => a - b),
      pos,
      examples,
    });
  }

  // Inject spaCy morphology results for accurate POS and articles
  const morphology = await enhanceGenders(vocabulary.map(v => v.stem), doc.language);
  for (const v of vocabulary) {
    const morph = morphology[v.stem.toLowerCase()];
    if (morph) {
      if (morph.pos) v.pos = morph.pos;
      if (morph.article) v.article = morph.article;
    }
  }

  return vocabulary.sort((a, b) => b.totalCount - a.totalCount);
}
