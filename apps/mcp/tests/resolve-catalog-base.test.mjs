import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of resolveCatalogBase() in src/cdn/client.ts — the
 * exported zero-mention wrapper the sweep found. Pure: configuration text
 * in, validated origin URL out (or a plain Error). It trims, then delegates
 * to validatePlainOrigin with default options (https anywhere, http only
 * on loopback; credentials, non-/ paths, queries and fragments invalid),
 * mapping malformed -> 'Public catalog is not configured.' and
 * invalid -> 'Public catalog configuration is invalid.'.
 * Reachable on every catalog read (cdn/jobs.ts, cdn/companies.ts).
 */

const { resolveCatalogBase } = await loadModule('cdn/client.ts', 'src');

const NOT_CONFIGURED = 'Public catalog is not configured.';
const INVALID = 'Public catalog configuration is invalid.';

const throwsWith = (input, message) => {
  assert.throws(
    () => resolveCatalogBase(input),
    (error) => error instanceof Error && error.message === message,
    JSON.stringify(input),
  );
};

test('resolveCatalogBase: a plain https origin passes, with or without trailing slash, trimmed', () => {
  assert.equal(resolveCatalogBase('https://cdn.example.com').href, 'https://cdn.example.com/');
  assert.equal(resolveCatalogBase('https://cdn.example.com/').href, 'https://cdn.example.com/');
  assert.equal(resolveCatalogBase('  https://cdn.example.com  ').origin, 'https://cdn.example.com');
});

test('resolveCatalogBase: URL canonicalization applies (case, default port)', () => {
  const url = resolveCatalogBase('HTTPS://CDN.EXAMPLE.COM:443');
  assert.equal(url.origin, 'https://cdn.example.com');
  assert.equal(url.href, 'https://cdn.example.com/');
});

test('resolveCatalogBase: http passes only on loopback hosts', () => {
  assert.equal(resolveCatalogBase('http://localhost:8787').origin, 'http://localhost:8787');
  assert.equal(resolveCatalogBase('http://127.0.0.1:8787').origin, 'http://127.0.0.1:8787');
  assert.equal(resolveCatalogBase('http://[::1]:8787').origin, 'http://[::1]:8787');
  throwsWith('http://cdn.example.com', INVALID);
  throwsWith('http://example.com:8080', INVALID);
});

test('resolveCatalogBase: parseable-but-wrong shapes are invalid (credentials, path, query, hash, protocol)', () => {
  for (const input of [
    'https://user:pass@cdn.example.com',
    'https://user@cdn.example.com',
    'https://cdn.example.com/path',
    'https://cdn.example.com/path/',
    'https://cdn.example.com/?x=1',
    'https://cdn.example.com/#frag',
    'ftp://cdn.example.com',
  ]) {
    throwsWith(input, INVALID);
  }
});

test('resolveCatalogBase: unparseable or missing config is not-configured, after trimming', () => {
  for (const input of [undefined, '', '   ', 'not-a-url', 'cdn.example.com', 'https://']) {
    throwsWith(input, NOT_CONFIGURED);
  }
});
