'use client';

import React from 'react';
import type { Opportunity } from '@fresherflow/types';
import CompanyLogo from '@/features/companies/components/CompanyLogo';
import { cn } from '@/ui/cn';
import CalendarIcon from '@heroicons/react/24/outline/CalendarIcon';
import CheckCircleIcon from '@heroicons/react/24/outline/CheckCircleIcon';
import ShieldCheckIcon from '@heroicons/react/24/outline/ShieldCheckIcon';
import { Table, TableBody, TableCell, TableRow } from '@/ui/Table';
import { formatDate, getAgeLabel, getExamLanguagesLabel, getTightDescription, type GovernmentDetailsView, type parseKeyDates } from './governmentJobDetailUtils';
// Key dates card
export interface GovernmentKeyDatesProps {
    dates: ReturnType<typeof parseKeyDates>;
    listingState: string;
    onScrollToResources: (e: React.MouseEvent) => void;
}

export const GovernmentKeyDates = ({ dates, listingState, onScrollToResources }: GovernmentKeyDatesProps) => {
    const { parsedStartDate, parsedEndDate, parsedExamDate, parsedNotificationIssuedDate, parsedAdmitCardDate, parsedResultDate } = dates;

    const datesList = [
        { label: 'Notification Issued', value: parsedNotificationIssuedDate },
        { label: 'Starts', value: parsedStartDate },
        { label: 'Ends', value: parsedEndDate, highlight: parsedEndDate !== 'To Be Announced' && listingState !== 'EXPIRED' },
        { label: 'Admit Card', value: parsedAdmitCardDate },
        { label: 'Exam Date', value: parsedExamDate },
        { label: 'Result Date', value: parsedResultDate }
    ].map(date => {
        const isClickable = date.value === 'Refer to Notice' || date.value === 'Check circular';
        return {
            ...date,
            onClick: isClickable ? onScrollToResources : undefined
        };
    });

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CalendarIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Key Dates</h3>
            </div>
            <div className="space-y-2 text-sm">
                {datesList.map((date, idx) => (
                    <div key={idx} className="flex justify-between items-center py-1.5 border-b border-border/30 last:border-0">
                        <span className="font-semibold text-muted-foreground">{date.label}</span>
                        <span className={cn(
                            "font-semibold text-foreground text-right",
                            date.highlight && "text-destructive"
                        )}>
                            {date.onClick ? (
                                <button
                                    onClick={date.onClick}
                                    className="text-primary hover:underline font-semibold focus:outline-none text-right"
                                >
                                    {date.value}
                                </button>
                            ) : (
                                date.value
                            )}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

// Quick overview table
export interface GovernmentQuickOverviewProps {
    details: GovernmentDetailsView;
    company?: string;
    companyWebsite?: string;
    dates: ReturnType<typeof parseKeyDates>;
}

export const GovernmentQuickOverview = ({ details, company, companyWebsite, dates }: GovernmentQuickOverviewProps) => {
    const { parsedStartDate, parsedEndDate, parsedExamDate } = dates;
    const education = details.eligibilityDetails?.education || [];
    const ageLabel = getAgeLabel(details);
    const examLanguagesLabel = getExamLanguagesLabel(details);

    return (
        <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-5 py-3.5 border-b border-border bg-muted/30">
                <h3 className="text-sm font-semibold text-foreground">Quick Overview</h3>
            </div>
            <Table>
                <TableBody >
                    {([
                        ['Conducting Body', details.recruitingBody || details.organization || company],
                        ['Total Vacancies', details.totalVacancies ? Number(details.totalVacancies).toLocaleString() : null],
                        ['Apply Online', parsedStartDate !== 'To Be Announced' || parsedEndDate !== 'To Be Announced' ? `${parsedStartDate} — ${parsedEndDate}` : null],
                        ['Exam Date', parsedExamDate !== 'To Be Announced' ? parsedExamDate : null],
                        ['Eligibility', details.minimumQualification || (education.length > 0 && education[0] != null && typeof education[0] === 'object' ? (education[0].requirement || education[0].degree) : null)],
                        ['Age Limit', ageLabel],
                        ['Apply Mode', details.applicationMode || 'Online'],
                        ['Exam Languages', examLanguagesLabel],
                        ['Selection Process', Array.isArray(details.selectionStages) && details.selectionStages.length > 0
                            ? details.selectionStages.map((s) => typeof s === 'string' ? s : s.name).join(' · ')
                            : null],
                        ['Official Website', details.officialWebsiteUrl || companyWebsite],
                    ] as [string, string | null | undefined][]).filter(([, val]) => val).map(([label, value], idx) => (
                        <TableRow key={idx} className={idx % 2 === 0 ? '' : ''}>
                            <TableCell >{label}</TableCell>
                            <TableCell >
                                {label === 'Official Website' && value && (value as string).startsWith('http') ? (
                                    <a href={value as string} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                        {(() => { try { return new URL(value as string).hostname.replace('www.', ''); } catch { return value; } })()}
                                    </a>
                                ) : value}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
};

// Header summary card
export interface GovernmentHeaderSummaryProps {
    opp: Opportunity;
    details: GovernmentDetailsView;
    listingState: string;
}

export const GovernmentHeaderSummary = ({ opp, details, listingState }: GovernmentHeaderSummaryProps) => {
    return (
        <div className="bg-card border border-border rounded-xl p-5 md:p-6 shadow-sm space-y-4">
            <div className="flex flex-col-reverse md:flex-row items-start justify-between gap-4 md:gap-6">
                <div className="flex-1 min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 text-xs font-bold bg-muted text-foreground border border-primary/20 rounded uppercase tracking-wider flex items-center gap-1">
                                <ShieldCheckIcon className="w-3.5 h-3.5" />
                                Govt Job
                            </span>

                            <span className={cn(
                                "inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold border rounded uppercase tracking-wider",
                                listingState === 'EXPIRED'
                                    ? "bg-destructive/5 text-destructive border-destructive/20"
                                    : "bg-success/5 text-success border-success/20"
                            )}>
                                {listingState === 'EXPIRED' ? 'CLOSED' : 'OPEN'}
                            </span>
                        </div>

                        {details.officialSourceVerified && (
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-success bg-success/5 border border-success/10 px-2.5 py-1 rounded-lg">
                                <CheckCircleIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>Official Verified</span>
                                {details.sourceLastCheckedAt && (
                                    <span className="text-xs text-muted-foreground font-normal ml-0.5">
                                        ({formatDate(String(details.sourceLastCheckedAt))})
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                            {details.recruitingBody || details.organization || opp.company}
                        </p>
                        <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-foreground leading-snug">
                            {opp.title}
                        </h1>
                        {/* Job Categories */}
                        {details.jobCategory && Array.isArray(details.jobCategory) && details.jobCategory.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                {details.jobCategory.map((cat: string, idx: number) => (
                                    <span key={idx} className="px-2 py-0.5 text-xs font-semibold bg-muted text-muted-foreground border border-border/50 rounded-full">
                                        {cat}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
                <div className="shrink-0 self-start md:self-center">
                    <CompanyLogo
                        companyName={opp.company}
                        companyWebsite={opp.companyWebsite}
                        companyLogoUrl={opp.companyLogoUrl}
                        applyLink={opp.applyLink}
                        isGovernment={true}
                        className="w-14 h-14 md:w-20 md:h-20"
                    />
                </div>
            </div>

            <p className="text-base text-muted-foreground leading-relaxed">
                {getTightDescription(opp.description)}
            </p>

            {/* Top Summary Meta (Removed Advt No) */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-border/50 text-sm">
                <div>
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Level</span>
                    <p className="font-bold text-foreground">{details.governmentLevel}</p>
                </div>
                <div>
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Vacancy Nature</span>
                    <p className="font-bold text-foreground">{details.vacancyNature || 'PERMANENT'}</p>
                </div>
                <div>
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Apply Mode</span>
                    <p className="font-bold text-foreground">{details.applicationMode || 'Online'}</p>
                </div>
            </div>
        </div>
    );
};
