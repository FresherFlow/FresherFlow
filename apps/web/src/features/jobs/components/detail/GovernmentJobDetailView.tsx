'use client';

import { ActionType, type Opportunity, type User, type GovernmentExamStage, type GovernmentExamDates, type GovernmentRequiredDocument } from '@fresherflow/types';
import { cn } from '@/ui/cn';
import { Button } from '@/ui/Button';
import CurrencyRupeeIcon from '@heroicons/react/24/outline/CurrencyRupeeIcon';
import AcademicCapIcon from '@heroicons/react/24/outline/AcademicCapIcon';
import ClipboardDocumentCheckIcon from '@heroicons/react/24/outline/ClipboardDocumentCheckIcon';
import DocumentTextIcon from '@heroicons/react/24/outline/DocumentTextIcon';
import ArrowTopRightOnSquareIcon from '@heroicons/react/24/outline/ArrowTopRightOnSquareIcon';
import DocumentDuplicateIcon from '@heroicons/react/24/outline/DocumentDuplicateIcon';
import CheckCircleIcon from '@heroicons/react/24/outline/CheckCircleIcon';
import ShieldCheckIcon from '@heroicons/react/24/outline/ShieldCheckIcon';
import MapPinIcon from '@heroicons/react/24/outline/MapPinIcon';
import UserGroupIcon from '@heroicons/react/24/outline/UserGroupIcon';
import {
    getTimelineEvents,
    isHeavyVacancyTable,
    normalizeExamRules,
    normalizeVacancyTableData,
    normalizeVacancyTrends,
    parseKeyDates,
    type GovernmentDetailsView,
} from './governmentJobDetailUtils';
import { ExamCentersWidget, FaqAccordion, GovernmentAgeCriteria, GovernmentApplicationFee, GovernmentApplicationProcess, GovernmentApplyPortal, GovernmentCutOffMarks, GovernmentExamRules, GovernmentExamSchedule, GovernmentExamStagesDetails, GovernmentGuidelinesDocuments, GovernmentHeaderSummary, GovernmentKeyChanges, GovernmentKeyDates, GovernmentPhysicalStandards, GovernmentPostWiseQualification, GovernmentPostWiseSalary, GovernmentPreparationTips, GovernmentQuickOverview, GovernmentRecruitmentHighlights, GovernmentRegionalOffices, GovernmentSalaryBenefits, GovernmentSelectionProcess, GovernmentSyllabusTierContent, GovernmentVacancyTrends, VacancyTable } from './GovernmentJobDetailParts';

import React from 'react';

// Import reusable UI components directly from files to avoid client-side package issues
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/ui/Table';
import { Tabs } from '@fresherflow/ui/components/Tabs';

interface GovernmentJobDetailViewProps {
    opp: Opportunity;
    user: User | null;
    currentAction: ActionType | null;
    trackerOptions: { key: ActionType; label: string }[];
    isUpdatingAction: boolean;
    handleSetAction: (actionType: ActionType) => void;
    hasApplyLink: boolean;
    handleApply: () => void;
    handleToggleSave: () => void;
    handleShare: () => void;
    handleCopyLink: () => void;
    listingState: string;
}



