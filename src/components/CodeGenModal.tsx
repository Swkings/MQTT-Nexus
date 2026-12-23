import { useMemo, useState } from 'react';
import { Code2, WrapText } from 'lucide-react';
import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light';
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript';
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java';
import cpp from 'react-syntax-highlighter/dist/esm/languages/prism/cpp';
import vs from 'react-syntax-highlighter/dist/esm/styles/prism/vs';
import dark from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus';
import { generateCode, type Language } from '../lib/codeGen';
import { useTheme } from '../contexts/ThemeContext';
import { FormDialog } from './FormDialog';
import { CopyButton } from './CopyButton';
import { IconButton } from './IconButton';

const languages = { go: 'Go', python: 'Python', typescript: 'TypeScript', java: 'Java', cpp: 'C++' };
for (const [id, grammar] of Object.entries({ go, python, typescript, java, cpp })) {
  SyntaxHighlighter.registerLanguage(id, grammar);
}

interface CodeGenModalProps {
  isOpen: boolean;
  onClose: () => void;
  json: object;
  topicName: string;
}

export function CodeGenModal({ isOpen, onClose, json, topicName }: CodeGenModalProps) {
  const { theme } = useTheme();
  const [language, setLanguage] = useState<Language>('go');
  const [wrap, setWrap] = useState(true);
  const code = useMemo(() => generateCode(json, language, topicName.split('/').pop() || 'Message'),
    [json, language, topicName]);
  if (!isOpen) return null;

  return (
    <FormDialog title="Generate data structure" className="max-w-4xl" icon={Code2} onClose={onClose}>
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        <select
          className="nx-input mr-auto h-8 min-w-0 py-0"
          aria-label="Language"
          value={language}
          onChange={event => setLanguage(event.target.value as Language)}
          data-initial-focus
        >
          {Object.entries(languages).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <IconButton icon={WrapText} label="Wrap long lines" aria-pressed={wrap}
          className="aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent)" onClick={() => setWrap(!wrap)} />
        <CopyButton key={language} title="Copy code" text={code} className="nx-icon" />
      </div>
      {/* CSS counters keep line numbers out of the selected and copied text. */}
      <SyntaxHighlighter
        key={language}
        language={language}
        role="region"
        aria-label={`Generated ${languages[language]} code`}
        tabIndex={0}
        style={{ ...(theme.mode === 'light' ? vs : dark), 'pre[class*="language-"]': {} }}
        className="nx-code h-[min(62dvh,38rem)] min-h-0 overflow-auto py-3 [counter-reset:line]"
        codeTagProps={{
          className: wrap ? 'block wrap-anywhere' : 'block w-max min-w-full',
          style: { font: 'inherit', whiteSpace: wrap ? 'pre-wrap' : 'pre' },
        }}
        wrapLines
        lineProps={{
          className: 'relative block pr-4 pl-16 [counter-increment:line] hover:bg-(--bg-secondary) ' +
            'before:absolute before:inset-y-0 before:left-0 before:w-12 before:border-r before:pr-2.5 before:text-right ' +
            'before:text-[11px] before:text-(--text-tertiary) before:tabular-nums before:select-none before:content-[counter(line)]',
        }}
      >
        {code}
      </SyntaxHighlighter>
    </FormDialog>
  );
}
