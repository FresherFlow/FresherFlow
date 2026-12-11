import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { asText, asNullableText, asNonBlankText, asTextList, asNumber } =
  await loadModule('coerce.ts', 'src');

// Characterization oracles: the verbatim pre-migration bodies this module
// replaces. jobs.ts and companies.ts shared the first four; account.ts
// had text/number/textList; show-submission-result.ts had its own text.
// Looping these over a corpus proves the migration changed no output.
const oracleAsText = (value) => (typeof value === 'string' ? value : '');
const oracleAsNullableText = (value) =>
  typeof value === 'string' && value ? value : null;
const oracleAccountText = (value) =>
  typeof value === 'string' && value.trim() ? value : null;
const oracleAsNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const oracleAsTextList = (value) =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string')
    : [];

const TAB_AND_NEWLINE = String.fromCharCode(9, 10);

const CORPUS = [
  undefined, null, false, true,
  0, 1, -1, 3.14, Number.NaN, Infinity, -Infinity,
  '', ' ', '   ', TAB_AND_NEWLINE, ' x ', 'x', '2024', '42',
  [], ['a', ''], {}, { a: 1 },
];

test('asText: strings pass through untrimmed, everything else is empty', () => {
  assert.equal(asText('Acme'), 'Acme');
  assert.equal(asText(''), '');
  assert.equal(asText('   '), '   ');
  assert.equal(asText('  Acme  '), '  Acme  ');
  for (const value of [undefined, null, 42, true, Number.NaN, {}, ['a']]) {
    assert.equal(asText(value), '', 'asText(' + String(value) + ')');
  }
  for (const value of CORPUS) assert.equal(asText(value), oracleAsText(value));
});

test('asNullableText: empty and non-strings are null, whitespace-only is kept', () => {
  assert.equal(asNullableText('Acme'), 'Acme');
  assert.equal(asNullableText('  Acme  '), '  Acme  ');
  assert.equal(asNullableText(''), null);
  // No trim gate here: whitespace-only survives (unlike asNonBlankText).
  assert.equal(asNullableText('   '), '   ');
  assert.equal(asNullableText(TAB_AND_NEWLINE), TAB_AND_NEWLINE);
  for (const value of [undefined, null, 0, 42, false, {}, []]) {
    assert.equal(asNullableText(value), null);
  }
  for (const value of CORPUS) {
    assert.equal(asNullableText(value), oracleAsNullableText(value));
  }
});

test('asNonBlankText reproduces the former account text() exactly', () => {
  assert.equal(asNonBlankText('Acme'), 'Acme');
  // Survivors are returned untrimmed; only the blank check trims.
  assert.equal(asNonBlankText('  Acme  '), '  Acme  ');
  assert.equal(asNonBlankText(''), null);
  assert.equal(asNonBlankText('   '), null);
  assert.equal(asNonBlankText(TAB_AND_NEWLINE), null);
  for (const value of [undefined, null, 0, 42, true, {}, []]) {
    assert.equal(asNonBlankText(value), null);
  }
  for (const value of CORPUS) {
    assert.equal(asNonBlankText(value), oracleAccountText(value));
  }
});

test('asNumber: finite numbers only, NaN and numeric strings rejected', () => {
  assert.equal(asNumber(0), 0);
  assert.equal(asNumber(2024), 2024);
  assert.equal(asNumber(-3.5), -3.5);
  assert.ok(Object.is(asNumber(-0), -0));
  assert.equal(asNumber(Number.NaN), null);
  assert.equal(asNumber(Infinity), null);
  assert.equal(asNumber(-Infinity), null);
  for (const value of [undefined, null, '42', '2024', '', true, {}, []]) {
    assert.equal(asNumber(value), null, 'asNumber(' + String(value) + ')');
  }
  for (const value of CORPUS) assert.equal(asNumber(value), oracleAsNumber(value));
});

test('asTextList: string elements verbatim, non-strings dropped, non-arrays empty', () => {
  assert.deepEqual(asTextList(['Bengaluru', 'Hyderabad']), ['Bengaluru', 'Hyderabad']);
  assert.deepEqual(asTextList([]), []);
  // Mixed array: numbers/null/objects/booleans dropped; '' and '  ' kept verbatim.
  assert.deepEqual(
    asTextList(['a', 42, '', null, '  ', {}, [], true, 'b']),
    ['a', '', '  ', 'b'],
  );
  // A bare string is not a list.
  assert.deepEqual(asTextList('Bengaluru'), []);
  for (const value of [undefined, null, 42, true, {}, 'x']) {
    assert.deepEqual(asTextList(value), []);
  }
  for (const value of CORPUS) {
    assert.deepEqual(asTextList(value), oracleAsTextList(value));
  }
});

test('canonical helpers deliberately differ from find-walkins inline coercion', () => {
  // Mirrors of the inline expressions in tools/find-walkins.ts. These
  // divergences are why that tool keeps its inline String()/typeof code:
  // swapping in the canonical helpers would change malformed-payload output.
  const walkinString = (value) => String(value ?? '');
  const walkinNullableString = (value) => (value == null ? null : String(value));
  const walkinStringList = (value) =>
    Array.isArray(value) ? value.map(String) : [];
  const walkinNumber = (value) => (typeof value === 'number' ? value : null);

  // Required string fields: String() stringifies, asText drops to ''.
  assert.equal(walkinString(42), '42');
  assert.equal(asText(42), '');
  assert.equal(walkinString(true), 'true');
  assert.equal(asText(true), '');

  // Nullable string fields: '' stays '' and 42 stays '42' inline.
  assert.equal(walkinNullableString(''), '');
  assert.equal(asNullableText(''), null);
  assert.equal(walkinNullableString(42), '42');
  assert.equal(asNullableText(42), null);
  assert.equal(walkinNullableString('   '), '   ');
  assert.equal(asNonBlankText('   '), null);

  // List fields: map(String) stringifies elements, asTextList drops them.
  assert.deepEqual(walkinStringList([1, null, 'a']), ['1', 'null', 'a']);
  assert.deepEqual(asTextList([1, null, 'a']), ['a']);

  // Nullable number fields: typeof passes NaN/Infinity, asNumber rejects.
  assert.ok(Number.isNaN(walkinNumber(Number.NaN)));
  assert.equal(asNumber(Number.NaN), null);
  assert.equal(walkinNumber(Infinity), Infinity);
  assert.equal(asNumber(Infinity), null);
});
