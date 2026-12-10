import { beforeEach, describe, expect, it } from 'vitest';

// Unit tests for the process-local metrics registry
// (src/infrastructure/observability/metrics.ts).
//
// The seam under test is the public registry surface used by the HTTP
// observability middleware and the Prometheus scrape endpoint: bump/observe
// functions, the snapshots they feed, and the text renderer. Expected values
// below are worked out by hand from the documented contracts (fixed latency
// buckets, 200-series / 100-metric caps with overflow folding for counters,
// first-help-wins, Prometheus 0.0.4 escaping) rather than recomputed with the
// implementation's own helpers. resetMetrics() is the module's documented
// test/diagnostic helper and isolates the process-local state between cases.

import {
    getAlertMetrics,
    getAllMetrics,
    getHttpMetrics,
    getIngestionMetrics,
    HTTP_NAMESPACE,
    HTTP_REQUESTS_TOTAL,
    HTTP_REQUEST_DURATION_MS,
    incrementAlertCounter,
    incrementCounter,
    incrementIngestionCounter,
    LATENCY_BUCKETS_MS,
    observeAlertHistogram,
    observeHistogram,
    observeHttpRequest,
    observeIngestionHistogram,
    PROMETHEUS_CONTENT_TYPE,
    prometheusLabelBlock,
    renderPrometheusText,
    resetMetrics,
    type MetricsSnapshot,
} from '../infrastructure/observability/metrics';

beforeEach(() => {
    resetMetrics();
});

describe('published constants', () => {
    it('uses the documented fixed latency bucket boundaries', () => {
        expect(LATENCY_BUCKETS_MS).toEqual([5, 10, 50, 100, 250, 500, 1000, 2500, 5000]);
    });

    it('advertises the Prometheus 0.0.4 text content type', () => {
        expect(PROMETHEUS_CONTENT_TYPE).toBe('text/plain; version=0.0.4; charset=utf-8');
    });

    it('names the HTTP series with the _total counter convention', () => {
        expect(HTTP_REQUESTS_TOTAL).toBe('http_server_requests_total');
        expect(HTTP_REQUEST_DURATION_MS).toBe('http_server_request_duration_ms');
    });
});

