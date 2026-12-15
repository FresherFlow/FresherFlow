'use client';

import React from 'react';
import { cn } from '@/ui/cn';
import AcademicCapIcon from '@heroicons/react/24/outline/AcademicCapIcon';
import ArrowTopRightOnSquareIcon from '@heroicons/react/24/outline/ArrowTopRightOnSquareIcon';
import CalendarIcon from '@heroicons/react/24/outline/CalendarIcon';
import CheckCircleIcon from '@heroicons/react/24/outline/CheckCircleIcon';
import DocumentDuplicateIcon from '@heroicons/react/24/outline/DocumentDuplicateIcon';
import ExclamationTriangleIcon from '@heroicons/react/24/outline/ExclamationTriangleIcon';
import MapPinIcon from '@heroicons/react/24/outline/MapPinIcon';
import ShieldCheckIcon from '@heroicons/react/24/outline/ShieldCheckIcon';
import UserGroupIcon from '@heroicons/react/24/outline/UserGroupIcon';
import XMarkIcon from '@heroicons/react/24/outline/XMarkIcon';
import { Timeline, type TimelineEvent } from '@fresherflow/ui/components/Timeline';
import { getDocumentsAndInstructions, getKeyChanges, getValidRequiredDocumentDetails, getValidRequiredDocuments, parseInstructions, type ExamCenterRegion, type FaqItem, type GovernmentDetailsView } from './governmentJobDetailUtils';
// Collapsible FAQ accordion
export const FaqAccordion = ({ faqs }: { faqs: FaqItem[] }) => {
    const [openIdx, setOpenIdx] = React.useState<number | null>(null);
    return (
        <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-5 py-3.5 border-b border-border bg-muted/30">
                <h3 className="text-base font-semibold text-foreground">Frequently Asked Questions</h3>
            </div>
            <div className="divide-y divide-border/40">
                {faqs.map((faq, idx) => {
                    const q = faq.question || faq.q || '';
                    const a = faq.answer || faq.a || '';
                    const isOpen = openIdx === idx;
                    return (
                        <div key={idx}>
                            <button
                                onClick={() => setOpenIdx(isOpen ? null : idx)}
                                className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-muted/20 transition-colors gap-4"
                            >
                                <span className="text-sm font-semibold text-foreground leading-snug">{q}</span>
                                <span className="text-muted-foreground text-xs shrink-0">{isOpen ? '▲' : '▼'}</span>
                            </button>
                            {isOpen && (
                                <div className="px-5 pb-4 pt-2 text-sm text-muted-foreground leading-relaxed bg-muted/10">
                                    {a}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

// Collapsible Exam Centers widget with search capabilities
export const ExamCentersWidget = ({ centers }: { centers: string[] }) => {
    const [search, setSearch] = React.useState('');
    const [isOpen, setIsOpen] = React.useState(false);

    const filtered = React.useMemo(() => {
        if (!search.trim()) return centers;
        const q = search.toLowerCase();
        return centers.filter(c => c.toLowerCase().includes(q));
    }, [centers, search]);

    return (
        <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
            <button 
                onClick={() => setIsOpen(!isOpen)}
                className="w-full flex items-center justify-between pb-1 focus:outline-none"
            >
                <div className="flex items-center gap-2">
                    <MapPinIcon className="w-4 h-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold text-foreground">Exam Centers</h3>
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-xs font-bold bg-muted px-2 py-0.5 rounded text-muted-foreground">
                        {centers.length} Cities
                    </span>
                    <span className="text-muted-foreground text-xs font-bold">{isOpen ? '▲' : '▼'}</span>
                </div>
            </button>

            {isOpen && (
                <div className="space-y-4 pt-4 border-t border-border/50">
                    <div className="relative">
                        <input
                            type="text"
                            placeholder="Search city..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="w-full h-8 pl-3 pr-8 text-base sm:text-xs bg-muted border border-border/80 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary/40 text-foreground font-semibold"
                        />
                        {search && (
                            <button 
                                onClick={() => setSearch('')}
                                aria-label="Clear Search"
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs font-bold"
                            >
                                <XMarkIcon className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    <div className="max-h-60 overflow-y-auto pr-1 text-xs">
                        {filtered.length > 0 ? (
                            <div className="grid grid-cols-2 gap-2">
                                {filtered.map((center: string, idx: number) => (
                                    <div key={idx} className="bg-muted/10 border border-border/30 p-2 rounded text-center truncate font-semibold text-foreground/80 hover:bg-muted/20 hover:border-border transition-colors">
                                        {center}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-muted-foreground py-2 font-semibold">No centers found matching &quot;{search}&quot;</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

// Recruitment highlights
export interface GovernmentRecruitmentHighlightsProps {
    details: GovernmentDetailsView;
}

export const GovernmentRecruitmentHighlights = ({ details }: GovernmentRecruitmentHighlightsProps) => {
    const highlights = details.extraMetadata?.importance || details.extraMetadata?.whyApply || details.extraMetadata?.highlights;
    if (!highlights) return null;
    const highlightsList = Array.isArray(highlights) ? highlights : [highlights];

    return (
        <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ShieldCheckIcon className="w-5 h-5 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Recruitment Highlights & Importance</h3>
            </div>
            <div className="space-y-3">
                {Array.isArray(highlights) ? (
                    <ul className="list-disc list-inside space-y-2 text-sm text-muted-foreground leading-relaxed">
                        {highlightsList.map((highlight, idx) => (
                            <li key={idx} className="marker:text-primary"><span className="text-foreground/90 font-semibold">{highlight}</span></li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-sm text-muted-foreground leading-relaxed">{highlights}</p>
                )}
            </div>
        </div>
    );
};

// Preparation tips & study strategy
export interface GovernmentPreparationTipsProps {
    details: GovernmentDetailsView;
}

export const GovernmentPreparationTips = ({ details }: GovernmentPreparationTipsProps) => {
    const tips = details.extraMetadata?.preparationTips || details.extraMetadata?.prepTips || details.extraMetadata?.studyStrategy;
    if (!tips) return null;
    const tipsList = Array.isArray(tips) ? tips : [tips];

    return (
        <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <AcademicCapIcon className="w-5 h-5 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">How to Prepare & Study Strategy</h3>
            </div>
            <div className="space-y-3">
                {Array.isArray(tips) ? (
                    <ul className="list-disc list-inside space-y-2 text-sm text-muted-foreground leading-relaxed">
                        {tipsList.map((tip, idx) => (
                            <li key={idx} className="marker:text-primary"><span className="text-foreground/90 font-semibold">{tip}</span></li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-sm text-muted-foreground leading-relaxed">{tips}</p>
                )}
            </div>
        </div>
    );
};

// Step-by-step application process
export interface GovernmentApplicationProcessProps {
    details: GovernmentDetailsView;
}

export const GovernmentApplicationProcess = ({ details }: GovernmentApplicationProcessProps) => {
    const steps = details.applicationProcess || details.extraMetadata?.applicationProcess;
    if (!steps || !Array.isArray(steps) || steps.length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CheckCircleIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Step-by-Step Application Process</h3>
            </div>
            <ol className="space-y-3">
                {steps.map((step: string, idx: number) => (
                    <li key={idx} className="flex gap-3 text-sm text-foreground leading-relaxed">
                        <span className="w-5 h-5 flex items-center justify-center rounded-full bg-muted text-foreground font-bold shrink-0 text-xs mt-0.5">
                            {idx + 1}
                        </span>
                        <span className="text-foreground">{step}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
};

// Important rules & policies
export interface GovernmentExamRulesProps {
    examRules: Record<string, string> | null;
}

export const GovernmentExamRules = ({ examRules }: GovernmentExamRulesProps) => {
    if (!examRules || typeof examRules !== 'object' || Object.keys(examRules).length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ShieldCheckIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Important Rules & Policies</h3>
            </div>
            <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
                {Object.entries(examRules).map(([title, ruleText]) => {
                    const formattedTitle = title.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
                    return (
                        <div key={title} className="space-y-1">
                            <p className="font-bold text-foreground uppercase text-xs tracking-wider">{formattedTitle}</p>
                            <p className="mt-0.5">{ruleText}</p>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

// Regional offices & websites
export interface GovernmentRegionalOfficesProps {
    examRegions: ExamCenterRegion[] | null;
}

export const GovernmentRegionalOffices = ({ examRegions }: GovernmentRegionalOfficesProps) => {
    if (!examRegions || !Array.isArray(examRegions) || examRegions.length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <MapPinIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Exam Centers by Region</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {examRegions.map((reg, idx) => (
                    <div key={idx} className="bg-muted/10 border border-border/40 p-3.5 rounded-lg flex flex-col gap-1.5 justify-between">
                        <div>
                            <p className="font-bold text-foreground text-sm">{reg.region}</p>
                            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                                <span className="font-semibold text-foreground/75 block text-xs uppercase tracking-wider mb-0.5">States:</span> {Array.isArray(reg.states) ? reg.states.join(', ') : reg.states || '-'}
                            </p>
                        </div>
                        {reg.website && (
                            <a
                                href={reg.website.startsWith('http') ? reg.website : `https://${reg.website}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-0.5 mt-3 self-start"
                            >
                                {reg.website}
                                <ArrowTopRightOnSquareIcon className="w-3.5 h-3.5" />
                            </a>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

// Key changes / updates callout
export interface GovernmentKeyChangesProps {
    details: GovernmentDetailsView;
}

export const GovernmentKeyChanges = ({ details }: GovernmentKeyChangesProps) => {
    const { keyChangesList, keyChangesYear } = getKeyChanges(details);
    if (!keyChangesList || !Array.isArray(keyChangesList) || keyChangesList.length === 0) return null;

    return (
        <div className="bg-warning/5 border border-warning/20 rounded-xl p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-warning/10">
                <ExclamationTriangleIcon className="w-4.5 h-4.5 text-warning" />
                <h3 className="text-sm font-semibold text-warning">
                    Key Updates {keyChangesYear ? `in ${keyChangesYear}` : ''}
                </h3>
            </div>
            <ul className="list-disc list-inside space-y-2 text-sm text-warning/80 leading-relaxed">
                {keyChangesList.map((change: string, idx: number) => (
                    <li key={idx} className="marker:text-warning">{change}</li>
                ))}
            </ul>
        </div>
    );
};

// Vacancy trends bars
export interface GovernmentVacancyTrendsProps {
    vacancyTrends: Record<string, number> | null;
}

export const GovernmentVacancyTrends = ({ vacancyTrends }: GovernmentVacancyTrendsProps) => {
    if (!vacancyTrends || typeof vacancyTrends !== 'object' || Object.keys(vacancyTrends).length === 0) return null;

    const trendEntries = Object.entries(vacancyTrends)
        .map(([year, count]) => ({
            year,
            count: Number(count)
        }))
        .sort((a, b) => a.year.localeCompare(b.year));
    const maxTrendCount = Math.max(...trendEntries.map(e => e.count), 1);

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <UserGroupIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Vacancy Trends</h3>
            </div>
            <div className="pt-1">
                <div className="flex justify-between text-xs font-semibold text-muted-foreground pb-2 border-b border-border/30 mb-3">
                    <span>Year</span>
                    <span>Posts</span>
                </div>
                <div className="space-y-2.5">
                    {trendEntries.map(({ year, count }) => {
                        const percentage = (count / maxTrendCount) * 100;
                        return (
                            <div key={year} className="flex items-center gap-3 text-sm text-foreground">
                                <span className="w-10 text-sm text-muted-foreground shrink-0">{year}</span>
                                <div className="flex-1 h-3 bg-muted rounded-full overflow-hidden border border-border/10">
                                    <div
                                        className="h-full bg-muted dark:bg-muted rounded-full transition-all duration-500 ease-out"
                                        style={{ width: `${Math.max(percentage, 2)}%` }}
                                    />
                                </div>
                                <span className="w-16 text-right font-semibold text-foreground shrink-0">{count.toLocaleString()}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

// Exam schedule & important dates timeline wrapper
export interface GovernmentExamScheduleProps {
    timelineEvents: TimelineEvent[];
}

export const GovernmentExamSchedule = ({ timelineEvents }: GovernmentExamScheduleProps) => {
    if (timelineEvents.length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CalendarIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Exam Schedule & Important Dates</h3>
            </div>
            <Timeline events={timelineEvents} />
        </div>
    );
};

// Guidelines & required documents
export interface GovernmentGuidelinesDocumentsProps {
    details: GovernmentDetailsView;
    title: string;
}

export const GovernmentGuidelinesDocuments = ({ details, title }: GovernmentGuidelinesDocumentsProps) => {
    const validRequiredDocuments = React.useMemo(() => getValidRequiredDocuments(details), [details.requiredDocuments]);

    const validRequiredDocumentDetails = React.useMemo(() => getValidRequiredDocumentDetails(details), [details.requiredDocumentDetails]);

    const instructionBullets = parseInstructions(details.importantInstructions);

    const { documents, instructions } = React.useMemo(
        () => getDocumentsAndInstructions(title, validRequiredDocuments, instructionBullets),
        [title, validRequiredDocuments, instructionBullets]
    );

    if (documents.length === 0 && instructions.length === 0 && !details.reservationNotes) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <DocumentDuplicateIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Guidelines & Required Documents</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                {/* Left Side: Required Documents */}
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Required Documents</p>
                    <div className="space-y-2.5">
                        {validRequiredDocumentDetails.length > 0 ? (
                            validRequiredDocumentDetails.map((doc, idx) => (
                                <div key={idx} className="bg-muted/10 border border-border/45 p-3 rounded-lg flex flex-col justify-between space-y-1">
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="font-semibold text-foreground leading-snug">{doc.name}</p>
                                        <span className={cn(
                                            "text-xs font-semibold px-2 py-0.5 rounded border leading-none shrink-0",
                                            doc.mandatory
                                                ? "bg-destructive/5 text-destructive border-destructive/20"
                                                : "bg-muted text-muted-foreground border-border"
                                        )}>
                                            {doc.mandatory ? 'Mandatory' : 'Optional'}
                                        </span>
                                    </div>
                                    {doc.notes && <p className="text-sm text-muted-foreground leading-normal">{doc.notes}</p>}
                                </div>
                            ))
                        ) : (
                            documents.map((doc, idx) => (
                                <div key={idx} className="flex items-start gap-2 text-sm text-muted-foreground leading-relaxed">
                                    <span className="text-primary mt-0.5 shrink-0 font-extrabold text-sm leading-none">•</span>
                                    <span className="text-foreground">{doc}</span>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Right Side: Important Instructions */}
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Important Instructions</p>
                    <div className="space-y-2.5">
                        {instructions.map((bullet, idx) => (
                            <div key={idx} className="flex items-start gap-2 text-sm text-muted-foreground leading-relaxed">
                                <span className="text-primary mt-0.5 shrink-0 font-extrabold text-sm leading-none">•</span>
                                <span className="text-foreground/90 font-semibold">{bullet}</span>
                            </div>
                        ))}
                        {details.reservationNotes && (
                            <div className="pt-2.5 border-t border-border/50 mt-2.5">
                                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Reservation Policy</p>
                                <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{details.reservationNotes}</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
