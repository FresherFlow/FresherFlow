'use client';

import { Opportunity } from '@fresherflow/types';

import { isDateGroupSelected } from './captionsToolUtils';
import { CaptionOpportunityGroupHeader } from './CaptionOpportunityGroupHeader';
import { CaptionOpportunityRow } from './CaptionOpportunityRow';

export interface CaptionOpportunityListProps {
    groupedOpportunities: Record<string, Opportunity[]>;
    sortedCategories: string[];
    collapsedCategories: Record<string, boolean>;
    selectedOppIds: string[];
    activeOppId: string | null;
    scheduledPosts: Record<string, { platform: string; time: number; jobId?: string }[]>;
    copiedStates: Record<string, boolean>;
    isAdmin: boolean;
    onToggleCollapse: (category: string) => void;
    onToggleGroupSelect: (category: string) => void;
    onActivate: (oppId: string) => void;
    onActivateAndOpen: (oppId: string) => void;
    onToggleSelect: (oppId: string) => void;
    onCopy: (text: string, key: string) => Promise<void>;
    onCancelSchedule: (oppId: string, platform: string, jobId: string) => Promise<void>;
}

// Opportunity list extracted verbatim from CaptionsTool: scroll
// container, empty state, and the per-category group wrappers around
// CaptionOpportunityGroupHeader / CaptionOpportunityRow. Grouping,
// search, collapse and selection state stay in the parent (via
// useCaptionSelection) and arrive as props; the parent keeps the
// collapsedCategories lookup via those props and this component keeps
// the isDateGroupSelected derivation, as before. The row's
// activate-and-open callback arrives composed from the parent (it
// also opens the single-caption modal, which stays in the parent).
export function CaptionOpportunityList({ groupedOpportunities, sortedCategories, collapsedCategories, selectedOppIds, activeOppId, scheduledPosts, copiedStates, isAdmin, onToggleCollapse, onToggleGroupSelect, onActivate, onActivateAndOpen, onToggleSelect, onCopy, onCancelSchedule }: CaptionOpportunityListProps) {
    return (
        <div className="flex-1 sm:max-h-144 overflow-y-auto pr-1">
            {sortedCategories.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">No opportunities found matching search.</p>
            ) : (
                sortedCategories.map((category) => (
                    <div key={category} className="pb-5 space-y-2">
                        <CaptionOpportunityGroupHeader
                            category={category}
                            isCollapsed={!!collapsedCategories[category]}
                            isGroupSelected={isDateGroupSelected(category, groupedOpportunities, selectedOppIds)}
                            onToggleCollapse={onToggleCollapse}
                            onToggleGroupSelect={onToggleGroupSelect}
                        />
                        {!collapsedCategories[category] && (
                            <div className="space-y-2">
                                {groupedOpportunities[category].map((opp) => (
                                    <CaptionOpportunityRow
                                        key={opp.id}
                                        opp={opp}
                                        isSelected={selectedOppIds.includes(opp.id)}
                                        isActive={activeOppId === opp.id}
                                        scheduledPostsForOpp={scheduledPosts[opp.id] || []}
                                        copiedStates={copiedStates}
                                        isAdmin={isAdmin}
                                        onActivate={onActivate}
                                        onActivateAndOpen={onActivateAndOpen}
                                        onToggleSelect={onToggleSelect}
                                        onCopy={onCopy}
                                        onCancelSchedule={onCancelSchedule}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                ))
            )}
        </div>
    );
}