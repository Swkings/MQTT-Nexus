export type Language = 'go' | 'python' | 'cpp' | 'java' | 'typescript';

interface Field {
  key: string;
  name: string;
  type: string;
  missing: boolean;
}

interface Syntax {
  header: string;
  integer: string;
  decimal: string;
  string: string;
  boolean: string;
  unknown: string;
  array: (item: string) => string;
  nullable: (type: string) => string;
  field: (field: Field) => string;
  object: (name: string, fields: string, root: boolean) => string;
  alias: (name: string, type: string) => string;
}

const jsonKey = ({ key, name }: Field) => key === name ? '' : ` // JSON key ${JSON.stringify(key)}`;
const block = (fields: string) => fields ? `{\n${fields}\n}` : '{}';

function alignGoFields(fields: Field[]) {
  // Ignore exceptionally wide columns so one oversized key cannot pad every other line.
  const width = (column: 'name' | 'type') =>
    fields.reduce((max, field) => field[column].length > 48 ? max : Math.max(max, field[column].length), 0);
  const names = width('name');
  const types = width('type');
  return fields.map(field => ({
    ...field, name: field.name.padEnd(names), type: field.type.padEnd(types),
  }));
}

const syntax: Record<Language, Syntax> = {
  go: {
    header: '',
    integer: 'int64', decimal: 'float64', string: 'string', boolean: 'bool', unknown: 'interface{}',
    array: item => `[]${item}`,
    nullable: type => `*${type}`,
    field: ({ key, name, type }) => {
      const tag = JSON.stringify(key === '-' ? '-,' : key).replaceAll('`', '\\x60');
      return `\t${name} ${type} \`json:${tag}\``;
    },
    object: (name, fields) => fields ? `type ${name} struct ${block(fields)}` : `type ${name} struct{}`,
    alias: (name, type) => `type ${name} ${type}`,
  },
  python: {
    header: 'from dataclasses import dataclass, field\nfrom typing import Any, List, Optional',
    integer: 'int', decimal: 'float', string: 'str', boolean: 'bool', unknown: 'Any',
    array: item => `List[${item}]`,
    nullable: type => `Optional[${type}]`,
    field: ({ key, name, type }) => {
      const metadata = key === name ? '' : ` = field(metadata={"json": ${JSON.stringify(key)}})`;
      return `    ${name}: ${type}${metadata}`;
    },
    object: (name, fields) => `@dataclass\nclass ${name}:\n${fields || '    pass'}`,
    alias: (name, type) => `${name} = ${type}`,
  },
  typescript: {
    header: '',
    integer: 'number', decimal: 'number', string: 'string', boolean: 'boolean', unknown: 'unknown',
    array: item => `${item}[]`,
    nullable: type => `(${type} | null)`,
    field: ({ name, type, missing }) => `  ${name}${missing ? '?' : ''}: ${type};`,
    object: (name, fields) => `export interface ${name} ${block(fields)}`,
    alias: (name, type) => `export type ${name} = ${type};`,
  },
  cpp: {
    header: '#include <any>\n#include <cstdint>\n#include <optional>\n#include <string>\n#include <vector>',
    integer: 'std::int64_t', decimal: 'double', string: 'std::string', boolean: 'bool', unknown: 'std::any',
    array: item => `std::vector<${item}>`,
    nullable: type => `std::optional<${type}>`,
    field: field => `    ${field.type} ${field.name};${jsonKey(field)}`,
    object: (name, fields) => `struct ${name} ${block(fields)};`,
    alias: (name, type) => `using ${name} = ${type};`,
  },
  java: {
    header: 'import java.util.ArrayList;\nimport java.util.List;',
    integer: 'Long', decimal: 'Double', string: 'String', boolean: 'Boolean', unknown: 'Object',
    array: item => `List<${item}>`,
    nullable: type => type,
    field: field => `    private ${field.type} ${field.name};${jsonKey(field)}`,
    object: (name, fields, root) => `${root ? 'public ' : ''}class ${name} ${block(fields)}`,
    alias: (name, type) => type.startsWith('List<')
      ? `public class ${name} extends ${type.replace('List<', 'ArrayList<')} {}`
      : `public class ${name} {\n    private ${type} value;\n}`,
  },
};

