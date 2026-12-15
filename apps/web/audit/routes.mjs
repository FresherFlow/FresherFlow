import fs from 'node:fs';
import path from 'node:path';

/**
 * Public-route discovery for the Lighthouse audit.
 *
 * Static routes come from the App Router tree under src/app/(public).
 * Dynamic patterns (e.g. /jobs/[slug]) get one live sample each from
 * sitemap.xml when the target server exposes one. /login and /signup are
 * included because they render without credentials. Admin, user, moderator
 * and dev routes are excluded: without a session they redirect to login,
 * so a Lighthouse score there measures the redirect, not the page.
 */

const PUBLIC_GROUP = '(public)';
const AUTH_RENDER_ROUTES = ['/login', '/signup'];

function walkPages(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPages(full, out);
    else if (entry.name === 'page.tsx' || entry.name === 'page.ts') out.push(full);
  }
  return out;
}

export function discoverStaticRoutes(appDir) {
  const routes = [];
  const patterns = [];
  for (const file of walkPages(appDir)) {
    const rel = path.relative(appDir, path.dirname(file)).split(path.sep).filter(Boolean);
    if (rel[0] !== PUBLIC_GROUP) continue;
    const segments = rel.slice(1);
    const dynamicAt = segments.findIndex((s) => s.startsWith('['));
    if (dynamicAt >= 0) {
      const prefix = '/' + segments.slice(0, dynamicAt).join('/');
      patterns.push({ prefix: prefix === '/' ? '' : prefix, pattern: '/' + segments.map((s) => (s.startsWith('[') ? ':param' : s)).join('/') });
      continue;
    }
    routes.push('/' + segments.join('/'));
  }
  for (const route of AUTH_RENDER_ROUTES) {
    const seg = route.replace('/', '');
    const exists = walkPages(appDir).some((f) => path.relative(appDir, path.dirname(f)).split(path.sep).join('/').endsWith(`(auth)/${seg}`));
    if (exists) routes.push(route);
  }
  routes.push('/');
  return { routes: [...new Set(routes)].sort(), patterns };
}

export async function discoverSitemapSamples(baseUrl, patterns) {
  const samples = [];
  let sitemapPaths = [];
  try {
    const res = await fetch(new URL('/sitemap.xml', baseUrl), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { samples, sitemapPaths };
    const xml = await res.text();
    const baseHost = new URL(baseUrl).hostname;
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
    for (const loc of locs) {
      try {
        const u = new URL(loc);
        if (u.hostname !== baseHost) continue;
        sitemapPaths.push(u.pathname);
      } catch { /* skip malformed loc */ }
    }
  } catch {
    return { samples, sitemapPaths };
  }
  const usedPatterns = new Set();
  for (const p of sitemapPaths) {
    for (const pattern of patterns) {
      const prefix = pattern.prefix;
      if (prefix && (p === prefix || p.startsWith(prefix + '/')) && !usedPatterns.has(pattern.pattern)) {
        usedPatterns.add(pattern.pattern);
        samples.push(p);
      }
    }
  }
  return { samples, sitemapPaths };
}

export async function resolveRoutes({ baseUrl, appDir }) {
  const { routes, patterns } = discoverStaticRoutes(appDir);
  const { samples, sitemapPaths } = await discoverSitemapSamples(baseUrl, patterns);
  const byPath = new Map();
  for (const r of routes) byPath.set(r, { path: r, source: 'static' });
  for (const s of samples) if (!byPath.has(s)) byPath.set(s, { path: s, source: 'sitemap-sample' });
  // Static sitemap paths the router walk missed (e.g. generated indexes).
  for (const p of sitemapPaths) {
    const isDynamicSampleSpace = patterns.some((pat) => pat.prefix && p.startsWith(pat.prefix + '/'));
    if (!isDynamicSampleSpace && !byPath.has(p)) byPath.set(p, { path: p, source: 'sitemap' });
  }
  return {
    routes: [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path)),
    patterns,
    sitemapPathCount: sitemapPaths.length,
  };
}