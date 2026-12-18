import { Languages, RotateCcw } from 'lucide-react';
import { cn } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { IconButton, Spinner } from '../ui';

export const TRANSLATION_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'pl', label: 'Polski' },
  { code: 'sv', label: 'Svenska' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ru', label: 'Русский' },
  { code: 'uk', label: 'Українська' },
  { code: 'ar', label: 'العربية' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh-CN', label: '中文 (简体)' },
  { code: 'zh-TW', label: '中文 (繁體)' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'id', label: 'Bahasa Indonesia' },
];

export function TranslationControls({ className }: { className?: string }) {
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null);
  const doc = useLyricsStore((s) => s.doc);
  const status = useLyricsStore((s) => s.status);
  const translation = useLyricsStore((s) => s.translation);
  const translationLoading = useLyricsStore((s) => s.translationLoading);
  const translate = useLyricsStore((s) => s.translate);

  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const canTranslate = Boolean(
    track && doc && status === 'ok' && !doc.instrumental && doc.lines.some((line) => line.text.trim())
  );
  const hasCurrent = Boolean(translation && translation.lang === settings.translationLanguage);
  const visible = hasCurrent && settings.showTranslation;

  const handleLanguage = (lang: string) => {
    updateSettings({ translationLanguage: lang });
    if (!track || !doc || !canTranslate) return;
    updateSettings({ showTranslation: true });
    void translate(track.id, doc, lang, false);
  };

  const handleButton = () => {
    if (!track || !doc || !canTranslate) return;
    if (hasCurrent) {
      updateSettings({ showTranslation: !settings.showTranslation });
    } else {
      if (!settings.showTranslation) updateSettings({ showTranslation: true });
      void translate(track.id, doc, settings.translationLanguage, false);
    }
  };

  return (
    <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <select
        aria-label="Translation language"
        title="Translation language"
        value={settings.translationLanguage}
        disabled={!canTranslate}
        onChange={(event) => handleLanguage(event.target.value)}
        className="h-8 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-xs font-semibold text-white/90 transition hover:bg-white/10 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
      >
        {TRANSLATION_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code} className="bg-[#1f1f1f] text-white">
            {lang.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={handleButton}
        disabled={!canTranslate || translationLoading}
        title={hasCurrent ? (visible ? 'Hide translation' : 'Show translation') : 'Translate lyrics with MyMemory'}
        className={cn(
          'flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40',
          visible
            ? 'border-spotify-green/30 bg-spotify-green/15 text-spotify-green'
            : 'border-white/10 bg-white/[0.05] text-white/90 hover:bg-white/10'
        )}
      >
        {translationLoading ? <Spinner size={13} /> : <Languages size={14} />}
        <span>{translationLoading ? 'Translating' : hasCurrent ? (visible ? 'On' : 'Off') : 'Translate'}</span>
      </button>
      {hasCurrent && !translationLoading ? (
        <IconButton
          label="Refresh translation"
          size="xs"
          disabled={!track || !doc}
          onClick={() => {
            if (track && doc) void translate(track.id, doc, settings.translationLanguage, true);
          }}
        >
          <RotateCcw size={13} />
        </IconButton>
      ) : null}
    </div>
  );
}
