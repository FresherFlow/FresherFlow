#!/usr/bin/env node
/**
 * Automated Lighthouse + Playwright audit for the FresherFlow web app.
 *
 *   pnpm test:audit                       # local server (standalone build or next dev)
 *   pnpm test:audit:prod                  # https://fresherflow.in
 *   node audit/run-audit.mjs --base-url https://fresherflow.in --devices mobile,desktop
 *   node audit/run-audit.mjs --routes=/,/jobs,/login --no-functional
 *   node audit/run-audit.mjs --strict --fail-under=70     # CI gate
 *
 * Baseline mode (default) always writes reports and exits 0 unless a route
 * fails to load. --strict additionally fails when any category score drops
 * below --fail-under. Scores are never adjusted; configs are recorded in
 * summary.json. Emulated viewports are not a substitute for a real device.
 */
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { resolveRoutes } from './routes.mjs';
import { runFunctional } from './functional-check.mjs';

const execFileAsync = promisify(execFile);
const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

const DEVICES = {
  // Official presets only by default — the same numbers Chrome DevTools
  // (mobile) and the desktop preset produce. Only the viewport width is
  // widened for desktop (1350 -> 1440); throttling/UA stay preset-owned.
  mobile: { label: 'mobile', preset: 'lighthouse:default', screenEmulation: null },
  mobile375: { label: 'mobile375', preset: 'lighthouse:default', screenEmulation: { width: 375, height: 667, deviceScaleFactor: 2, mobile: true, disabled: false } },
  mobile390: { label: 'mobile390', preset: 'lighthouse:default', screenEmulation: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, disabled: false } },
  // Lighthouse 13: --preset is ignored when --config-path is passed, and
  // lighthouse:desktop is not a valid extends target. So the desktop entry
  // replicates the official preset (core/config/desktop-config.js +
  // constants.js in the installed lighthouse): formFactor desktop,
  // desktopDense4G throttling, desktop UA — only the viewport is widened
  // from the preset's 1350 to 1440.
  desktop: { label: 'desktop', preset: 'lighthouse:default', screenEmulation: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, disabled: false }, settings: { formFactor: 'desktop', throttling: { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1, requestLatencyMs: 0, downloadThroughputKbps: 0, uploadThroughputKbps: 0 }, emulatedUserAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36' } },
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { args._.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq > 2) args[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args[a.slice(2)] = argv[++i];
    else args[a.slice(2)] = true;
  }
  return args;
}

const esc = (s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const slugify = (p) => (p === '/' ? 'home' : p.replaceAll('/', '-').replace(/^-+|-+$/g, '')) || 'home';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function detectChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

function writeConfigs(outDir, deviceKeys) {
  const dir = path.join(outDir, 'configs');
  fs.mkdirSync(dir, { recursive: true });
  const written = {};
  for (const key of deviceKeys) {
    const d = DEVICES[key];
    const file = path.join(dir, `${d.label}.json`);
    fs.writeFileSync(file, JSON.stringify({
      extends: d.preset,
      settings: {
        onlyCategories: CATEGORIES,
        ...(d.settings || {}),
        ...(d.screenEmulation ? { screenEmulation: d.screenEmulation } : {}),
      },
    }, null, 2));
    written[key] = file;
  }
  return written;
}

async function probe(url, timeoutMs = 6000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    return res.status;
  } catch { return null; }
}

async function ensureServer(args) {
  const explicit = args['base-url'] || process.env.AUDIT_BASE_URL;
  if (explicit) {
    const base = explicit.replace(/\/$/, '');
    const status = await probe(base + '/');
    if (status === null) throw new Error(`Cannot reach --base-url ${base}. Is the server up?`);
    return { baseUrl: base, mode: 'external', stop: async () => {} };
  }
  const port = Number(args.port || 3101);
  const baseUrl = `http://127.0.0.1:${port}`;
  if ((await probe(baseUrl + '/')) !== null) {
    return { baseUrl, mode: 'existing-server-reused', stop: async () => {} };
  }
  const standalone = path.join(webDir, '.next', 'standalone');
  const serverJs = path.join(standalone, 'apps', 'web', 'server.js');
  let child; let mode;
  if (fs.existsSync(serverJs)) {
    mode = 'local-standalone-build';
    // Standalone output does not include .next/static (Dockerfiles copy it
    // at image build time); without it every JS/CSS request 404s and
    // Lighthouse measures an unhydrated page. Copy it next to server.js.
    const staticSrc = path.join(webDir, '.next', 'static');
    const staticDest = path.join(standalone, 'apps', 'web', '.next', 'static');
    if (fs.existsSync(staticSrc)) {
      // Always resync: a stale copy from a previous build serves old chunk
      // hashes against new HTML (every script 404s).
      fs.rmSync(staticDest, { recursive: true, force: true });
      fs.cpSync(staticSrc, staticDest, { recursive: true });
    }
    // Standalone does not load .env.local; server-only secrets the feed
    // fetch needs (e.g. CDN_SIGNATURE_SECRET) must come from the shell env
    // or the local pages render empty shells. Merge the app's .env.local
    // underneath the real environment (real env wins, values never printed).
    const fileEnv = {};
    const envFile = path.join(webDir, '.env.local');
    if (fs.existsSync(envFile)) {
      for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z][A-Z0-9_]*)=(.*)$/);
        if (m) fileEnv[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
      }
    }
    child = spawn(process.execPath, [serverJs], {
      cwd: standalone,
      env: { ...fileEnv, ...process.env, PORT: String(port), HOSTNAME: '127.0.0.1', NODE_ENV: 'production' },
      stdio: 'ignore',
    });
  } else {
    mode = 'local-next-dev (scores are pessimistic; prefer a production build)';
    const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    child = spawn(pnpmCmd, ['exec', 'next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: webDir, stdio: 'ignore', shell: process.platform === 'win32',
    });
  }
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    if ((await probe(baseUrl + '/', 4000)) !== null) {
      return { baseUrl, mode, stop: async () => killTree(child) };
    }
    await sleep(2000);
  }
  await killTree(child);
  throw new Error(`Local server did not become ready at ${baseUrl} (mode: ${mode}). Build first (pnpm build:web) or pass --base-url.`);
}

