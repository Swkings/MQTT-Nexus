import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';

interface FormDialogProps {
  title: string;
  icon: LucideIcon;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

export function FormDialog({ title, icon: Icon, onClose, className, children }: FormDialogProps) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef(false);

  // A native modal keeps background controls inert and restores focus on close.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={event => { backdropPress.current = event.target === event.currentTarget; }}
      onClick={event => {
        if (backdropPress.current && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'm-auto w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-xl border border-(--border-strong) p-0 text-(--text-primary) shadow-2xl backdrop:bg-slate-950/55',
        className,
      )}
    >
      <div className="flex max-h-[calc(100dvh-2.5rem)] min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-2.5 border-b bg-(--bg-secondary) px-4 py-3 sm:px-5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-(--accent-soft) text-(--accent)">
            <Icon size={17} aria-hidden="true" />
          </span>
          <h2 id={heading} className="min-w-0 flex-1 text-[15px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="nx-icon -mr-1.5" aria-label="Close" title="Close">
            <X className="size-4" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
