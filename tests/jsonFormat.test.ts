import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBrokerConfig } from '../src/lib/brokerConfig';
import { formatJson, jsonErrorPosition } from '../src/lib/jsonFormat';

test('formats nested JSON with two spaces and keeps empty collections compact', () => {
  const data = [{ name: '设备', topics: ['room/+', 'room/#'], saved: true }, [], {}, null];
  const formatted = JSON.stringify(data, null, 2);
  for (const source of [JSON.stringify(data), JSON.stringify(data, null, 4), formatted]) {
    assert.equal(formatJson(source), formatted);
  }
  assert.equal(formatJson(' [ {  }, [ \r\n ] ] '), '[\n  {},\n  []\n]');
  for (const value of ['true', 'false', 'null', '-0', '" a   b "']) assert.equal(formatJson('\t' + value + '\r'), value);
});

test('preserves numeric spelling, order, duplicate keys and every character inside strings', () => {
  const input = String.raw`{"2":9007199254740993,"1":-0,"2":1.00E+500,"\\\"": "  [,] \t { : } \" \\ \/ \u00af \n  "}`;
  const pretty = String.raw`{
  "2": 9007199254740993,
  "1": -0,
  "2": 1.00E+500,
  "\\\"": "  [,] \t { : } \" \\ \/ \u00af \n  "
}`;
  assert.equal(formatJson(input), pretty);
  assert.equal(formatJson(pretty), pretty);
});

test('invalid JSON stays unformatted and only reports a one-based position', () => {
  for (const [input, line, column] of [
    ['', 1, 1],
    ['[ \n', 2, 1],
    ['[\r\n {"password":"test-secret"},\r\n  ]', 3, 3],
    ['{\n "x":false\n "y":null\n}', 3, 2],
    ['[{"value":[1,2]}\r, \r  }', 3, 3],
    ['{"payload":\n  }', 2, 3],
  ] as const) {
    assert.equal(formatJson(input), null);
    const result = parseBrokerConfig(input);
    assert.ok('error' in result);
    assert.doesNotMatch(result.error, /test-secret/);
    assert.deepEqual(result.position, { line, column });
    // WebKit may omit both the line and column in its exception.
    assert.deepEqual(jsonErrorPosition(input, new SyntaxError()), { line, column });
  }
});

test('limits output expansion for excessive indentation without misreporting a syntax error', () => {
  const nested = '['.repeat(10_000) + ']'.repeat(10_000);
  assert.equal(formatJson(nested), null);
  assert.equal('position' in parseBrokerConfig(nested), false);
});