export function GovernmentJobDetailView({
    opp,
    user,
    currentAction,
    trackerOptions,
    isUpdatingAction,
    handleSetAction,
    hasApplyLink,
    handleApply,
    handleToggleSave,
    handleShare,
    handleCopyLink,
    listingState,
}: GovernmentJobDetailViewProps) {
    const details = (opp.governmentJobDetails || {}) as unknown as GovernmentDetailsView;

    const isOppSaved = Boolean(opp.isSaved);

    /* Same SSR trap as DetailSidebarActions: `user` resolves client-side
        after hydration, so the Track Application block must not render until
        mount or the server HTML mismatches the first client paint. */
    const [isMounted, setIsMounted] = React.useState(false);
    React.useEffect(() => { setIsMounted(true); }, []);

    const parsedDates = parseKeyDates(details);

    const vacancyTrends = React.useMemo(() => normalizeVacancyTrends(details), [details.extraMetadata?.vacancyTrend]);

    const examRules = React.useMemo(() => normalizeExamRules(details), [details.extraMetadata?.rules]);

    const examRegions = details.extraMetadata?.examCenterRegions || details.extraMetadata?.regions || null;
    const cutOffData = Array.isArray(details.cutOffMarks) && details.cutOffMarks.length > 0 ? details.cutOffMarks : null;
    const postWiseSalary = Array.isArray(details.extraMetadata?.postWiseSalary) && details.extraMetadata.postWiseSalary.length > 0
        ? details.extraMetadata.postWiseSalary : null;
    const helplineNumber = details.extraMetadata?.helpline || null;

    const vacancyTableData = React.useMemo(() => normalizeVacancyTableData(details), [details.vacancyBreakdown]);

    const isHeavyTable = React.useMemo(() => isHeavyVacancyTable(vacancyTableData), [vacancyTableData]);

    const examStagesList = Array.isArray(details.examStages)
        ? (details.examStages as unknown as GovernmentExamStage[])
        : [];

    const timelineEvents = getTimelineEvents(details);

    // Mapping exam pattern syllabus tabs
    const syllabusTabs = (Array.isArray(details.examPattern?.tiers) ? details.examPattern.tiers : []).map((tier, index) => ({
        id: `tier-${index}`,
        label: tier.name || `Tier ${index + 1}`,
        content: <GovernmentSyllabusTierContent tier={tier} />,
    }));

    const handleScrollToResources = (e: React.MouseEvent) => {
        e.preventDefault();
        const el = document.getElementById('official-resources');
        if (el) {
            el.scrollIntoView({ behavior: 'smooth' });
            el.classList.add('ring-2', 'ring-primary', 'ring-offset-2');
            setTimeout(() => {
                el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2');
            }, 2000);
        }
    };

    if (!opp.governmentJobDetails) return null;

    return (
        <div className="space-y-4">

            {/* Desktop Two-Column Grid / Mobile Stack */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                
                {/* Left Column (2/3 width) - Primary Content */}
                <div className="lg:col-span-2 space-y-4">
                    
                    <GovernmentHeaderSummary
                        opp={opp}
                        details={details}
                        listingState={listingState}
                    />

                    <GovernmentQuickOverview
                        details={details}
                        company={opp.company}
                        companyWebsite={opp.companyWebsite}
                        dates={parsedDates}
                    />

                    {/* Mobile-Only Key Cards (Dates, Apply, Fee, Age) */}
                    <div className="lg:hidden space-y-4">
                        <GovernmentKeyDates
                            dates={parsedDates}
                            listingState={listingState}
                            onScrollToResources={handleScrollToResources}
                        />
                        <GovernmentApplyPortal
                            details={details}
                            applyLink={opp.applyLink}
                            hasApplyLink={hasApplyLink}
                            listingState={listingState}
                            onApply={handleApply}
                            isSaved={isOppSaved}
                            onToggleSave={handleToggleSave}
                            onShare={handleShare}
                            onCopyLink={handleCopyLink}
                            isMounted={isMounted}
                            user={user}
                            tracker={{ options: trackerOptions, currentAction, isUpdatingAction, onSetAction: handleSetAction }}
                        />
                        <GovernmentApplicationFee details={details} />
                        <GovernmentAgeCriteria details={details} />
                    </div>

                    <GovernmentKeyChanges details={details} />

                    <GovernmentSalaryBenefits details={details} />

                    <GovernmentRecruitmentHighlights details={details} />

                    <GovernmentPreparationTips details={details} />

                    <GovernmentVacancyTrends vacancyTrends={vacancyTrends} />

                    <GovernmentExamSchedule timelineEvents={timelineEvents} />

                    <GovernmentExamStagesDetails examStagesList={examStagesList} />

                    <GovernmentPostWiseQualification details={details} />

                    <GovernmentGuidelinesDocuments details={details} title={opp.title} />

                    {/* Post-wise Vacancy Breakdown Table - Low/Light Table in Left Column */}
                    {vacancyTableData && vacancyTableData.rows.length > 0 && !isHeavyTable && (
                        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
                            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                                <DocumentTextIcon className="w-4 h-4 text-muted-foreground" />
                                <h3 className="text-base font-semibold text-foreground">Post-wise Vacancy Breakdown</h3>
                            </div>
                            <VacancyTable data={vacancyTableData!} />
                        </div>
                    )}

                    {/* Selection Process Stages - Mobile Only */}
                    <div className="lg:hidden">
                        <GovernmentSelectionProcess selectionStages={details.selectionStages} skillTests={details.skillTests} isLeft={true} />
                    </div>

                    {/* Physical & Medical Standards - Mobile Only */}
                    <div className="lg:hidden">
                        <GovernmentPhysicalStandards physicalStandards={details.physicalStandards} isLeft={true} />
                    </div>

                    {/* Collapsible Exam Centers Widget with Search - Mobile Only */}
                    {details.examCenters && Array.isArray(details.examCenters) && details.examCenters.length > 0 && (
                        <div className="lg:hidden">
                            <ExamCentersWidget centers={details.examCenters} />
                        </div>
                    )}

                </div>

                {/* Right Column (1/3 width) - Sidebar Actions, Dates, Fee, Age only */}
                <div className="space-y-4">
                    
                    {/* Sidebar: Important Dates */}
                    <div className="hidden lg:block">
                        <GovernmentKeyDates
                            dates={parsedDates}
                            listingState={listingState}
                            onScrollToResources={handleScrollToResources}
                        />
                    </div>

                    {/* Primary Action Card */}
                    <div className="hidden lg:block">
                        <GovernmentApplyPortal
                            details={details}
                            applyLink={opp.applyLink}
                            hasApplyLink={hasApplyLink}
                            listingState={listingState}
                            onApply={handleApply}
                            isSaved={isOppSaved}
                            onToggleSave={handleToggleSave}
                            onShare={handleShare}
                            onCopyLink={handleCopyLink}
                            isMounted={isMounted}
                            user={user}
                            tracker={{ options: trackerOptions, currentAction, isUpdatingAction, onSetAction: handleSetAction }}
                        />
                    </div>

                    {/* Sidebar: Application Fee Details */}
                    <div className="hidden lg:block">
                        <GovernmentApplicationFee details={details} />
                    </div>

                    {/* Sidebar: Age Limits */}
                    <div className="hidden lg:block">
                        <GovernmentAgeCriteria details={details} />
                    </div>

                    {/* Sidebar: Selection Process */}
                    <GovernmentSelectionProcess selectionStages={details.selectionStages} skillTests={details.skillTests} isLeft={false} />

                    {/* Sidebar: Physical Standards */}
                    <GovernmentPhysicalStandards physicalStandards={details.physicalStandards} isLeft={false} />

                    {/* Sidebar: Collapsible Exam Centers Widget with Search - Desktop Only */}
                    {details.examCenters && Array.isArray(details.examCenters) && details.examCenters.length > 0 && (
                        <div className="hidden lg:block">
                            <ExamCentersWidget centers={details.examCenters} />
                        </div>
                    )}

                    <GovernmentApplicationProcess details={details} />

                </div>
            </div>

            {/* Full-width Sections */}

            {((vacancyTableData && vacancyTableData.rows.length > 0 && isHeavyTable) || syllabusTabs.length > 0 || (examRules && typeof examRules === 'object' && Object.keys(examRules).length > 0) || (examRegions && Array.isArray(examRegions) && examRegions.length > 0) || cutOffData || postWiseSalary) && (
                <div className="space-y-4">

                    {/* Post-wise Vacancy Breakdown Table - Heavy Table Full Width */}
                    {vacancyTableData && vacancyTableData.rows.length > 0 && isHeavyTable && (
                        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
                            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                                <DocumentTextIcon className="w-4 h-4 text-muted-foreground" />
                                <h3 className="text-base font-semibold text-foreground">Post-wise Vacancy Breakdown</h3>
                            </div>
                            <VacancyTable data={vacancyTableData!} />
                        </div>
                    )}

                    {/* Exam Pattern & Syllabus */}
                    {syllabusTabs.length > 0 && (
                        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
                            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                                <AcademicCapIcon className="w-4 h-4 text-muted-foreground" />
                                <h3 className="text-base font-semibold text-foreground">Exam Pattern & Syllabus</h3>
                            </div>
                            <Tabs items={syllabusTabs} />
                        </div>
                    )}

                    <GovernmentPostWiseSalary postWiseSalary={postWiseSalary} helplineNumber={helplineNumber} />

                    <GovernmentCutOffMarks cutOffData={cutOffData} />

                    <GovernmentExamRules examRules={examRules} />

                    <GovernmentRegionalOffices examRegions={examRegions} />

                </div>
            )}

            {/* FAQ Section */}
            {details.extraMetadata?.faq && Array.isArray(details.extraMetadata.faq) && details.extraMetadata.faq.length > 0 && (
                <FaqAccordion faqs={details.extraMetadata.faq} />
            )}
        </div>
    );
}
