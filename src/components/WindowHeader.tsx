import { useEffect, useState, type ReactNode } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { desktop } from '../lib/desktop';
import { cn } from '../lib/utils';

interface WindowHeaderProps {
  children: ReactNode;
  className?: string;
  canClose?: () => Promise<boolean>;
}

export function WindowHeader({ children, className, canClose }: WindowHeaderProps) {
  const mac = desktop?.platform === 'darwin';
  const controls = mac ? undefined : desktop;
  const [maximised, setMaximised] = useState(false);

  useEffect(() => {
    if (!controls) return;
    const off = controls.onMaximiseChange(setMaximised);
    void controls.window.IsMaximised().then(setMaximised);
    return off;
  }, [controls]);

  const toggleLabel = maximised ? 'Restore window' : 'Maximise window';
  return (
    <header className={cn('flex h-[50px] shrink-0 items-center border-b bg-(--bg-secondary)',
      desktop && 'nx-titlebar', mac && 'pl-[78px]', className)}
      onDoubleClick={event => {
        if (controls && !(event.target as Element).closest('button, .nx-window-controls')) {
          void controls.window.ToggleMaximise();
        }
      }}>
      {children}
      {controls && (
        <div className="nx-window-controls mx-3 flex shrink-0 items-center gap-1 border-l pl-3" role="group" aria-label="Window controls">
          <button className="nx-icon rounded-full" aria-label="Minimise window" title="Minimise window"
            onClick={() => controls.window.Minimise()}>
            <Minus size={15} />
          </button>
          <button className="nx-icon rounded-full" aria-label={toggleLabel} title={toggleLabel}
            onClick={() => controls.window.ToggleMaximise()}>
            {maximised ? <Copy size={13} className="rotate-180" /> : <Square size={12} />}
          </button>
          <button className="nx-icon rounded-full hover:bg-(--danger) hover:text-(--bg-primary)" aria-label="Close window"
            title="Close window" onClick={async () => {
              if (!canClose || await canClose()) await controls.window.Close();
            }}>
            <X size={16} />
          </button>
        </div>
      )}
    </header>
  );
}
