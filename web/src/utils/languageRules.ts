const ES_MASC_EXCEPTIONS = new Set(['día', 'mapa', 'planeta', 'sofá', 'programa', 'sistema', 'problema', 'tema', 'idioma', 'clima']);
const ES_FEM_EXCEPTIONS = new Set(['mano', 'radio', 'moto', 'foto', 'flor']);

const DE_FEM_NIS = new Set(['erlaubnis', 'kenntnis', 'finsternis', 'besorgnis', 'erkenntnis']);
const DE_MASC_E = new Set(['name', 'junge', 'käse', 'gedanke', 'glaube', 'wille', 'buchstabe']);
const DE_NEUT_E = new Set(['auge', 'ende', 'interesse', 'erbe']);
const DE_NEUT_ER = new Set(['wasser', 'wetter', 'fenster', 'zimmer', 'alter', 'messer', 'opfer', 'fieber', 'theater']);
const DE_FEM_ER = new Set(['mutter', 'tochter', 'butter', 'schwester', 'nummer', 'feder', 'leiter', 'mauer']);

const LANG_TO_ISO: Record<string, string> = {
  german: 'de',
  de: 'de',
  spanish: 'es',
  es: 'es',
  polish: 'pl',
  pl: 'pl',
  english: 'en',
  en: 'en',
  russian: 'ru',
  ru: 'ru',
};

export function toIsoLang(lang?: string): string {
  if (!lang) return 'de';
  return LANG_TO_ISO[lang.toLowerCase()] || 'de';
}

export function getArticle(word: string, pos: string, lang: string): string | null {
  if (pos !== 'Noun' || !word) return null;

  const w = word.toLowerCase();
  const iso = toIsoLang(lang);

  if (iso === 'es') {
    if (ES_MASC_EXCEPTIONS.has(w)) return 'el';
    if (ES_FEM_EXCEPTIONS.has(w)) return 'la';

    if (
      w.endsWith('a') ||
      w.endsWith('ción') ||
      w.endsWith('sión') ||
      w.endsWith('dad') ||
      w.endsWith('tad') ||
      w.endsWith('tud') ||
      w.endsWith('ez') ||
      w.endsWith('eza') ||
      w.endsWith('umbre') ||
      w.endsWith('sis')
    ) {
      return 'la';
    }

    if (
      w.endsWith('o') ||
      w.endsWith('or') ||
      w.endsWith('án') ||
      w.endsWith('aje') ||
      w.endsWith('ma') ||
      w.endsWith('ambre') ||
      w.endsWith('er')
    ) {
      return 'el';
    }

    return 'el/la';
  }

  if (iso === 'de') {
    if (
      w.endsWith('ung') ||
      w.endsWith('heit') ||
      w.endsWith('keit') ||
      w.endsWith('schaft') ||
      w.endsWith('ion') ||
      w.endsWith('tät') ||
      w.endsWith('ik') ||
      w.endsWith('ur') ||
      w.endsWith('in') ||
      w.endsWith('ie') ||
      w.endsWith('enz') ||
      w.endsWith('anz') ||
      w.endsWith('ade') ||
      w.endsWith('age')
    ) {
      return 'die';
    }

    if (
      w.endsWith('chen') ||
      w.endsWith('lein') ||
      w.endsWith('ment') ||
      w.endsWith('um') ||
      w.endsWith('ma') ||
      w.endsWith('nis')
    ) {
      if (DE_FEM_NIS.has(w)) return 'die';
      return 'das';
    }

    if (
      w.endsWith('ig') ||
      w.endsWith('ling') ||
      w.endsWith('ismus') ||
      w.endsWith('ist') ||
      w.endsWith('or') ||
      w.endsWith('ent') ||
      w.endsWith('ant') ||
      w.endsWith('eur') ||
      w.endsWith('iker') ||
      w.endsWith('ast')
    ) {
      return 'der';
    }

    if (w.endsWith('e')) {
      if (DE_MASC_E.has(w)) return 'der';
      if (DE_NEUT_E.has(w)) return 'das';
      return 'die';
    }

    if (w.endsWith('er')) {
      if (DE_NEUT_ER.has(w)) return 'das';
      if (DE_FEM_ER.has(w)) return 'die';
      return 'der';
    }

    return null;
  }

  return null;
}

export function formatNounCapitalization(wordForm: string, lang: string): string {
  if (toIsoLang(lang) === 'de' && wordForm && wordForm.length > 0) {
    return wordForm.charAt(0).toUpperCase() + wordForm.slice(1);
  }
  return wordForm;
}

/** O(k) scan for the highest-count surface form without allocating/sorting entries. */
export function getMostFrequentForm(
  forms: Record<string, number> | undefined,
  fallback: string,
): string {
  if (!forms) return fallback;
  let bestForm = '';
  let bestCount = -1;
  for (const form in forms) {
    const c = forms[form];
    if (c > bestCount) {
      bestCount = c;
      bestForm = form;
    }
  }
  return bestForm || fallback;
}

/** Safely unwrap an example item whether stored as `{ text, source }` or plain `string`. */
export function getExampleText(ex: unknown): string {
  if (!ex) return '';
  if (typeof ex === 'string') return ex;
  if (typeof ex === 'object' && 'text' in ex) {
    return String((ex as { text?: unknown }).text || '');
  }
  return '';
}
