import type { Opportunity, SharedResource } from '@fresherflow/types';
import type { AppTheme } from '@/contexts/ThemeContext';
import { getDomainInfo } from './detailUtils';

export { getDomainInfo };

export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

export const getCompanyResources = (
    companyName: string,
    getResourcesByGroup: (groupType: 'COMPANY' | 'SKILL', groupId: string) => SharedResource[],
    jobs: Pick<Opportunity, 'requiredSkills'>[],
    resources: SharedResource[],
) => {
    const companySpecific = getResourcesByGroup('COMPANY', companyName.toLowerCase().replace(/\s+/g, '-'));

    if (companySpecific.length > 0) {
        return companySpecific;
    }

    // Fallback: If no company-specific resource guides exist, collect unique skills required by this company's active jobs
    const activeJobSkills = new Set<string>();
    jobs.forEach((job) => {
        if (job.requiredSkills) {
            job.requiredSkills.forEach((skill) => {
                activeJobSkills.add(skill.toLowerCase().trim());
            });
        }
    });

    if (activeJobSkills.size === 0) return [];

    // Return all resource collections matching these skills
    return resources.filter((res) =>
        res.skills.some((skill) => activeJobSkills.has(skill.toLowerCase().trim()))
    );
};

// Derive colour from URL — URL is the single source of truth
export const getColorByUrl = (url: string, opacity: number = 1, currentTheme: AppTheme) => {
    const { host, pathname } = getDomainInfo(url);
    const hostParts = host.split('.');
    // Exempt: per-resource-type data colours (video/pdf/roadmap/file/other); no token matches in both modes.
    let hex = currentTheme.colors.primary;
    if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'youtu.be') {
        hex = '#EF4444';
    } else if (pathname.endsWith('.pdf')) {
        hex = '#EA580C';
    } else if (host === 'roadmap.sh' || host.endsWith('.roadmap.sh')) {
        hex = '#3B82F6';
    } else if (
        host === 'drive.google.com' || host.endsWith('.drive.google.com') ||
        host === 'dropbox.com' || host.endsWith('.dropbox.com') ||
        hostParts.includes('onedrive') ||
        host === 'box.com' || host.endsWith('.box.com') ||
        hostParts.includes('sharepoint')
    ) {
        hex = '#10B981';
    } else {
        hex = '#8B5CF6';
    }
    return alpha(hex, opacity);
};
