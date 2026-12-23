import { memo } from 'react';

// Render tokens as text nodes, including incomplete input while editing.
export const JsonText = memo(function JsonText({ text }: { text: string }) {
  // A pasted, minified configuration can otherwise create thousands of spans per keystroke.
  if (text.length > 65_536) return text;
  const tokens = text.split(/("(?:\\.|[^"\\\r\n])*"(?:[ \t]*:)?|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g);
  return tokens.map((token, i) => {
    if (i % 2 === 0) return token;
    const kind = token.endsWith(':') ? 'key' : token.startsWith('"') ? 'string'
      : /^(true|false|null)$/.test(token) ? 'literal' : 'number';
    return <span key={i} className={`nx-json-${kind}`}>{token}</span>;
  });
});
