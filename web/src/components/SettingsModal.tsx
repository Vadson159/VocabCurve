import { useState, useEffect } from 'react';
import { X, Settings2, Save, Key, Volume2, Trash2, Loader2, Languages, Zap } from 'lucide-react';
import { useSharedUserData } from '../contexts/UserDataContext';
import { useLanguage } from '../App';
import { invalidateAnalysisCache } from '../hooks/useAnalysisData';
import { clearComparisonCache } from '../hooks/useComparisonData';
import { clearFrontendTranslationCache } from '../utils/translationCache';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const VOICE_OPTIONS: Record<string, { label: string; voices: { id: string; name: string; gender: string }[] }> = {
  en: {
    label: 'English',
    voices: [
      { id: 'en-US-GuyNeural', name: 'Guy', gender: '♂' },
      { id: 'en-US-ChristopherNeural', name: 'Christopher', gender: '♂' },
      { id: 'en-US-EricNeural', name: 'Eric', gender: '♂' },
      { id: 'en-US-AriaNeural', name: 'Aria', gender: '♀' },
      { id: 'en-US-JennyNeural', name: 'Jenny', gender: '♀' },
      { id: 'en-US-MichelleNeural', name: 'Michelle', gender: '♀' },
      { id: 'en-GB-RyanNeural', name: 'Ryan (UK)', gender: '♂' },
      { id: 'en-GB-SoniaNeural', name: 'Sonia (UK)', gender: '♀' },
    ],
  },
  de: {
    label: 'Deutsch',
    voices: [
      { id: 'de-DE-KillianNeural', name: 'Killian', gender: '♂' },
      { id: 'de-DE-ConradNeural', name: 'Conrad', gender: '♂' },
      { id: 'de-DE-KatjaNeural', name: 'Katja', gender: '♀' },
      { id: 'de-DE-AmalaNeural', name: 'Amala', gender: '♀' },
      { id: 'de-AT-JonasNeural', name: 'Jonas (AT)', gender: '♂' },
      { id: 'de-AT-IngridNeural', name: 'Ingrid (AT)', gender: '♀' },
    ],
  },
  es: {
    label: 'Español',
    voices: [
      { id: 'es-ES-AlvaroNeural', name: 'Álvaro', gender: '♂' },
      { id: 'es-ES-ElviraNeural', name: 'Elvira', gender: '♀' },
      { id: 'es-MX-JorgeNeural', name: 'Jorge (MX)', gender: '♂' },
      { id: 'es-MX-DaliaNeural', name: 'Dalia (MX)', gender: '♀' },
      { id: 'es-AR-TomasNeural', name: 'Tomás (AR)', gender: '♂' },
      { id: 'es-AR-ElenaNeural', name: 'Elena (AR)', gender: '♀' },
    ],
  },
  pl: {
    label: 'Polski',
    voices: [
      { id: 'pl-PL-MarekNeural', name: 'Marek', gender: '♂' },
      { id: 'pl-PL-ZofiaNeural', name: 'Zofia', gender: '♀' },
    ],
  },
  ru: {
    label: 'Русский',
    voices: [
      { id: 'ru-RU-DmitryNeural', name: 'Дмитрий', gender: '♂' },
      { id: 'ru-RU-SvetlanaNeural', name: 'Светлана', gender: '♀' },
      { id: 'ru-RU-DariyaNeural', name: 'Дария', gender: '♀' },
    ],
  },
};

