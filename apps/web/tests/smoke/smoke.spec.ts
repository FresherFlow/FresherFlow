import { test, expect } from '@playwright/test';

test('login page renders', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
});

test('feed route redirects to login when unauthenticated', async ({ page }) => {
  const response = await page.goto('/dashboard');
  expect(response).not.toBeNull();
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard/);
});

test('opportunity detail route is reachable', async ({ page }) => {
  // Detail URLs live in three namespaces since the taxonomy split: /jobs,
  // /drives/walk-in and /govt. `/opportunities/...` was the old spelling and
  // is no longer routed, so asserting it made this spec fail against a working
  // app.
  const response = await page.goto('/jobs/smoke-test-id');
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(500);
  // The client may redirect/fallback if the listing is not found; this checks
  // the route resolves into a known namespace without a hard crash.
  await expect(page).toHaveURL(/\/(jobs|drives|govt|login)(\/|\?|$)/);
});

test('admin opportunities route redirects to admin login when unauthenticated', async ({ page }) => {
  const response = await page.goto('/admin/opportunities');
  expect(response).not.toBeNull();
  await expect(page).toHaveURL(/\/admin\/login/);
});