describe('counters', () => {
    it('defaults to incrementing by one and reports undefined labels when none were given', () => {
        incrementCounter('jobs_total');

        const snapshot = getIngestionMetrics();
        expect(snapshot.counters).toEqual([
            { name: 'jobs_total', help: 'jobs_total', labels: undefined, value: 1 },
        ]);
        expect(snapshot.histograms).toEqual([]);
    });

    it('accumulates a custom amount on the same label set', () => {
        incrementCounter('jobs_total', { queue: 'email' }, 3);
        incrementCounter('jobs_total', { queue: 'email' }, 2);
        incrementCounter('jobs_total', { queue: 'sms' }, 4);

        expect(getIngestionMetrics().counters).toEqual(
            expect.arrayContaining([
                { name: 'jobs_total', help: 'jobs_total', labels: { queue: 'email' }, value: 5 },
                { name: 'jobs_total', help: 'jobs_total', labels: { queue: 'sms' }, value: 4 },
            ]),
        );
        expect(getIngestionMetrics().counters).toHaveLength(2);
    });

    it('treats the same labels in a different key order as one series', () => {
        incrementCounter('jobs_total', { outcome: 'ok', queue: 'email' });
        incrementCounter('jobs_total', { queue: 'email', outcome: 'ok' }, 2);

        expect(getIngestionMetrics().counters).toEqual([
            { name: 'jobs_total', help: 'jobs_total', labels: { outcome: 'ok', queue: 'email' }, value: 3 },
        ]);
    });

    it('keeps the first HELP text seen for a metric name', () => {
        incrementIngestionCounter('jobs_total', 'Jobs processed.', { queue: 'email' });
        incrementIngestionCounter('jobs_total', 'A later, different help.', { queue: 'email' });

        expect(getIngestionMetrics().counters).toEqual([
            { name: 'jobs_total', help: 'Jobs processed.', labels: { queue: 'email' }, value: 2 },
        ]);
    });

    it('round-trips a label value containing an equals sign', () => {
        incrementCounter('jobs_total', { filter: 'a=b' });

        expect(getIngestionMetrics().counters[0]?.labels).toEqual({ filter: 'a=b' });
    });

    // Fix: label values containing ',' previously corrupted snapshots — the
    // internal comma-joined key was parsed back by splitting on commas.
    it('round-trips a label value containing a comma', () => {
        incrementCounter('jobs_total', { filter: 'a,b' });

        expect(getIngestionMetrics().counters).toEqual([
            { name: 'jobs_total', help: 'jobs_total', labels: { filter: 'a,b' }, value: 1 },
        ]);
    });

    it('does not inject a spurious label from a comma-plus-equals label value', () => {
        incrementCounter('jobs_total', { filter: 'a,b=c' });

        expect(getIngestionMetrics().counters[0]?.labels).toEqual({ filter: 'a,b=c' });
        expect(getIngestionMetrics().counters[0]?.labels).not.toHaveProperty('b');
    });

    it('keeps label sets distinct when a value mimics a following pair', () => {
        incrementCounter('jobs_total', { a: '1,b=2' }, 3);
        incrementCounter('jobs_total', { a: '1', b: '2' }, 5);

        expect(getIngestionMetrics().counters).toEqual(
            expect.arrayContaining([
                { name: 'jobs_total', help: 'jobs_total', labels: { a: '1,b=2' }, value: 3 },
                { name: 'jobs_total', help: 'jobs_total', labels: { a: '1', b: '2' }, value: 5 },
            ]),
        );
        expect(getIngestionMetrics().counters).toHaveLength(2);
    });

    it('round-trips label keys and values containing commas, equals signs and percents', () => {
        incrementCounter('jobs_total', { 'a,b=c': 'x%2C,y=z%' });

        expect(getIngestionMetrics().counters[0]?.labels).toEqual({ 'a,b=c': 'x%2C,y=z%' });
    });

    it('keeps histogram label sets distinct when a value mimics a following pair', () => {
        observeHistogram('latency_ms', 10, { a: '1,b=2' });
        observeHistogram('latency_ms', 20, { a: '1', b: '2' });

        const histograms = getIngestionMetrics().histograms;
        expect(histograms).toHaveLength(2);
        expect(histograms).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ labels: { a: '1,b=2' }, count: 1, sumMs: 10 }),
                expect.objectContaining({ labels: { a: '1', b: '2' }, count: 1, sumMs: 20 }),
            ]),
        );
    });

    it('keeps the ingestion and alert namespaces separate', () => {
        incrementIngestionCounter('sent_total', 'Sent.', { channel: 'email' }, 2);
        incrementAlertCounter('sent_total', 'Sent.', { channel: 'email' }, 5);

        expect(getIngestionMetrics().counters).toEqual([
            { name: 'sent_total', help: 'Sent.', labels: { channel: 'email' }, value: 2 },
        ]);
        expect(getAlertMetrics().counters).toEqual([
            { name: 'sent_total', help: 'Sent.', labels: { channel: 'email' }, value: 5 },
        ]);
    });

    it('folds counter series past the 200-series cap into the reserved overflow series', () => {
        for (let i = 0; i < 200; i += 1) {
            incrementCounter('jobs_total', { queue: `q${i}` });
        }
        incrementCounter('jobs_total', { queue: 'q200' }, 5);
        incrementCounter('jobs_total', { queue: 'q201' }, 7);

        const counters = getIngestionMetrics().counters;
        // 200 admitted series plus exactly one overflow series.
        expect(counters).toHaveLength(201);
        expect(counters).toEqual(
            expect.arrayContaining([
                { name: 'jobs_total', help: 'jobs_total', labels: { queue: 'q0' }, value: 1 },
                { name: 'jobs_total', help: 'jobs_total', labels: { queue: 'q199' }, value: 1 },
                { name: 'jobs_total', help: 'jobs_total', labels: { __overflow__: 'true' }, value: 12 },
            ]),
        );
        expect(counters.some((c) => c.labels?.queue === 'q200')).toBe(false);
        expect(counters.some((c) => c.labels?.queue === 'q201')).toBe(false);
    });

    it('drops counter metrics past the 100-metric-per-namespace cap', () => {
        for (let i = 0; i <= 100; i += 1) {
            incrementCounter(`cap_counter_${i}`);
        }

        const names = getIngestionMetrics().counters.map((c) => c.name);
        expect(names).toHaveLength(100);
        expect(names).toContain('cap_counter_0');
        expect(names).toContain('cap_counter_99');
        expect(names).not.toContain('cap_counter_100');
    });
});

