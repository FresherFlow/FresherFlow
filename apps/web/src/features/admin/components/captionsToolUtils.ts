import { Opportunity } from '@fresherflow/types';
import { capitalizeSkill } from '@/features/jobs/domain/opportunityDisplay';
import { SITE_URL } from '@/lib/utils/runtimeConfig';
import { buildSocialCaption } from '@fresherflow/utils/social';
import { isGovernmentOpportunity } from '@/features/admin/opportunities/formUtils';

export const PROD_SITE_URL = SITE_URL.includes('localhost') ? 'https://fresherflow.in' : SITE_URL;

export const getOpportunityUrl = (opp: Opportunity) => {
    const basePath = isGovernmentOpportunity(opp) ? 'govt' : 'jobs';
    return `${PROD_SITE_URL}/${basePath}/${opp.slug || opp.id}`;
};

// Helper functions for parsing opportunity values
export const getExperienceText = (opp: Opportunity) => {
    const min = opp.experienceMin;
    const max = opp.experienceMax;
    if (min === undefined && max === undefined) return 'Fresher/0–2 years';
    if (min === 0 && (max === 0 || !max)) return 'Fresher';
    if (min !== undefined && max !== undefined) {
        return `${min === 0 ? 'Fresher' : min}–${max} years`;
    }
    return `${min || 0}+ years`;
};

export const getSalaryText = (opp: Opportunity) => {
    if (opp.salaryRange) return opp.salaryRange;
    const min = opp.salaryMin;
    const max = opp.salaryMax;
    if (typeof min === 'number' && typeof max === 'number') {
        return `₹${min}L – ₹${max}L`;
    }
    if (typeof min === 'number') return `₹${min}L+`;
    return '';
};

export const getDegreesText = (opp: Opportunity) => {
    if (opp.allowedCourses && opp.allowedCourses.length > 0) {
        return opp.allowedCourses.join(' / ');
    }
    if (opp.allowedDegrees && opp.allowedDegrees.length > 0) {
        return opp.allowedDegrees.join(' / ');
    }
    return 'B.E / B.Tech / MCA / Any Graduate';
};

export const getBatchYearsText = (opp: Opportunity) => {
    if (opp.allowedPassoutYears && opp.allowedPassoutYears.length > 0) {
        const sorted = [...opp.allowedPassoutYears].sort((a, b) => a - b);
        if (sorted.length === 1) {
            return `${sorted[0]} Batch`;
        }
        return `${sorted.join(' / ')} Batch`;
    }
    return '';
};

// Caption formatters
export const formatSingleCaption = (opp: Opportunity, platform: 'whatsapp' | 'telegram' | 'twitter' | 'linkedin') => {
    const salary = getSalaryText(opp);
    const exp = getExperienceText(opp);
    const degrees = getDegreesText(opp);
    const batchYears = getBatchYearsText(opp);
    
    // Limit to 3-4 core skills
    const skillsSlice = opp.requiredSkills && opp.requiredSkills.length > 0 
        ? opp.requiredSkills.slice(0, 4).map(capitalizeSkill) 
        : [];
    const skillsLine = skillsSlice.length > 0 ? skillsSlice.join(', ') : '';
    
    const locations = opp.locations && opp.locations.length > 0 
        ? opp.locations.join(' / ') 
        : 'India';

    // Single-job posts share one voice across every bot
    // (@fresherflow/utils/social). WhatsApp keeps its markdown variant below.
    if (platform === 'telegram' || platform === 'twitter' || platform === 'linkedin') {
        return buildSocialCaption(
            { title: opp.title, company: opp.company, locations: opp.locations, applyLink: getOpportunityUrl(opp) },
            platform === 'twitter' ? 'x' : platform,
        );
    }

    // Default: whatsapp
    return `*${opp.company} is hiring ${opp.title}*

> • *Batch:* ${batchYears || 'Any'}
> • *Eligibility:* ${degrees}
> • *Location:* ${locations}
> • *Experience:* ${exp}${salary ? `\n> • *Salary:* ${salary}` : ''}${skillsLine ? `\n> • *Skills:* ${skillsLine}` : ''}

*Apply:*
${getOpportunityUrl(opp)}

_More jobs: ${PROD_SITE_URL.replace(/^https?:\/\//, '')}/jobs_`;
};

