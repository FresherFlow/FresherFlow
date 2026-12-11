'use client';

import { useState, useEffect, useMemo } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { Button } from '@/ui/Button';
import { SkillPill } from '@/features/jobs/components/SkillPill';
import {
    CORP_COURSES,
    GOVT_QUALIFICATIONS,
    GOVT_SECTORS,
    ROLE_OPTIONS,
} from '@/features/jobs/components/filterTypes';
import { cn } from '@fresherflow/ui/utils/cn';
import type { WalkinDrivePeriod } from '@/features/jobs/utils/walkinMapUtils';
import {
    getTypeOptions,
    getFeedKind,
    isGovtFeed,
    supportsDimension,
} from '@/features/jobs/utils/feedKinds';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/ui/drawer';
import {
    GOVT_CATEGORIES,
    type GovtCategoryFilter,
    type GovtPhaseFilter,
} from '@/features/jobs/components/GovtPhaseTabs';

// Removed hardcoded locations

const DRIVE_DATE_OPTIONS: Array<{ value: WalkinDrivePeriod; label: string }> = [
    { value: 'all', label: 'Any date' },
    { value: 'today', label: 'Today' },
    { value: 'thisWeek', label: 'This week' },
    { value: 'next30Days', label: 'Next 30 days' },
];

const DRIVE_RADIUS_OPTIONS: Array<{ value: number | null; label: string }> = [
    { value: null, label: 'Any distance' },
    { value: 5, label: 'Within 5 km' },
    { value: 10, label: 'Within 10 km' },
    { value: 25, label: 'Within 25 km' },
    { value: 50, label: 'Within 50 km' },
];

// Removed hardcoded years and skills

// Govt phase options — labels mirror GovtPhaseTabs (the header tabs this
// section replaced); values are the shared GovtPhaseFilter keys.
const GOVT_PHASE_OPTIONS: Array<{ value: GovtPhaseFilter; label: string }> = [
    { value: 'ALL', label: 'All' },
    { value: 'APPLY_NOW', label: 'Apply Now' },
    { value: 'UPCOMING', label: 'Upcoming' },
    { value: 'ADMIT_CARD', label: 'Admit Card' },
    { value: 'ANSWER_KEY', label: 'Answer Key' },
    { value: 'RESULT', label: 'Result' },
];

// ROLE_OPTIONS, GOVT_SECTORS, GOVT_QUALIFICATIONS and CORP_COURSES are shared
// with the desktop filter bar via filterTypes; the taxonomy rationale for
// ROLE_OPTIONS lives there.

interface MobileFilterDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    draftType?: string | null;
    setDraftType?: (type: string | null) => void;
    draftLoc: string | null;
    setDraftLoc: (loc: string | null) => void;
    draftYear: number | null;
    setDraftYear: (year: number | null) => void;
    draftClosingSoon: boolean;
    setDraftClosingSoon?: (val: boolean) => void;
    draftShowOnlySaved: boolean;
    setDraftShowOnlySaved?: (val: boolean) => void;
    draftRole?: string[];
    setDraftRole?: (val: string[]) => void;
    draftSector: string | null;
    setDraftSector: (val: string | null) => void;
    draftQualification: string | null;
    setDraftQualification: (val: string | null) => void;
    draftGovtPhase?: GovtPhaseFilter;
    setDraftGovtPhase?: (val: GovtPhaseFilter) => void;
    draftGovtCategory?: GovtCategoryFilter;
    setDraftGovtCategory?: (val: GovtCategoryFilter) => void;
    govtPhaseCounts?: Partial<Record<GovtPhaseFilter, number>>;
    govtCategoryCounts?: Record<string, number>;
    draftCourse: string | null;
    setDraftCourse: (val: string | null) => void;
    draftWorkMode?: 'REMOTE' | 'HYBRID' | 'ON_SITE' | null;
    setDraftWorkMode?: (val: 'REMOTE' | 'HYBRID' | 'ON_SITE' | null) => void;
    draftSkills?: string[];
    setDraftSkills?: (val: string[]) => void;
    draftSource?: string[];
    setDraftSource?: (val: string[]) => void;
    draftCompany?: string[];
    setDraftCompany?: (val: string[]) => void;
    isLoggedIn: boolean;
    pageType?: string;
    draftDriveDate?: WalkinDrivePeriod;
    setDraftDriveDate?: (v: WalkinDrivePeriod) => void;
    draftDriveRadiusKm?: number | null;
    setDraftDriveRadiusKm?: (v: number | null) => void;
    hasUserLocation?: boolean;
    aggregates?: {
        locations: Record<string, number>;
        skills: Record<string, number>;
        sources: Record<string, number>;
        years: Record<string, number>;
        companies?: Record<string, number>;
    };
    onApply: () => void;
    onClear: () => void;
    /** Live match count for the current drafts (same pipeline as Apply). */
    draftMatchCount?: number | null;
    /** Profile-owned dims (city/batch/workMode) — captioned so seeded sections read as profile-applied. */
    profileOwnedDims?: string[];
}

