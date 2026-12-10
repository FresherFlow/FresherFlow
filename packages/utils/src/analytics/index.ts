/**
 * Aggregate analytics over job-like rows.
 *
 * The input shape lists only the fields these functions actually read.
 * It is satisfied by the ingestion caller's AtsJob rows
 * (apps/ingestion/src/lib/api.ts passes them to analyze()).
 */
export interface AnalyticsJobInput {
  title?: string;
  companyName?: string | null;
  company?: string | null;
  companyUrl?: string | null;
  companyWebsite?: string | null;
  site?: string | null;
  source?: string | null;
  jobType?: string | string[] | null;
  type?: string | null;
  workMode?: string | null;
  isRemote?: boolean | null;
  location?: string | null;
  parsedLocation?: {
    city?: string | null;
    region?: string | null;
  } | null;
  emails?: string[] | null;
  salaryRange?: string | null;
  compensation?: {
    minAmount?: number | null;
    maxAmount?: number | null;
    currency?: string | null;
  } | null;
}

export interface SalaryStats {
  minSalary: number;
  maxSalary: number;
  avgSalary: number;
  currency: string;
}

export interface JobSummary {
  totalJobs: number;
  remoteCount: number;
  remotePercentage: number;
  withSalaryCount: number;
  salaryStats: SalaryStats | null;
  bySite: Record<string, number>;
  byJobType: Record<string, number>;
  byLocation: Record<string, number>;
}

export interface CompanyAnalysis {
  companyName: string;
  openPositions: number;
  locations: string[];
  roles: string[];
  emails: string[];
  companyUrl: string | null | undefined;
}

export interface SiteComparison {
  site: string;
  totalJobs: number;
  withSalary: number;
  remoteJobs: number;
  uniqueCompanies: number;
}

export interface JobAnalysis {
  summary: JobSummary;
  companies: CompanyAnalysis[];
  siteComparison: SiteComparison[];
}

export function analyze(jobs: AnalyticsJobInput[]): JobAnalysis {
  return {
    summary: summarize(jobs),
    companies: analyzeCompanies(jobs),
    siteComparison: compareSites(jobs),
  };
}

export function summarize(jobs: AnalyticsJobInput[]): JobSummary {
  const remoteCount = jobs.filter((j) => j.isRemote || j.workMode === 'REMOTE').length;
  const withSalary = jobs.filter((j) => j.compensation?.minAmount || j.salaryRange);

  let salaryStats: SalaryStats | null = null;
  if (withSalary.length > 0) {
    const amounts = withSalary.map((j) => j.compensation?.minAmount || 0).filter(Boolean);
    const maxAmounts = withSalary
      .map((j) => j.compensation?.maxAmount ?? j.compensation?.minAmount)
      .filter((a) => a != null);

    if (amounts.length > 0) {
      salaryStats = {
        minSalary: Math.min(...amounts),
        maxSalary: Math.max(...maxAmounts),
        avgSalary: Math.round(amounts.reduce((a, b) => a + b, 0) / amounts.length),
        currency: withSalary[0].compensation?.currency ?? 'INR',
      };
    }
  }

  const bySite: Record<string, number> = {};
  for (const job of jobs) {
    const site = job.site || job.source || 'unknown';
    bySite[site] = (bySite[site] ?? 0) + 1;
  }

  const byJobType: Record<string, number> = {};
  for (const job of jobs) {
    if (job.jobType) {
      for (const jt of (Array.isArray(job.jobType) ? job.jobType : [job.jobType])) {
        byJobType[jt] = (byJobType[jt] ?? 0) + 1;
      }
    } else if (job.type) {
      byJobType[job.type] = (byJobType[job.type] ?? 0) + 1;
    }
  }

  const byLocation: Record<string, number> = {};
  for (const job of jobs) {
    const loc = job.location || (job.parsedLocation ? [job.parsedLocation.city, job.parsedLocation.region].filter(Boolean).join(', ') : null);
    const key = loc || 'Unknown';
    byLocation[key] = (byLocation[key] ?? 0) + 1;
  }

  return {
    totalJobs: jobs.length,
    remoteCount,
    remotePercentage: jobs.length > 0 ? Math.round((remoteCount / jobs.length) * 100) : 0,
    withSalaryCount: withSalary.length,
    salaryStats,
    bySite,
    byJobType,
    byLocation,
  };
}

export function analyzeCompanies(jobs: AnalyticsJobInput[]): CompanyAnalysis[] {
  const companies = new Map<string, {
    count: number;
    roles: string[];
    locations: Set<string>;
    emails: Set<string>;
    url?: string | null;
  }>();

  for (const job of jobs) {
    const name = job.companyName || job.company || 'Unknown';
    const existing = companies.get(name) ?? {
      count: 0,
      roles: [],
      locations: new Set<string>(),
      emails: new Set<string>(),
    };

    existing.count++;
    existing.roles.push(job.title ?? '');
    if (job.companyUrl || job.companyWebsite) existing.url = job.companyUrl || job.companyWebsite;

    const loc = job.location || (job.parsedLocation ? [job.parsedLocation.city, job.parsedLocation.region].filter(Boolean).join(', ') : null);
    if (loc) {
      existing.locations.add(loc);
    }
    if (job.emails) {
      for (const e of job.emails) existing.emails.add(e);
    }

    companies.set(name, existing);
  }

  return [...companies.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([name, data]) => ({
      companyName: name,
      openPositions: data.count,
      locations: [...data.locations],
      roles: data.roles,
      emails: [...data.emails],
      companyUrl: data.url,
    }));
}

export function compareSites(jobs: AnalyticsJobInput[]): SiteComparison[] {
  const sites = new Map<string, AnalyticsJobInput[]>();
  for (const job of jobs) {
    const site = job.site || job.source || 'unknown';
    const list = sites.get(site) ?? [];
    list.push(job);
    sites.set(site, list);
  }

  return [...sites.entries()].map(([site, siteJobs]) => ({
    site,
    totalJobs: siteJobs.length,
    withSalary: siteJobs.filter((j) => j.compensation?.minAmount || j.salaryRange).length,
    remoteJobs: siteJobs.filter((j) => j.isRemote || j.workMode === 'REMOTE').length,
    uniqueCompanies: new Set(siteJobs.map((j) => j.companyName || j.company).filter(Boolean)).size,
  }));
}
