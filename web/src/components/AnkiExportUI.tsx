import { useState } from 'react';
import { Loader2, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { AnalysisResult } from '../hooks/useAnalysisData';
import { type Language } from '../i18n/translations';
import { getExampleText, toIsoLang } from '../utils/languageRules';

function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

async function translateViaBackend(text: string, fromLang: string, isWord: boolean): Promise<string> {
  try {
    const res = await fetch('http://localhost:8000/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentence: text,
        src_lang: fromLang,
        tgt_lang: (window as any)._lastUiLang || 'ru',
        is_word: isWord,
      }),
    });

    const json = await res.json();
    if (!res.ok || json.status === 'error' || !json.translation) {
      return '—';
    }

    return json.translation;
  } catch {
    return '—';
  }
}

const BATCH_SIZE = 100;

async function translateBatchViaBackend(texts: string[], fromLang: string, isWord: boolean): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(texts.filter(Boolean)));

  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const slice = unique.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetch('http://localhost:8000/api/translate/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sentences: slice,
          src_lang: fromLang,
          tgt_lang: (window as any)._lastUiLang || 'ru',
          is_word: isWord,
        }),
      });
      const json = await res.json();
      if (res.ok && json.status === 'success' && Array.isArray(json.translations)) {
        slice.forEach((text, j) => {
          const value = json.translations[j];
          if (value) out.set(text, value);
        });
      }
    } catch {
      // Leave unresolved; per-item fallback handles misses
    }
  }

  return out;
}

async function translateWord(word: string, fromLang: string, cache?: Map<string, string>): Promise<string> {
  const hit = cache?.get(word);
  const result = hit ?? (await translateViaBackend(word, fromLang, true));
  return result === '—' ? '—' : capitalize(result);
}

async function translateSentence(sentence: string, fromLang: string, cache?: Map<string, string>): Promise<string> {
  const hit = cache?.get(sentence);
  const result = hit ?? (await translateViaBackend(sentence, fromLang, false));
  return result === '—' ? '' : result;
}

function csvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

interface AnkiExportUIProps {
  data: AnalysisResult;
  currentUiLanguage: Language;
  defaultWordCount: number;
  ignoredWords?: Set<string>;
}

async function invokeAnkiConnect(action: string, params = {}) {
  const req = { action, version: 6, params };
  try {
    const res = await fetch('http://127.0.0.1:8765', {
      method: 'POST',
      body: JSON.stringify(req),
    });
    const json = await res.json();
    if (Object.prototype.hasOwnProperty.call(json, 'error') && json.error) {
      throw new Error(json.error);
    }
    return json.result;
  } catch (e: any) {
    if (e.message === 'Failed to fetch') {
      throw new Error('AnkiConnect is offline. Is Anki running with the AnkiConnect add-on?');
    }
    throw e;
  }
}

async function resolveUserImagesDir(): Promise<string> {
  try {
    const res = await fetch('http://localhost:8000/api/status');
    const json = await res.json();
    if (json.userimages_dir) return String(json.userimages_dir);
  } catch {}
  return '';
}

