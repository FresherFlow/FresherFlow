import { GITHUB_TOKEN } from '@/lib/server/env';
import type { GithubContributionsData } from './publicProfile';
import { extractGithubUsername } from './socialLinks';

/**
 * Server-side GitHub contribution calendar for the public profile card.
 *
 * GitHub's contribution data only exists behind the GraphQL API, which
 * requires a token — so this is strictly server-side (the token comes from
 * the web server env owner, never the browser) and strictly best-effort:
 * no token, a bad handle, a GitHub outage or a timeout all return null and
 * the profile simply renders without the chart (pinned repos still show).
 * Results ride the page's 300s ISR window, so a profile re-render costs at
 * most one cached GraphQL call per window.
 */

const QUERY = `
query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays { date contributionCount }
        }
      }
    }
    repositories { totalCount }
    followers { totalCount }
  }
}`;

type GithubGraphQLResponse = {
    data?: {
        user?: {
            contributionsCollection?: {
                contributionCalendar?: {
                    totalContributions?: number;
                    weeks?: Array<{
                        contributionDays?: Array<{ date: string; contributionCount?: number }>;
                    }>;
                };
            } | null;
            repositories?: { totalCount?: number } | null;
            followers?: { totalCount?: number } | null;
        } | null;
    } | null;
};

export async function fetchGithubContributions(
    githubUrl: string | null,
): Promise<GithubContributionsData | null> {
    const token = GITHUB_TOKEN;
    if (!token) return null;
    const login = extractGithubUsername(githubUrl);
    if (!login || login.length > 39 || !/^[a-zA-Z0-9-]+$/.test(login)) return null;

    try {
        const res = await fetch('https://api.github.com/graphql', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                Accept: 'application/vnd.github+json',
                'User-Agent': 'FresherFlow-Profile',
            },
            body: JSON.stringify({ query: QUERY, variables: { login } }),
            next: { revalidate: 300 },
            signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as GithubGraphQLResponse;
        const user = json?.data?.user;
        const calendar = user?.contributionsCollection?.contributionCalendar;
        if (!user || !calendar) return null;
        const weeks = (calendar.weeks ?? []).map((week) =>
            (week.contributionDays ?? []).map((day) => ({
                date: day.date,
                count: day.contributionCount ?? 0,
            })),
        );
        if (weeks.length === 0) return null;
        return {
            totalContributions: calendar.totalContributions ?? 0,
            weeks,
            publicRepos: user.repositories?.totalCount ?? null,
            followers: user.followers?.totalCount ?? null,
        };
    } catch {
        return null;
    }
}