describe('histograms', () => {
    it('accumulates count, sum, average and max with cumulative buckets', () => {
        // Samples: 3ms and 5ms land in the 5ms bucket, 50ms at the 50ms bound,
        // 5000ms at the last bound, and 5001ms only in the implicit +Inf bucket.
        observeHistogram('latency_ms', 3);
        observeHistogram('latency_ms', 5);
        observeHistogram('latency_ms', 50);
        observeHistogram('latency_ms', 5000);
        observeHistogram('latency_ms', 5001);

        const [histogram] = getIngestionMetrics().histograms;
        expect(histogram?.name).toBe('latency_ms');
        expect(histogram?.labels).toBeUndefined();
        expect(histogram?.count).toBe(5);
        expect(histogram?.sumMs).toBe(10059);
        expect(histogram?.avgMs).toBe(2011.8);
        expect(histogram?.maxMs).toBe(5001);
        expect(histogram?.buckets).toEqual([
            { le: 5, count: 2 },
            { le: 10, count: 2 },
            { le: 50, count: 3 },
            { le: 100, count: 3 },
            { le: 250, count: 3 },
            { le: 500, count: 3 },
            { le: 1000, count: 3 },
            { le: 2500, count: 3 },
            { le: 5000, count: 4 },
        ]);
    });

    it('records labelled samples and keeps ingestion and alert histograms separate', () => {
        observeIngestionHistogram('latency_ms', 'Latency.', 100, { op: 'db' });
        observeAlertHistogram('latency_ms', 'Latency.', 300, { op: 'db' });
        observeAlertHistogram('latency_ms', 'Latency.', 100, { op: 'db' });

        const ingestion = getIngestionMetrics().histograms[0];
        expect(ingestion?.labels).toEqual({ op: 'db' });
        expect(ingestion?.count).toBe(1);
        expect(ingestion?.sumMs).toBe(100);
        expect(ingestion?.avgMs).toBe(100);
        expect(ingestion?.maxMs).toBe(100);

        const alert = getAlertMetrics().histograms[0];
        expect(alert?.count).toBe(2);
        expect(alert?.sumMs).toBe(400);
        expect(alert?.avgMs).toBe(200);
        expect(alert?.maxMs).toBe(300);
    });

    it('coerces negative and non-finite samples to zero instead of poisoning the series', () => {
        observeHistogram('latency_ms', Number.NaN);
        observeHistogram('latency_ms', -5);
        observeHistogram('latency_ms', Number.POSITIVE_INFINITY);

        const [histogram] = getIngestionMetrics().histograms;
        expect(histogram?.count).toBe(3);
        expect(histogram?.sumMs).toBe(0);
        expect(histogram?.avgMs).toBe(0);
        expect(histogram?.maxMs).toBe(0);
        expect(histogram?.buckets[0]).toEqual({ le: 5, count: 3 });
    });

    it('rounds reported sum, average and max to two decimals', () => {
        observeHistogram('latency_ms', 1.236);
        observeHistogram('latency_ms', 1.236);

        const [histogram] = getIngestionMetrics().histograms;
        expect(histogram?.sumMs).toBe(2.47);
        expect(histogram?.avgMs).toBe(1.24);
        expect(histogram?.maxMs).toBe(1.24);
    });

    it('keeps the total sample count when histogram series exceed the 200-series cap', () => {
        for (let i = 0; i < 202; i += 1) {
            observeHistogram('latency_ms', 10, { op: `op${i}` });
        }

        const histograms = getIngestionMetrics().histograms.filter((h) => h.name === 'latency_ms');
        const totalCount = histograms.reduce((sum, h) => sum + h.count, 0);
        const totalMs = histograms.reduce((sum, h) => sum + h.sumMs, 0);
        expect(totalCount).toBe(202);
        expect(totalMs).toBe(2020);
        // Fix: past the cap, new label sets fold into one overflow series
        // instead of each creating its own series under its original labels.
        expect(histograms).toHaveLength(201);
        expect(histograms.some((h) => h.labels?.op === 'op200')).toBe(false);
        expect(histograms.some((h) => h.labels?.op === 'op201')).toBe(false);
        const overflow = histograms.find((h) => h.labels?.__overflow__ === 'true');
        expect(overflow).toMatchObject({ labels: { __overflow__: 'true' }, count: 2, sumMs: 20 });
    });

    // Fix: 203 distinct label sets partition into 200 admitted series plus a
    // single overflow series holding the folded aggregate; totals preserved.
    it('partitions histogram series past the cap into 200 series plus one overflow series', () => {
        for (let i = 0; i < 203; i += 1) {
            observeHistogram('latency_ms', 10, { op: `op${i}` });
        }

        const histograms = getIngestionMetrics().histograms.filter((h) => h.name === 'latency_ms');
        expect(histograms).toHaveLength(201);
        expect(histograms.filter((h) => h.labels?.__overflow__ !== 'true')).toHaveLength(200);
        expect(histograms.some((h) => h.labels?.op === 'op0')).toBe(true);
        expect(histograms.some((h) => h.labels?.op === 'op199')).toBe(true);
        expect(histograms.some((h) => h.labels?.op === 'op200')).toBe(false);
        expect(histograms.some((h) => h.labels?.op === 'op202')).toBe(false);

        const overflow = histograms.find((h) => h.labels?.__overflow__ === 'true');
        expect(overflow).toMatchObject({ labels: { __overflow__: 'true' }, count: 3, sumMs: 30, avgMs: 10, maxMs: 10 });

        const totalCount = histograms.reduce((sum, h) => sum + h.count, 0);
        const totalMs = histograms.reduce((sum, h) => sum + h.sumMs, 0);
        expect(totalCount).toBe(203);
        expect(totalMs).toBe(2030);
    });

    it('drops histogram metrics past the 100-metric-per-namespace cap', () => {
        for (let i = 0; i <= 100; i += 1) {
            observeHistogram(`cap_histogram_${i}`, 10);
        }

        const names = getIngestionMetrics().histograms.map((h) => h.name);
        expect(names).toHaveLength(100);
        expect(names).toContain('cap_histogram_99');
        expect(names).not.toContain('cap_histogram_100');
    });
});

