import type { CSSProperties } from 'react';
import { AlignCenter, AlignLeft, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { clamp, cn } from '../../lib/format';
import { IconButton, Switch } from '../ui';

function RangeRow({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  const fill = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <label className="block">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold text-white/85">{label}</span>
        <span className="tabular-nums text-spotify-muted">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="sq-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ '--fill': `${fill}%` } as CSSProperties}
      />
    </label>
  );
}

export function LyricsStylePopover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} aria-hidden="true" />
      <div className="animate-scale-in absolute right-0 top-full z-40 mt-2 w-[300px] rounded-2xl border border-white/10 bg-[#1f1f1f] p-4 shadow-popover">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-bold text-white">Lyrics appearance</span>
          <IconButton label="Close appearance options" size="xs" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>

        <div className="space-y-3.5">
          <RangeRow
            label="Text size"
            value={Math.round(settings.lyricsFontSize)}
            min={14}
            max={48}
            step={1}
            suffix=" px"
            onChange={(value) => updateSettings({ lyricsFontSize: value })}
          />
          <RangeRow
            label="Line spacing"
            value={Number(settings.lyricsLineSpacing.toFixed(2))}
            min={1.1}
            max={2.2}
            step={0.05}
            onChange={(value) => updateSettings({ lyricsLineSpacing: value })}
          />
          <RangeRow
            label="Translation size"
            value={Math.round(settings.lyricsTranslationSize)}
            min={12}
            max={26}
            step={1}
            suffix=" px"
            onChange={(value) => updateSettings({ lyricsTranslationSize: value })}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-white/85">Alignment</div>
              <div className="flex rounded-lg bg-black/30 p-0.5">
                <button
                  type="button"
                  onClick={() => updateSettings({ lyricsAlign: 'left' })}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition',
                    settings.lyricsAlign !== 'center' ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                  )}
                >
                  <AlignLeft size={13} /> Left
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ lyricsAlign: 'center' })}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition',
                    settings.lyricsAlign === 'center' ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                  )}
                >
                  <AlignCenter size={13} /> Center
                </button>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold text-white/85">Typeface</div>
              <div className="flex rounded-lg bg-black/30 p-0.5">
                <button
                  type="button"
                  onClick={() => updateSettings({ lyricsFontFamily: 'sans' })}
                  className={cn(
                    'flex-1 rounded-md py-1.5 text-xs font-semibold transition',
                    settings.lyricsFontFamily !== 'serif' ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                  )}
                >
                  Sans
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ lyricsFontFamily: 'serif' })}
                  className={cn(
                    'flex-1 rounded-md py-1.5 font-serif text-xs font-semibold transition',
                    settings.lyricsFontFamily === 'serif' ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                  )}
                >
                  Serif
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-white/[0.07] pt-3">
            {[
              {
                key: 'lyricsAutoScroll' as const,
                label: 'Auto-scroll lyrics',
                hint: 'Follow the active line while playing',
                value: settings.lyricsAutoScroll,
              },
              {
                key: 'wordHighlight' as const,
                label: 'Word-by-word highlight',
                hint: 'Karaoke fill when timing is available',
                value: settings.wordHighlight,
              },
              {
                key: 'showTranslation' as const,
                label: 'Show translation',
                hint: 'Display translated lines under each line',
                value: settings.showTranslation,
              },
              {
                key: 'autoTranslate' as const,
                label: 'Translate automatically',
                hint: 'Use MyMemory when lyrics load',
                value: settings.autoTranslate,
              },
            ].map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white/85">{item.label}</div>
                  <div className="text-[11px] leading-snug text-spotify-muted">{item.hint}</div>
                </div>
                <Switch
                  checked={item.value}
                  onChange={(next) => updateSettings({ [item.key]: next })}
                  label={item.label}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