function killTree(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => setTimeout(resolve, 500));
    } else {
      child.kill('SIGTERM');
      setTimeout(resolve, 500);
    }
  });
}

let lhCliCache = null;
function lighthouseCli() {
  if (lhCliCache) return lhCliCache;
  const req = createRequire(path.join(webDir, 'package.json'));
  const pkgPath = req.resolve('lighthouse/package.json');
  lhCliCache = path.join(path.dirname(pkgPath), 'cli', 'index.js');
  return lhCliCache;
}

async function runLighthouse({ url, deviceKey, configPath, outFile, chromePath }) {
  // Invoke the CLI with plain Node (no shell): pnpm.cmd + shell concatenation
  // mangles absolute Windows paths and Lighthouse then rejects --output-path.
  // Relative paths (cwd = webDir) avoid drive-letter parsing entirely.
  const rel = (p) => path.relative(webDir, p).split(path.sep).join('/');
  const argv = [lighthouseCli(), url, `--config-path=${rel(configPath)}`, '--output=json', `--output-path=${rel(outFile)}`, '--quiet', '--chrome-flags=--headless=new'];
  if (chromePath) argv.push(`--chrome-path=${chromePath}`);
  await execFileAsync(process.execPath, argv, { cwd: webDir, timeout: 300000, maxBuffer: 32 * 1024 * 1024 });
  const lhr = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  const scores = {};
  for (const c of CATEGORIES) {
    const v = lhr.categories?.[c]?.score;
    scores[c] = v === null || v === undefined ? null : Math.round(v * 100);
  }
  const metric = (id) => lhr.audits?.[id]?.displayValue ?? null;
  const failedAudits = Object.values(lhr.audits || {})
    .filter((a) => a.score !== null && a.score !== undefined && a.score < 1 && ['binary', 'numeric'].includes(a.scoreDisplayMode))
    .map((a) => ({ id: a.id, title: a.title, displayValue: a.displayValue ?? null, score: a.score }))
    .sort((a, b) => a.score - b.score);
  return {
    device: DEVICES[deviceKey].label,
    scores,
    metrics: {
      'first-contentful-paint': metric('first-contentful-paint'),
      'largest-contentful-paint': metric('largest-contentful-paint'),
      'total-blocking-time': metric('total-blocking-time'),
      'cumulative-layout-shift': metric('cumulative-layout-shift'),
      'speed-index': metric('speed-index'),
      'interactive': metric('interactive'),
    },
    failedAudits,
  };
}

function aggregate(results) {
  const byDevice = {};
  for (const r of results) {
    if (r.error) continue;
    byDevice[r.device] ??= { runs: 0, scores: Object.fromEntries(CATEGORIES.map((c) => [c, []])) };
    byDevice[r.device].runs++;
    for (const c of CATEGORIES) if (r.scores[c] !== null) byDevice[r.device].scores[c].push(r.scores[c]);
  }
  const averages = {};
  for (const [device, d] of Object.entries(byDevice)) {
    averages[device] = { runs: d.runs };
    for (const c of CATEGORIES) {
      const arr = d.scores[c];
      averages[device][c] = arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    }
  }
  const auditMap = new Map();
  for (const r of results) {
    for (const f of r.failedAudits || []) {
      const hit = auditMap.get(f.id) || { id: f.id, title: f.title, count: 0 };
      hit.count++; auditMap.set(f.id, hit);
    }
  }
  const worst = (device) => results
    .filter((r) => !r.error && r.device === device)
    .sort((a, b) => (a.scores.performance ?? 999) - (b.scores.performance ?? 999))
    .slice(0, 5)
    .map((r) => ({ route: r.route, performance: r.scores.performance }));
  return { averages, topFailedAudits: [...auditMap.values()].sort((a, b) => b.count - a.count).slice(0, 20), worstByDevice: Object.fromEntries(Object.keys(byDevice).map((d) => [d, worst(d)])) };
}

