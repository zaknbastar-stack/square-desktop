import { useEffect } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { SHORTCUTS } from '../../lib/shortcuts';
import { cn } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { btnDanger, btnPrimary, btnSecondary, IconButton, Modal } from '../ui';

export function ShortcutsModal() {
  const open = useAppStore((s) => s.shortcutsOpen);
  const setOpen = useAppStore((s) => s.setShortcutsOpen);
  const groups = Array.from(new Set(SHORTCUTS.map((item) => item.group)));

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Keyboard shortcuts"
      subtitle="Work anywhere in the app when you are not typing in a text field"
      widthClass="max-w-2xl"
      footer={
        <button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
          Close
        </button>
      }
    >
      <div className="space-y-5">
        {groups.map((group) => (
          <section key={group}>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-spotify-muted">{group}</h3>
            <div className="overflow-hidden rounded-xl border border-white/[0.07]">
              {SHORTCUTS.filter((item) => item.group === group).map((shortcut, index) => (
                <div
                  key={`${shortcut.action}-${index}`}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm',
                    index > 0 && 'border-t border-white/[0.05]'
                  )}
                >
                  <span className="text-white/85">{shortcut.action}</span>
                  <span className="flex shrink-0 flex-wrap items-center gap-1">
                    {shortcut.keys.map((key) => (
                      <kbd key={key} className="rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-white/90">
                        {key}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

export function ConfirmDialog() {
  const confirmState = useAppStore((s) => s.confirmState);
  const resolveConfirm = useAppStore((s) => s.resolveConfirm);

  useEffect(() => {
    if (!confirmState) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        resolveConfirm(false);
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [confirmState, resolveConfirm]);

  if (!confirmState) return null;

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) resolveConfirm(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={confirmState.title}
        className="animate-scale-in w-full max-w-md rounded-2xl border border-white/10 bg-[#1c1c1c] p-6 shadow-popover"
      >
        <h2 className="text-lg font-bold text-white">{confirmState.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-spotify-muted">{confirmState.message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => resolveConfirm(false)} autoFocus>
            {confirmState.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="button"
            className={confirmState.danger ? btnDanger : btnPrimary}
            onClick={() => resolveConfirm(true)}
          >
            {confirmState.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastViewport() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-[100px] right-5 z-[130] flex w-[400px] max-w-[calc(100vw-40px)] flex-col gap-2">
      {toasts.map((toast) => {
        const icon =
          toast.kind === 'success' ? (
            <CircleCheck size={18} className="mt-0.5 shrink-0 text-spotify-green" />
          ) : toast.kind === 'error' ? (
            <CircleAlert size={18} className="mt-0.5 shrink-0 text-red-400" />
          ) : toast.kind === 'warning' ? (
            <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-300" />
          ) : (
            <Info size={18} className="mt-0.5 shrink-0 text-sky-300" />
          );
        return (
          <div
            key={toast.id}
            role="status"
            className={cn(
              'animate-toast-in pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px] leading-relaxed text-white shadow-popover',
              toast.kind === 'error'
                ? 'border-red-400/25 bg-[#2a1a1a]'
                : toast.kind === 'warning'
                  ? 'border-amber-300/20 bg-[#28231a]'
                  : 'border-white/10 bg-[#282828]'
            )}
          >
            {icon}
            <div className="min-w-0 flex-1 break-words">{toast.message}</div>
            <IconButton label="Dismiss notification" size="xs" onClick={() => dismissToast(toast.id)} className="-mr-1 -mt-0.5">
              <X size={14} />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
