import { useMemo, useState } from 'react';
import { Code2 } from 'lucide-react';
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
  const code = useMemo(() => generateCode(json, language, topicName.split('/').pop() || 'Message'),
    [json, language, topicName]);
  if (!isOpen) return null;

  return (
    <FormDialog title="Generate data structure" className="max-w-3xl" icon={Code2} onClose={onClose}>
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <select
          className="nx-input min-w-0"
          aria-label="Language"
          value={language}
          onChange={event => setLanguage(event.target.value as Language)}
          data-initial-focus
        >
          {Object.entries(languages).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <CopyButton key={language} title="Copy code" text={code} className="nx-button">Copy code</CopyButton>
      </div>
      <div className="h-[min(58dvh,34rem)] overflow-auto p-4 text-[13px]">
        <SyntaxHighlighter
          language={language}
          style={theme.mode === 'light' ? vs : dark}
          customStyle={{ background: 'transparent', padding: 0, margin: 0 }}
        >
          {code}
        </SyntaxHighlighter>
      </div>
    </FormDialog>
  );
}
