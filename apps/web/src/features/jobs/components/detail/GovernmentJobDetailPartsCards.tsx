'use client';

import React from 'react';
import ClockIcon from '@heroicons/react/24/outline/ClockIcon';
import CurrencyRupeeIcon from '@heroicons/react/24/outline/CurrencyRupeeIcon';
import { DataTable } from '@/ui/data-table/DataTable';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/Table';
import { ColumnDef, StockFeatures } from '@tanstack/react-table';
import { cleanAsteriskPrefix, formatFee, getAgeLabel, getFeeDetails, groupFeesByAmount, hasRelaxationNotes, type GovernmentDetailsView, type PostWiseSalaryRow, type StructuredFeeDetails } from './governmentJobDetailUtils';
// Application fee card
export interface GovernmentApplicationFeeProps {
    details: GovernmentDetailsView;
}

export const GovernmentApplicationFee = ({ details }: GovernmentApplicationFeeProps) => {
    const { feeDetails, isStructuredFee, hasFees } = getFeeDetails(details);
    const groupedFees = React.useMemo(() => groupFeesByAmount(feeDetails, isStructuredFee), [feeDetails, isStructuredFee]);

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CurrencyRupeeIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Application Fee</h3>
            </div>
            {hasFees ? (
                <div className="space-y-2 text-sm">
                    {isStructuredFee ? (
                        <>
                            {((feeDetails as StructuredFeeDetails).rows).map((row, idx) => (
                                <div key={idx} className="flex justify-between items-center bg-muted/10 border border-border/50 p-2.5 rounded-lg text-sm leading-snug">
                                    <span className="text-xs font-semibold text-muted-foreground leading-normal pr-4">{row.category}</span>
                                    <span className="font-bold text-foreground shrink-0">
                                        {typeof row.amount === 'string' && row.amount.startsWith('₹') ? row.amount : formatFee(row.amount)}
                                    </span>
                                </div>
                            ))}
                            {/* Notes / Payment modes */}
                            {(((feeDetails as StructuredFeeDetails).notes) || ((feeDetails as StructuredFeeDetails).paymentModes && ((feeDetails as StructuredFeeDetails).paymentModes?.length ?? 0) > 0)) && (
                                <div className="pt-2.5 border-t border-border/50 space-y-2 text-xs text-muted-foreground font-medium">
                                    {(feeDetails as StructuredFeeDetails).notes && (
                                        <div>
                                            <p className="font-semibold text-foreground/80 uppercase text-xs tracking-wider mb-0.5">Notes</p>
                                            <p className="text-foreground/70">{cleanAsteriskPrefix((feeDetails as StructuredFeeDetails).notes ?? '')}</p>
                                        </div>
                                    )}
                                    {(feeDetails as StructuredFeeDetails).paymentModes && ((feeDetails as StructuredFeeDetails).paymentModes?.length ?? 0) > 0 && (
                                        <div>
                                            <p className="font-semibold text-foreground/80 uppercase text-xs tracking-wider mb-0.5">Payment Modes</p>
                                            <p className="text-foreground/70">{cleanAsteriskPrefix(((feeDetails as StructuredFeeDetails).paymentModes ?? []).join(', '))}</p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    ) : (
                        groupedFees.map(([amount, categories]) => (
                            <div key={amount} className="flex justify-between items-center bg-muted/10 border border-border/50 p-2.5 rounded-lg text-sm leading-snug">
                                <span className="text-xs font-semibold text-muted-foreground leading-normal pr-4">{categories.join(', ')}</span>
                                <span className="font-bold text-foreground shrink-0">
                                    {amount}
                                </span>
                            </div>
                        ))
                    )}
                </div>
            ) : (
                <div className="flex justify-between items-center bg-muted/10 border border-border/50 p-2.5 rounded-lg text-sm leading-snug">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">General Fee</span>
                    <span className="font-bold text-foreground shrink-0">
                        {details.applicationFee || 'Refer to Circular'}
                    </span>
                </div>
            )}
            <p className="text-xs text-muted-foreground leading-normal">
                * Payment must be processed through official digital methods as specified in the recruitment announcement.
            </p>
        </div>
    );
};

// Age criteria card
export interface GovernmentAgeCriteriaProps {
    details: GovernmentDetailsView;
}
interface RelaxationRow {
    category: React.ReactNode;
    relaxation: React.ReactNode;
    notes?: React.ReactNode;
}

export const GovernmentAgeCriteria = ({ details }: GovernmentAgeCriteriaProps) => {
    const ageLabel = getAgeLabel(details);

    const hasAnyRelaxationNotes = hasRelaxationNotes(details);

    const relaxationColumns: ColumnDef<StockFeatures, RelaxationRow, unknown>[] = hasAnyRelaxationNotes
        ? [
            { accessorKey: "category", header: "Category", enableSorting: false, cell: ({ row }) => row.original.category },
            { accessorKey: "relaxation", header: "Age Relaxation", enableSorting: false, cell: ({ row }) => row.original.relaxation },
            { accessorKey: "notes", header: "Notes", enableSorting: false, cell: ({ row }) => row.original.notes },
          ]
        : [
            { accessorKey: "category", header: "Category", enableSorting: false, cell: ({ row }) => row.original.category },
            { accessorKey: "relaxation", header: "Age Relaxation", enableSorting: false, cell: ({ row }) => row.original.relaxation },
          ];

    const relaxationData = (Array.isArray(details.ageRelaxationRules) ? details.ageRelaxationRules : []).map((r) => {
        const category = r.category || '-';
        const relaxation = r.relaxationYears ? `+ ${r.relaxationYears} Years` : (r.relaxation || '-');
        const notes = r.notes || '-';
        const rowData: RelaxationRow = {
            category: <span className="font-medium text-foreground text-sm" key="cat">{category}</span>,
            relaxation: <span className="text-muted-foreground text-sm" key="years">{relaxation}</span>,
        };
        if (hasAnyRelaxationNotes) {
            rowData.notes = <span className="text-muted-foreground text-sm" key="notes">{notes}</span>;
        }
        return rowData;
    });

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ClockIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Age Criteria</h3>
            </div>
            <div className="space-y-4 text-sm">
                <div>
                    <span className="text-xs font-medium text-muted-foreground block">Age limit</span>
                    <p className="text-base font-bold text-foreground">{ageLabel || 'As per notice'}</p>
                </div>
                {details.eligibilityDetails?.age?.notes && (
                    <p className="text-sm text-muted-foreground leading-relaxed">
                        {details.eligibilityDetails.age.notes}
                    </p>
                )}
                {details.ageRelaxation && (
                    <div className="bg-primary/5 border border-primary/10 px-2 py-1 rounded text-xs font-semibold text-primary inline-block">
                        Age Relaxation: {details.ageRelaxation}
                    </div>
                )}

                {relaxationData.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-border/40">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Category Age Relaxations</p>
                        <DataTable columns={relaxationColumns} data={relaxationData} />
                    </div>
                )}
            </div>
        </div>
    );
};

// Salary, benefits & career path
export interface GovernmentSalaryBenefitsProps {
    details: GovernmentDetailsView;
}

export const GovernmentSalaryBenefits = ({ details }: GovernmentSalaryBenefitsProps) => {
    const hasSalaryInfo = Boolean(details.basicPay || details.payLevel || (details.allowances && details.allowances.length > 0) || details.extraMetadata?.promotionPath || details.extraMetadata?.careerGrowth || details.extraMetadata?.promotionOpportunities);
    if (!hasSalaryInfo) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CurrencyRupeeIcon className="w-5 h-5 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Salary, Benefits & Career Path</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(details.basicPay || details.payLevel) && (
                    <div className="bg-muted/10 border border-border/40 p-4 rounded-xl space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pay Scale & Structure</p>
                        <div className="space-y-1">
                            {details.basicPay && (
                                <p className="text-2xl font-extrabold text-foreground tracking-tight">
                                    ₹{Number(details.basicPay).toLocaleString('en-IN')}
                                    <span className="text-xs font-medium text-muted-foreground ml-1.5">/ Month (Basic Pay)</span>
                                </p>
                            )}
                            {details.payLevel && (
                                <p className="text-sm font-semibold text-foreground/80">
                                    Pay Level: <span className="font-bold text-foreground">{details.payLevel}</span>
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {details.allowances && details.allowances.length > 0 && (
                    <div className="bg-muted/10 border border-border/40 p-4 rounded-xl space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Allowances & Perks</p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {details.allowances.map((allowance: string, idx: number) => (
                                <span key={idx} className="px-2.5 py-1 text-xs font-semibold bg-primary/5 text-primary border border-primary/10 rounded-full">
                                    {allowance}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Career Growth / Promotion Opportunities */}
            {(details.extraMetadata?.promotionPath || details.extraMetadata?.promotionOpportunities || details.extraMetadata?.careerGrowth) && (() => {
                const growthData = details.extraMetadata.promotionPath || details.extraMetadata.promotionOpportunities || details.extraMetadata.careerGrowth;
                const stages = Array.isArray(growthData) ? growthData : [growthData];
                return (
                    <div className="pt-3 border-t border-border/40 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Career Path & Promotion Opportunities</p>
                        {Array.isArray(growthData) ? (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {stages.map((stage, idx) => (
                                    <React.Fragment key={idx}>
                                        <span className="px-3 py-1.5 text-xs font-semibold bg-muted border border-border/50 rounded-lg text-foreground">
                                            {stage}
                                        </span>
                                        {idx < stages.length - 1 && (
                                            <span className="text-muted-foreground text-xs font-bold font-mono">→</span>
                                        )}
                                    </React.Fragment>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground leading-relaxed">{growthData}</p>
                        )}
                    </div>
                );
            })()}
        </div>
    );
};

// Post-wise pay scale & salary table
export interface GovernmentPostWiseSalaryProps {
    postWiseSalary: PostWiseSalaryRow[] | null;
    helplineNumber: string | null;
}

export const GovernmentPostWiseSalary = ({ postWiseSalary, helplineNumber }: GovernmentPostWiseSalaryProps) => {
    if (!postWiseSalary) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CurrencyRupeeIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Post-wise Pay Scale & Salary</h3>
            </div>
            <div className="border border-border rounded-lg overflow-x-auto">
                <Table >
                    <TableHeader >
                        <TableRow>
                            {['Post', 'Pay Level', 'Pay Scale', 'Gross Salary'].map(h => (
                                <TableHead key={h} >{h}</TableHead>
                            ))}
                        </TableRow>
                    </TableHeader>
                    <TableBody >
                        {postWiseSalary.map((row, idx) => (
                            <TableRow key={idx}>
                                <TableCell >{row.post}</TableCell>
                                <TableCell >{row.payLevel}</TableCell>
                                <TableCell >{row.payScale}</TableCell>
                                <TableCell >{row.grossSalary || '—'}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
            {helplineNumber && (
                <p className="text-xs text-muted-foreground">
                     Helpline (Toll Free): <span className="font-semibold text-foreground">{helplineNumber}</span>
                </p>
            )}
        </div>
    );
};
