import { NextRequest, NextResponse } from 'next/server';
import { withRateLimit } from '@/lib/api/rateLimit';
import { withAdminAuth } from '@/lib/server/adminAuth';
import { PLUGIN_METADATA, getPluginCategories } from '@fresherflow/plugins/metadata';

export const dynamic = 'force-dynamic';

function getPlugins() {
  const categories = getPluginCategories();
  const plugins = Object.entries(PLUGIN_METADATA).map(([provider, meta]) => ({
    provider,
    providerName: meta.providerName || provider,
    hasDetailFetcher: meta.hasDetailFetcher
  }));

  return {
    plugins,
    boards: categories.boards,
    companies: categories.companies
  };
}

async function handleGetPlugins(request: NextRequest) {
  return NextResponse.json(getPlugins());
}

export const GET = withRateLimit(withAdminAuth(handleGetPlugins), { windowMs: 60_000, max: 60, keyPrefix: 'discovery-plugins' });