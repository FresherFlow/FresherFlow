import { apiClient } from './core';
import type { GovernmentJobDetails, Opportunity } from '@fresherflow/types';

const OPPORTUNITY_CLICK_SESSION_KEY = 'ff_click_session_id';

function getOpportunityClickSessionId(): string {
    if (typeof window === 'undefined') return 'server';
    try {
        const existing = window.localStorage.getItem(OPPORTUNITY_CLICK_SESSION_KEY);
        if (existing && existing.length > 0) return existing;
        
        let randStr = '';
        if (typeof window !== 'undefined' && window.crypto) {
            const array = new Uint32Array(2);
            window.crypto.getRandomValues(array);
            randStr = Array.from(array).map(n => n.toString(36)).join('');
        } else {
            randStr = Date.now().toString(36);
        }
        
        const next = `sess_${Date.now()}_${randStr.slice(0, 8)}`;
        window.localStorage.setItem(OPPORTUNITY_CLICK_SESSION_KEY, next);
        return next;
    } catch {
        return 'browser-session-unavailable';
    }
}

export const opportunityClicksApi = {
    trackApplyClick: (opportunityId: string, source = 'opportunity_detail', targetUrl?: string | null) =>
        apiClient(`/api/opportunities/${opportunityId}/click`, {
            method: 'POST',
            headers: {
                'x-platform': source,
            },
            body: JSON.stringify({
                source,
                sessionId: getOpportunityClickSessionId(),
                targetUrl: targetUrl || null,
            })
        }),
};

// Opportunities API calls
export const opportunitiesApi = {
    list: (params?: { type?: string; city?: string; company?: string; closingSoon?: boolean; minSalary?: number; maxSalary?: number; page?: number; limit?: number; sort?: string }) => {
        const query = new URLSearchParams();
        if (params?.type) query.append('type', params.type);
        if (params?.city) query.append('city', params.city);
        if (params?.company) query.append('company', params.company);
        if (params?.closingSoon) query.append('closingSoon', 'true');
        if (params?.minSalary) query.append('minSalary', String(params.minSalary));
        if (params?.maxSalary) query.append('maxSalary', String(params.maxSalary));
        if (params?.page) query.append('page', String(params.page));
        if (params?.limit) query.append('limit', String(params.limit));
        if (params?.sort) query.append('sort', params.sort);

        const queryString = query.toString();
        return apiClient(`/api/opportunities${queryString ? `?${queryString}` : ''}`);
    },
    search: (params: { q: string; type?: string; city?: string; page?: number; limit?: number }) => {
        const query = new URLSearchParams();
        query.append('q', params.q);
        if (params.type) query.append('type', params.type);
        if (params.city) query.append('city', params.city);
        if (params.page) query.append('page', String(params.page));
        if (params.limit) query.append('limit', String(params.limit));

        return apiClient(`/api/opportunities/search?${query.toString()}`);
    },

    getById: (id: string) => {
        const query = new URLSearchParams();

        const queryString = query.toString();
        return apiClient(`/api/opportunities/${id}${queryString ? `?${queryString}` : ''}`);
    }
};

// Companies API calls
export const companiesApi = {
    search: (query: string) => apiClient(`/api/public/companies/search?q=${encodeURIComponent(query)}`),
    getByName: (name: string) => apiClient(`/api/public/companies/${encodeURIComponent(name)}`)
};

/**
 * Row returned by `GET /api/public/government-jobs`: the details row plus the
 * opportunity select the route fetches (`title`, `company`, `locations`, `slug`).
 */
export type PublicGovernmentJobListItem = GovernmentJobDetails & {
    opportunity: Pick<Opportunity, 'title' | 'company' | 'locations' | 'slug'>;
};

/**
 * Row returned by `GET /api/public/government-jobs/:jobId`: the details row
 * with the full base opportunity included.
 */
export type PublicGovernmentJobDetail = GovernmentJobDetails & {
    opportunity: Opportunity;
};

export const governmentJobsApi = {
    list: () => apiClient<PublicGovernmentJobListItem[]>('/api/public/government-jobs'),
    get: (jobId: string) => apiClient<PublicGovernmentJobDetail>(`/api/public/government-jobs/${jobId}`),
};

export const joblinksApi = {
    submit: (url: string, source: string) =>
        apiClient('/api/public/submit-job-link', {
            method: 'POST',
            body: JSON.stringify({ url, source })
        }),
};
