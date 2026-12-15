'use client';

import React from 'react';
import type { GovernmentExamStage } from '@fresherflow/types';
import { cn } from '@/ui/cn';
import CalendarIcon from '@heroicons/react/24/outline/CalendarIcon';
import ClipboardDocumentCheckIcon from '@heroicons/react/24/outline/ClipboardDocumentCheckIcon';
import InformationCircleIcon from '@heroicons/react/24/outline/InformationCircleIcon';
import ShieldCheckIcon from '@heroicons/react/24/outline/ShieldCheckIcon';
import AcademicCapIcon from '@heroicons/react/24/outline/AcademicCapIcon';
import { DataTable } from '@/ui/data-table/DataTable';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/Table';
import { DataTableColumnHeader } from '@/ui/data-table/DataTableColumnHeader';
import { DataTableToolbar } from '@/ui/data-table/DataTableToolbar';
import { ColumnDef, StockFeatures } from '@tanstack/react-table';
import { formatCellValue, getStageSubLabel, type CutOffTier, type GovernmentDetailsView, type ExamPatternTier, type PhysicalStandardsDetails, type SelectionStage, type SkillTestItem, type VacancyTableRow } from './governmentJobDetailUtils';
// Syllabus topics cell
export const SyllabusCell = ({ topics }: { topics: string[] }) => {
    if (!topics || topics.length === 0) return <span>-</span>;
    
    // Check if the topics contain colons (indicating long subject-level paragraph blocks like RRB ALP)
    const hasColons = topics.some(t => String(t).includes(':') && String(t).indexOf(':') < 30);
    
    if (!hasColons) {
        // Render all topics inline, joined by commas
        const text = topics.join(', ');
        return (
            <div className="text-sm text-muted-foreground leading-relaxed min-w-70 sm:min-w-80 md:min-w-100 max-w-xl py-1">
                {text}
            </div>
        );
    }
    
    // Otherwise, render all topics as clean paragraph blocks
    return (
        <div className="space-y-2 py-1 min-w-70 sm:min-w-80 md:min-w-100 max-w-xl">
            {topics.map((topic, idx) => {
                const colonIdx = topic.indexOf(':');
                if (colonIdx > 0 && colonIdx < 35) {
                    const prefix = topic.substring(0, colonIdx + 1);
                    const rest = topic.substring(colonIdx + 1);
                    return (
                        <p key={idx} className="text-sm text-muted-foreground leading-relaxed">
                            <span className="font-semibold text-foreground mr-1">{prefix}</span>
                            {rest}
                        </p>
                    );
                }
                return (
                    <p key={idx} className="text-sm text-muted-foreground leading-relaxed">
                        {topic}
                    </p>
                );
            })}
        </div>
    );
};

export const VacancyTable = ({ data }: { data: { columns: string[]; rows: (string | number)[][]; notes?: string } }) => {
    const { columns, rows, notes } = data;

    // Detect if a column contains numeric data (at least one number across all rows)
    const isNumericColumn = React.useMemo(() => {
        return columns.map((_, colIdx) => {
            if (colIdx === 0) return false;
            return rows.some(row => typeof row[colIdx] === 'number');
        });
    }, [columns, rows]);

    const tableColumns = React.useMemo<ColumnDef<StockFeatures, VacancyTableRow, unknown>[]>(() => {
        return columns.map((col, idx) => {
            const isNumeric = isNumericColumn[idx];
            return {
                accessorKey: `col_${idx}`,
                header: ({ column }) => <DataTableColumnHeader column={column} title={col} />,
                cell: ({ row }) => {
                    const val = row.original[`col_${idx}`];
                    const formattedVal = formatCellValue(val);
                    return (
                        <div className={cn(
                            idx === 0 ? "font-medium text-foreground" : isNumeric ? "font-medium text-foreground/80 tabular-nums" : "text-muted-foreground"
                        )}>
                            {formattedVal}
                        </div>
                    );
                }
            };
        });
    }, [columns, isNumericColumn]);

    const tableData = React.useMemo(() => {
        return rows.map(row => {
            const rowData: VacancyTableRow = {};
            row.forEach((cell, idx) => {
                rowData[`col_${idx}`] = cell;
            });
            return rowData;
        });
    }, [rows]);

    const needsPagination = rows.length >= 20;
    const needsFiltering = rows.length > 8;

    return (
        <div className="space-y-3">
            {rows.length > 0 ? (
                <div className="w-full">
                    <DataTable 
                        columns={tableColumns} 
                        data={tableData} 
                        enableSorting={true}
                        enableFiltering={needsFiltering}
                        enablePagination={needsPagination}
                        toolbar={needsFiltering ? (table) => (
                            <DataTableToolbar 
                                table={table} 
                                searchColumn="col_0" 
                                searchPlaceholder="Search vacancies..." 
                            />
                        ) : undefined}
                    />
                </div>
            ) : (
                <div className="border border-border rounded-lg p-8 text-center text-muted-foreground w-full">
                    No results found.
                </div>
            )}
            
            {notes && <p className="text-sm text-muted-foreground leading-relaxed">{notes}</p>}
        </div>
    );
};

