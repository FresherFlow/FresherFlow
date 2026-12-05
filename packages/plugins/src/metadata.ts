/**
 * Workers-safe plugin metadata.
 *
 * apps/web (Cloudflare Workers) needs plugin keys, categories and display
 * names for its admin discovery routes, but must not import PLUGIN_REGISTRY:
 * the adapter classes drag in the Playwright/Chromium scraping stack, which
 * cannot be bundled for or run on Workers. This module is the static mirror;
 * src/index.ts asserts at load time that it matches PLUGIN_REGISTRY exactly.
 */
export interface PluginMetadata {
  providerName: string;
  hasDetailFetcher: boolean;
}

export const BOARD_SET = new Set([
  'getro', 'consider', 'glassdoor', 'hackernews', 'hasjob', 'indeed', 'internshala',
  'linkedin', 'naukri', 'remoteok', 'wellfound', 'weworkremotely', 'bayt'
]);

export const COMPANY_PROVIDER_SET = new Set([
  'google', 'amazon', 'microsoft', 'ibm', 'apple', 'uber', 'stripe', 'meta', 'nvidia'
]);

export const PLUGIN_METADATA: Record<string, PluginMetadata> = {
  "ashby": { providerName: "Ashby", hasDetailFetcher: true },
  "bamboohr": { providerName: "Bamboohr", hasDetailFetcher: false },
  "breezyhr": { providerName: "Breezyhr", hasDetailFetcher: false },
  "bullhorn": { providerName: "Bullhorn", hasDetailFetcher: false },
  "ceipal": { providerName: "Ceipal", hasDetailFetcher: false },
  "darwinbox": { providerName: "Darwinbox", hasDetailFetcher: true },
  "eightfold": { providerName: "Eightfold", hasDetailFetcher: false },
  "freshteam": { providerName: "Freshteam", hasDetailFetcher: false },
  "greenhouse": { providerName: "Greenhouse", hasDetailFetcher: true },
  "greythr": { providerName: "Greythr", hasDetailFetcher: false },
  "hrone": { providerName: "Hrone", hasDetailFetcher: false },
  "icims": { providerName: "Icims", hasDetailFetcher: true },
  "ismartrecruit": { providerName: "Ismartrecruit", hasDetailFetcher: false },
  "jobvite": { providerName: "Jobvite", hasDetailFetcher: false },
  "keka": { providerName: "Keka", hasDetailFetcher: true },
  "lever": { providerName: "Lever", hasDetailFetcher: true },
  "mercor": { providerName: "Mercor", hasDetailFetcher: false },
  "oorwin": { providerName: "Oorwin", hasDetailFetcher: false },
  "oracle": { providerName: "Oracle", hasDetailFetcher: true },
  "peoplestrong": { providerName: "Peoplestrong", hasDetailFetcher: false },
  "personio": { providerName: "Personio", hasDetailFetcher: false },
  "phenom": { providerName: "Phenom", hasDetailFetcher: true },
  "pyjamahr": { providerName: "Pyjamahr", hasDetailFetcher: false },
  "recruitcrm": { providerName: "Recruitcrm", hasDetailFetcher: false },
  "recruitee": { providerName: "Recruitee", hasDetailFetcher: false },
  "recruiterflow": { providerName: "Recruiterflow", hasDetailFetcher: false },
  "smartrecruiters": { providerName: "Smartrecruiters", hasDetailFetcher: true },
  "snaphunt": { providerName: "Snaphunt", hasDetailFetcher: false },
  "successfactors": { providerName: "Successfactors", hasDetailFetcher: true },
  "taleo": { providerName: "Taleo", hasDetailFetcher: false },
  "turbohire": { providerName: "Turbohire", hasDetailFetcher: false },
  "workable": { providerName: "Workable", hasDetailFetcher: false },
  "workday": { providerName: "Workday", hasDetailFetcher: true },
  "zimyo": { providerName: "Zimyo", hasDetailFetcher: false },
  "zohorecruit": { providerName: "Zohorecruit", hasDetailFetcher: false },
  "zwayam": { providerName: "Zwayam", hasDetailFetcher: false },
  "rippling": { providerName: "Rippling", hasDetailFetcher: false },
  "teamtailor": { providerName: "Teamtailor", hasDetailFetcher: false },
  "jobsoid": { providerName: "Jobsoid", hasDetailFetcher: false },
  "comeet": { providerName: "Comeet", hasDetailFetcher: false },
  "hibob": { providerName: "HiBob", hasDetailFetcher: false },
  "getro": { providerName: "Getro", hasDetailFetcher: false },
  "consider": { providerName: "Consider", hasDetailFetcher: false },
  "glassdoor": { providerName: "Glassdoor", hasDetailFetcher: false },
  "hackernews": { providerName: "Hackernews", hasDetailFetcher: false },
  "hasjob": { providerName: "Hasjob", hasDetailFetcher: false },
  "indeed": { providerName: "Indeed", hasDetailFetcher: false },
  "internshala": { providerName: "Internshala", hasDetailFetcher: false },
  "linkedin": { providerName: "Linkedin", hasDetailFetcher: true },
  "naukri": { providerName: "Naukri", hasDetailFetcher: false },
  "remoteok": { providerName: "Remoteok", hasDetailFetcher: false },
  "wellfound": { providerName: "Wellfound", hasDetailFetcher: false },
  "weworkremotely": { providerName: "Weworkremotely", hasDetailFetcher: false },
  "bayt": { providerName: "Bayt", hasDetailFetcher: false },
  "google": { providerName: "Google", hasDetailFetcher: false },
  "amazon": { providerName: "Amazon", hasDetailFetcher: false },
  "microsoft": { providerName: "Microsoft", hasDetailFetcher: false },
  "ibm": { providerName: "Ibm", hasDetailFetcher: false },
  "apple": { providerName: "Apple", hasDetailFetcher: false },
  "uber": { providerName: "Uber", hasDetailFetcher: false },
  "stripe": { providerName: "Stripe", hasDetailFetcher: false },
  "meta": { providerName: "Meta", hasDetailFetcher: false },
  "nvidia": { providerName: "NVIDIA", hasDetailFetcher: false },
};

export function getPluginCategories() {
  const all = Object.keys(PLUGIN_METADATA);
  const boards = all.filter((key) => BOARD_SET.has(key));
  const companies = all.filter((key) => COMPANY_PROVIDER_SET.has(key));
  const atsAdapters = all.filter((key) => !BOARD_SET.has(key) && !COMPANY_PROVIDER_SET.has(key));

  return {
    atsAdapters,
    boards,
    companies,
    total: all.length
  };
}
