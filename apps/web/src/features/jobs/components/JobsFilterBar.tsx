'use client';
/* eslint-disable shadcn/no-arbitrary-values, shadcn/no-unknown-classes, shadcn/no-restyle, shadcn/require-static-classes, shadcn/no-raw-colors */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@fresherflow/ui/utils/cn';
import { useClickOutside } from '@/hooks/useClickOutside';
import type { WalkinDrivePeriod } from '@/features/jobs/utils/walkinMapUtils';
import {
    getFeedKind,
    isGovtFeed,
    isWalkinFeed,
    supportsDimension,
} from '@/features/jobs/utils/feedKinds';
import {
    CORP_COURSES,
    GOVT_QUALIFICATIONS,
    GOVT_SECTORS,
    type FilterBarFilters,
} from '@/features/jobs/components/filterTypes';
import {
    GOVT_CATEGORIES,
    type GovtCategoryFilter,
    type GovtPhaseFilter,
} from '@/features/jobs/components/GovtPhaseTabs';
import ChevronDownIcon from '@heroicons/react/24/outline/ChevronDownIcon';
import MagnifyingGlassIcon from '@heroicons/react/24/outline/MagnifyingGlassIcon';

/**
 * JobsFilterBar — one tidy row of compact filter pills.
 *
 * Every dimension is its own pill with its own small panel: Location, Batch,
 * Skills, Work Mode and the feed-specific dimensions (Sector/Qualification on
 * government; Course/Source/Company elsewhere). Walk-ins add When and
 * Distance. There is no catch-all card, so nothing is hidden behind it.
 *
 * The pill row scrolls horizontally when it runs out of room. Panels are
 * rendered at bar level (not inside the scroll container) so `overflow-x-auto`
 * cannot clip them; their position is taken from the pill that opened them.
 * Panels open on hover and click, and close on outside click, Escape or scroll.
 * Every search accepts Enter: the first filtered match is applied, falling
 * back to the typed text when there is no match.
 */

export type JobsFilterBarFilters = FilterBarFilters;

interface JobsFilterBarProps {
    filters: JobsFilterBarFilters;
    /**
     * Accepts a state updater as well as a plain value, because callers hold
     * `setFilters` from `useState`, whose identity is a
     * `Dispatch<SetStateAction<...>>`.
     */
    setFilters: React.Dispatch<React.SetStateAction<JobsFilterBarFilters>>;
    isLoggedIn: boolean;
    pageType?: string;
    driveDate?: WalkinDrivePeriod;
    onDriveDateChange?: (v: WalkinDrivePeriod) => void;
    driveRadiusKm?: number | null;
    onDriveRadiusChange?: (v: number | null) => void;
    hasUserLocation?: boolean;
    /** Govt phase/category live outside `filters` (hook-owned state); the bar renders them only when the caller wires handlers. */
    govtPhase?: GovtPhaseFilter;
    onGovtPhaseChange?: (v: GovtPhaseFilter) => void;
    govtCategory?: GovtCategoryFilter;
    onGovtCategoryChange?: (v: GovtCategoryFilter) => void;
    govtPhaseCounts?: Partial<Record<GovtPhaseFilter, number>>;
    govtCategoryCounts?: Record<string, number>;
    /** Profile-owned dims (city/batch/workMode) — dotted so seeded pills read as profile-applied. */
    profileOwnedDims?: string[];
    aggregates?: {
        locations: Record<string, number>;
        skills: Record<string, number>;
        sources: Record<string, number>;
        years: Record<string, number>;
        companies?: Record<string, number>;
    };
}

type PanelId = 'location' | 'workMode' | 'batch' | 'when' | 'distance' | 'skills' | 'sector' | 'qualification' | 'course' | 'source' | 'company' | 'govtPhase' | 'govtCategory';

// Labels mirror GovtPhaseTabs (the header tabs these dropdowns replaced).
const GOVT_PHASE_OPTIONS: Array<{ value: GovtPhaseFilter; label: string }> = [
    { value: 'ALL', label: 'All' },
    { value: 'APPLY_NOW', label: 'Apply Now' },
    { value: 'UPCOMING', label: 'Upcoming' },
    { value: 'ADMIT_CARD', label: 'Admit Card' },
    { value: 'ANSWER_KEY', label: 'Answer Key' },
    { value: 'RESULT', label: 'Result' },
];
type OpenPanel = PanelId | null;

