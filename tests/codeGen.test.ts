import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generateCode, type Language } from '../src/lib/codeGen';

const languages: Language[] = ['go', 'python', 'cpp', 'java', 'typescript'];

test('nullable and nested arrays reference emitted item declarations in each language', () => {
  const sample = {
    points: [null, { x: 1, active: true }, { x: 1.5 }],
    grid: [[], [{ ok: true }]],
    empty: [null],
  };
  const fields = {
    go: ['Points []*MessagePointsItem', 'Grid [][]MessageGridItemItem', 'X float64', 'Active *bool'],
    python: ['points: List[Optional[MessagePointsItem]]', 'grid: List[List[MessageGridItemItem]]', 'x: float', 'active: Optional[bool]'],
    cpp: ['std::vector<std::optional<MessagePointsItem>> points', 'std::vector<std::vector<MessageGridItemItem>> grid', 'double x', 'std::optional<bool> active'],
    java: ['List<MessagePointsItem> points', 'List<List<MessageGridItemItem>> grid', 'Double x', 'Boolean active'],
    typescript: ['points: (MessagePointsItem | null)[]', 'grid: MessageGridItemItem[][]', 'x: number', 'active?: boolean'],
  };
  for (const lang of languages) {
    const code = generateCode(sample, lang);
    const declarations = lang === 'go' ? code.replace(/ +/g, ' ') : code;
    for (const field of fields[lang]) assert.ok(declarations.includes(field), `${lang} missing ${field}`);
    assert.match(code, /(?:type|class|struct|interface) MessagePointsItem\b/);
    assert.match(code, /(?:type|class|struct|interface) MessageGridItemItem\b/);
    assert.doesNotMatch(code, /MessageEmptyItem/);
  }
});

test('numeric topics, duplicate normalized keys and reserved names remain valid identifiers', () => {
  const sample = { 'a-b': {}, a_b: {}, class: 'test', '1': 1, 'quote"`': true };
  for (const lang of languages) {
    const code = generateCode(sample, lang, '123 sensor!');
    assert.match(code, /(?:type|class|struct|interface) Message123Sensor\b/);
    assert.match(code, /(?:type|class|struct|interface) Message123SensorAB\b/);
    assert.match(code, /(?:type|class|struct|interface) Message123SensorAB2\b/);
  }
  const go = generateCode(sample, 'go');
  assert.match(go, /AB2 +MessageAB2/);
  assert.ok(go.includes('\\x60'));
  assert.match(generateCode(sample, 'typescript'), /"a-b": MessageAB/);
  assert.match(generateCode(sample, 'python'), /field_class: str = field\(metadata=\{"json": "class"\}\)/);
  assert.match(generateCode(sample, 'cpp'), /std::string field_class;/);
  assert.match(generateCode(sample, 'java'), /String field_class;/);
});

test('a root collection emits one public Java class and avoids type name collisions', () => {
  const code = generateCode([[{ flags: [null, true] }]], 'java', 'list');
  assert.equal(code.match(/public class/g)?.length, 1);
  assert.match(code, /class List2ItemItem \{/);
  assert.match(code, /public class List2 extends ArrayList<List<List2ItemItem>>/);
  assert.match(generateCode({ inner: {} }, 'java'), /public class Message \{/);
});

test('empty, scalar and mixed payloads have a usable fallback type', () => {
  assert.match(generateCode([1, false], 'go', '#'), /type Message \[\]interface\{\}/);
  assert.match(generateCode([], 'typescript'), /export type Message = unknown\[\];/);
  assert.match(generateCode({}, 'python'), /class Message:\n    pass/);
  assert.match(generateCode(null, 'cpp'), /using Message = std::any;/);
  assert.match(generateCode(true, 'java'), /private Boolean value;/);
});

test('Go structs align each column independently and keep the original tag text', () => {
  const code = generateCode({ a: 42, status: 'healthy', active: false, inner: {} }, 'go');
  assert.equal(code, [
    'type MessageInner struct{}',
    '',
    'type Message struct {',
    '\tA      int64        `json:"a"`',
    '\tStatus string       `json:"status"`',
    '\tActive bool         `json:"active"`',
    '\tInner  MessageInner `json:"inner"`',
    '}',
    '',
  ].join('\n'));
  const longKey = 'k'.repeat(500);
  const wide = generateCode({ [longKey]: true, x: 1, speed: 4 }, 'go');
  assert.ok(wide.includes(`\`json:"${longKey}"\``));
  assert.match(wide, /\tX     int64 `json:"x"`/);
});

test('generated files have compact empty declarations and end in a single newline', () => {
  const expected = {
    go: 'type Message struct{}', typescript: 'export interface Message {}', java: 'public class Message {}',
    cpp: 'struct Message {};', python: '@dataclass\nclass Message:\n    pass',
  };
  for (const lang of languages) {
    const code = generateCode({}, lang);
    assert.ok(code.endsWith(expected[lang] + '\n'));
    assert.doesNotMatch(code, /[ \t]+$/m);
  }
});
