import React, { useState } from 'react';
import { produce } from 'immer';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import * as Haptics from 'expo-haptics';
import { ExploreFilters } from '@/hooks/useExplore';
import { WorkMode } from '@fresherflow/types';
import { FeedType, FEED_TAB_LABELS } from '@/utils/taxonomy';
import { mScale } from '../../constants/dimensions';
import {
    FilterOption,
    FilterSection,
    FilterSheetShell,
} from '../FilterSheetShared';
import type { FilterOptionProps, FilterSheetRef } from '../FilterSheetShared';

export type { FilterSheetRef };

/** Government-variant filter shape (formerly owned by system/components/GovtFilterSheet). */
export interface GovtExploreFilters {
  levels?: string[];
  statuses?: string[];
  education?: string | null;
  sort?: 'latest' | 'closing_soon';
}

export type FilterSheetVariant = 'private' | 'government';

interface PrivateFilterSheetProps {
    variant?: 'private';
    filters: ExploreFilters;
    onApply: (filters: ExploreFilters) => void;
    onClose?: () => void;
}

interface GovernmentFilterSheetProps {
    variant: 'government';
    filters: GovtExploreFilters;
    onApply: (filters: GovtExploreFilters) => void;
    onClose?: () => void;
}

/** Unified props: `variant` selects the private or government section set. */
export type FilterSheetProps = PrivateFilterSheetProps | GovernmentFilterSheetProps;

const SNAP_POINTS = ['70%'];

const LEVEL_OPTIONS = ['CENTRAL', 'STATE', 'BANKING', 'DEFENCE', 'PSU', 'RAILWAYS', 'TEACHING'];
const STATUS_OPTIONS = [
    { value: 'UPCOMING', label: 'Upcoming' },
    { value: 'OPEN', label: 'Open' },
    { value: 'CLOSED', label: 'Closed' },
    { value: 'RESULT_OUT', label: 'Result Out' }
];
const EDUCATION_OPTIONS = ['10th Pass', '12th Pass', 'Graduate', 'Post Graduate'];

// Govt variant rendered option labels at 13pt (private sheet uses 14pt).
const GovtOption = (props: Omit<FilterOptionProps, 'labelFontSize'>) => (
    <FilterOption {...props} labelFontSize={mScale(13)} />
);

/**
 * Unified Discover filter sheet (SectorSheet pattern: BottomSheetModal via
 * present/dismiss ref, 70% snap with internal scroll, drag handle, backdrop
 * tap-to-dismiss, hardware-back handling in the shared shell).
 *
 * Staged semantics are the legacy ones, per variant: edits only mutate
 * staged state, Apply sends the staged payload and dismisses, Clear All
 * sends the variant's reset payload immediately and dismisses. Presenting
 * the sheet restages from the current filters (the government sheet's
 * existing sync behaviour, now shared) so a dismissed-without-Apply edit
 * never leaks into the next presentation. Private/government titles,
 * label sizes, sort-toggle behaviour and reset payloads are unchanged.
 */
