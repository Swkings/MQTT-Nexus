import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';
import { desktop } from '../lib/desktop';

interface CopyButtonProps {
  title: string;
  text: string | (() => string);
  children?: ReactNode;
  className?: string;
  icon?: LucideIcon;
}

export function CopyButton({ title, text, children, className, icon = Copy }: CopyButtonProps) {
  const [result, setResult] = useState<'Copied' | 'Copy failed' | null>(null);

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), 1600);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      const content = typeof text === 'function' ? text() : text;
      if (desktop) await desktop.copyText(content);
      else await navigator.clipboard.writeText(content);
      setResult('Copied');
    } catch {
      setResult('Copy failed');
    }
  }

  const Icon = result === 'Copied' ? Check : result ? TriangleAlert : icon;
  return (
    <button
      type="button"
      title={result ?? title}
      aria-label={result ?? title}
      onClick={copy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-(--text-secondary) hover:bg-(--bg-tertiary) hover:text-(--accent)',
        className ?? 'p-1',
        result === 'Copied' && 'text-(--accent)',
        result === 'Copy failed' && 'text-(--danger)',
      )}
    >
      <Icon size={14} />
      {children}
      {result && <span role="status" className="sr-only">{result}</span>}
    </button>
  );
}