export const formatBulkCaption = (
    opportunities: Opportunity[],
    selectedOppIds: string[],
    bulkPreviewPlatform: 'whatsapp' | 'telegram' | 'twitter' | 'linkedin',
    platformOverride?: 'whatsapp' | 'telegram' | 'twitter' | 'linkedin',
) => {
    const p = platformOverride ?? bulkPreviewPlatform;
    const selectedOpps = opportunities.filter((opp) => selectedOppIds.includes(opp.id));
    if (selectedOpps.length === 0) return '';

    if (p === 'whatsapp') {
        return `*Today's Verified Fresher Job Updates*

${selectedOpps.map((opp, index) => `${index + 1}. *${opp.company} — ${opp.title}*
> • *Batch:* ${getBatchYearsText(opp) || 'Any'} | *Location:* ${opp.locations && opp.locations.length > 0 ? opp.locations.join(', ') : 'India'}
> • *Apply:* ${getOpportunityUrl(opp)}`).join('\n\n')}

_More jobs: ${PROD_SITE_URL.replace(/^https?:\/\//, '')}/jobs_`;
    }

    if (p === 'telegram') {
        return `Today's Fresher Job Updates

${selectedOpps.map((opp, index) => `${index + 1}. ${opp.company} — ${opp.title}
• Batch: ${getBatchYearsText(opp) || 'Any'} | Location: ${opp.locations && opp.locations.length > 0 ? opp.locations.join(', ') : 'India'}
• Apply: ${getOpportunityUrl(opp)}`).join('\n\n')}

More jobs: ${PROD_SITE_URL.replace(/^https?:\/\//, '')}/jobs`;
    }

    if (p === 'linkedin') {
        return `Top Fresher Jobs Today

Here are the latest curated jobs for freshers and recent graduates:

${selectedOpps.map((opp, index) => `${index + 1}. ${opp.company} — ${opp.title}
• Batch: ${getBatchYearsText(opp) || 'Any'} | Location: ${opp.locations && opp.locations.length > 0 ? opp.locations.join(', ') : 'India'}
• Apply: ${getOpportunityUrl(opp)}`).join('\n\n')}

More jobs: ${PROD_SITE_URL.replace(/^https?:\/\//, '')}/jobs

#Hiring #Freshers #Jobs #Careers #EngineeringJobs`;
    }

    // Twitter Bulk
    return ` Twitter/X is not optimized for long job lists. To maximize engagement, we recommend posting each job as an individual tweet instead.`;
};

export const getNext7Days = () => {
    const days = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
        const d = new Date();
        d.setDate(today.getDate() + i);
        const dateStr = d.toISOString().slice(0, 10);
        let label = '';
        if (i === 0) label = 'Today';
        else if (i === 1) label = 'Tomorrow';
        else label = d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
        days.push({ value: dateStr, label });
    }
    return days;
};

// Helper to get valid hours list for the currently selected day & AM/PM
export const getHourOptions = (scheduleDay: string, scheduleAmPm: 'AM' | 'PM') => {
    const allHours = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
    if (scheduleDay !== 'today') return allHours;

    const now = new Date();
    const cur24 = now.getHours();

    if (scheduleAmPm === 'PM') {
        if (cur24 < 12) return allHours;
        return allHours.filter(h => {
            let h24 = parseInt(h);
            if (h24 < 12) h24 += 12;
            return h24 >= cur24;
        });
    } else {
        if (cur24 >= 12) return [];
        return allHours.filter(h => {
            let h24 = parseInt(h);
            if (h24 === 12) h24 = 0;
            return h24 >= cur24;
        });
    }
};

// Helper to get valid minutes list for current selections
export const getMinOptions = (scheduleDay: string, scheduleHour: string, scheduleAmPm: 'AM' | 'PM') => {
    const allMins = ['00','05','10','15','20','25','30','35','40','45','50','55'];
    if (scheduleDay !== 'today') return allMins;

    const now = new Date();
    const cur24 = now.getHours();

    let selHr24 = parseInt(scheduleHour);
    if (scheduleAmPm === 'PM' && selHr24 < 12) selHr24 += 12;
    if (scheduleAmPm === 'AM' && selHr24 === 12) selHr24 = 0;

    if (selHr24 === cur24) {
        const curMin = now.getMinutes();
        return allMins.filter(m => parseInt(m) > curMin);
    }
    return allMins;
};

