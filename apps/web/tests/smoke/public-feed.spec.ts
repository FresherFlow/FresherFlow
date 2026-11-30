import { test, expect } from '@playwright/test';

/**
 * The anonymous feed proxy must return bounded pages. Before this was fixed,
 * ?limit=1 returned the entire 582-item feed (~580 KB).
 */
test('public feed limit is honoured and returns a bounded payload', async ({ request }) => {
  const response = await request.get('/api/public/feed?limit=1');
  expect(response.ok()).toBe(true);

  const body = await response.json();
  expect(Array.isArray(body.opportunities)).toBe(true);
  expect(body.opportunities.length).toBeLessThanOrEqual(1);
  expect(body.limit).toBe(1);
  expect(body.page).toBe(1);
  expect(typeof body.count).toBe('number');
  expect(body.nextPage === null || typeof body.nextPage === 'number').toBe(true);
  expect(JSON.stringify(body).length).toBeLessThan(5 * 1024);
});

test('public feed rejects invalid pagination instead of serving everything', async ({ request }) => {
  for (const query of ['limit=0', 'limit=999', 'limit=abc', 'page=0', 'page=-1']) {
    const response = await request.get(`/api/public/feed?${query}`);
    expect(response.status()).toBe(400);
  }
});

test('public feed pages do not overlap', async ({ request }) => {
  const first = await request.get('/api/public/feed?limit=2&page=1');
  const second = await request.get('/api/public/feed?limit=2&page=2');
  expect(first.ok()).toBe(true);
  expect(second.ok()).toBe(true);

  const a = (await first.json()).opportunities as Array<{ id?: string; applyLink?: string }>;
  const b = (await second.json()).opportunities as Array<{ id?: string; applyLink?: string }>;
  const keys = (items: Array<{ id?: string; applyLink?: string }>) =>
    items.map((item) => item.id ?? item.applyLink).filter(Boolean);
  const overlap = keys(a).filter((key) => keys(b).includes(key));
  expect(overlap).toEqual([]);
});
