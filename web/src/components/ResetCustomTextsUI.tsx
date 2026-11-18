import { useState } from 'react';
import { Trash2, Loader2, CheckCircle2 } from 'lucide-react';
import { type Language } from '../i18n/translations';
import { useSharedUserData } from '../contexts/UserDataContext';
import { triggerGlobalCompare } from '../hooks/useUserData';
import { invalidateAnalysisCache } from '../hooks/useAnalysisData';
import { clearComparisonCache } from '../hooks/useComparisonData';

interface ResetCustomTextsUIProps {
  currentUiLanguage: Language;
  onResetSuccess: () => void;
}

export function ResetCustomTextsUI({ currentUiLanguage, onResetSuccess }: ResetCustomTextsUIProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const { userData, updateRegistry, updateLexicometerChain } = useSharedUserData();

  const handleReset = async () => {
    if (
      !confirm(
        currentUiLanguage === 'ru'
          ? 'Вы уверены, что хотите удалить все добавленные тексты для текущего языка?'
          : 'Are you sure you want to remove all custom texts for the current language?',
      )
    ) {
      return;
    }

    setStatus('loading');

    try {
      // Clear both top-level registry AND registries[targetLanguage] via updateRegistry,
      // and clear the active language's lexicometerChain.
      updateLexicometerChain([]);
      await updateRegistry([]);

      invalidateAnalysisCache();
      clearComparisonCache();

      await triggerGlobalCompare(() => {
        setStatus('success');
        setTimeout(() => {
          onResetSuccess();
          setStatus('idle');
        }, 600);
      }, userData.targetLanguage);
    } catch (e) {
      console.error('Registry reset failed:', e);
      setStatus('idle');
    }
  };

  return (
    <button
      onClick={() => void handleReset()}
      disabled={status === 'loading'}
      className="flex items-center gap-2 px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg font-medium transition-colors disabled:opacity-50 h-full"
      title={currentUiLanguage === 'ru' ? 'Удалить кастомные тексты' : 'Clear custom texts'}
    >
      {status === 'loading' ? <Loader2 size={18} className="animate-spin" /> : status === 'success' ? <CheckCircle2 size={18} /> : <Trash2 size={18} />}
      <span className="hidden md:inline">{currentUiLanguage === 'ru' ? 'Сбросить' : 'Reset'}</span>
    </button>
  );
}