describe('HTTP request series', () => {
    it('records route, method and status on the counter and route/method on the histogram', () => {
        observeHttpRequest('/api/jobs/:id', 'GET', 200, 12.5);
        observeHttpRequest('/api/jobs/:id', 'GET', 200, 12.5);
        observeHttpRequest('/api/jobs/:id', 'GET', 404, 2.5);

        const http = getHttpMetrics();
        expect(http.counters).toEqual(
            expect.arrayContaining([
                {
                    name: 'http_server_requests_total',
                    help: 'HTTP requests served, by route, method and status code.',
                    labels: { method: 'GET', route: '/api/jobs/:id', status: '200' },
                    value: 2,
                },
                {
                    name: 'http_server_requests_total',
                    help: 'HTTP requests served, by route, method and status code.',
                    labels: { method: 'GET', route: '/api/jobs/:id', status: '404' },
                    value: 1,
                },
            ]),
        );

        const [duration] = http.histograms;
        expect(duration?.name).toBe('http_server_request_duration_ms');
        expect(duration?.help).toBe('HTTP request end-to-end latency in milliseconds.');
        expect(duration?.labels).toEqual({ method: 'GET', route: '/api/jobs/:id' });
        expect(duration?.count).toBe(3);
        expect(duration?.sumMs).toBe(27.5);
        expect(duration?.avgMs).toBe(9.17);
        expect(duration?.maxMs).toBe(12.5);
        // 2.5ms lands at/below 5ms; both 12.5ms samples land by the 50ms bound.
        expect(duration?.buckets[0]).toEqual({ le: 5, count: 1 });
        expect(duration?.buckets[1]).toEqual({ le: 10, count: 1 });
        expect(duration?.buckets[2]).toEqual({ le: 50, count: 3 });
    });

    it('does not leak HTTP series into the ingestion namespace', () => {
        observeHttpRequest('/api/jobs/:id', 'POST', 201, 40);

        expect(getIngestionMetrics()).toEqual({ counters: [], histograms: [] });
        expect(getHttpMetrics().counters).toHaveLength(1);
    });

    it('coerces a non-finite HTTP duration to a zero sample', () => {
        observeHttpRequest('unmatched', 'GET', 404, Number.NaN);

        const [duration] = getHttpMetrics().histograms;
        expect(duration?.count).toBe(1);
        expect(duration?.sumMs).toBe(0);
        expect(duration?.maxMs).toBe(0);
    });

    it('exposes every namespace through getAllMetrics', () => {
        incrementCounter('jobs_total');
        incrementAlertCounter('alerts_total', 'alerts_total');
        observeHttpRequest('unmatched', 'GET', 404, 1);

        const all = getAllMetrics();
        expect(Object.keys(all).sort()).toEqual(['alert', 'http', 'ingestion']);
        expect(all[HTTP_NAMESPACE]?.counters.map((c) => c.name)).toEqual(['http_server_requests_total']);
        expect(all.ingestion?.counters.map((c) => c.name)).toEqual(['jobs_total']);
        expect(all.alert?.counters.map((c) => c.name)).toEqual(['alerts_total']);
    });
});

