import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LocateFixed } from 'lucide-react';
import type { AppSettings, LyricLine, LyricsDoc, TranslationCache } from '../../lib/types';
import { clamp, cn } from '../../lib/format';

interface LyricsViewProps {
  doc: LyricsDoc;
  translation: TranslationCache | null;
  settings: AppSettings;
  currentTimeMs: number;
  variant: 'panel' | 'fullscreen';
  onSeek: (ms: number) => void;
}

function findActiveLine(lines: LyricLine[], timeMs: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const start = lines[mid].startMs;
    if (start != null && start <= timeMs + 45) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (found < 0) return -1;
  const line = lines[found];
  if (!line.text && line.words.length === 0) return -1;
  return found;
}

export function LyricsView({ doc, translation, settings, currentTimeMs, variant, onSeek }: LyricsViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const manualRef = useRef(false);
  const resumeTimer = useRef<number | null>(null);
  const [showJump, setShowJump] = useState(false);

  const activeIndex = useMemo(
    () => (doc.synced ? findActiveLine(doc.lines, currentTimeMs) : -1),
    [doc, currentTimeMs]
  );
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const scrollToActive = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const index = activeIndexRef.current;
      const container = containerRef.current;
      if (index < 0 || !container) return;
      const element = lineRefs.current[index];
      if (!element) return;
      const target = element.offsetTop - container.clientHeight * 0.34 + element.clientHeight * 0.1;
      container.scrollTo({ top: Math.max(0, target), behavior });
    },
    []
  );

  // Reset manual scrolling when the document changes.
  useEffect(() => {
    manualRef.current = false;
    setShowJump(false);
    if (resumeTimer.current != null) {
      window.clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
    containerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [doc]);

  // Auto-scroll to keep the active line comfortably in view.
  useEffect(() => {
    if (!settings.lyricsAutoScroll) return;
    if (activeIndex < 0) return;
    if (manualRef.current) {
      setShowJump(true);
      return;
    }
    scrollToActive('smooth');
  }, [
    activeIndex,
    settings.lyricsAutoScroll,
    settings.lyricsFontSize,
    settings.lyricsLineSpacing,
    settings.lyricsAlign,
    settings.lyricsFontFamily,
    variant,
    scrollToActive,
  ]);

  useEffect(() => {
    return () => {
      if (resumeTimer.current != null) window.clearTimeout(resumeTimer.current);
    };
  }, []);

  const handleUserScroll = () => {
    if (!settings.lyricsAutoScroll) return;
    if (activeIndexRef.current < 0) return;
    manualRef.current = true;
    setShowJump(true);
    if (resumeTimer.current != null) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      manualRef.current = false;
      setShowJump(false);
      scrollToActive('smooth');
    }, 5000);
  };

  const jumpToActive = () => {
    manualRef.current = false;
    setShowJump(false);
    if (resumeTimer.current != null) {
      window.clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
    scrollToActive('smooth');
  };

  const fullscreen = variant === 'fullscreen';
  const baseFont = fullscreen
    ? clamp(settings.lyricsFontSize * 1.55, 26, 68)
    : clamp(settings.lyricsFontSize, 14, 56);
  const translationFont = fullscreen
    ? clamp(settings.lyricsTranslationSize * 1.2, 15, 32)
    : clamp(settings.lyricsTranslationSize, 12, 30);
  const serif = settings.lyricsFontFamily === 'serif';
  const align = settings.lyricsAlign === 'center' ? 'center' : 'left';

  return (
    <div className={cn('relative min-h-0 flex-1', fullscreen ? 'flex flex-col' : 'flex flex-col')}>
      <div
        ref={containerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        className={cn(
          'lyrics-scroll scroll-thin relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden',
          fullscreen ? 'px-6 md:px-14' : 'px-4'
        )}
        style={{ fontFamily: serif ? 'Georgia, "Times New Roman", serif' : undefined }}
      >
        <div className={cn('flex flex-col', fullscreen ? 'pb-[42vh] pt-[34vh]' : 'pb-[46%] pt-6')}>
          {doc.lines.map((line, index) => {
            const emptyLine = !line.text && line.words.length === 0;
            if (emptyLine) {
              return (
                <div
                  key={index}
                  ref={(el) => {
                    lineRefs.current[index] = el;
                  }}
                  aria-hidden="true"
                  className={fullscreen ? 'h-8' : 'h-4'}
                />
              );
            }
            const isActive = index === activeIndex;
            const canSeek = doc.synced && line.startMs != null;
            const showWords = isActive && settings.wordHighlight && line.words.length > 1;
            const translated = settings.showTranslation ? translation?.lines[index]?.trim() : '';
            return (
              <div
                key={index}
                ref={(el) => {
                  lineRefs.current[index] = el;
                }}
                role={canSeek ? 'button' : undefined}
                tabIndex={canSeek ? 0 : undefined}
                onClick={() => {
                  if (canSeek && line.startMs != null) onSeek(line.startMs);
                }}
                onKeyDown={(event) => {
                  if (canSeek && line.startMs != null && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                    onSeek(line.startMs);
                  }
                }}
                title={canSeek ? 'Click to jump to this line' : undefined}
                className={cn(
                  'lyrics-line rounded-lg px-2 py-1.5 -mx-2 transition-colors',
                  canSeek && 'seekable',
                  isActive
                    ? 'font-bold text-white'
                    : doc.synced
                      ? 'font-semibold text-white/45 hover:text-white/75'
                      : 'font-semibold text-white/85 hover:text-white'
                )}
                style={{
                  fontSize: baseFont,
                  lineHeight: settings.lyricsLineSpacing,
                  textAlign: align,
                }}
              >
                {showWords ? (
                  <span className="whitespace-pre-wrap">
                    {line.words.map((word, wordIndex) => {
                      const start = word.startMs;
                      const end = Math.max(word.endMs, start + 1);
                      let className = 'text-white/40';
                      let style: CSSProperties | undefined;
                      if (currentTimeMs >= end) {
                        className = 'text-white';
                      } else if (currentTimeMs >= start) {
                        const pct = clamp(((currentTimeMs - start) / (end - start)) * 100, 0, 100);
                        className = 'word-current';
                        style = {
                          backgroundImage: `linear-gradient(90deg, #ffffff ${pct}%, rgba(255,255,255,0.42) ${pct}%)`,
                        };
                      }
                      return (
                        <span key={wordIndex} className={className} style={style}>
                          {word.text}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  <span className="whitespace-pre-wrap">{line.text}</span>
                )}
                {translated ? (
                  <div
                    className={cn('mt-1.5 whitespace-pre-wrap font-medium', isActive ? 'opacity-90' : 'opacity-65')}
                    style={{
                      fontSize: translationFont,
                      lineHeight: 1.4,
                      color: isActive ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.6)',
                    }}
                  >
                    {translation?.lines[index]}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {showJump && activeIndex >= 0 ? (
        <button
          type="button"
          onClick={jumpToActive}
          className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-black shadow-card transition hover:scale-[1.03]"
        >
          <LocateFixed size={14} />
          Jump to current line
        </button>
      ) : null}
    </div>
  );
}