const PrivateFilterSheet = React.forwardRef<FilterSheetRef, PrivateFilterSheetProps>(
    ({ filters: initialFilters, onApply, onClose }, ref) => {
        const [tempFilters, setTempFilters] = useState<ExploreFilters>(initialFilters);
        const bottomSheetModalRef = React.useRef<BottomSheetModal>(null);

        React.useEffect(() => {
            setTempFilters(initialFilters);
        }, [initialFilters]);

        React.useImperativeHandle(ref, () => ({
            present: () => {
                setTempFilters(initialFilters);
                bottomSheetModalRef.current?.present();
            },
            dismiss: () => bottomSheetModalRef.current?.dismiss(),
        }));

        const toggleType = (type: FeedType) => {
            void Haptics.selectionAsync();
            setTempFilters(produce(draft => {
                if (!draft.types) draft.types = [];
                const idx = draft.types.indexOf(type);
                if (idx > -1) {
                    draft.types.splice(idx, 1);
                } else {
                    draft.types.push(type);
                }
            }));
        };

        const toggleWorkMode = (mode: WorkMode) => {
            void Haptics.selectionAsync();
            setTempFilters(produce(draft => {
                if (!draft.workModes) draft.workModes = [];
                const idx = draft.workModes.indexOf(mode);
                if (idx > -1) {
                    draft.workModes.splice(idx, 1);
                } else {
                    draft.workModes.push(mode);
                }
            }));
        };

        const toggleBatchYear = (year: number) => {
            void Haptics.selectionAsync();
            setTempFilters(produce(draft => {
                if (!draft.batchYears) draft.batchYears = [];
                const idx = draft.batchYears.indexOf(year);
                if (idx > -1) {
                    draft.batchYears.splice(idx, 1);
                } else {
                    draft.batchYears.push(year);
                }
            }));
        };

        const setSort = (sort: ExploreFilters['sort']) => {
            void Haptics.selectionAsync();
            setTempFilters(produce(draft => {
                draft.sort = sort;
            }));
        };

        const handleApply = () => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onApply(tempFilters);
            bottomSheetModalRef.current?.dismiss();
        };

        const handleReset = () => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            const reset: ExploreFilters = {
                types: [],
                workModes: [],
                batchYears: [],
                tag: null,
                sort: 'recommended',
            };
            setTempFilters(reset);
            onApply(reset);
            bottomSheetModalRef.current?.dismiss();
        };

        return (
            <FilterSheetShell
                title="Discovery Filters"
                titleFontSize={mScale(22)}
                snapPoints={SNAP_POINTS}
                sheetRef={bottomSheetModalRef}
                onClose={onClose}
                onApplyPress={handleApply}
                onResetPress={handleReset}
            >
                <FilterSection title="Opportunity Type">
                    <FilterOption label={FEED_TAB_LABELS.JOB} active={tempFilters.types?.includes('JOB')} onPress={() => toggleType('JOB')} />
                    <FilterOption label={FEED_TAB_LABELS.INTERNSHIP} active={tempFilters.types?.includes('INTERNSHIP')} onPress={() => toggleType('INTERNSHIP')} />
                    <FilterOption label={FEED_TAB_LABELS.WALKIN} active={tempFilters.types?.includes('WALKIN')} onPress={() => toggleType('WALKIN')} />
                </FilterSection>

                <FilterSection title="Work Mode">
                    <FilterOption label="Remote" active={tempFilters.workModes?.includes(WorkMode.REMOTE)} onPress={() => toggleWorkMode(WorkMode.REMOTE)} />
                    <FilterOption label="Hybrid" active={tempFilters.workModes?.includes(WorkMode.HYBRID)} onPress={() => toggleWorkMode(WorkMode.HYBRID)} />
                    <FilterOption label="On-site" active={tempFilters.workModes?.includes(WorkMode.ONSITE)} onPress={() => toggleWorkMode(WorkMode.ONSITE)} />
                </FilterSection>

                <FilterSection title="Graduation Batch" scrollable>
                    {[2023, 2024, 2025, 2026, 2027, 2028].map(year => (
                        <FilterOption
                            key={year}
                            label={`${year}`}
                            active={tempFilters.batchYears?.includes(year)}
                            onPress={() => toggleBatchYear(year)}
                            style={{ flex: 0, minWidth: 'auto', paddingHorizontal: 20 }}
                        />
                    ))}
                </FilterSection>

                <FilterSection title="Sort By">
                    <FilterOption style={{ minWidth: '45%' }} label="Recommended" active={tempFilters.sort === 'recommended'} onPress={() => setSort('recommended')} />
                    <FilterOption style={{ minWidth: '45%' }} label="Latest First" active={tempFilters.sort === 'latest'} onPress={() => setSort('latest')} />
                    <FilterOption style={{ minWidth: '45%' }} label="Trending" active={tempFilters.sort === 'trending'} onPress={() => setSort('trending')} />
                    <FilterOption style={{ minWidth: '45%' }} label="Closing Soon" active={tempFilters.sort === 'closing_soon'} onPress={() => setSort('closing_soon')} />
                </FilterSection>
            </FilterSheetShell>
        );
    }
);