export function AnkiExportUI({ data, currentUiLanguage, defaultWordCount, ignoredWords }: AnkiExportUIProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [exportMode, setExportMode] = useState<'csv' | 'ankiconnect'>('csv');
  const [wordCount, setWordCount] = useState(defaultWordCount);
  const [translateEnabled, setTranslateEnabled] = useState(false);
  const [includeExamples, setIncludeExamples] = useState(true);

  const [decks, setDecks] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [selectedDeck, setSelectedDeck] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>('');

  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [errorMessage, setErrorMessage] = useState('');

  const loadAnkiData = async () => {
    try {
      const [d, m] = await Promise.all([invokeAnkiConnect('deckNames'), invokeAnkiConnect('modelNames')]);
      setDecks(d);
      setModels(m);
      if (d.length > 0) setSelectedDeck(d[0]);
      if (m.length > 0) setSelectedModel(m[0]);
    } catch (e: any) {
      setStatus('error');
      setErrorMessage(e.message);
    }
  };

  const handleExport = async () => {
    setStatus('loading');
    setErrorMessage('');

    try {
      // data.vocabulary is already sorted by totalCount desc
      const topWords: AnalysisResult['vocabulary'] = [];
      for (let i = 0; i < data.vocabulary.length && topWords.length < wordCount; i++) {
        const w = data.vocabulary[i];
        if (!ignoredWords?.has(w.stem)) topWords.push(w);
      }

      setProgress({ current: 0, total: topWords.length });
      const userData = (window as any).__vocabcurve_userData || {};
      const srcLangCode = toIsoLang(userData.targetLanguage || data.meta.language);

      // Extract clean example string per word (honoring user's starred favoriteContext)
      const exampleForWord = (word: AnalysisResult['vocabulary'][number]): string => {
        const fav = userData.wordMetadata?.[word.stem]?.favoriteContext;
        if (fav) return fav;
        return word.examples && word.examples.length > 0 ? getExampleText(word.examples[0]) : '';
      };

      let wordTranslations: Map<string, string> | undefined;
      let exampleTranslations: Map<string, string> | undefined;
      if (translateEnabled) {
        wordTranslations = await translateBatchViaBackend(
          topWords.map((w) => w.displayForm),
          data.meta.language,
          true,
        );
        if (includeExamples) {
          exampleTranslations = await translateBatchViaBackend(
            topWords.map(exampleForWord).filter(Boolean),
            data.meta.language,
            false,
          );
        }
      }

      if (exportMode === 'csv') {
        const lines: string[] = [];

        for (let i = 0; i < topWords.length; i++) {
          const word = topWords[i];
          const foreignWord = capitalize(word.displayForm);
          const parts = [csvField(foreignWord)];

          const metadata = userData.wordMetadata?.[word.stem];
          const wordAudio = metadata?.audioWord ? `[sound:${metadata.audioWord}]` : '';

          if (translateEnabled) {
            const translation = await translateWord(word.displayForm, data.meta.language, wordTranslations);
            parts.push(csvField(translation + (wordAudio ? ` ${wordAudio}` : '')));
          } else {
            parts.push(csvField(wordAudio));
          }

          const example = includeExamples ? exampleForWord(word) : '';
          if (example) {
            const ctxAudio = metadata?.audioContext ? `[sound:${metadata.audioContext}]` : '';
            parts.push(csvField(example + (ctxAudio ? ` ${ctxAudio}` : '')));

            if (translateEnabled) {
              const exTranslation = await translateSentence(example, data.meta.language, exampleTranslations);
              parts.push(csvField(exTranslation));
            } else {
              parts.push(csvField(''));
            }
          }

          lines.push(parts.join(';'));
          setProgress({ current: i + 1, total: topWords.length });
        }

        const csvContent = '\ufeff' + lines.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'vocabcurve-export.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } else {
        // ANKICONNECT
        const [modelFields, userImagesBase] = await Promise.all([
          invokeAnkiConnect('modelFieldNames', { modelName: selectedModel }),
          resolveUserImagesDir(),
        ]);
        if (!modelFields || modelFields.length === 0) throw new Error('Selected note type has no fields.');

        const storeMedia = async (filename: string): Promise<string | null> => {
          try {
            const params: Record<string, string> = { filename };
            if (userImagesBase) {
              params.path = `${userImagesBase}/${srcLangCode}/${filename}`;
            } else {
              params.url = `http://localhost:8000/userimages/${srcLangCode}/${encodeURIComponent(filename)}`;
            }
            return await invokeAnkiConnect('storeMediaFile', params);
          } catch (e) {
            console.error('Failed to store media file:', e);
            return null;
          }
        };

        const notesPayload: any[] = [];

        for (let i = 0; i < topWords.length; i++) {
          const word = topWords[i];
          const foreignWord = capitalize(word.displayForm);
          let translationText = '';
          let contextText = '';
          let contextTransText = '';
          let imageTag = '';

          if (translateEnabled) {
            translationText = await translateWord(word.displayForm, data.meta.language, wordTranslations);
          }

          if (includeExamples) {
            contextText = exampleForWord(word);
            if (contextText && translateEnabled) {
              contextTransText = await translateSentence(contextText, data.meta.language, exampleTranslations);
            }
          }

          const metadata = userData.wordMetadata?.[word.stem];
          if (metadata?.image) {
            const savedFilename = await storeMedia(metadata.image);
            if (savedFilename) imageTag = `<br><br><img src="${savedFilename}">`;
          }

          let wordAudioTag = '';
          let contextAudioTag = '';

          if (metadata?.audioWord) {
            const savedAudio = await storeMedia(metadata.audioWord);
            if (savedAudio) wordAudioTag = `[sound:${savedAudio}]`;
          }

          if (metadata?.audioContext) {
            const savedAudio = await storeMedia(metadata.audioContext);
            if (savedAudio) contextAudioTag = `[sound:${savedAudio}]`;
          }

          const fields: Record<string, string> = {};
          fields[modelFields[0]] = foreignWord;
          if (modelFields.length > 1) {
            const extra = [
              translationText || wordAudioTag ? `<b>${translationText}</b> ${wordAudioTag}`.trim() : '',
              contextText || contextAudioTag ? `<i>${contextText}</i> ${contextAudioTag}`.trim() : '',
              contextTransText || '',
              imageTag,
            ]
              .filter(Boolean)
              .join('<br><br>');
            fields[modelFields[1]] = extra;
          }

          notesPayload.push({
            deckName: selectedDeck,
            modelName: selectedModel,
            fields,
            options: {
              allowDuplicate: false,
              duplicateScope: 'deck',
            },
            tags: ['vocabcurve'],
          });

          setProgress({ current: i + 1, total: topWords.length });
        }

        // Batch addNotes in a single AnkiConnect call (tolerating duplicates cleanly)
        if (notesPayload.length > 0) {
          await invokeAnkiConnect('addNotes', { notes: notesPayload });
        }
      }

      setStatus('success');
      setTimeout(() => {
        setIsOpen(false);
        setStatus('idle');
        setProgress({ current: 0, total: 0 });
      }, 2000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Unknown error');
      setStatus('error');
    }
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => {
          setWordCount(defaultWordCount);
          setIsOpen(true);
        }}
        className="flex items-center gap-2 px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 rounded-lg text-sm font-medium transition-colors whitespace-nowrap"
        title={currentUiLanguage === 'ru' ? 'Экспорт' : 'Export'}
      >
        <Download size={16} />
        {currentUiLanguage === 'ru' ? 'Экспорт' : 'Export'}
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card w-full max-w-lg rounded-2xl border border-border shadow-2xl overflow-hidden shadow-emerald-500/10">
        <div className="p-6">
          <h2 className="text-2xl font-serif text-foreground mb-1">
            {currentUiLanguage === 'ru' ? 'Экспорт Словаря' : 'Export Vocabulary'}
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            {currentUiLanguage === 'ru' ? 'Экспорт самых частых слов.' : 'Export most frequent words.'}
          </p>

          <div className="flex gap-2 p-1 bg-muted rounded-xl mb-5">
            <button
              onClick={() => setExportMode('csv')}
              className={`flex-1 py-1.5 text-sm font-medium rounded-lg transition-all ${exportMode === 'csv' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              CSV (ReWord)
            </button>
            <button
              onClick={() => {
                setExportMode('ankiconnect');
                void loadAnkiData();
              }}
              className={`flex-1 py-1.5 text-sm font-medium rounded-lg transition-all ${exportMode === 'ankiconnect' ? 'bg-emerald-500 text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              AnkiConnect
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1.5 opacity-80">
                {currentUiLanguage === 'ru' ? 'Количество слов' : 'Number of words'}
              </label>
              <input
                type="number"
                min="1"
                max={data.vocabulary.length}
                value={wordCount}
                onChange={(e) => setWordCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-32 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:ring-1 focus:ring-emerald-500/50 outline-none transition-all"
              />
              <p className="text-xs text-muted-foreground mt-1 opacity-80">
                {currentUiLanguage === 'ru'
                  ? `Максимум: ${data.vocabulary.length} уникальных слов`
                  : `Max: ${data.vocabulary.length} unique words`}
              </p>
            </div>

            {exportMode === 'ankiconnect' && (
              <div className="grid grid-cols-2 gap-4 mt-2 mb-2 p-3 bg-primary/5 rounded-xl border border-primary/10">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5 text-primary/80">
                    {currentUiLanguage === 'ru' ? 'Колода Anki' : 'Anki Deck'}
                  </label>
                  <select
                    value={selectedDeck}
                    onChange={(e) => setSelectedDeck(e.target.value)}
                    className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-sm outline-none"
                  >
                    {decks.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5 text-primary/80">
                    {currentUiLanguage === 'ru' ? 'Тип Карточки' : 'Note Type'}
                  </label>
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-sm outline-none"
                  >
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <div>
                <label className="block text-sm font-medium opacity-80">
                  {currentUiLanguage === 'ru' ? 'Автоперевод' : 'Auto-translate'}
                </label>
              </div>
              <button
                type="button"
                onClick={() => setTranslateEnabled(!translateEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${translateEnabled ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`}
              >
                <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${translateEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <label className="block text-sm font-medium opacity-80">
                  {currentUiLanguage === 'ru' ? 'Включить примеры' : 'Include examples'}
                </label>
              </div>
              <button
                type="button"
                onClick={() => setIncludeExamples(!includeExamples)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${includeExamples ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`}
              >
                <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${includeExamples ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {(status === 'loading' || progress.total > 0) && (
              <div className="bg-emerald-500/10 text-emerald-500 rounded-lg p-3 text-sm flex gap-2 items-center border border-emerald-500/20">
                <Loader2 className={`${status === 'loading' ? 'animate-spin' : ''} shrink-0`} size={16} />
                <span>
                  {currentUiLanguage === 'ru'
                    ? `Экспорт: ${progress.current} / ${progress.total}...`
                    : `Exporting: ${progress.current} / ${progress.total}...`}
                </span>
              </div>
            )}

            {status === 'error' && (
              <div className="bg-red-500/10 text-red-500 rounded-lg p-3 text-sm flex gap-2 items-start border border-red-500/20">
                <AlertTriangle className="shrink-0 mt-0.5" size={16} />
                <div className="break-all whitespace-pre-wrap font-mono text-xs">{errorMessage}</div>
              </div>
            )}

            {status === 'success' && (
              <div className="bg-emerald-500/10 text-emerald-500 rounded-lg p-3 text-sm flex gap-2 items-center border border-emerald-500/20">
                <CheckCircle2 className="shrink-0" size={16} />
                <span>{currentUiLanguage === 'ru' ? 'Успешно завершено!' : 'Successfully completed!'}</span>
              </div>
            )}
          </div>
        </div>

        <div className="bg-muted/40 p-4 border-t border-border flex justify-end gap-3">
          <button
            onClick={() => {
              setIsOpen(false);
              setStatus('idle');
              setProgress({ current: 0, total: 0 });
            }}
            disabled={status === 'loading'}
            className="px-4 py-2 font-medium text-sm text-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-50"
          >
            {currentUiLanguage === 'ru' ? 'Отмена' : 'Cancel'}
          </button>

          <button
            onClick={() => void handleExport()}
            disabled={status === 'loading' || status === 'success' || (exportMode === 'ankiconnect' && (!selectedDeck || !selectedModel))}
            className="flex items-center gap-2 px-6 py-2 bg-emerald-600 hover:bg-emerald-600/90 text-white font-medium text-sm rounded-lg transition-all shadow-sm shadow-emerald-600/20 disabled:opacity-50"
          >
            {status === 'loading' ? (
              <>
                <Loader2 className="animate-spin" size={16} />
                {currentUiLanguage === 'ru' ? 'Экспорт...' : 'Exporting...'}
              </>
            ) : (
              <>
                <Download size={16} />
                {currentUiLanguage === 'ru' ? 'Экспорт' : 'Export'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