function renderHtml(s) {
  const row = (r) => r.error
    ? `<tr><td>${esc(r.route)}</td><td>${esc(r.device)}</td><td colspan="8" class="bad">LOAD FAILED: ${esc(r.error)}</td></tr>`
    : `<tr><td>${esc(r.route)}</td><td>${esc(r.device)}</td>${CATEGORIES.map((c) => `<td class="${r.scores[c] >= 90 ? 'good' : r.scores[c] >= 50 ? 'warn' : 'bad'}">${r.scores[c] ?? '—'}</td>`).join('')}<td>${esc(r.metrics['largest-contentful-paint'] ?? '—')}</td><td>${esc(r.metrics['cumulative-layout-shift'] ?? '—')}</td><td>${esc(r.metrics['total-blocking-time'] ?? '—')}</td><td>${(r.failedAudits || []).length}</td></tr>`;
  const avgRows = Object.entries(s.aggregate.averages).map(([d, a]) =>
    `<tr><td>${esc(d)}</td><td>${a.runs}</td>${CATEGORIES.map((c) => `<td>${a[c] ?? '—'}</td>`).join('')}</tr>`).join('');
  const topRows = s.aggregate.topFailedAudits.map((f) => `<tr><td>${esc(f.id)}</td><td>${esc(f.title)}</td><td>${f.count}</td></tr>`).join('');
  const failRows = s.loadFailures.map((f) => `<tr><td>${esc(f.route)}</td><td>${esc(f.device)}</td><td>${esc(f.error)}</td></tr>`).join('');
  const pwRows = (s.playwright?.failures || []).slice(0, 100).map((f) =>
    `<tr><td>${esc(f.route)}</td><td>${esc(f.viewport)}</td><td>${esc(f.issues.join('; '))}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>FresherFlow Lighthouse audit — ${esc(s.generatedAt)}</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111}table{border-collapse:collapse;margin:1rem 0}td,th{border:1px solid #ccc;padding:.35rem .6rem;font-size:.9rem}.good{background:#e6f4ea}.warn{background:#fef7e0}.bad{background:#fce8e6;color:#a50e0e}code{background:#f1f1f1;padding:0 .3rem}</style>
<h1>FresherFlow audit report</h1>
<p>Generated ${esc(s.generatedAt)} · target <code>${esc(s.baseUrl)}</code> · server: ${esc(s.serverMode)} · routes: ${s.routes.length} · devices: ${esc(s.devices.join(', '))} · concurrency: ${s.concurrency}</p>
<p>Emulated Lighthouse runs are not a real-device test. Scores against <code>next dev</code> are pessimistic; prefer a production build or the deployed site.</p>
<h2>Average scores</h2><table><tr><th>Device</th><th>Runs</th>${CATEGORIES.map((c) => `<th>${c}</th>`).join('')}</tr>${avgRows}</table>
<h2>Route results</h2><table><tr><th>Route</th><th>Device</th>${CATEGORIES.map((c) => `<th>${c}</th>`).join('')}<th>LCP</th><th>CLS</th><th>TBT</th><th>Failed audits</th></tr>${s.results.map(row).join('')}</table>
<h2>Routes that failed to load (${s.loadFailures.length})</h2>${failRows ? `<table><tr><th>Route</th><th>Device</th><th>Error</th></tr>${failRows}</table>` : '<p>None.</p>'}
<h2>Most frequent failed audits</h2><table><tr><th>Audit</th><th>Title</th><th>Occurrences</th></tr>${topRows || '<tr><td colspan="3">None</td></tr>'}</table>
<h2>Playwright functional checks</h2><p>${s.playwright ? `${s.playwright.failedChecks} of ${s.playwright.totalChecks} checks failed (screenshots in <code>functional/</code>).` : 'Skipped (--no-functional).'}</p>
${pwRows ? `<table><tr><th>Route</th><th>Viewport</th><th>Issues</th></tr>${pwRows}</table>` : ''}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const deviceKeys = String(args.devices || 'mobile,desktop').split(',').map((s) => s.trim()).filter(Boolean);
  for (const d of deviceKeys) if (!DEVICES[d]) throw new Error(`Unknown device "${d}". Use: ${Object.keys(DEVICES).join(', ')}`);
  const concurrency = Math.max(1, Number(args.concurrency || 1));
  const outDir = path.resolve(webDir, String(args.out || 'audit/reports/latest'));
  fs.mkdirSync(outDir, { recursive: true });
  const configs = writeConfigs(outDir, deviceKeys);
  const chromePath = detectChrome();

  const server = await ensureServer(args);
  console.log(`Audit target: ${server.baseUrl} (${server.mode})`);
  let routes;
  if (args.routes) {
    routes = String(args.routes).split(',').map((p) => p.trim()).filter(Boolean).map((p) => ({ path: p, source: 'cli' }));
  } else {
    const resolved = await resolveRoutes({ baseUrl: server.baseUrl, appDir: path.join(webDir, 'src', 'app') });
    routes = resolved.routes;
    console.log(`Discovered ${routes.length} routes (sitemap paths: ${resolved.sitemapPathCount}, dynamic patterns: ${resolved.patterns.length})`);
  }
  const limit = Number(args.limit || 0);
  if (limit > 0) routes = routes.slice(0, limit);

  const tasks = [];
  for (const r of routes) for (const d of deviceKeys) tasks.push({ route: r.path, deviceKey: d });
  const results = [];
  let next = 0; let done = 0;
  async function worker() {
    while (next < tasks.length) {
      const t = tasks[next++];
      const outFile = path.join(outDir, 'lighthouse', `${DEVICES[t.deviceKey].label}-${slugify(t.route)}.json`);
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      const url = new URL(t.route, server.baseUrl).href;
      // One retry: NO_NAVSTART-class trace failures flake under load even
      // against healthy pages (seen on prod and local alike). A second
      // failure is recorded as a load failure, never silently dropped.
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await runLighthouse({ url, deviceKey: t.deviceKey, configPath: configs[t.deviceKey], outFile, chromePath });
          results.push({ route: t.route, url, ...r, reportFile: path.relative(outDir, outFile), attempts: attempt + 1 });
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt === 0) await sleep(1500);
        }
      }
      if (lastErr) {
        results.push({ route: t.route, url, device: DEVICES[t.deviceKey].label, scores: {}, metrics: {}, failedAudits: [], attempts: 2, error: String(lastErr?.stderr || lastErr?.message || lastErr).slice(0, 500) });
      }
      console.log(`[${++done}/${tasks.length}] ${DEVICES[t.deviceKey].label} ${t.route}`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  results.sort((a, b) => a.route.localeCompare(b.route) || a.device.localeCompare(b.device));

  let playwright = null;
  if (!args['no-functional']) {
    console.log('Running Playwright functional checks…');
    try {
      playwright = await runFunctional({ baseUrl: server.baseUrl, routePaths: routes.map((r) => r.path), outDir });
    } catch (err) {
      playwright = { error: String(err?.message || err).slice(0, 500), totalChecks: 0, failedChecks: 0, failures: [] };
      console.error(`Playwright pass failed to run: ${playwright.error}`);
    }
  }

  const loadFailures = results.filter((r) => r.error).map((r) => ({ route: r.route, device: r.device, error: r.error }));
  const summary = {
    generatedAt: new Date().toISOString(),
    baseUrl: server.baseUrl,
    serverMode: server.mode,
    devices: deviceKeys.map((d) => DEVICES[d].label),
    concurrency,
    routes,
    results,
    loadFailures,
    playwright: playwright ? { totalChecks: playwright.totalChecks, failedChecks: playwright.failedChecks, failures: playwright.failures, error: playwright.error || null } : null,
    aggregate: aggregate(results),
    notes: ['Emulated devices, not physical hardware.', 'Default run is a baseline: exit 0 unless a route fails to load. Use --strict --fail-under=N to gate.'],
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(outDir, 'report.html'), renderHtml(summary));
  console.log(`\nReport: ${path.join(outDir, 'report.html')}`);
  console.log(`Summary: ${path.join(outDir, 'summary.json')}`);
  for (const [d, a] of Object.entries(summary.aggregate.averages)) {
    console.log(`${d}: perf=${a.performance} a11y=${a.accessibility} best=${a['best-practices']} seo=${a.seo} (runs=${a.runs})`);
  }
  await server.stop();

  const strict = Boolean(args.strict) || process.env.AUDIT_STRICT === '1';
  const failUnder = Number(args['fail-under'] || 50);
  let exitCode = 0;
  if (loadFailures.length > 0) { console.error(`FAIL: ${loadFailures.length} route/device run(s) failed to load (see report).`); exitCode = 1; }
  if (strict) {
    const below = results.filter((r) => !r.error && CATEGORIES.some((c) => r.scores[c] !== null && r.scores[c] < failUnder));
    if (below.length > 0) { console.error(`FAIL (--strict): ${below.length} run(s) below ${failUnder}.`); exitCode = 1; }
  }
  process.exit(exitCode);
}

main().catch(async (err) => { console.error(err); process.exit(2); });