const DEFAULT_VOICES: Record<string, string> = {
  en: 'en-US-GuyNeural',
  ru: 'ru-RU-DmitryNeural',
  de: 'de-DE-KillianNeural',
  es: 'es-ES-AlvaroNeural',
  pl: 'pl-PL-MarekNeural',
};

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const { userData, setYandexApiKey, setTtsVoices } = useSharedUserData();
  const { language } = useLanguage();
  const [yandexKey, setYandexKey] = useState(userData.yandexApiKey || '');
  const [voices, setVoices] = useState<Record<string, string>>(userData.ttsVoices || { ...DEFAULT_VOICES });

  useEffect(() => {
    if (isOpen) {
      setYandexKey(userData.yandexApiKey || '');
      setVoices(userData.ttsVoices || { ...DEFAULT_VOICES });
    }
  }, [isOpen, userData.yandexApiKey, userData.ttsVoices]);

  const [clearingTexts, setClearingTexts] = useState(false);
  const [clearingMedia, setClearingMedia] = useState(false);
  const [clearResult, setClearResult] = useState<string | null>(null);

  const [groqKey, setGroqKey] = useState('');
  const [groqKeyPreview, setGroqKeyPreview] = useState('');
  const [groqModel, setGroqModel] = useState('');
  const [groqDefaultModel, setGroqDefaultModel] = useState('openai/gpt-oss-120b');
  const [groqTesting, setGroqTesting] = useState(false);
  const [groqTestResult, setGroqTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [groqConfigLoaded, setGroqConfigLoaded] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setGroqKey('');
    setGroqTestResult(null);
    setGroqConfigLoaded(false);
    (async () => {
      try {
        const res = await fetch('http://localhost:8000/api/translate/config');
        const json = await res.json();
        if (json.status === 'success') {
          setGroqKeyPreview(json.key_preview || '');
          setGroqModel(json.model || '');
          setGroqDefaultModel(json.default_model || 'openai/gpt-oss-120b');
          setGroqConfigLoaded(true);
        }
      } catch {
        setGroqKeyPreview('');
      }
    })();
  }, [isOpen]);

  if (!isOpen) return null;

  const saveGroqConfig = async () => {
    const body: { api_key?: string; model?: string } = {};
    if (groqConfigLoaded || groqModel.trim()) body.model = groqModel;
    if (groqKey.trim()) body.api_key = groqKey.trim();
    if (body.api_key === undefined && body.model === undefined) return { status: 'success' };
    clearFrontendTranslationCache();
    const res = await fetch('http://localhost:8000/api/translate/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await res.json();
  };

  const handleTestGroq = async () => {
    setGroqTesting(true);
    setGroqTestResult(null);
    try {
      await saveGroqConfig();
      const res = await fetch('http://localhost:8000/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: 'Good morning', src_lang: 'en', tgt_lang: 'ru' }),
      });
      const json = await res.json();
      if (json.status === 'success') {
        setGroqKey('');
        const cfg = await fetch('http://localhost:8000/api/translate/config').then((r) => r.json());
        if (cfg.status === 'success') setGroqKeyPreview(cfg.key_preview || '');
        setGroqTestResult({ ok: true, text: `"Good morning" → "${json.translation}"` });
      } else {
        setGroqTestResult({ ok: false, text: json.message || 'Error' });
      }
    } catch {
      setGroqTestResult({
        ok: false,
        text: language === 'ru' ? 'Бэкенд недоступен' : 'Backend offline',
      });
    } finally {
      setGroqTesting(false);
    }
  };

  const handleSave = async () => {
    if (yandexKey !== (userData.yandexApiKey || '')) {
      clearFrontendTranslationCache();
    }
    setYandexApiKey(yandexKey);
    setTtsVoices(voices);
    try {
      await saveGroqConfig();
    } catch {
      // Backend offline - local settings still persist
    }
    onClose();
  };

  const handleVoiceChange = (langCode: string, voiceId: string) => {
    setVoices((prev) => ({ ...prev, [langCode]: voiceId }));
  };

  const handleClearTexts = async () => {
    setClearingTexts(true);
    setClearResult(null);
    try {
      const res = await fetch('http://localhost:8000/api/cache/clear-texts', { method: 'POST' });
      const json = await res.json();
      if (json.status === 'success') {
        invalidateAnalysisCache();
        clearComparisonCache();
        setClearResult(language === 'ru' ? `Удалено файлов: ${json.removed}` : `Removed ${json.removed} files`);
      } else {
        setClearResult(json.message || 'Error');
      }
    } catch {
      setClearResult(language === 'ru' ? 'Бэкенд недоступен' : 'Backend offline');
    } finally {
      setClearingTexts(false);
    }
  };

  const handleClearMedia = async () => {
    setClearingMedia(true);
    setClearResult(null);
    try {
      const res = await fetch('http://localhost:8000/api/cache/clear-media', { method: 'POST' });
      const json = await res.json();
      if (json.status === 'success') {
        setClearResult(language === 'ru' ? `Удалено файлов: ${json.removed}` : `Removed ${json.removed} files`);
      } else {
        setClearResult(json.message || 'Error');
      }
    } catch {
      setClearResult(language === 'ru' ? 'Бэкенд недоступен' : 'Backend offline');
    } finally {
      setClearingMedia(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card w-full max-w-lg rounded-2xl border border-border shadow-2xl overflow-hidden shadow-primary/10">
        <div className="p-6 max-h-[80vh] overflow-y-auto custom-scrollbar">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-serif text-foreground flex items-center gap-2">
              <Settings2 size={24} className="text-primary" />
              {language === 'ru' ? 'Настройки' : 'Settings'}
            </h2>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1">
              <X size={20} />
            </button>
          </div>

          <div className="space-y-6">
            {/* Yandex API Key */}
            <div>
              <label className="block text-sm font-medium mb-1.5 opacity-80 flex items-center gap-2">
                <Key size={14} /> Yandex Dictionary API Key
              </label>
              <input
                type="text"
                value={yandexKey}
                onChange={(e) => setYandexKey(e.target.value)}
                placeholder="dict.1.1.2026..."
                className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary transition-all"
              />
              <p className="text-xs text-muted-foreground mt-2 opacity-80 leading-relaxed">
                {language === 'ru'
                  ? 'Яндекс Словарь используется для синонимов и словарного перевода в карточке (если не задан — используется Groq).'
                  : 'Yandex Dictionary provides synonyms and dictionary lookups in the detail panel (falls back to Groq if unset).'}
              </p>
            </div>

            {/* Groq Translation API */}
            <div>
              <label className="block text-sm font-medium mb-1.5 opacity-80 flex items-center gap-2">
                <Languages size={14} /> Groq API Key
                {groqKeyPreview && <span className="text-[11px] font-mono text-primary/70 font-normal">({groqKeyPreview})</span>}
              </label>
              <input
                type="password"
                value={groqKey}
                onChange={(e) => setGroqKey(e.target.value)}
                placeholder={
                  groqKeyPreview
                    ? language === 'ru'
                      ? 'Ключ сохранён — введите новый, чтобы заменить'
                      : 'Key saved — type a new one to replace it'
                    : 'gsk_...'
                }
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary transition-all"
              />
              <p className="text-xs text-muted-foreground mt-2 opacity-80 leading-relaxed">
                {language === 'ru'
                  ? 'Groq переводит слова и предложения. Ключ хранится на бэкенде в backend/.env — получить его можно бесплатно на console.groq.com/keys.'
                  : 'Groq translates words and sentences. The key is stored backend-side in backend/.env — get one free at console.groq.com/keys.'}
              </p>

              <label className="block text-sm font-medium mt-4 mb-1.5 opacity-80">
                {language === 'ru' ? 'Модель' : 'Model'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={groqModel}
                  onChange={(e) => setGroqModel(e.target.value)}
                  placeholder={groqDefaultModel}
                  spellCheck={false}
                  className="flex-1 bg-background border border-border rounded-lg px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary transition-all"
                />
                <button
                  onClick={() => void handleTestGroq()}
                  disabled={groqTesting}
                  className="shrink-0 flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-primary/30 text-primary hover:bg-primary/10 transition-all disabled:opacity-50"
                >
                  {groqTesting ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
                  {language === 'ru' ? 'Проверить' : 'Test'}
                </button>
              </div>
              {groqTestResult && (
                <p className={`text-xs mt-2 leading-relaxed animate-in fade-in duration-300 ${groqTestResult.ok ? 'text-primary/80' : 'text-red-400'}`}>
                  {groqTestResult.ok ? '✅ ' : '❌ '}
                  {groqTestResult.text}
                </p>
              )}
            </div>

            {/* TTS Voice Selection */}
            <div>
              <label className="block text-sm font-medium mb-3 opacity-80 flex items-center gap-2">
                <Volume2 size={14} /> {language === 'ru' ? 'Голоса озвучки (TTS)' : 'TTS Voices'}
              </label>
              <p className="text-xs text-muted-foreground mb-4 opacity-80 leading-relaxed">
                {language === 'ru'
                  ? 'Выберите голос для озвучки слов и предложений на каждом языке.'
                  : 'Select a voice for word and sentence pronunciation per language.'}
              </p>
              <div className="space-y-3">
                {Object.entries(VOICE_OPTIONS).map(([langCode, { label, voices: voiceList }]) => (
                  <div key={langCode} className="flex items-center gap-3">
                    <span className="text-xs font-mono uppercase text-muted-foreground w-16 shrink-0 tracking-wider">{label}</span>
                    <select
                      value={voices[langCode] || DEFAULT_VOICES[langCode]}
                      onChange={(e) => handleVoiceChange(langCode, e.target.value)}
                      className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary transition-all appearance-none cursor-pointer"
                    >
                      {voiceList.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.gender} {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            {/* Cache Management */}
            <div>
              <label className="block text-sm font-medium mb-3 opacity-80 flex items-center gap-2">
                <Trash2 size={14} /> {language === 'ru' ? 'Управление кэшем' : 'Cache Management'}
              </label>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 bg-background/60 border border-border/50 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground/90">{language === 'ru' ? 'Кэш текстов' : 'Text Cache'}</p>
                    <p className="text-[11px] text-muted-foreground/60 mt-0.5">
                      {language === 'ru' ? 'Анализы, сравнения, морфология, временные файлы' : 'Analyses, comparisons, morphology, temp files'}
                    </p>
                  </div>
                  <button
                    onClick={() => void handleClearTexts()}
                    disabled={clearingTexts}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-50"
                  >
                    {clearingTexts ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                    {language === 'ru' ? 'Очистить' : 'Clear'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-3 bg-background/60 border border-border/50 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground/90">{language === 'ru' ? 'Медиа файлы' : 'Media Files'}</p>
                    <p className="text-[11px] text-muted-foreground/60 mt-0.5">
                      {language === 'ru' ? 'Скачанные картинки и сгенерированные аудио' : 'Downloaded images & generated audio'}
                    </p>
                  </div>
                  <button
                    onClick={() => void handleClearMedia()}
                    disabled={clearingMedia}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-50"
                  >
                    {clearingMedia ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                    {language === 'ru' ? 'Очистить' : 'Clear'}
                  </button>
                </div>
                {clearResult && <p className="text-xs text-center text-primary/70 animate-in fade-in duration-300">{clearResult}</p>}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-muted/40 p-4 border-t border-border flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 font-medium text-sm text-foreground hover:bg-muted rounded-lg transition-colors">
            {language === 'ru' ? 'Отмена' : 'Cancel'}
          </button>
          <button
            onClick={() => void handleSave()}
            className="flex items-center gap-2 px-6 py-2 font-medium text-sm rounded-lg transition-all shadow-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-primary/20"
          >
            <Save size={16} />
            {language === 'ru' ? 'Сохранить' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
