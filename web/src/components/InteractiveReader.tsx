import { useState, useMemo, useCallback, useRef, useEffect, memo } from 'react';
import { BookOpen, Eye, EyeOff, X } from 'lucide-react';
import type { AnalysisResult } from '../hooks/useAnalysisData';
import { useLanguage } from '../App';
import { WordDetailPanel } from './WordDetailPanel';
import { useIncrementalReveal } from '../hooks/useIncrementalReveal';
import { apiFsReadText } from '../apiClient';

interface InteractiveReaderProps {
  data: AnalysisResult | null;
  knownWords?: Set<string>;
  onToggleWord?: (stem: string) => void;
  ignoredWords?: Set<string>;
  trackedWords?: Set<string>;
}

type Token = { text: string; stem: string | null };

type ParsedLine =
  | { kind: 'h2'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'br' }
  | { kind: 'p'; tokens: Token[]; stems: Set<string>; raw: string; plain?: string };

const SPLIT_RE = /(\s+|[.,!?;:"“”''«»„“()—–\-[\]{}…])/;
const PUNCT_RE = /[.,!?;:"“”''«»„“()—–\-[\]{}…]/g;
const NON_WORD_MATCH_RE = /[^\p{L}\p{N}\s]/gu;
const MULTI_SPACE_RE = /\s+/g;

const LINES_PER_CHUNK = 150;

/** Unicode-safe sentence normalization (supports Cyrillic, German, Spanish, Polish, English). */
function normalizeForMatch(s: string) {
  return s.toLowerCase().replace(NON_WORD_MATCH_RE, '').replace(MULTI_SPACE_RE, ' ').trim();
}

function getNormalizedPlain(line: Extract<ParsedLine, { kind: 'p' }>): string {
  if (line.plain === undefined) {
    line.plain = normalizeForMatch(line.raw);
  }
  return line.plain;
}

function parseSource(text: string, stemLookup: Map<string, string>): ParsedLine[] {
  const lines = text.split('\n');
  const out: ParsedLine[] = new Array(lines.length);

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];

    if (line.startsWith('## ')) {
      out[li] = { kind: 'h3', text: line.slice(3) };
      continue;
    }
    if (line.startsWith('# ')) {
      out[li] = { kind: 'h2', text: line.slice(2) };
      continue;
    }
    if (line.trim() === '') {
      out[li] = { kind: 'br' };
      continue;
    }

    const raw = line.split(SPLIT_RE);
    const tokens: Token[] = [];
    const stems = new Set<string>();
    let pending = '';

    for (let i = 0; i < raw.length; i++) {
      const token = raw[i];
      if (!token) continue;
      const cleanToken = token.replace(PUNCT_RE, '');
      const stem = cleanToken.length >= 2 ? stemLookup.get(cleanToken.toLowerCase()) : undefined;

      if (!stem) {
        pending += token;
        continue;
      }

      if (pending) {
        tokens.push({ text: pending, stem: null });
        pending = '';
      }
      tokens.push({ text: token, stem });
      stems.add(stem);
    }
    if (pending) tokens.push({ text: pending, stem: null });

    out[li] = { kind: 'p', tokens, stems, raw: line };
  }

  return out;
}

interface ReaderLineProps {
  index: number;
  line: ParsedLine;
  knownWords?: Set<string>;
  ignoredWords?: Set<string>;
  trackedWords?: Set<string>;
  showHighlights: boolean;
  selectedStem: string | null;
  language: string;
  onWordClick: (stem: string) => void;
  onWordDoubleClick: (stem: string) => void;
}

function ReaderLineImpl({
  index,
  line,
  knownWords,
  ignoredWords,
  trackedWords,
  showHighlights,
  selectedStem,
  language,
  onWordClick,
  onWordDoubleClick,
}: ReaderLineProps) {
  if (line.kind === 'h3') {
    return (
      <h3 data-line={index} className="text-xl font-serif text-primary mt-8 mb-3 pb-2 border-b border-border">
        {line.text}
      </h3>
    );
  }
  if (line.kind === 'h2') {
    return (
      <h2 data-line={index} className="text-2xl font-serif text-foreground mt-6 mb-4">
        {line.text}
      </h2>
    );
  }
  if (line.kind === 'br') return <br />;

  return (
    <p data-line={index} className="mb-2 leading-relaxed text-foreground/90 reader-line">
      {line.tokens.map((token, ti) => {
        const stem = token.stem;
        if (!stem) return token.text;

        const isKnown = knownWords?.has(stem);
        const isIgnored = ignoredWords?.has(stem);
        const isTracked = trackedWords?.has(stem);
        const isUnknown = !isKnown && !isIgnored;
        const isSelected = stem === selectedStem;

        let className = 'transition-all rounded-[2px] px-[1px]';
        let title = '';

        if (isSelected) {
          className += ' bg-primary/20 border-b-2 border-primary cursor-pointer';
        } else if (isIgnored) {
          className += ' text-muted-foreground/70 cursor-default';
          title = language === 'ru' ? 'Игнорируемое слово' : 'Ignored word';
        } else if (isTracked) {
          className += ' bg-blue-500/15 border-b border-blue-500/40 hover:bg-blue-500/25 cursor-pointer';
          title = language === 'ru' ? 'Отслеживаемое слово' : 'Tracked word';
        } else if (showHighlights && isUnknown) {
          className += ' bg-amber-500/15 border-b border-amber-500/40 hover:bg-amber-500/25 cursor-pointer';
          title = language === 'ru' ? 'Клик — подробнее' : 'Click for details';
        } else if (isKnown) {
          className += ' hover:bg-emerald-500/10 cursor-pointer';
          title = language === 'ru' ? 'Известное слово' : 'Known word';
        } else {
          className += ' hover:bg-muted/50 cursor-pointer';
        }

        return (
          <span
            key={ti}
            onClick={isIgnored ? undefined : () => onWordClick(stem)}
            onDoubleClick={isIgnored ? undefined : () => onWordDoubleClick(stem)}
            className={className}
            title={title}
          >
            {token.text}
          </span>
        );
      })}
    </p>
  );
}

const ReaderLine = memo(ReaderLineImpl, (prev, next) => {
  if (prev.line !== next.line) return false;
  if (prev.showHighlights !== next.showHighlights || prev.language !== next.language) {
    return false;
  }
  if (prev.line.kind !== 'p') return true;

  const stems = prev.line.stems;

  // Only re-render paragraphs that actually contain the selected stem
  if (prev.selectedStem !== next.selectedStem) {
    if (prev.selectedStem && stems.has(prev.selectedStem)) return false;
    if (next.selectedStem && stems.has(next.selectedStem)) return false;
  }

  // Only re-render paragraphs whose own stems changed status (known / ignored / tracked),
  // instead of re-rendering all 1000+ paragraphs on every double-click.
  if (
    prev.knownWords !== next.knownWords ||
    prev.ignoredWords !== next.ignoredWords ||
    prev.trackedWords !== next.trackedWords
  ) {
    for (const s of stems) {
      if (
        prev.knownWords?.has(s) !== next.knownWords?.has(s) ||
        prev.ignoredWords?.has(s) !== next.ignoredWords?.has(s) ||
        prev.trackedWords?.has(s) !== next.trackedWords?.has(s)
      ) {
        return false;
      }
    }
  }

  return true;
});

export function InteractiveReader({ data, knownWords, onToggleWord, ignoredWords, trackedWords }: InteractiveReaderProps) {
  const { language } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [sourceText, setSourceText] = useState<string | null>(null);
  const [loadedSourcePath, setLoadedSourcePath] = useState<string | null>(null);
  const [showHighlights, setShowHighlights] = useState(true);
  const [selectedStem, setSelectedStem] = useState<string | null>(null);
  const [pendingScrollSentence, setPendingScrollSentence] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const stemLookup = useMemo(() => {
    const map = new Map<string, string>();
    if (!data) return map;
    for (const w of data.vocabulary) {
      for (const form of Object.keys(w.forms)) {
        map.set(form.toLowerCase(), w.stem);
      }
      map.set(w.displayForm.toLowerCase(), w.stem);
      map.set(w.stem.toLowerCase(), w.stem);
    }
    return map;
  }, [data]);

  const vocabByStem = useMemo(() => {
    const map = new Map<string, AnalysisResult['vocabulary'][number]>();
    if (data) for (const w of data.vocabulary) map.set(w.stem, w);
    return map;
  }, [data]);

  const selectedWordData = useMemo(
    () => (selectedStem ? vocabByStem.get(selectedStem) ?? null : null),
    [selectedStem, vocabByStem],
  );

  const parsedLines = useMemo(
    () => (sourceText ? parseSource(sourceText, stemLookup) : []),
    [sourceText, stemLookup],
  );

  const { visible: visibleLines, reset: resetVisibleLines, revealAtLeast } =
    useIncrementalReveal(parsedLines.length, LINES_PER_CHUNK, contentRef, sentinelRef);

  useEffect(() => {
    resetVisibleLines();
  }, [parsedLines, resetVisibleLines]);

  const unknownCount = useMemo(() => {
    if (!data) return 0;
    let count = 0;
    for (const w of data.vocabulary) {
      if (!knownWords?.has(w.stem) && (!ignoredWords || !ignoredWords.has(w.stem))) count++;
    }
    return count;
  }, [data, knownWords, ignoredWords]);

  const sourcePath = data?.meta.source || null;

  const loadSource = useCallback(async (pathToLoad: string | null) => {
    if (!pathToLoad) {
      setSourceText('No analysis data available to load source.');
      setLoadedSourcePath(null);
      return;
    }
    try {
      let content = await apiFsReadText(pathToLoad);

      if (content === null) {
        const filename = pathToLoad.split('/').pop()?.split('\\').pop();
        if (filename) {
          const cachePath = `cache/${filename}`;
          const distPath = `web/dist/${filename}`;
          const mdPath = cachePath.replace(/\.[^/.]+$/, '') + '.md';
          const distMdPath = distPath.replace(/\.[^/.]+$/, '') + '.md';

          if (mdPath !== pathToLoad) {
            content = await apiFsReadText(mdPath);
          }
          if (content === null && distMdPath !== pathToLoad) {
            content = await apiFsReadText(distMdPath);
          }
        }
      }

      setSourceText(content !== null ? content : `File not found: ${pathToLoad}`);
      setLoadedSourcePath(pathToLoad);
    } catch (e: any) {
      setSourceText(`Error loading source: ${e.message}`);
      setLoadedSourcePath(pathToLoad);
    }
  }, []);

  // Reload text automatically if the user switches sourceFile while the reader is open
  useEffect(() => {
    if (sourcePath !== loadedSourcePath) {
      setSelectedStem(null);
      if (isOpen) {
        setSourceText(null);
        void loadSource(sourcePath);
      } else {
        setSourceText(null);
        setLoadedSourcePath(null);
      }
    }
  }, [sourcePath, loadedSourcePath, isOpen, loadSource]);

  const handleOpen = () => {
    if (!sourceText || loadedSourcePath !== sourcePath) {
      void loadSource(sourcePath);
    }
    setIsOpen(true);
  };

  const handleWordClick = useCallback((stem: string) => setSelectedStem(stem), []);

  const handleWordDoubleClick = useCallback(
    (stem: string) => {
      if (onToggleWord) onToggleWord(stem);
    },
    [onToggleWord],
  );

  const performScrollToSentence = useCallback(
    (sentence: string) => {
      const normalizedTarget = normalizeForMatch(sentence);
      if (!normalizedTarget) return false;

      let targetIndex = -1;
      for (let i = 0; i < parsedLines.length; i++) {
        const line = parsedLines[i];
        if (line.kind !== 'p') continue;
        const plain = getNormalizedPlain(line);
        if (!plain) continue;
        if (plain.includes(normalizedTarget) || (plain.length > 20 && normalizedTarget.includes(plain))) {
          targetIndex = i;
          break;
        }
      }
      if (targetIndex === -1) return false;

      revealAtLeast(targetIndex + LINES_PER_CHUNK);

      const tryScroll = (retries = 0) => {
        const el = contentRef.current?.querySelector(`[data-line="${targetIndex}"]`);
        if (!el) {
          if (retries < 15) setTimeout(() => tryScroll(retries + 1), 100);
          return;
        }
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-primary', 'ring-offset-2', 'ring-offset-card', 'rounded-lg', 'bg-primary/5');
        setTimeout(() => {
          el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2', 'ring-offset-card', 'rounded-lg', 'bg-primary/5');
        }, 3000);
      };

      tryScroll();
      return true;
    },
    [parsedLines, revealAtLeast],
  );

  // Execute queued scroll as soon as parsedLines finish loading
  useEffect(() => {
    if (pendingScrollSentence && parsedLines.length > 0 && loadedSourcePath === sourcePath) {
      performScrollToSentence(pendingScrollSentence);
      setPendingScrollSentence(null);
    }
  }, [pendingScrollSentence, parsedLines, loadedSourcePath, sourcePath, performScrollToSentence]);

  const handleShowInText = useCallback(
    (sentence: string, _source: string) => {
      setIsOpen(true);
      setSelectedStem(null);
      if (parsedLines.length > 0 && loadedSourcePath === sourcePath) {
        performScrollToSentence(sentence);
      } else {
        setPendingScrollSentence(sentence);
        if (!sourceText || loadedSourcePath !== sourcePath) {
          void loadSource(sourcePath);
        }
      }
    },
    [parsedLines.length, loadedSourcePath, sourcePath, sourceText, loadSource, performScrollToSentence],
  );

  useEffect(() => {
    const handleGlobalShowInText = (e: any) => {
      if (e.detail && e.detail.sentence) {
        handleShowInText(e.detail.sentence, e.detail.source || '');
      }
    };
    window.addEventListener('vocabcurve:show-in-text', handleGlobalShowInText);
    return () => window.removeEventListener('vocabcurve:show-in-text', handleGlobalShowInText);
  }, [handleShowInText]);

  if (!isOpen) {
    return (
      <button
        onClick={handleOpen}
        className="w-full bg-card border border-border rounded-xl p-5 shadow-sm flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-muted-foreground hover:text-foreground hover:border-primary/30 transition-all cursor-pointer group"
      >
        <div className="flex items-center gap-2">
          <BookOpen size={20} className="group-hover:text-primary transition-colors" />
          <span className="font-medium">
            {language === 'ru' ? 'Открыть интерактивное чтение' : 'Open Interactive Reader'}
          </span>
        </div>
        <span className="text-xs bg-muted/50 px-2 py-0.5 rounded-md">
          {unknownCount} {language === 'ru' ? 'незнакомых' : 'unknown'}
        </span>
      </button>
    );
  }

  const renderedLines = parsedLines.slice(0, visibleLines);

  return (
    <div className="w-full bg-card border border-border rounded-xl shadow-sm flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
        <div className="flex items-center gap-3">
          <BookOpen size={20} className="text-primary" />
          <h2 className="text-xl font-serif text-foreground">
            {language === 'ru' ? 'Интерактивное чтение' : 'Interactive Reader'}
          </h2>
          <span className="text-sm text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
            {unknownCount} {language === 'ru' ? 'незнакомых' : 'unknown'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowHighlights(!showHighlights)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              showHighlights
                ? 'bg-amber-500/10 text-amber-600 hover:bg-amber-500/20'
                : 'bg-muted text-muted-foreground hover:bg-muted/80'
            }`}
          >
            {showHighlights ? <Eye size={14} /> : <EyeOff size={14} />}
            {language === 'ru' ? 'Подсветка' : 'Highlights'}
          </button>
          <button
            onClick={() => setIsOpen(false)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Main content area */}
      <div className="flex flex-1 overflow-hidden" style={{ minHeight: '500px', maxHeight: '80vh' }}>
        {/* Text content */}
        <div ref={contentRef} className={`overflow-y-auto px-8 py-6 custom-scrollbar transition-all ${selectedStem ? 'w-1/2' : 'w-full'}`}>
          <div className="max-w-3xl mx-auto text-[15px] leading-7 font-sans">
            {sourceText ? (
              <>
                {renderedLines.map((line, li) => (
                  <ReaderLine
                    key={li}
                    index={li}
                    line={line}
                    knownWords={knownWords}
                    ignoredWords={ignoredWords}
                    trackedWords={trackedWords}
                    showHighlights={showHighlights}
                    selectedStem={selectedStem}
                    language={language}
                    onWordClick={handleWordClick}
                    onWordDoubleClick={handleWordDoubleClick}
                  />
                ))}
                {visibleLines < parsedLines.length && (
                  <div ref={sentinelRef} className="py-6 text-center text-xs text-muted-foreground/60">
                    {language === 'ru' ? 'Загрузка…' : 'Loading…'}
                  </div>
                )}
              </>
            ) : (
              <div className="text-muted-foreground text-center py-12">
                {language === 'ru' ? 'Загрузка текста...' : 'Loading text...'}
              </div>
            )}
          </div>
        </div>

        {/* Word detail sidebar */}
        {selectedStem && selectedWordData && (
          <div className="w-1/2 border-l border-border overflow-y-auto custom-scrollbar">
            <WordDetailPanel
              word={selectedWordData}
              onClose={() => setSelectedStem(null)}
              autoTranslate={true}
              onShowInText={handleShowInText}
            />
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="px-6 py-3 border-t border-border bg-muted/30 flex items-center gap-6 text-xs text-muted-foreground shrink-0">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-amber-500/20 border border-amber-500/40" />
          {language === 'ru' ? 'Незнакомое слово' : 'Unknown word'}
        </span>
        <span>{language === 'ru' ? 'Клик = подробнее' : 'Click = details'}</span>
        <span>{language === 'ru' ? 'Двойной клик = отметить как известное' : 'Double-click = mark as known'}</span>
      </div>
    </div>
  );
}