/**
 * One filter dimension, always visible. Sections used to be one-at-a-time
 * accordions — every option hidden behind a tap, only one open, and the
 * sheet reflowed on each toggle. In a sheet the user opened deliberately
 * to filter, everything is simply listed and the sheet scrolls once.
 */
function Section({
    title,
    children,
}: {
    title: string;
    children: React.ReactNode;
}) {
    return (
        <section className="border-b border-border/60 py-4 first:pt-1 last:border-b-0">
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            <div className="mt-3">{children}</div>
        </section>
    );
}

function Pill({
    active,
    children,
    onClick,
    disabled = false,
}: {
    active: boolean;
    children: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={cn(
                'inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-sm transition-colors duration-150 ease-out cursor-pointer focus-visible:ring-2 focus-visible:ring-primary focus:outline-none select-none touch-manipulation ff-press motion-reduce:transform-none',
                active ? 'bg-primary text-primary-foreground font-semibold shadow-sm' : 'bg-muted/70 text-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted',
                disabled && 'opacity-50 cursor-not-allowed'
            )}
        >
            {children}
        </button>
    );
}

export function MobileFilterDrawer({
    isOpen,
    onClose,
    draftType,
    setDraftType,
    draftLoc,
    setDraftLoc,
    draftYear,
    setDraftYear,
    draftClosingSoon,
    setDraftClosingSoon,
    draftShowOnlySaved,
    setDraftShowOnlySaved,
    draftRole,
    setDraftRole,
    draftSector,
    setDraftSector,
    draftGovtPhase,
    setDraftGovtPhase,
    draftGovtCategory,
    setDraftGovtCategory,
    govtPhaseCounts,
    govtCategoryCounts,
    draftQualification,
    setDraftQualification,
    draftCourse,
    setDraftCourse,
    draftWorkMode,
    setDraftWorkMode,
    draftSkills,
    setDraftSkills,
    draftSource,
    setDraftSource,
    draftCompany,
    setDraftCompany,
    pageType,
    draftDriveDate,
    setDraftDriveDate,
    draftDriveRadiusKm,
    setDraftDriveRadiusKm,
    hasUserLocation,
    aggregates,
    onApply,
    onClear,
    isLoggedIn = false,
    draftMatchCount = null,
    profileOwnedDims = [],
}: MobileFilterDrawerProps) {
  // Per-feed type options, shared with the desktop bars so the three feeds
  // cannot drift. The government feed does not offer "Walk-ins", which
  // filtered it to nothing.
  const feedKind = getFeedKind(pageType);
  const TYPE_OPTIONS = useMemo(
    () => getTypeOptions(feedKind).map((o) => ({ ...o, value: o.value ?? '' })),
    [feedKind]
  );
    const [locSearch, setLocSearch] = useState('');
    const [companySearch, setCompanySearch] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    const activeCount = [
        draftType,
        draftLoc,
        draftYear,
        draftSector,
        draftQualification,
        draftGovtPhase && draftGovtPhase !== 'ALL' ? 'govtPhase' : null,
        draftGovtCategory ? 'govtCategory' : null,
        draftCourse,
        draftSource && draftSource.length > 0 ? 'source' : null,
        draftCompany && draftCompany.length > 0 ? 'company' : null,
        draftClosingSoon ? 'closing' : null,
        draftShowOnlySaved ? 'saved' : null,
    ].filter(Boolean).length;

    const sortedLocations = Object.entries(aggregates?.locations || {})
        .sort((a, b) => b[1] - a[1])
        .map(([loc, count]) => ({ loc, count }));
    const query = locSearch.trim().toLowerCase();
    const filteredLocations = query ? sortedLocations.filter(l => l.loc.toLowerCase().includes(query)) : sortedLocations;

    const sortedSkills = Object.entries(aggregates?.skills || {})
        .sort((a, b) => b[1] - a[1])
        .map(([skill, count]) => ({ skill, count }));
        
    const sortedSources = Object.entries(aggregates?.sources || {})
        .sort((a, b) => b[1] - a[1])
        .map(([source, count]) => ({ source, count }));

    const sortedYears = Object.entries(aggregates?.years || {})
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([year, count]) => ({ year: Number(year), count }));

    const sortedCompanies = Object.entries(aggregates?.companies || {})
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([company, count]) => ({ company, count }));
    const compQuery = companySearch.trim().toLowerCase();
    const filteredCompanies = compQuery ? sortedCompanies.filter(c => c.company.toLowerCase().includes(compQuery)) : sortedCompanies;

    return (
        <Drawer open={isOpen} onOpenChange={(open) => !open && onClose()} modal={false}>
            {/* DrawerContent owns the portal, the transparent overlay and the grab handle. */}
            <DrawerContent variant="sheet" className="lg:hidden overscroll-contain">
                    <DrawerTitle className="sr-only">Filters</DrawerTitle>
                    <DrawerDescription className="sr-only">Narrow these listings, then show the matching jobs.</DrawerDescription>
                    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 pb-3 pt-1">
                        <div className="min-w-0">
                            <h3 id="mobile-filter-title" aria-hidden="true" className="text-base font-bold text-foreground">Filters</h3>
                            <p className="text-xs text-muted-foreground">{activeCount === 0 ? 'No filters applied' : activeCount + ' active'}</p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors duration-150 ease-out ff-press motion-reduce:transform-none focus-visible:ring-2 focus-visible:ring-primary focus:outline-none [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted"
                            aria-label="Close filters"
                        >
                            <XMarkIcon className="w-5 h-5" />
                        </button>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
                    {setDraftType ? (
                        <Section
                            title="Type"
                        >
                            <div className="flex flex-wrap gap-2">
                                {TYPE_OPTIONS.map((option) => (
                                    <Pill
                                        key={option.label}
                                        active={(draftType || '') === option.value}
                                        onClick={() => setDraftType(option.value || null)}
                                    >
                                        {option.label}
                                    </Pill>
                                ))}
                            </div>
                        </Section>
                    ) : null}

                    {setDraftRole && supportsDimension(feedKind, 'role') ? (
                        <Section
                            title="Role"
                        >
                            <div className="flex flex-wrap gap-2">
                                <Pill
                                    active={(draftRole ?? []).length === 0}
                                    onClick={() => setDraftRole([])}
                                >
                                    Any
                                </Pill>
                                {ROLE_OPTIONS.map((role) => {
                                    const isSelected = (draftRole ?? []).includes(role);
                                    return (
                                        <Pill
                                            key={role}
                                            active={isSelected}
                                            onClick={() => setDraftRole(
                                                isSelected
                                                    ? (draftRole ?? []).filter((r) => r !== role)
                                                    : [...(draftRole ?? []), role]
                                            )}
                                        >
                                            {role}
                                        </Pill>
                                    );
                                })}
                            </div>
                        </Section>
                    ) : null}

                    {/* Closing soon / Saved only. Both were in the active-filter
                        count and both had a removable chip, but neither had a
                        control, so a phone user who landed on a link setting
                        either could only clear it by editing the URL. */}
                    {setDraftClosingSoon ? (
                        <Section
                            title="Deadline"
                        >
                            <div className="flex flex-wrap gap-2">
                                <Pill active={!draftClosingSoon} onClick={() => setDraftClosingSoon(false)}>Any deadline</Pill>
                                <Pill active={draftClosingSoon} onClick={() => setDraftClosingSoon(true)}>Closing soon</Pill>
                            </div>
                        </Section>
                    ) : null}
                    {setDraftShowOnlySaved ? (
                        <Section
                            title="Saved"
                        >
                            <div className="flex flex-wrap gap-2">
                                <Pill active={!draftShowOnlySaved} onClick={() => setDraftShowOnlySaved(false)}>All listings</Pill>
                                <Pill active={draftShowOnlySaved} onClick={() => setDraftShowOnlySaved(true)}>Saved only</Pill>
                            </div>
                            {!isLoggedIn && (
                                <p className="text-xs text-muted-foreground pt-1">
                                    Sign in to narrow these listings to the ones you saved.
                                </p>
                            )}
                        </Section>
                    ) : null}

                    <Section
                        title="Location"
                    >
                        <div className="space-y-3">
                            {profileOwnedDims.includes('city') && (
                                <p className="flex items-center gap-1.5 text-micro font-medium text-muted-foreground">
                                    <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                                    From your profile
                                </p>
                            )}
                            <input
                                type="text"
                                name="job-city-search"
                                autoComplete="off"
                                data-1p-ignore="true"
                                data-lpignore="true"
                                data-bwignore="true"
                                value={locSearch}
                                onChange={e => setLocSearch(e.target.value)}
                                placeholder="Search city or state..."
                                className="w-full h-11 px-3 rounded-xl border border-border bg-card text-base text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                            />
                            <div className="space-y-3">
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftLoc === null} onClick={() => setDraftLoc(null)}>All Locations</Pill>
                                </div>

                                {filteredLocations.length > 0 && (
                                    <div className="space-y-1.5">
                                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground/70">Locations</p>
                                        <div className="flex flex-wrap gap-2">
                                            {filteredLocations.map(({ loc, count }) => (
                                                <Pill
                                                    key={loc}
                                                    active={draftLoc === loc}
                                                    onClick={() => setDraftLoc(loc)}
                                                >
                                                    {loc} ({count})
                                                </Pill>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </Section>

                    {isGovtFeed(feedKind) && (
                        <>
                            {setDraftGovtPhase && (
                                <Section
                                    title="Phase"
                                >
                                    <div className="flex flex-wrap gap-2">
                                        {GOVT_PHASE_OPTIONS.map((option) => {
                                            const count = govtPhaseCounts?.[option.value];
                                            return (
                                                <Pill
                                                    key={option.value}
                                                    active={draftGovtPhase === option.value}
                                                    onClick={() => {
                                                        setDraftGovtPhase(option.value);
                                                        // Same rule as the old header tabs: changing phase resets category.
                                                        setDraftGovtCategory?.(null);
                                                    }}
                                                >
                                                    {option.label}{count !== undefined && count > 0 ? ` (${count})` : ''}
                                                </Pill>
                                            );
                                        })}
                                    </div>
                                </Section>
                            )}

                            {setDraftGovtCategory && (
                                <Section
                                    title="Category"
                                >
                                    <div className="flex flex-wrap gap-2">
                                        <Pill active={!draftGovtCategory} onClick={() => setDraftGovtCategory(null)}>Any</Pill>
                                        {GOVT_CATEGORIES.map((cat) => {
                                            const count = govtCategoryCounts?.[cat.label];
                                            return (
                                                <Pill
                                                    key={cat.label}
                                                    active={draftGovtCategory === cat.label}
                                                    onClick={() => setDraftGovtCategory(cat.label)}
                                                >
                                                    {cat.label}{count !== undefined && count > 0 ? ` (${count})` : ''}
                                                </Pill>
                                            );
                                        })}
                                    </div>
                                </Section>
                            )}

                            <Section
                                title="Sector"
                            >
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftSector === null} onClick={() => setDraftSector(null)}>Any</Pill>
                                    {GOVT_SECTORS.map((sector) => (
                                        <Pill
                                            key={sector}
                                            active={draftSector === sector}
                                            onClick={() => setDraftSector(sector)}
                                        >
                                            {sector}
                                        </Pill>
                                    ))}
                                </div>
                            </Section>

                            <Section
                                title="Qualification"
                            >
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftQualification === null} onClick={() => setDraftQualification(null)}>Any</Pill>
                                    {GOVT_QUALIFICATIONS.map((qual) => (
                                        <Pill
                                            key={qual}
                                            active={draftQualification === qual}
                                            onClick={() => setDraftQualification(qual)}
                                        >
                                            {qual}
                                        </Pill>
                                    ))}
                                </div>
                            </Section>
                        </>
                    )}

                    {!isGovtFeed(feedKind) && (
                        <>
                            {/* Walk-in dates and distance. A drive is a physical
                                errand, so "when" and "how far" decide whether it
                                is worth the trip. These were missing here
                                entirely, so the desktop-only date and distance
                                filters could never be reached on a phone. */}
                            {supportsDimension(feedKind, 'driveDate') && setDraftDriveDate && (
                                <Section
                                    title="When"
                                >
                                    <div className="flex flex-wrap gap-2">
                                        {DRIVE_DATE_OPTIONS.map(opt => (
                                            <Pill
                                                key={String(opt.value)}
                                                active={draftDriveDate === opt.value}
                                                onClick={() => setDraftDriveDate(opt.value)}
                                            >
                                                {opt.label}
                                            </Pill>
                                        ))}
                                    </div>
                                </Section>
                            )}
                            {supportsDimension(feedKind, 'driveRadius') && hasUserLocation && setDraftDriveRadiusKm && (
                                <Section
                                    title="Distance"
                                >
                                    <div className="flex flex-wrap gap-2">
                                        {DRIVE_RADIUS_OPTIONS.map(opt => (
                                            <Pill
                                                key={String(opt.value)}
                                                active={draftDriveRadiusKm === opt.value}
                                                onClick={() => setDraftDriveRadiusKm(opt.value)}
                                            >
                                                {opt.label}
                                            </Pill>
                                        ))}
                                    </div>
                                </Section>
                            )}
                            <Section
                                title="Course"
                            >
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftCourse === null} onClick={() => setDraftCourse(null)}>Any</Pill>
                                    {CORP_COURSES.map((course) => (
                                        <Pill
                                            key={course}
                                            active={draftCourse === course}
                                            onClick={() => setDraftCourse(course)}
                                        >
                                            {course}
                                        </Pill>
                                    ))}
                                </div>
                            </Section>
                            {setDraftSource && (
                            <Section
                                title="Source"
                            >
                                <div className="flex flex-wrap gap-2">
                                    {sortedSources.map(({ source: src, count }) => {
                                        const isSelected = draftSource?.includes(src);
                                        return (
                                        <Pill
                                            key={src}
                                            active={isSelected || false}
                                            onClick={() => {
                                                const newSource = isSelected
                                                    ? (draftSource || []).filter(s => s !== src)
                                                    : [...(draftSource || []), src];
                                                setDraftSource(newSource);
                                            }}
                                        >
                                            {src} ({count})
                                        </Pill>
                                    )})}
                                </div>
                            </Section>
                            )}
                            <Section
                                title="Passout Year"
                            >
                                {profileOwnedDims.includes('batch') && (
                                    <p className="flex items-center gap-1.5 text-micro font-medium text-muted-foreground pb-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                                        From your profile
                                    </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftYear === null} onClick={() => setDraftYear(null)}>Any</Pill>
                                    {sortedYears.map(({ year, count }) => (
                                        <Pill
                                            key={year}
                                            active={draftYear === year}
                                            onClick={() => setDraftYear(year)}
                                        >
                                            {year} ({count})
                                        </Pill>
                                    ))}
                                </div>
                            </Section>
                            {setDraftCompany && (
                            <Section
                                title="Company"
                            >
                                <div className="space-y-3">
                                    <input
                                        type="text"
                                        name="job-company-search"
                                        autoComplete="off"
                                        data-1p-ignore="true"
                                        data-lpignore="true"
                                        data-bwignore="true"
                                        value={companySearch}
                                        onChange={e => setCompanySearch(e.target.value)}
                                        placeholder="Search companies..."
                                        className="w-full h-11 px-3 rounded-xl border border-border bg-card text-base text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                        {filteredCompanies.map(({ company, count }) => {
                                            const isSelected = draftCompany?.includes(company);
                                            return (
                                                <Pill
                                                    key={company}
                                                    active={isSelected || false}
                                                    onClick={() => {
                                                        const next = isSelected
                                                            ? (draftCompany || []).filter(c => c !== company)
                                                            : [...(draftCompany || []), company];
                                                        setDraftCompany(next);
                                                    }}
                                                >
                                                    {company} ({count})
                                                </Pill>
                                            );
                                        })}
                                        {filteredCompanies.length === 0 && (
                                            <p className="text-xs text-muted-foreground py-2">No companies found</p>
                                        )}
                                    </div>
                                </div>
                            </Section>
                            )}
                            {setDraftWorkMode && (
                            <Section
                                title="Work Mode"
                            >
                                {profileOwnedDims.includes('workMode') && (
                                    <p className="flex items-center gap-1.5 text-micro font-medium text-muted-foreground pb-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                                        From your profile
                                    </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <Pill active={draftWorkMode === null} onClick={() => setDraftWorkMode(null)}>Any</Pill>
                                    <Pill active={draftWorkMode === 'REMOTE'} onClick={() => setDraftWorkMode('REMOTE')}>Remote</Pill>
                                    <Pill active={draftWorkMode === 'HYBRID'} onClick={() => setDraftWorkMode('HYBRID')}>Hybrid</Pill>
                                    <Pill active={draftWorkMode === 'ON_SITE'} onClick={() => setDraftWorkMode('ON_SITE')}>On-site</Pill>
                                </div>
                            </Section>
                            )}
                            {setDraftSkills && (
                            <Section
                                title="Skills"
                            >
                                <div className="flex flex-wrap gap-2">
                                    {sortedSkills.map(({ skill, count }) => {
                                        const isSelected = draftSkills?.includes(skill);
                                        return (
                                        <Pill
                                            key={skill}
                                            active={isSelected || false}
                                            onClick={() => {
                                                const newSkills = isSelected
                                                    ? (draftSkills || []).filter(s => s !== skill)
                                                    : [...(draftSkills || []), skill];
                                                setDraftSkills(newSkills);
                                            }}
                                        >
                                            <SkillPill skill={skill} className="h-auto" />
                                            <span className="ml-1 opacity-75">({count})</span>
                                        </Pill>
                                    )})}
                                </div>
                            </Section>
                            )}
                        </>
                    )}


                </div>

                <div
                    className="shrink-0 border-t border-border bg-background px-4 pt-3"
                    style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Button type="button" variant="outline" className="w-full" onClick={onClear}>
                            Clear
                        </Button>
                        <Button onClick={onApply} className="w-full">
                            {draftMatchCount == null
                                ? 'Apply filters'
                                : `Show ${draftMatchCount.toLocaleString('en-IN')} job${draftMatchCount === 1 ? '' : 's'}`}
                        </Button>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    );
}






