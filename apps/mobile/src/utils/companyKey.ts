const SECOND_LEVEL_SUFFIXES = new Set([
  'co.uk',
  'com.au',
  'co.in',
  'org.uk',
  'ac.uk',
]);

const CORPORATE_SUFFIX_TOKENS = new Set([
  'pvt',
  'private',
  'limited',
  'ltd',
  'inc',
  'llc',
  'llp',
  'company',
  'com',
  'corp',
  'corporation',
]);

function normalizeCompanyName(companyName: string): string {
  if (!companyName || typeof companyName !== 'string') return '';
  return companyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length > 0 && !CORPORATE_SUFFIX_TOKENS.has(token))
    .join(' ');
}

function rootDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  const labels = host.split('.').filter((label) => label.length > 0);

  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];

  const lastTwo = labels.slice(-2).join('.');
  if (SECOND_LEVEL_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Stable grouping key for a company: the registrable (root) domain of its
 * website when one can be parsed (www/subdomains and paths collapse, and
 * second-level suffixes such as co.uk keep three labels), otherwise the
 * normalized company name with corporate suffix tokens stripped.
 * Never throws.
 */
export function companyKeyFor(website: string | null | undefined, companyName: string): string {
  try {
    const trimmed = typeof website === 'string' ? website.trim() : '';
    if (trimmed) {
      let candidate = trimmed;
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
        candidate = trimmed;
      } else if (trimmed.startsWith('//')) {
        candidate = 'https:' + trimmed;
      } else {
        candidate = 'https://' + trimmed;
      }
      const hostname = new URL(candidate).hostname;
      if (hostname) {
        const key = rootDomain(hostname);
        if (key) return key;
      }
    }
  } catch {
    // Fall through to the name-based key below.
  }
  return normalizeCompanyName(companyName);
}
