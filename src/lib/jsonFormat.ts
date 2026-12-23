// Capture complete scalar tokens. Anything else is punctuation or an invalid character.
const tokens = /("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)|[^ \t\r\n]/g;

// Reformat only whitespace. Reserializing JSON.parse's result would round large
// integers, reorder numeric keys and discard duplicate properties.
export function formatJson(text: string): string | null {
  try {
    JSON.parse(text);
  } catch {
    return null;
  }

  let result = '';
  let depth = 0;
  let previous = '';
  for (const [token] of text.matchAll(tokens)) {
    const opened = previous === '[' || previous === '{';
    const closing = token === ']' || token === '}';
    if (closing) depth--;
    // Adjacent opening and closing brackets keep empty collections on one line.
    if (previous === ',' || opened !== closing) result += '\n' + '  '.repeat(depth);
    result += token === ':' ? ': ' : token;
    if (token === '[' || token === '{') depth++;
    previous = token;
    // Bound the quadratic indentation growth of deeply nested input.
    if (result.length > text.length + 4 * 1024 * 1024) return null;
  }
  return result;
}

// Some engines omit positions. For invalid input only, find the first misplaced
// token or point to the end when the document is incomplete.
function errorOffset(text: string) {
  const ends: string[] = [];
  let next: 'value' | 'key' | 'colon' | 'separator' = 'value';
  let opened = false;
  for (const match of text.matchAll(tokens)) {
    const [token, scalar] = match;
    const end = ends.at(-1);
    if (token === end && (opened || next === 'separator')) {
      ends.pop();
      next = 'separator';
    } else if (next === 'separator' && end && token === ',') next = end === '}' ? 'key' : 'value';
    else if (next === 'key' && scalar && token.startsWith('"')) next = 'colon';
    else if (next === 'colon' && token === ':') next = 'value';
    else if (next === 'value' && scalar) next = 'separator';
    else if (next === 'value' && (token === '[' || token === '{')) {
      ends.push(token === '[' ? ']' : '}');
      next = token === '[' ? 'value' : 'key';
    } else return match.index;
    opened = token === '[' || token === '{';
  }
  return text.length;
}

export function jsonErrorPosition(text: string, error: unknown) {
  // Never expose a parser message, which may contain a password.
  const location = error instanceof SyntaxError && /\bline (\d+) column (\d+)\)?$/i.exec(error.message);
  if (location) return { line: Number(location[1]), column: Number(location[2]) };
  const lines = text.slice(0, errorOffset(text)).split(/\r\n?|\n/);
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}
