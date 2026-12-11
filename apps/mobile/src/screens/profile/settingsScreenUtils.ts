// Converts stored companyKey (e.g. "https://wipro.com") to a readable label ("wipro")
export const formatCompanyKey = (key: string): string => {
    try {
        const url = key.startsWith('http') ? new URL(key) : new URL(`https://${key}`);
        return url.hostname.replace(/^www\./, '').split('.')[0] ?? key;
    } catch {
        return key; // plain name fallback
    }
};