const keywords = (words: string) => new Set(words.trim().split(/\s+/));
const reserved = {
  python: keywords(`
    and as assert async await break class continue def del elif else except finally for from global if
    import in is lambda nonlocal not or pass raise return try while with yield
    Any List Optional True False None dataclass field str bool int float
  `),
  java: keywords(`
    abstract assert boolean break byte case catch char class const continue default do double else enum extends
    final finally float for goto if implements import instanceof int interface long native new package private
    protected public return short static strictfp super switch synchronized this throw throws transient try
    void volatile while true false null ArrayList List Object Long Double String Boolean
  `),
  cpp: keywords(`
    alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t char16_t char32_t
    class co_await co_return co_yield compl concept const consteval constexpr constinit const_cast continue
    decltype default delete do double dynamic_cast else enum explicit export extern false float for friend
    goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private
    protected public register reinterpret_cast requires return short signed sizeof static static_assert
    static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned
    using virtual void volatile wchar_t while xor xor_eq std NULL EOF
  `),
};

function pascalCase(value: string) {
  const words = value.match(/[a-zA-Z0-9]+/g) ?? [];
  return words.map(word => word[0].toUpperCase() + word.slice(1)).join('');
}

function unique(base: string, used: Set<string>) {
  let name = base;
  for (let i = 2; used.has(name); i++) name = base + i;
  used.add(name);
  return name;
}

function fieldName(key: string, lang: Language, types: Set<string>, used: Set<string>) {
  if (lang === 'typescript') return /^[$A-Za-z_][$\w]*$/.test(key) ? key : JSON.stringify(key);
  if (lang === 'go') {
    const name = pascalCase(key);
    return unique(/^[A-Z]/.test(name) ? name : 'Field' + name, used);
  }
  const name = key.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_(?=[A-Z]|$)/, '') || 'value';
  return unique(/^\d/.test(name) || types.has(name) ? 'field_' + name : name, used);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function generateCode(json: unknown, lang: Language, rootName = 'Message'): string {
  if (!Object.hasOwn(syntax, lang)) return '';
  const format = syntax[lang];
  const types = new Set<string>(lang === 'go' || lang === 'typescript' ? [] : reserved[lang]);
  const declarations: string[] = [];
  const base = pascalCase(rootName);
  const root = unique(/^[A-Z]/.test(base) ? base : 'Message' + base, types);

  // Inspect every item. Only emit a named type when its declaration can be built.
  function infer(samples: unknown[], suggested: string, missing = false, depth = 0): string {
    if (depth >= 100) return format.unknown;
    const values = samples.filter(value => value != null);
    if (!values.length) return format.unknown;
    let type: string;
    if (values.every(Array.isArray)) {
      type = format.array(infer(values.flat(), suggested + 'Item', false, depth + 1));
    } else if (values.every(isRecord)) {
      type = suggested === root ? root : unique(suggested, types);
      const columns = new Map<string, unknown[]>();
      for (const record of values) {
        for (const [key, value] of Object.entries(record)) {
          const column = columns.get(key) ?? [];
          column.push(value);
          columns.set(key, column);
        }
      }
      const fields = Array.from(columns, ([key, column]) => {
        const missing = column.length < values.length;
        return { key, type: infer(column, type + (pascalCase(key) || 'Field'), missing, depth + 1), missing };
      });
      const used = new Set<string>();
      const named = fields.map(field => ({ ...field, name: fieldName(field.key, lang, types, used) }));
      const lines = (lang === 'go' ? alignGoFields(named) : named).map(format.field);
      declarations.push(format.object(type, lines.join('\n'), type === root));
    } else if (values.every(value => typeof value === 'number')) {
      type = values.every(Number.isSafeInteger) ? format.integer : format.decimal;
    } else if (values.every(value => typeof value === 'string')) {
      type = format.string;
    } else if (values.every(value => typeof value === 'boolean')) {
      type = format.boolean;
    } else {
      return format.unknown;
    }
    return values.length < samples.length || (missing && lang !== 'typescript') ? format.nullable(type) : type;
  }

  const type = infer([json], root);
  if (type !== root) declarations.push(format.alias(root, type));
  return [format.header, ...declarations].filter(Boolean).join(lang === 'python' ? '\n\n\n' : '\n\n') + '\n';
}
