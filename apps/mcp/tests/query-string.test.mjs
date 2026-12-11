import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const { buildQueryString } = await loadModule('http/queryString.ts', 'src');

// Characterization oracles: the verbatim per-site constructions this helper
// replaces. Looping them over a corpus proves the migration changed no URL
// bytes at any migrated site (for the submissions sites, over the enum values
// their only callers can pass; see the encoder test below).
const oracleSubmissionQuery = (key, status) => (status ? `?${key}=${encodeURIComponent(status)}` : '');

const oracleCheckUsername = (username) => `?${new URLSearchParams({ username })}`;

const oracleSearchColleges = (input) => {
  const params = new URLSearchParams();
  if (input.q) params.set('q', input.q);
  if (input.state) params.set('state', input.state);
  params.set('limit', String(input.limit ?? 15));
  return `?${params}`;
};

const oracleListMyApplications = (options) => {
  const params = new URLSearchParams();
  if (options.stage) params.set('stage', options.stage);
  if (options.limit) params.set('limit', String(options.limit));
  return params.size ? `?${params}` : '';
};

const oracleWalkinsParams = (input) => {
  const params = new URLSearchParams();
  const add = (key, value) => { if (value !== undefined) params.set(key, String(value)); };
  add('city', input.city);
  add('q', input.q);
  add('latitude', input.latitude);
  add('longitude', input.longitude);
  add('radiusKm', input.radiusKm);
  add('withinDays', input.withinDays);
  add('skills', input.skills);
  add('page', input.page);
  add('limit', input.limit);
  return params.toString();
};

const CORPUS = [
  '', ' ', 'Tamil Nadu', 'NIT Trichy', 'a+b', 'a&b=c', "o'reilly", 'paren(x)',
  'bang!', 'tilde~x', 'a/b?c#d', 'C++', 'react,node', 'café', 'Hyderabad',
  'PENDING_REVIEW', 'user_name1', 'New Delhi',
];

test('empty and all-undefined entries produce no query string', () => {
  assert.equal(buildQueryString([]), '');
  assert.equal(buildQueryString([['status', undefined]]), '');
  assert.equal(buildQueryString([['a', undefined], ['b', undefined]]), '');
});

test('undefined is skipped; order and surviving entries are preserved', () => {
  assert.equal(
    buildQueryString([['a', undefined], ['b', '2'], ['c', undefined], ['d', 4]]),
    '?b=2&d=4',
  );
});

test('empty string and zero are kept (only undefined is skipped)', () => {
  assert.equal(buildQueryString([['username', '']]), '?username=');
  assert.equal(buildQueryString([['page', 0]]), '?page=0');
  assert.equal(buildQueryString([['latitude', -90]]), '?latitude=-90');
});

test('encoding is URLSearchParams form encoding', () => {
  assert.equal(buildQueryString([['q', 'Tamil Nadu']]), '?q=Tamil+Nadu');
  assert.equal(buildQueryString([['q', 'a&b=c']]), '?q=a%26b%3Dc');
  assert.equal(buildQueryString([['skills', 'C++']]), '?skills=C%2B%2B');
  assert.equal(buildQueryString([['latitude', 17.4]]), '?latitude=17.4');
  assert.equal(buildQueryString([['n', 1e21]]), '?n=1e%2B21');
});

test('encoders agree on the submissions status alphabet but not in general', () => {
  // The only callers of listMySubmissions/getReviewQueue pass this zod enum,
  // whose alphabet ([A-Z_]) both encoders leave untouched.
  for (const status of ['PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'MERGED']) {
    assert.equal(encodeURIComponent(status), new URLSearchParams({ k: status }).toString().slice(2), status);
  }
  // Outside that alphabet they differ (space, quotes, parens, tilde...), which
  // is why free-text sites must already have been URLSearchParams-shaped.
  for (const value of ['a b', "o'reilly", 'paren(x)', 'tilde~x']) {
    assert.notEqual(encodeURIComponent(value), new URLSearchParams({ k: value }).toString().slice(2), value);
  }
});

test('submissions sites: byte-identical to the encodeURIComponent templates', () => {
  for (const status of [undefined, '', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'MERGED']) {
    assert.equal(
      buildQueryString([['status', status || undefined]]),
      oracleSubmissionQuery('status', status),
      `status=${status}`,
    );
    assert.equal(
      buildQueryString([['submissionStatus', status || undefined]]),
      oracleSubmissionQuery('submissionStatus', status),
      `submissionStatus=${status}`,
    );
  }
});

test('account sites: byte-identical to the former URLSearchParams code', () => {
  for (const username of [...CORPUS, 'abc_DEF123']) {
    assert.equal(buildQueryString([['username', username]]), oracleCheckUsername(username), username);
  }
  for (const q of [undefined, '', ...CORPUS]) {
    for (const state of [undefined, '', 'Tamil Nadu']) {
      for (const limit of [undefined, 0, 15, 50]) {
        const input = { q, state, limit };
        assert.equal(
          buildQueryString([['q', q || undefined], ['state', state || undefined], ['limit', limit ?? 15]]),
          oracleSearchColleges(input),
          JSON.stringify(input),
        );
      }
    }
  }
  for (const stage of [undefined, '', 'APPLIED', 'IN_REVIEW', 'PARTICIPATED']) {
    for (const limit of [undefined, 0, 1, 50]) {
      assert.equal(
        buildQueryString([['stage', stage || undefined], ['limit', limit || undefined]]),
        oracleListMyApplications({ stage, limit }),
        `${stage}/${limit}`,
      );
    }
  }
});

test('walkins site: byte-identical, including the url.search assignment', () => {
  const inputs = [
    {},
    { city: 'New Delhi' },
    { city: '', q: 'C++', latitude: 0, longitude: -0.5, radiusKm: 10, withinDays: 7, skills: 'react,node', page: 1, limit: 20 },
    { city: 'Hyderabad', q: "o'reilly (bang!)", skills: 'a b+c&d' },
  ];
  for (const input of inputs) {
    const oracle = oracleWalkinsParams(input);
    const query = buildQueryString([
      ['city', input.city], ['q', input.q], ['latitude', input.latitude],
      ['longitude', input.longitude], ['radiusKm', input.radiusKm],
      ['withinDays', input.withinDays], ['skills', input.skills],
      ['page', input.page], ['limit', input.limit],
    ]);
    assert.equal(query, oracle ? `?${oracle}` : '', JSON.stringify(input));
    // Anonymous branch assigns the string to url.search.
    const viaHelper = new URL('/api/public/walkins', 'https://x.test');
    viaHelper.search = query;
    const viaOracle = new URL('/api/public/walkins', 'https://x.test');
    viaOracle.search = oracle;
    assert.equal(viaHelper.href, viaOracle.href, JSON.stringify(input));
  }
});