const WORK_MODES = [
    { value: 'REMOTE', label: 'Remote' },
    { value: 'HYBRID', label: 'Hybrid' },
    { value: 'ON_SITE', label: 'On-site' },
];

const pillBase =
    'h-8 px-3.5 rounded-full text-sm font-medium flex items-center gap-1.5 whitespace-nowrap select-none cursor-pointer outline-none transition-colors duration-150 shrink-0';
const pillIdle = 'text-foreground hover:bg-muted';
// Selected = the active surface and its own ink, never a tint of the navy.
// In dark mode `accent` is near-white, so pairing it with `primary` would put
// navy on white; `accent-foreground` is the token that flips with it.
const pillActive = 'bg-accent text-accent-foreground font-semibold';

export function JobsFilterBar({
    filters,
    setFilters,
    pageType,
    aggregates,
    driveDate = 'all',
    onDriveDateChange,
    driveRadiusKm = null,
    onDriveRadiusChange,
    hasUserLocation = false,
    govtPhase = 'ALL',
    onGovtPhaseChange,
    govtCategory = null,
    onGovtCategoryChange,
    govtPhaseCounts,
    govtCategoryCounts,
    profileOwnedDims = [],
}: JobsFilterBarProps) {
    const [open, setOpen] = useState<OpenPanel>(null);
    const [panelPos, setPanelPos] = useState({ top: 0, left: 0 });
    const [locSearch, setLocSearch] = useState('');
    const [skillSearch, setSkillSearch] = useState('');
    const [companySearch, setCompanySearch] = useState('');
    const barRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    const hoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const feedKind = getFeedKind(pageType);
    const isGovt = isGovtFeed(feedKind);
    const isWalkin = isWalkinFeed(feedKind);

    const clearSearches = useCallback(() => {
        setLocSearch('');
        setSkillSearch('');
        setCompanySearch('');
    }, []);

    const cancelHoverClose = useCallback(() => {
        if (hoverCloseTimer.current) {
            clearTimeout(hoverCloseTimer.current);
            hoverCloseTimer.current = null;
        }
    }, []);

    const closePanel = useCallback(() => {
        cancelHoverClose();
        setOpen(null);
        clearSearches();
    }, [cancelHoverClose, clearSearches]);

    // Hover opens a panel; leaving the pill or the panel schedules a short
    // close so the pointer can cross the gap between them. Click still
    // toggles for touch / keyboard users.
    const scheduleHoverClose = useCallback(() => {
        cancelHoverClose();
        hoverCloseTimer.current = setTimeout(() => {
            setOpen(null);
            clearSearches();
        }, 150);
    }, [cancelHoverClose, clearSearches]);

    useEffect(() => () => {
        if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    }, []);

    useClickOutside(barRef, closePanel);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closePanel();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, closePanel]);

    // A panel is anchored to the pill that opened it. If the anchor moves
    // (page scroll, viewport resize, horizontal pill-row scroll) the overlay
    // would drift, so dismiss it rather than show it in the wrong place.
    useEffect(() => {
        if (!open) return;
        const close = () => closePanel();
        const row = rowRef.current;
        window.addEventListener('scroll', close);
        window.addEventListener('resize', close);
        row?.addEventListener('scroll', close);
        return () => {
            window.removeEventListener('scroll', close);
            window.removeEventListener('resize', close);
            row?.removeEventListener('scroll', close);
        };
    }, [open, closePanel]);

    const openPanel = (panel: PanelId, button: HTMLButtonElement) => {
        cancelHoverClose();
        const barRect = barRef.current?.getBoundingClientRect();
        const btnRect = button.getBoundingClientRect();
        if (barRect && btnRect) {
            // All panels are w-56; clamp so a pill near the right edge still
            // opens a fully visible panel.
            const panelWidth = 224;
            const left = Math.min(Math.max(btnRect.left - barRect.left, 0), Math.max(barRect.width - panelWidth, 0));
            setPanelPos({ top: btnRect.bottom - barRect.top + 8, left });
        }
        setOpen(panel);
        if (panel !== 'location') setLocSearch('');
        if (panel !== 'skills') setSkillSearch('');
        if (panel !== 'company') setCompanySearch('');
    };

    const togglePanel = (panel: PanelId, button: HTMLButtonElement) => {
        cancelHoverClose();
        if (open === panel) {
            closePanel();
            return;
        }
        openPanel(panel, button);
    };

    const locations = useMemo(
        () =>
            Object.entries(aggregates?.locations || {})
                .sort((a, b) => b[1] - a[1])
                .map(([loc, count]) => ({ loc, count })),
        [aggregates?.locations]
    );
    const locQuery = locSearch.trim().toLowerCase();
    const filteredLocations = useMemo(
        () => (locQuery ? locations.filter(l => l.loc.toLowerCase().includes(locQuery)) : locations),
        [locQuery, locations]
    );

    const skills = useMemo(
        () =>
            Object.entries(aggregates?.skills || {})
                .sort((a, b) => b[1] - a[1])
                .map(([skill, count]) => ({ skill, count })),
        [aggregates?.skills]
    );
    const skillQuery = skillSearch.trim().toLowerCase();
    const filteredSkills = useMemo(
        () => (skillQuery ? skills.filter(s => s.skill.toLowerCase().includes(skillQuery)) : skills),
        [skillQuery, skills]
    );

    const companies = useMemo(
        () =>
            Object.entries(aggregates?.companies || {})
                .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                .map(([company, count]) => ({ company, count })),
        [aggregates?.companies]
    );
    const compQuery = companySearch.trim().toLowerCase();
    const filteredCompanies = useMemo(
        () => (compQuery ? companies.filter(c => c.company.toLowerCase().includes(compQuery)) : companies),
        [compQuery, companies]
    );

    const sources = useMemo(
        () =>
            Object.entries(aggregates?.sources || {})
                .sort((a, b) => b[1] - a[1])
                .map(([source, count]) => ({ source, count })),
        [aggregates?.sources]
    );

    const years = useMemo(
        () =>
            Object.entries(aggregates?.years || {})
                .sort((a, b) => Number(b[0]) - Number(a[0]))
                .map(([year, count]) => ({ year: Number(year), count })),
        [aggregates?.years]
    );

    // Active counts per pill
    const workModeCount = filters.workMode?.length || 0;
    const skillsCount = filters.skills?.length || 0;
    const companyCount = filters.company?.length || 0;
    const sourceCount = filters.source?.length || 0;

    const toggleWorkMode = (mode: string) => {
        const isSelected = filters.workMode?.includes(mode);
        const next = isSelected ? (filters.workMode || []).filter(m => m !== mode) : [...(filters.workMode || []), mode];
        setFilters({ ...filters, workMode: next.length > 0 ? next : null });
    };
    const toggleSkill = (skill: string) => {
        const isSelected = filters.skills?.includes(skill);
        setFilters({ ...filters, skills: isSelected ? (filters.skills || []).filter(s => s !== skill) : [...(filters.skills || []), skill] });
    };
    const toggleCompany = (company: string) => {
        const isSelected = filters.company?.includes(company);
        setFilters({ ...filters, company: isSelected ? (filters.company || []).filter(c => c !== company) : [...(filters.company || []), company] });
    };
    const toggleSource = (source: string) => {
        const isSelected = filters.source?.includes(source);
        setFilters({ ...filters, source: isSelected ? (filters.source || []).filter(s => s !== source) : [...(filters.source || []), source] });
    };

    const panelCls =
        'absolute z-overlay rounded-xl border border-border bg-card shadow-xl animate-in fade-in-0 zoom-in-95 duration-150 origin-top before:absolute before:-top-2 before:inset-x-0 before:h-2 before:content-empty';
    const rowCls =
        'w-full text-left px-2.5 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-2 cursor-pointer outline-none select-none text-foreground hover:bg-muted';
    // One compact search style for every dropdown — short field, small type.
    const compactSearchBoxCls =
        'w-full h-7 pl-6 pr-2 rounded-md border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20';
    const sectionTitleCls = 'px-0.5 pt-2 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70';

    const Check = ({ on }: { on: boolean }) => (
        <input type="checkbox" tabIndex={-1} checked={on} readOnly className="w-4 h-4 rounded border-border text-primary focus:ring-primary accent-primary pointer-events-none shrink-0" />
    );

    /**
     * Enter commits the first filtered match, or the typed text when nothing
     * matches, then closes the panel. Skills and Company use add-not-toggle so
     * "apply" always means the filter becomes active.
     */
    const searchInput = (
        value: string,
        onChange: (v: string) => void,
        placeholder: string,
        onCommit: () => void,
    ) => (
        <div className="relative px-0.5 pb-1">
            <MagnifyingGlassIcon className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 left-2 text-muted-foreground pointer-events-none" />
            <input
                type="text"
                value={value}
                onChange={e => onChange(e.target.value)}
                onKeyDown={e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        onCommit();
                    }
                }}
                placeholder={placeholder}
                className={compactSearchBoxCls}
                autoFocus
            />
        </div>
    );

    const pill = (id: PanelId, label: string, active: boolean, title?: string) => (
        <button
            key={id}
            type="button"
            onMouseEnter={e => openPanel(id, e.currentTarget)}
            onMouseLeave={scheduleHoverClose}
            onClick={e => togglePanel(id, e.currentTarget)}
            aria-expanded={open === id}
            title={title}
            className={cn(pillBase, active ? pillActive : pillIdle)}
        >
            {label}
            <ChevronDownIcon className={cn('w-3.5 h-3.5 shrink-0 transition-transform duration-150', open === id && 'rotate-180')} />
        </button>
    );

    const whenLabel = driveDate === 'today' ? 'Today' : driveDate === 'thisWeek' ? 'This Week' : driveDate === 'next30Days' ? 'Next 30 Days' : 'When';

    const renderPanelBody = () => {
        switch (open) {
            case 'location':
                return (
                    <>
                        {searchInput(locSearch, setLocSearch, 'Search city or state...', () => {
                            const picked = filteredLocations[0]?.loc ?? locSearch.trim();
                            if (picked) {
                                setFilters({ ...filters, location: picked });
                                closePanel();
                            }
                        })}
                        <button type="button" onClick={() => { setFilters({ ...filters, location: null }); closePanel(); }} className={rowCls}>
                            <Check on={filters.location === null} />
                            <span>All Locations</span>
                        </button>
                        {filteredLocations.length > 0 && (
                            <>
                                <div className={sectionTitleCls}>Locations</div>
                                {filteredLocations.map(({ loc, count }) => (
                                    <button key={loc} type="button" onClick={() => { setFilters({ ...filters, location: filters.location === loc ? null : loc }); closePanel(); }} className={rowCls}>
                                        <Check on={filters.location === loc} />
                                        <span className="truncate">{loc} ({count})</span>
                                    </button>
                                ))}
                            </>
                        )}
                        {filteredLocations.length === 0 && (
                            <p className="text-sm text-muted-foreground text-center py-3">No matching cities</p>
                        )}
                    </>
                );
            case 'workMode':
                return WORK_MODES.map(mode => (
                    <button key={mode.value} type="button" onClick={() => toggleWorkMode(mode.value)} className={rowCls}>
                        <Check on={!!filters.workMode?.includes(mode.value)} />
                        <span>{mode.label}</span>
                    </button>
                ));
            case 'batch':
                return (
                    <>
                        <button type="button" onClick={() => { setFilters({ ...filters, year: null }); closePanel(); }} className={rowCls}>
                            <Check on={filters.year === null} />
                            <span>Any</span>
                        </button>
                        {years.map(({ year, count }) => (
                            <button key={year} type="button" onClick={() => { setFilters({ ...filters, year }); closePanel(); }} className={rowCls}>
                                <Check on={filters.year === year} />
                                <span>{year} ({count})</span>
                            </button>
                        ))}
                    </>
                );
            case 'when':
                return ([
                    { value: 'all' as const, label: 'All Dates' },
                    { value: 'today' as const, label: 'Today' },
                    { value: 'thisWeek' as const, label: 'This Week' },
                    { value: 'next30Days' as const, label: 'Next 30 Days' },
                ]).map(opt => (
                    <button key={opt.value} type="button" onClick={() => { onDriveDateChange?.(opt.value); closePanel(); }} className={rowCls}>
                        <input type="radio" tabIndex={-1} checked={driveDate === opt.value} readOnly className="w-4 h-4 rounded-full border-border text-primary accent-primary pointer-events-none shrink-0" />
                        {opt.label}
                    </button>
                ));
            case 'distance':
                return ([
                    { value: null, label: 'Any distance' },
                    { value: 5, label: 'Within 5 km' },
                    { value: 10, label: 'Within 10 km' },
                    { value: 25, label: 'Within 25 km' },
                    { value: 50, label: 'Within 50 km' },
                ]).map(opt => (
                    <button key={String(opt.value)} type="button" onClick={() => { onDriveRadiusChange?.(opt.value); closePanel(); }} className={rowCls}>
                        <input type="radio" tabIndex={-1} checked={driveRadiusKm === opt.value} readOnly className="w-4 h-4 rounded-full border-border text-primary accent-primary pointer-events-none shrink-0" />
                        {opt.label}
                    </button>
                ));
            case 'skills':
                return (
                    <>
                        {searchInput(skillSearch, setSkillSearch, 'Search skills...', () => {
                            const picked = filteredSkills[0]?.skill ?? skillSearch.trim();
                            if (picked) {
                                if (!filters.skills?.includes(picked)) toggleSkill(picked);
                                closePanel();
                            }
                        })}
                        {filteredSkills.map(({ skill, count }) => (
                            <button key={skill} type="button" onClick={() => toggleSkill(skill)} className={rowCls}>
                                <Check on={!!filters.skills?.includes(skill)} />
                                <span className="truncate flex-1">{skill}</span>
                                <span className="text-muted-foreground text-xs shrink-0">({count})</span>
                            </button>
                        ))}
                        {filteredSkills.length === 0 && <p className="text-sm text-muted-foreground text-center py-2">No skills found</p>}
                    </>
                );
            case 'govtPhase':
                return GOVT_PHASE_OPTIONS.map(opt => {
                    const count = govtPhaseCounts?.[opt.value];
                    return (
                        <button key={opt.value} type="button" onClick={() => { onGovtPhaseChange?.(opt.value); onGovtCategoryChange?.(null); }} className={rowCls}>
                            <Check on={govtPhase === opt.value} />
                            <span className="flex-1">{opt.label}</span>
                            {count !== undefined && count > 0 && <span className="text-muted-foreground text-xs shrink-0">({count})</span>}
                        </button>
                    );
                });
            case 'govtCategory':
                return (
                    <>
                        <button type="button" onClick={() => onGovtCategoryChange?.(null)} className={rowCls}>
                            <Check on={!govtCategory} />
                            <span className="flex-1">All</span>
                        </button>
                        {GOVT_CATEGORIES.map(cat => {
                            const count = govtCategoryCounts?.[cat.label];
                            return (
                                <button key={cat.label} type="button" onClick={() => onGovtCategoryChange?.(govtCategory === cat.label ? null : cat.label)} className={rowCls}>
                                    <Check on={govtCategory === cat.label} />
                                    <span className="flex-1">{cat.label}</span>
                                    {count !== undefined && count > 0 && <span className="text-muted-foreground text-xs shrink-0">({count})</span>}
                                </button>
                            );
                        })}
                    </>
                );
            case 'sector':
                return GOVT_SECTORS.map(opt => (
                    <button key={opt} type="button" onClick={() => setFilters({ ...filters, sector: filters.sector === opt ? null : opt })} className={rowCls}>
                        <Check on={filters.sector === opt} />
                        {opt}
                    </button>
                ));
            case 'qualification':
                return GOVT_QUALIFICATIONS.map(opt => (
                    <button key={opt} type="button" onClick={() => setFilters({ ...filters, qualification: filters.qualification === opt ? null : opt })} className={rowCls}>
                        <Check on={filters.qualification === opt} />
                        {opt}
                    </button>
                ));
            case 'course':
                return CORP_COURSES.map(opt => (
                    <button key={opt} type="button" onClick={() => setFilters({ ...filters, course: filters.course === opt ? null : opt })} className={rowCls}>
                        <Check on={filters.course === opt} />
                        {opt}
                    </button>
                ));
            case 'source':
                return sources.map(({ source, count }) => (
                    <button key={source} type="button" onClick={() => toggleSource(source)} className={rowCls}>
                        <Check on={!!filters.source?.includes(source)} />
                        <span className="truncate flex-1">{source}</span>
                        <span className="text-muted-foreground text-xs shrink-0">({count})</span>
                    </button>
                ));
            case 'company':
                return (
                    <>
                        {searchInput(companySearch, setCompanySearch, 'Search companies...', () => {
                            const picked = filteredCompanies[0]?.company ?? companySearch.trim();
                            if (picked) {
                                if (!filters.company?.includes(picked)) toggleCompany(picked);
                                closePanel();
                            }
                        })}
                        {filteredCompanies.map(({ company, count }) => (
                            <button key={company} type="button" onClick={() => toggleCompany(company)} className={rowCls}>
                                <Check on={!!filters.company?.includes(company)} />
                                <span className="truncate flex-1">{company}</span>
                                <span className="text-muted-foreground text-xs shrink-0">({count})</span>
                            </button>
                        ))}
                        {filteredCompanies.length === 0 && <p className="text-sm text-muted-foreground text-center py-2">No companies found</p>}
                    </>
                );
            default:
                return null;
        }
    };

    return (
        <div ref={barRef} className="relative inline-flex max-w-full items-center rounded-full border border-border bg-card p-1 shadow-xs">
            <div ref={rowRef} className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {pill('location', 'Location', (filters.location ? 1 : 0) + workModeCount > 0,
                    (profileOwnedDims.includes('city') || profileOwnedDims.includes('workMode')) ? 'Location from your profile' : undefined)}
                {pill('batch', 'Batch', filters.year !== null, profileOwnedDims.includes('batch') ? 'Batch from your profile' : undefined)}
                {supportsDimension(feedKind, 'driveDate') && onDriveDateChange &&
                    pill('when', whenLabel, !!driveDate && driveDate !== 'all')}
                {supportsDimension(feedKind, 'driveRadius') && onDriveRadiusChange && hasUserLocation &&
                    pill('distance', driveRadiusKm != null ? `Within ${driveRadiusKm} km` : 'Distance', driveRadiusKm != null)}
                {pill('skills', 'Skills', skillsCount > 0)}
                {isGovt ? (
                    <>
                        {onGovtPhaseChange && pill('govtPhase', govtPhase !== 'ALL' ? (GOVT_PHASE_OPTIONS.find(o => o.value === govtPhase)?.label ?? 'Phase') : 'Phase', govtPhase !== 'ALL')}
                        {onGovtCategoryChange && pill('govtCategory', govtCategory ?? 'Category', !!govtCategory)}
                        {pill('sector', 'Sector', !!filters.sector)}
                        {pill('qualification', 'Qualification', !!filters.qualification)}
                    </>
                ) : (
                    <>
                        {pill('workMode', 'Work Mode', workModeCount > 0)}
                        {pill('course', 'Course', !!filters.course)}
                        {!isWalkin && sources.length > 0 && pill('source', 'Source', sourceCount > 0)}
                        {pill('company', 'Company', companyCount > 0)}
                    </>
                )}
            </div>

            {open && (
                <div
                    className={cn(panelCls, 'p-2 w-56')}
                    style={{ top: panelPos.top, left: panelPos.left }}
                    onMouseEnter={cancelHoverClose}
                    onMouseLeave={scheduleHoverClose}
                >
                    <div className="max-h-64 overflow-y-auto overscroll-contain space-y-0.5">
                        {renderPanelBody()}
                    </div>
                </div>
            )}
        </div>
    );
}