const GovernmentFilterSheet = React.forwardRef<FilterSheetRef, GovernmentFilterSheetProps>(
    ({ filters: initialFilters, onApply, onClose }, ref) => {
        const [tempFilters, setTempFilters] = useState<GovtExploreFilters>(initialFilters);
        const bottomSheetModalRef = React.useRef<BottomSheetModal>(null);

        React.useImperativeHandle(ref, () => ({
            present: () => {
                setTempFilters(initialFilters);
                bottomSheetModalRef.current?.present();
            },
            dismiss: () => bottomSheetModalRef.current?.dismiss(),
        }));

        React.useEffect(() => {
            setTempFilters(initialFilters);
        }, [initialFilters]);

        const toggleLevel = (level: string) => {
            void Haptics.selectionAsync();
            setTempFilters(prev => {
                const levels = prev.levels || [];
                const nextLevels = levels.includes(level)
                    ? levels.filter(l => l !== level)
                    : [...levels, level];
                return { ...prev, levels: nextLevels };
            });
        };

        const toggleStatus = (status: string) => {
            void Haptics.selectionAsync();
            setTempFilters(prev => {
                const statuses = prev.statuses || [];
                const nextStatuses = statuses.includes(status)
                    ? statuses.filter(s => s !== status)
                    : [...statuses, status];
                return { ...prev, statuses: nextStatuses };
            });
        };

        const toggleEducation = (edu: string) => {
            void Haptics.selectionAsync();
            setTempFilters(prev => ({
                ...prev,
                education: prev.education === edu ? null : edu
            }));
        };

        const setSort = (sort: 'latest' | 'closing_soon') => {
            void Haptics.selectionAsync();
            setTempFilters(prev => ({
                ...prev,
                sort: prev.sort === sort ? undefined : sort
            }));
        };

        const handleApply = () => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onApply(tempFilters);
            bottomSheetModalRef.current?.dismiss();
        };

        const handleReset = () => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            const reset: GovtExploreFilters = {
                levels: [],
                statuses: [],
                education: null,
                sort: 'latest',
            };
            setTempFilters(reset);
            onApply(reset);
            bottomSheetModalRef.current?.dismiss();
        };

        const handleSheetChange = React.useCallback((index: number) => {
            if (index < 0) {
                setTempFilters(initialFilters);
            }
        }, [initialFilters]);

        return (
            <FilterSheetShell
                title="Govt Exam Filters"
                titleFontSize={mScale(20)}
                snapPoints={SNAP_POINTS}
                sheetRef={bottomSheetModalRef}
                onClose={onClose}
                onApplyPress={handleApply}
                onResetPress={handleReset}
                onSheetChange={handleSheetChange}
            >
                <FilterSection title="Government Level">
                    {LEVEL_OPTIONS.map(level => (
                        <GovtOption
                            key={level}
                            label={level}
                            active={!!tempFilters.levels?.includes(level)}
                            onPress={() => toggleLevel(level)}
                        />
                    ))}
                </FilterSection>

                <FilterSection title="Status">
                    {STATUS_OPTIONS.map(status => (
                        <GovtOption
                            key={status.value}
                            label={status.label}
                            active={!!tempFilters.statuses?.includes(status.value)}
                            onPress={() => toggleStatus(status.value)}
                        />
                    ))}
                </FilterSection>

                <FilterSection title="Minimum Education">
                    {EDUCATION_OPTIONS.map(edu => (
                        <GovtOption
                            key={edu}
                            label={edu}
                            active={tempFilters.education === edu}
                            onPress={() => toggleEducation(edu)}
                        />
                    ))}
                </FilterSection>

                <FilterSection title="Sort By">
                    <GovtOption style={{ minWidth: '45%' }} label="Latest Announced" active={tempFilters.sort === 'latest'} onPress={() => setSort('latest')} />
                    <GovtOption style={{ minWidth: '45%' }} label="Closing Soon" active={tempFilters.sort === 'closing_soon'} onPress={() => setSort('closing_soon')} />
                </FilterSection>
            </FilterSheetShell>
        );
    }
);

/**
 * One Discover filter sheet for both sectors. Omit `variant` (or pass
 * `'private'`) for private filters; pass `'government'` for govt filters.
 */
export const FilterSheet = React.forwardRef<FilterSheetRef, FilterSheetProps>((props, ref) => {
    if (props.variant === 'government') {
        return (
            <GovernmentFilterSheet
                ref={ref}
                variant="government"
                filters={props.filters}
                onApply={props.onApply}
                onClose={props.onClose}
            />
        );
    }
    return (
        <PrivateFilterSheet
            ref={ref}
            variant="private"
            filters={props.filters}
            onApply={props.onApply}
            onClose={props.onClose}
        />
    );
});

FilterSheet.displayName = 'FilterSheet';