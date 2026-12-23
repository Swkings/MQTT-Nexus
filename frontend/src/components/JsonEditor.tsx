import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { cn } from '../lib/utils';
import { JsonText } from './JsonText';

interface JsonEditorProps {
  editor: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  invalid: boolean;
  errorLine?: number;
}

export function JsonEditor({ editor, text, onChange, readOnly, invalid, errorLine }: JsonEditorProps) {
  const layer = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => text.split('\n'), [text]);
  const [cursor, setCursor] = useState(1);
  const [range, setRange] = useState({ first: 0, end: 80 });

  // Keep native selection, IME and clipboard handling. Only paint the visible
  // lines plus a margin, even for configurations with thousands of brokers.
  useLayoutEffect(() => {
    const input = editor.current!;
    const code = layer.current!;
    const height = parseFloat(getComputedStyle(input).lineHeight);
    function sync() {
      code.style.transform = `translateY(${-input.scrollTop}px)`;
      code.style.setProperty('--code-x', `${-input.scrollLeft}px`);
      const top = Math.floor(input.scrollTop / height);
      const bottom = top + Math.ceil(input.clientHeight / height);
      setRange(current => top >= current.first && bottom < current.end
        ? current : { first: Math.max(0, top - 16), end: bottom + 16 });
    }
    const observer = new ResizeObserver(sync);
    observer.observe(input);
    input.addEventListener('scroll', sync);
    sync();
    return () => {
      observer.disconnect();
      input.removeEventListener('scroll', sync);
    };
  }, [editor]);

  return (
    <div className="nx-code relative min-h-0 flex-1 overflow-hidden bg-(--input)">
      <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-3 select-none"
        style={{ paddingTop: `${range.first}lh` }}>
        {lines.slice(range.first, range.end).map((line, offset) => {
          const number = range.first + offset + 1;
          return (
            <div key={number} className={cn('flex h-[1lh]', number === errorLine ? 'bg-(--danger)/10' :
              number === cursor && 'bg-(--accent)/5')}>
              <span data-line={number} className={cn('nx-line-number w-12', number === errorLine ? 'text-(--danger)' :
                number === cursor && 'font-semibold text-(--accent)')} />
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="pl-4 whitespace-pre [transform:translateX(var(--code-x))]">
                  <JsonText text={line} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <textarea ref={editor} id="brokers-json" aria-label="Brokers JSON" value={text} readOnly={readOnly}
        aria-invalid={invalid} aria-describedby="broker-config-status"
        className="nx-code absolute inset-y-0 right-0 left-12 h-full w-[calc(100%-3rem)] resize-none bg-transparent px-4 py-3 text-transparent caret-(--text-primary) focus-visible:outline-none forced-colors:bg-[Canvas] forced-colors:text-[CanvasText]"
        wrap="off" spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
        onChange={event => onChange(event.target.value)}
        onSelect={event => setCursor(text.slice(0, event.currentTarget.selectionStart).split('\n').length)} />
    </div>
  );
}
