import React, { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertCircle, Loader2, Music2, X } from 'lucide-react';
import { artworkSrc } from '../lib/artwork';
import { cn } from '../lib/format';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-full bg-spotify-green px-5 py-2.5 text-sm font-bold tracking-[-0.01em] text-black shadow-[0_8px_24px_rgba(30,215,96,0.22)] transition-all duration-200 hover:bg-spotify-greenBright hover:shadow-[0_10px_30px_rgba(30,215,96,0.3)] hover:scale-[1.02] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:scale-100';
export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.05] px-4 py-2 text-sm font-semibold text-white/90 backdrop-blur transition-all duration-200 hover:border-white/20 hover:bg-white/[0.09] hover:text-white active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50';
export const btnDanger =
  'inline-flex items-center justify-center gap-2 rounded-full bg-red-500/90 px-5 py-2.5 text-sm font-bold text-white transition-all duration-200 hover:bg-red-500 active:scale-[.98] disabled:opacity-50';
export const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-semibold text-spotify-muted transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40';
export const inputClass =
  'w-full rounded-xl border border-white/[0.08] bg-white/[0.045] px-3.5 py-2.5 text-sm text-white placeholder:text-spotify-subdued transition focus:border-white/25 focus:bg-white/[0.07] focus:outline-none';
export const cardClass =
  'rounded-2xl border border-white/[0.05] bg-gradient-to-b from-white/[0.05] to-white/[0.02] transition-all duration-300 hover:border-white/[0.1] hover:from-white/[0.075] hover:to-white/[0.03]';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: 'xs' | 'sm' | 'md';
  children: ReactNode;
}

export function IconButton({ label, active, size = 'sm', className, children, type = 'button', ...rest }: IconButtonProps) {
  const sizeClass = size === 'xs' ? 'h-7 w-7' : size === 'md' ? 'h-10 w-10' : 'h-8 w-8';
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-all duration-150 active:scale-90 disabled:pointer-events-none disabled:opacity-30',
        sizeClass,
        active ? 'bg-spotify-green/15 text-spotify-green hover:bg-spotify-green/20' : 'text-spotify-muted hover:bg-white/[0.08] hover:text-white',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Spinner({ className, size = 16 }: { className?: string; size?: number }) {
  return <Loader2 size={size} className={cn('animate-spin', className)} aria-hidden="true" />;
}

const ART_GRADIENTS: Array<[string, string]> = [
  ['#1f7a4d', '#0b2f20'],
  ['#4653d8', '#141838'],
  ['#b04a8f', '#32112b'],
  ['#c07a2b', '#3a2009'],
  ['#2b8fa8', '#0d2a33'],
  ['#7b4bd1', '#221239'],
  ['#b8443c', '#36120f'],
  ['#3b7d4f', '#102618'],
];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

interface ArtworkProps {
  item: {
    artworkPath?: string | null;
    artworkUrl?: string | null;
    title?: string | null;
    name?: string | null;
  } | null | undefined;
  className?: string;
  rounded?: string;
  alt?: string;
}

export function Artwork({ item, className = 'h-10 w-10', rounded = 'rounded-md', alt }: ArtworkProps) {
  const src = artworkSrc(item);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const label = item?.title || item?.name || 'Artwork';
  const [from, to] = ART_GRADIENTS[hashString(label) % ART_GRADIENTS.length];
  return (
    <div
      className={cn(
        'relative flex shrink-0 select-none items-center justify-center overflow-hidden bg-white/[0.05] ring-1 ring-inset ring-white/[0.06]',
        rounded,
        className
      )}
      style={!src || failed ? { background: `linear-gradient(140deg, ${from}, ${to})` } : undefined}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt ?? label}
          className="artwork-img h-full w-full object-cover"
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <Music2 className="h-[42%] w-[42%] text-white/35" strokeWidth={1.6} aria-hidden="true" />
      )}
    </div>
  );
}

export function ProviderBadge({ provider, className }: { provider: string; className?: string }) {
  const config =
    provider === 'spotify'
      ? { label: 'Spotify', cls: 'bg-[#1ed760]/15 text-[#4be281]' }
      : provider === 'youtube'
        ? { label: 'YouTube Music', cls: 'bg-[#ff3b5c]/15 text-[#ff869a]' }
        : provider === 'local'
          ? { label: 'Local', cls: 'bg-white/10 text-white/70' }
          : { label: provider || 'Unknown', cls: 'bg-white/10 text-white/70' };
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-[4px] px-1.5 py-[3px] text-[9.5px] font-bold uppercase leading-none tracking-[0.06em]',
        config.cls,
        className
      )}
    >
      {config.label}
    </span>
  );
}

export function SyncBadge({ synced, wordSynced }: { synced: boolean; wordSynced?: boolean }) {
  if (wordSynced) {
    return <span className="rounded-full bg-spotify-green/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-spotify-green">Word sync</span>;
  }
  if (synced) {
    return <span className="rounded-full bg-spotify-green/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-spotify-green/90">Synced</span>;
  }
  return <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300/90">Plain text</span>;
}

export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
        checked ? 'bg-spotify-green' : 'bg-white/20'
      )}
    >
      <span
        className={cn(
          'inline-block h-3.5 w-3.5 transform rounded-full bg-black/90 shadow transition-transform',
          checked ? 'translate-x-[18px] bg-black' : 'translate-x-[4px] bg-white/90'
        )}
      />
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      {icon ? <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.04] text-spotify-muted">{icon}</div> : null}
      <h3 className="text-lg font-bold tracking-[-0.015em] text-white">{title}</h3>
      {description ? <p className="mt-2 max-w-md text-sm leading-relaxed text-spotify-muted">{description}</p> : null}
      {children ? <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div> : null}
    </div>
  );
}

export function ErrorBanner({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-100', className)}>
      <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-300" />
      <div className="min-w-0 flex-1 break-words leading-relaxed">{message}</div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white transition hover:bg-white/20">
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-4 flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h2 className="truncate text-[24px] font-extrabold tracking-[-0.025em] text-white">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-spotify-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  widthClass = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="animate-fade-in fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('animate-scale-in flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121417]/95 shadow-popover backdrop-blur-2xl', widthClass)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-white">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-spotify-muted">{subtitle}</p> : null}
          </div>
          <IconButton label="Close dialog" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.07] px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-white">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs leading-relaxed text-spotify-muted">{hint}</span> : null}
    </label>
  );
}
