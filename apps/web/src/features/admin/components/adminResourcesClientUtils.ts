import { ResourceItemStatus, ResourceSector, type SharedResource } from '@fresherflow/types';

export type UiMode = 'SINGLE' | 'COLLECTION';

export interface ResourceFormItem {
    id?: string;
    title: string;
    type: string;
    url: string;
}

export interface ResourceFormState {
    title: string;
    description: string;
    company: string;
    skills: string;
    status: ResourceItemStatus;
    sector: ResourceSector;
    items: ResourceFormItem[];
}

export function seedForm(resource: SharedResource | null): ResourceFormState {
    if (!resource) {
        return {
            title: '',
            description: '',
            company: '',
            skills: '',
            status: ResourceItemStatus.APPROVED,
            sector: ResourceSector.PRIVATE,
            items: [{ title: '', type: 'LINK', url: '' }],
        };
    }
    return {
        title: resource.title || '',
        description: resource.description || '',
        company: resource.company || '',
        skills: resource.skills?.join(', ') || '',
        status: resource.status,
        sector: resource.sector || ResourceSector.PRIVATE,
        items:
            resource.items?.map((item) => ({
                id: item.id,
                title: item.title,
                type: item.type,
                url: item.url,
            })) || [],
    };
}

export function modeForResource(resource: SharedResource | null): UiMode {
    return resource && resource.items && resource.items.length === 1 ? 'SINGLE' : 'COLLECTION';
}