describe('resetMetrics', () => {
    it('clears every namespace including recorded help text', () => {
        incrementIngestionCounter('jobs_total', 'First help.', { queue: 'email' });
        incrementAlertCounter('alerts_total', 'Alerts.');
        observeHttpRequest('unmatched', 'GET', 404, 1);

        resetMetrics();

        expect(getIngestionMetrics()).toEqual({ counters: [], histograms: [] });
        expect(getAlertMetrics()).toEqual({ counters: [], histograms: [] });
        expect(getHttpMetrics()).toEqual({ counters: [], histograms: [] });

        incrementIngestionCounter('jobs_total', 'Fresh help.', { queue: 'email' });
        expect(getIngestionMetrics().counters[0]?.help).toBe('Fresh help.');
        expect(getIngestionMetrics().counters[0]?.value).toBe(1);
    });
});

describe('renderPrometheusText', () => {
    it('renders an empty snapshot as an empty body', () => {
        expect(renderPrometheusText({ counters: [], histograms: [] })).toBe('');
    });

    it('renders counters once per metric name with sorted, const-merged labels', () => {
        const snapshot: MetricsSnapshot = {
            counters: [
                { name: 'jobs_total', help: 'Jobs done.', labels: { queue: 'email' }, value: 3 },
                { name: 'jobs_total', help: 'Jobs done.', labels: { queue: 'sms' }, value: 2 },
            ],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot, { instance: 'api-1' })).toBe(
            '# HELP jobs_total Jobs done.\n' +
                '# TYPE jobs_total counter\n' +
                'jobs_total{instance="api-1",queue="email"} 3\n' +
                'jobs_total{instance="api-1",queue="sms"} 2\n',
        );
    });

    it('lets a series label override a const label of the same key', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'Jobs done.', labels: { instance: 'api-2' }, value: 1 }],
            histograms: [],
        };

        const rendered = renderPrometheusText(snapshot, { instance: 'api-1' });
        expect(rendered).toContain('jobs_total{instance="api-2"} 1\n');
        expect(rendered).not.toContain('api-1');
    });

    it('renders a counter without any labels without braces', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'Jobs done.', value: 7 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toBe(
            '# HELP jobs_total Jobs done.\n# TYPE jobs_total counter\njobs_total 7\n',
        );
    });

    it('renders histogram buckets, the implicit +Inf bucket, sum and count', () => {
        const snapshot: MetricsSnapshot = {
            counters: [],
            histograms: [
                {
                    name: 'latency_ms',
                    help: 'Latency.',
                    labels: { op: 'db' },
                    count: 4,
                    sumMs: 30,
                    avgMs: 7.5,
                    maxMs: 20,
                    buckets: [
                        { le: 5, count: 1 },
                        { le: 50, count: 4 },
                    ],
                },
            ],
        };

        expect(renderPrometheusText(snapshot, { instance: 'api-1' })).toBe(
            '# HELP latency_ms Latency.\n' +
                '# TYPE latency_ms histogram\n' +
                'latency_ms_bucket{instance="api-1",le="5",op="db"} 1\n' +
                'latency_ms_bucket{instance="api-1",le="50",op="db"} 4\n' +
                'latency_ms_bucket{instance="api-1",le="+Inf",op="db"} 4\n' +
                'latency_ms_sum{instance="api-1",op="db"} 30\n' +
                'latency_ms_count{instance="api-1",op="db"} 4\n',
        );
    });

    it('sanitizes illegal metric-name characters and a leading digit', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: '9bad-name!', help: 'Help.', value: 1 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toContain('_9bad_name_ 1\n');
    });

    it('falls back to a generated name and help for an empty metric name', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: '', help: '', value: 1 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toBe('# HELP unnamed unnamed\n# TYPE unnamed counter\nunnamed 1\n');
    });

    it('escapes backslashes and newlines in HELP text', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'back\\slash\nnext line', value: 1 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toContain(String.raw`# HELP jobs_total back\\slash\nnext line`);
    });

    it('escapes quotes, backslashes and newlines in label values', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'Jobs.', labels: { note: 'a"b\\c\nd' }, value: 1 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toContain(String.raw`jobs_total{note="a\"b\\c\nd"} 1`);
    });

    // Fix: series labels previously rendered verbatim, so an illegal label
    // name or an over-long value produced invalid Prometheus output. Series
    // labels are now sanitized/truncated like const labels.
    it('sanitizes illegal series label names on counters', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'Jobs.', labels: { 'bad-key': 'v' }, value: 1 }],
            histograms: [],
        };

        const rendered = renderPrometheusText(snapshot);
        expect(rendered).toContain('jobs_total{bad_key="v"} 1\n');
        expect(rendered).not.toContain('bad-key');
    });

    it('truncates over-long series label values on counters', () => {
        const snapshot: MetricsSnapshot = {
            counters: [{ name: 'jobs_total', help: 'Jobs.', labels: { k: 'x'.repeat(201) }, value: 1 }],
            histograms: [],
        };

        expect(renderPrometheusText(snapshot)).toContain(`jobs_total{k="${'x'.repeat(200)}__truncated"} 1\n`);
    });

    it('sanitizes and truncates series label names and values on histograms', () => {
        const snapshot: MetricsSnapshot = {
            counters: [],
            histograms: [
                {
                    name: 'latency_ms',
                    help: 'Latency.',
                    labels: { 'bad-key': 'y'.repeat(201) },
                    count: 1,
                    sumMs: 10,
                    avgMs: 10,
                    maxMs: 10,
                    buckets: [{ le: 50, count: 1 }],
                },
            ],
        };

        const rendered = renderPrometheusText(snapshot);
        const truncated = 'y'.repeat(200) + '__truncated';
        expect(rendered).toContain(`latency_ms_bucket{bad_key="${truncated}",le="50"} 1\n`);
        expect(rendered).toContain(`latency_ms_bucket{bad_key="${truncated}",le="+Inf"} 1\n`);
        expect(rendered).toContain(`latency_ms_sum{bad_key="${truncated}"} 10\n`);
        expect(rendered).toContain(`latency_ms_count{bad_key="${truncated}"} 1\n`);
        expect(rendered).not.toContain('bad-key');
        expect(rendered).not.toContain('y'.repeat(201));
    });

    it('renders non-finite values as 0 so a scraper never sees NaN or Infinity', () => {
        const snapshot: MetricsSnapshot = {
            counters: [
                { name: 'nan_total', help: 'NaN.', value: Number.NaN },
                { name: 'inf_total', help: 'Inf.', value: Number.POSITIVE_INFINITY },
            ],
            histograms: [],
        };

        const rendered = renderPrometheusText(snapshot);
        expect(rendered).toContain('nan_total 0\n');
        expect(rendered).toContain('inf_total 0\n');
    });
});

describe('prometheusLabelBlock', () => {
    it('renders an empty label set as an empty block', () => {
        expect(prometheusLabelBlock({})).toBe('');
    });

    it('sorts label keys so scrapes are byte-stable', () => {
        expect(prometheusLabelBlock({ queue: 'email', instance: 'api-1' })).toBe(
            '{instance="api-1",queue="email"}',
        );
    });

    it('sanitizes illegal label-name characters', () => {
        expect(prometheusLabelBlock({ 'bad-key': 'v' })).toBe('{bad_key="v"}');
    });

    it('truncates label values longer than 200 characters', () => {
        const rendered = prometheusLabelBlock({ k: 'x'.repeat(201) });
        expect(rendered).toBe(`{k="${'x'.repeat(200)}__truncated"}`);
    });

    it('leaves a label value of exactly 200 characters untouched', () => {
        expect(prometheusLabelBlock({ k: 'y'.repeat(200) })).toBe(`{k="${'y'.repeat(200)}"}`);
    });
});