export const formatUptime = (s: number) => s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m`;

// Helper to get formatted date category
export const getDateCategory = (dateStr?: string | Date) => {
    if (!dateStr) return 'Unspecified';
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
        return 'Today';
    }
    if (date.toDateString() === yesterday.toDateString()) {
        return 'Yesterday';
    }
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

export const getCategoryPriority = (cat: string) => {
    if (cat === 'Today') return 3;
    if (cat === 'Yesterday') return 2;
    if (cat === 'Unspecified') return 0;
    return 1;
};

export const isDateGroupSelected = (
    category: string,
    groupedOpportunities: Record<string, Opportunity[]>,
    selectedOppIds: string[],
) => {
    const oppsInGroup = groupedOpportunities[category] || [];
    if (oppsInGroup.length === 0) return false;
    return oppsInGroup.every((opp) => selectedOppIds.includes(opp.id));
};

// ─── Feed selection derivations (extracted from CaptionsTool) ──────────────

export const filterOpportunitiesBySearch = (opportunities: Opportunity[], searchQuery: string) =>
    opportunities.filter((opp) => {
        const query = searchQuery.toLowerCase();
        return (
            opp.company.toLowerCase().includes(query) ||
            opp.title.toLowerCase().includes(query) ||
            (opp.locations && opp.locations.some((loc: string) => loc.toLowerCase().includes(query)))
        );
    });

export const getActiveOpportunity = (opportunities: Opportunity[], activeOppId: string | null) =>
    opportunities.find((opp) => opp.id === activeOppId) || null;

export const groupOpportunitiesByDateCategory = (opportunities: Opportunity[]): Record<string, Opportunity[]> => {
    const groupedOpportunities: Record<string, Opportunity[]> = {};
    opportunities.forEach((opp) => {
        const category = getDateCategory(opp.postedAt);
        if (!groupedOpportunities[category]) {
            groupedOpportunities[category] = [];
        }
        groupedOpportunities[category].push(opp);
    });
    return groupedOpportunities;
};

export const sortDateCategories = (groupedOpportunities: Record<string, Opportunity[]>) =>
    Object.keys(groupedOpportunities).sort((a, b) => {
        const prioA = getCategoryPriority(a);
        const prioB = getCategoryPriority(b);
        if (prioA !== prioB) return prioB - prioA;
        return new Date(b).getTime() - new Date(a).getTime();
    });

export const toggleSelectedOppId = (selectedOppIds: string[], id: string) =>
    selectedOppIds.includes(id) ? selectedOppIds.filter((oId) => oId !== id) : [...selectedOppIds, id];

export const getSelectAllOppIds = (selectedOppIds: string[], filteredOpportunities: Opportunity[]) => {
    if (selectedOppIds.length === filteredOpportunities.length) {
        return [];
    }
    return filteredOpportunities.map((opp) => opp.id);
};

// The decision reads selectedOppIds (the render-closure selection in the
// original handler); the union/filter runs on currentSelectedOppIds (the
// state updater's previous value). The hook passes both so the toggle
// semantics stay identical to the inline version.
export const toggleDateGroupSelectedOppIds = (
    category: string,
    groupedOpportunities: Record<string, Opportunity[]>,
    selectedOppIds: string[],
    currentSelectedOppIds: string[] = selectedOppIds,
) => {
    const oppsInGroup = groupedOpportunities[category] || [];
    const oppIdsInGroup = oppsInGroup.map((o) => o.id);
    const allSelected = isDateGroupSelected(category, groupedOpportunities, selectedOppIds);

    if (allSelected) {
        return currentSelectedOppIds.filter((id) => !oppIdsInGroup.includes(id));
    }
    return Array.from(new Set([...currentSelectedOppIds, ...oppIdsInGroup]));
};

export const toggleCollapsedCategory = (collapsedCategories: Record<string, boolean>, category: string) => ({
    ...collapsedCategories,
    [category]: !collapsedCategories[category],
});
