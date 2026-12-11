'use client';

import React from 'react';
import { cn } from '@/ui/cn';
import MapPinIcon from '@heroicons/react/24/outline/MapPinIcon';
import XMarkIcon from '@heroicons/react/24/outline/XMarkIcon';
import { DataTable } from '@/ui/data-table/DataTable';
import { DataTableColumnHeader } from '@/ui/data-table/DataTableColumnHeader';
import { DataTableToolbar } from '@/ui/data-table/DataTableToolbar';
import { ColumnDef, StockFeatures } from '@tanstack/react-table';
import { formatCellValue, type FaqItem, type VacancyTableRow } from './governmentJobDetailUtils';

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