// Selection process stages + skill tests
export interface GovernmentSelectionProcessProps {
    selectionStages?: SelectionStage[];
    skillTests?: SkillTestItem[];
    isLeft: boolean;
}

export const GovernmentSelectionProcess = ({ selectionStages, skillTests, isLeft }: GovernmentSelectionProcessProps) => {
    const showSelection = (selectionStages && Array.isArray(selectionStages) && selectionStages.length > 0) ||
                          (skillTests && Array.isArray(skillTests) && skillTests.length > 0);
    if (!showSelection) return null;

    return (
        <div className={cn(
            "bg-card border border-border rounded-xl p-4 shadow-sm space-y-3",
            isLeft ? "" : "hidden lg:block"
        )}>
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ClipboardDocumentCheckIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className={cn("font-semibold text-foreground", isLeft ? "text-base" : "text-sm")}>
                    Selection Process
                </h3>
            </div>

            {selectionStages && Array.isArray(selectionStages) && selectionStages.length > 0 && (
                <div className={cn(
                    "grid gap-3",
                    isLeft ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3" : "grid-cols-1"
                )}>
                    {selectionStages.map((stage, index) => {
                        const stageName = typeof stage === 'string' ? stage : stage.name;
                        const stageQualifying = typeof stage === 'string' ? undefined : stage.qualifying;
                        const stageDesc = typeof stage === 'string' ? undefined : (stage.description || stage.notes);
                        const infoLabel = getStageSubLabel(stageName, stageQualifying);

                        return (
                            <div key={stageName} className="flex flex-col gap-1.5 justify-center bg-muted/5 border border-border/50 p-4 rounded-xl hover:border-primary/20 transition-colors">
                                <div className="flex items-center justify-between gap-2.5">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-5 h-5 flex items-center justify-center rounded-full bg-muted text-xs font-semibold text-primary shrink-0">
                                            {index + 1}
                                        </div>
                                        <span className="text-sm font-semibold text-foreground leading-snug">{stageName}</span>
                                    </div>
                                    {infoLabel && (
                                        <InformationCircleIcon
                                            className="w-4 h-4 text-muted-foreground/80 hover:text-foreground cursor-help transition-colors shrink-0"
                                            title={infoLabel}
                                        />
                                    )}
                                </div>
                                {stageDesc && (
                                    <p className="text-xs text-muted-foreground pl-7 leading-normal mt-0.5">
                                        {stageDesc}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {skillTests && Array.isArray(skillTests) && skillTests.length > 0 && (
                <div className="pt-4 border-t border-border/50">
                    <p className="text-xs font-semibold text-foreground uppercase tracking-wider mb-2.5">Required Skill / Typing Tests</p>
                    <div className={cn(
                        "grid gap-3",
                        isLeft ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3" : "grid-cols-1"
                    )}>
                        {skillTests.map((test, idx) => (
                            <div key={idx} className="bg-muted/10 border border-border/40 p-3 rounded-lg flex flex-col justify-between">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="font-semibold text-foreground text-sm">{test.name}</p>
                                    <span className={cn(
                                        "text-xs font-semibold px-2 py-0.5 rounded border leading-none shrink-0",
                                        test.mandatory
                                            ? "bg-destructive/5 text-destructive border-destructive/20"
                                            : "bg-muted text-muted-foreground border-border"
                                    )}>
                                        {test.mandatory ? 'Mandatory' : 'Optional'}
                                    </span>
                                </div>
                                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground font-semibold">
                                    {test.qualifying && (
                                        <span className="text-success bg-success/5 px-1.5 py-0.5 rounded border border-success/10">Qualifying only</span>
                                    )}
                                    {test.durationMinutes && (
                                        <span>Duration: {test.durationMinutes} Mins</span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

// Physical & medical standards
export interface GovernmentPhysicalStandardsProps {
    physicalStandards?: PhysicalStandardsDetails;
    isLeft: boolean;
}

export const GovernmentPhysicalStandards = ({ physicalStandards, isLeft }: GovernmentPhysicalStandardsProps) => {
    if (!physicalStandards) return null;
    const showPhysical = physicalStandards && (physicalStandards.notes || (physicalStandards.applicablePosts && Array.isArray(physicalStandards.applicablePosts) && physicalStandards.applicablePosts.length > 0));
    if (!showPhysical) return null;

    return (
        <div className={cn(
            "bg-card border border-border rounded-xl p-4 shadow-sm space-y-3",
            isLeft ? "" : "hidden lg:block"
        )}>
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ShieldCheckIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className={cn("font-semibold text-foreground", isLeft ? "text-base" : "text-sm")}>
                    Physical & Medical Standards
                </h3>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-muted-foreground font-medium">
                {physicalStandards.applicablePosts && Array.isArray(physicalStandards.applicablePosts) && physicalStandards.applicablePosts.length > 0 && (
                    <div>
                        <p className="font-bold text-foreground uppercase text-xs tracking-wider mb-1">Applicable Posts</p>
                        <div className="flex flex-wrap gap-1">
                            {physicalStandards.applicablePosts.map((post: string, idx: number) => (
                                <span key={idx} className="bg-muted border border-border px-2 py-0.5 rounded font-medium text-xs text-foreground">
                                    {post}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
                {physicalStandards.notes && (
                    <div>
                        <p className="font-bold text-foreground uppercase text-xs tracking-wider mb-0.5">Physical / Medical Notes</p>
                        <p className="text-foreground/90 text-sm leading-relaxed">{physicalStandards.notes}</p>
                    </div>
                )}
            </div>
        </div>
    );
};

// Post-wise qualification requirements
export interface GovernmentPostWiseQualificationProps {
    details: GovernmentDetailsView;
}

export const GovernmentPostWiseQualification = ({ details }: GovernmentPostWiseQualificationProps) => {
    if (!details.qualificationDetails || !Array.isArray(details.qualificationDetails) || details.qualificationDetails.length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <AcademicCapIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Post-wise Qualification Requirements</h3>
            </div>
            <div className={cn(
                "grid gap-3.5",
                details.qualificationDetails.length === 1
                    ? "grid-cols-1"
                    : "grid-cols-1 md:grid-cols-2"
            )}>
                {details.qualificationDetails.map((q, idx) => (
                    <div key={idx} className="bg-muted/10 border border-border/40 p-3 rounded-lg flex flex-col gap-1 justify-between">
                        <p className="text-sm font-semibold text-foreground">{q.post || q.postName}</p>
                        <p className="text-sm text-muted-foreground leading-relaxed mt-1">{q.requirement || q.qualification}</p>
                    </div>
                ))}
            </div>
        </div>
    );
};

// Exam stages details
export interface GovernmentExamStagesDetailsProps {
    examStagesList: GovernmentExamStage[];
}

export const GovernmentExamStagesDetails = ({ examStagesList }: GovernmentExamStagesDetailsProps) => {
    if (examStagesList.length === 0) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <CalendarIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Exam Stages Details</h3>
            </div>
            <div className="space-y-3 text-sm">
                {examStagesList.map((stage, idx) => (
                    <div key={idx} className="flex justify-between items-start py-2 border-b border-border/30 last:border-0">
                        <div className="space-y-0.5 pr-2">
                            <p className="font-semibold text-foreground leading-tight">{stage.name}</p>
                            {stage.notes && <p className="text-xs text-muted-foreground leading-relaxed">{stage.notes}</p>}
                        </div>
                        <span className="font-semibold text-foreground bg-muted border border-border/50 px-2 py-0.5 rounded text-xs shrink-0 whitespace-nowrap">
                            {stage.date || 'TBA'}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

// Previous year cut-off marks (pivoted by category x post per tier)
export interface GovernmentCutOffMarksProps {
    cutOffData: CutOffTier[] | null;
}

export const GovernmentCutOffMarks = ({ cutOffData }: GovernmentCutOffMarksProps) => {
    if (!cutOffData) return null;

    return (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
                <ClipboardDocumentCheckIcon className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-base font-semibold text-foreground">Previous Year Cut-off Marks</h3>
            </div>
            <div className="space-y-6">
                {cutOffData.map((tierData, tIdx) => (
                    <div key={tIdx} className="space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            {tierData.year} — {tierData.tier || 'Tier 1'}
                        </p>
                        {Array.isArray(tierData.data) && tierData.data.length > 0 && (() => {
                            // Group by post
                            const posts = [...new Set((tierData.data ?? []).map((r) => r.post))];
                            const categories = [...new Set((tierData.data ?? []).map((r) => r.category))];
                            const getMarks = (cat: string, post: string) => {
                                const match = (tierData.data ?? []).find((r) => r.category === cat && r.post === post);
                                return match ? Number(match.marks).toFixed(2) : '—';
                            };
                            return (
                                <div className="border border-border rounded-lg overflow-x-auto">
                                    <Table >
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead >Category</TableHead>
                                                {posts.map(p => (
                                                    <TableHead key={p} >{p}</TableHead>
                                                ))}
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody >
                                            {categories.map(cat => (
                                                <TableRow key={cat}>
                                                    <TableCell >{cat}</TableCell>
                                                    {posts.map(post => (
                                                        <TableCell key={post} >{getMarks(cat, post)}</TableCell>
                                                    ))}
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            );
                        })()}
                    </div>
                ))}
            </div>
        </div>
    );
};

// Syllabus tier content (meta grid + notes + subjects table)
interface SyllabusSubjectRow {
    subject: React.ReactNode;
    questions: React.ReactNode;
    marks: React.ReactNode;
    duration: React.ReactNode;
    syllabus: React.ReactNode;
}

export interface GovernmentSyllabusTierContentProps {
    tier: ExamPatternTier;
}

export const GovernmentSyllabusTierContent = ({ tier }: GovernmentSyllabusTierContentProps) => {
    const subjectsColumns: ColumnDef<StockFeatures, SyllabusSubjectRow, unknown>[] = [
        { accessorKey: "subject", header: "Subject", enableSorting: false, cell: ({ row }) => row.original.subject },
        { accessorKey: "questions", header: "Questions", enableSorting: false, cell: ({ row }) => row.original.questions },
        { accessorKey: "marks", header: "Marks", enableSorting: false, cell: ({ row }) => row.original.marks },
        { accessorKey: "duration", header: "Duration", enableSorting: false, cell: ({ row }) => row.original.duration },
        { accessorKey: "syllabus", header: "Syllabus", enableSorting: false, cell: ({ row }) => row.original.syllabus },
    ];
    const subjectsData = (Array.isArray(tier.subjects) ? tier.subjects : []).map((s) => ({
        subject: <div className="font-medium text-foreground text-sm min-w-36 md:min-w-48" key="name">{s.name}</div>,
        questions: <span className="text-muted-foreground text-sm whitespace-nowrap" key="q">{s.questions ?? '-'}</span>,
        marks: <span className="text-muted-foreground text-sm whitespace-nowrap" key="m">{s.marks ?? '-'}</span>,
        duration: <span className="text-muted-foreground text-sm whitespace-nowrap" key="time">{s.sectionTimeMinutes ? `${s.sectionTimeMinutes} Mins` : '-'}</span>,
        syllabus: <SyllabusCell topics={s.syllabus ?? []} key="syll" />,
    }));

    return (
        <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs border-b border-border/50 pb-4">
                <div>
                    <span className="text-muted-foreground block uppercase font-semibold tracking-wider text-xs">Mode of Exam</span>
                    <span className="font-semibold text-foreground text-sm">{tier.mode || 'Computer Based Test (CBT)'}</span>
                </div>
                {tier.durationMinutes && (
                    <div>
                        <span className="text-muted-foreground block uppercase font-semibold tracking-wider text-xs">Duration</span>
                        <span className="font-semibold text-foreground text-sm">{tier.durationMinutes} Minutes</span>
                    </div>
                )}
                {tier.totalQuestions && (
                    <div>
                        <span className="text-muted-foreground block uppercase font-semibold tracking-wider text-xs">Total Questions</span>
                        <span className="font-semibold text-foreground text-sm">{tier.totalQuestions}</span>
                    </div>
                )}
                {tier.totalMarks && (
                    <div>
                        <span className="text-muted-foreground block uppercase font-semibold tracking-wider text-xs">Total Marks</span>
                        <span className="font-semibold text-foreground text-sm">{tier.totalMarks} Marks</span>
                    </div>
                )}
            </div>

            {tier.notes && (
                <p className="text-xs text-muted-foreground bg-muted/40 p-2.5 rounded border border-border/50">
                    {tier.notes}
                </p>
            )}

            {tier.subjects && tier.subjects.length > 0 && (
                <div className="space-y-2">
                    <p className="text-xs font-bold text-foreground uppercase tracking-wider">Subjects & Topics Syllabus</p>
                    <DataTable columns={subjectsColumns} data={subjectsData} />
                </div>
            )}
        </div>
    );
};
