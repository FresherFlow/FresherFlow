'use client';

import { useEffect, useState } from 'react';
import {
    BellIcon,
    CheckIcon,
    ClockIcon,
    LinkIcon,
    TrashIcon,
    XMarkIcon,
} from '@heroicons/react/24/outline';
import Link from 'next/link';

import { Opportunity } from '@fresherflow/types';
import CompanyLogo from '@/features/companies/components/CompanyLogo';
import { formatSingleCaption, getDegreesText, getOpportunityUrl } from './captionsToolUtils';
import { LinkedInBrandIcon, TelegramBrandIcon, WhatsAppBrandIcon, XBrandIcon } from './CaptionsToolParts';
import { PLATFORM_LABEL, type SendPlatform } from './useCaptionsToolState';

export interface CaptionOpportunityRowProps {
    opp: Opportunity;
    isSelected: boolean;
    isActive: boolean;
    scheduledPostsForOpp: { platform: string; time: number; jobId?: string }[];
    copiedStates: Record<string, boolean>;
    isAdmin: boolean;
    onActivate: (oppId: string) => void;
    onActivateAndOpen: (oppId: string) => void;
    onToggleSelect: (oppId: string) => void;
    onCopy: (text: string, key: string) => Promise<void>;
    onCancelSchedule: (oppId: string, platform: string, jobId: string) => Promise<void>;
}

// Opportunity row extracted verbatim from CaptionsTool. Grouping,
// collapse, search and selection state stay in the parent (via
// useCaptionSelection) and arrive as props. The schedule-badge hover
// popover state (cancelHoverPost) was only consumed by this row, so
// it and its click-outside effect moved with the row.
export function CaptionOpportunityRow({ opp, isSelected, isActive, scheduledPostsForOpp, copiedStates, isAdmin, onActivate, onActivateAndOpen, onToggleSelect, onCopy, onCancelSchedule }: CaptionOpportunityRowProps) {
    const [cancelHoverPost, setCancelHoverPost] = useState<string | null>(null); // key = `${oppId}_${platform}`
    // Close scheduled post hover card when clicking anywhere outside
    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            const target = e.target as HTMLElement;
            if (!target.closest('.schedule-badge-container')) {
                setCancelHoverPost(null);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const pushTitle = `${opp.company} is hiring: ${opp.title}`;
    const pushLocations = opp.locations && opp.locations.length > 0 ? opp.locations.join(', ') : 'India';
    const pushDegrees = getDegreesText(opp);
    const pushMessage = `Location: ${pushLocations} | Eligibility: ${pushDegrees}. Tap to apply.`;
    const pushUrl = getOpportunityUrl(opp);
    const pushQuery = `?title=${encodeURIComponent(pushTitle)}&message=${encodeURIComponent(pushMessage)}&url=${encodeURIComponent(pushUrl)}`;

    return (
        <div
            onClick={() => onActivate(opp.id)}
            onContextMenu={(e) => { e.preventDefault(); onActivateAndOpen(opp.id); }}
            className={`relative group rounded-xl border p-3 cursor-pointer transition-all duration-200 flex items-start gap-3 ${
                isActive
                    ? 'border-border bg-primary/5 pl-3.5'
                    : 'border-border/85 bg-secondary/20 hover:bg-secondary/40'
            }`}
        >
            {isActive && (
                <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary" />
            )}
            <CompanyLogo
                companyName={opp.company}
                companyWebsite={opp.companyWebsite}
                companyLogoUrl={opp.companyLogoUrl}
                applyLink={opp.applyLink}
                className="w-10 h-10 shrink-0 mt-0.5"
            />
            <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{opp.company}</p>
                        <p className="text-xs text-muted-foreground truncate">{opp.title}</p>
                    </div>
                    <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(opp.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="h-4 w-4 rounded-md border-border text-primary focus:ring-primary cursor-pointer shrink-0 mt-0.5"
                    />
                </div>
                <div className="mt-2.5 space-y-1.5">
                    {/* Tags + schedule badges row — left aligned, never collides with icons */}
                    <div className="flex flex-wrap gap-1 items-center">
                        {(() => {
                            const scheds = scheduledPostsForOpp || [];
                            const activeScheds = scheds.filter(s => s.time > Date.now());
                            if (activeScheds.length === 0) return null;

                            // Group by exact scheduled time
                            const groups: Record<number, typeof activeScheds> = {};
                            activeScheds.forEach(s => {
                                if (!groups[s.time]) groups[s.time] = [];
                                groups[s.time].push(s);
                            });

                            return Object.entries(groups).map(([timeKey, items]) => {
                                const timeNum = Number(timeKey);
                                const timeStr = new Date(timeNum).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                                const displayTime = new Date(timeNum).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                const hKey = `${opp.id}_${timeNum}`;

                                return (
                                    <div key={timeNum} className="relative shrink-0">
                                        {/* Combined Badge Button */}
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setCancelHoverPost(prev => prev === hKey ? null : hKey);
                                            }}
                                            className={`flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded-lg border transition-all ${
                                                cancelHoverPost === hKey
                                                ? 'bg-muted border-border text-foreground shadow-sm'
                                                : 'bg-muted/60 border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                                            }`}
                                            title={`Scheduled at ${timeStr}`}
                                        >
                                            <div className="flex items-center gap-0.5">
                                                {items.map(item => {
                                                    const p = item.platform.toLowerCase();
                                                    if (p === 'telegram') return <TelegramBrandIcon key={p} className="w-3.5 h-3.5 text-primary shrink-0" />;
                                                    if (p === 'x' || p === 'twitter') return <XBrandIcon key={p} className="w-3.5 h-3.5 text-foreground dark:text-white shrink-0" />;
                                                    if (p === 'linkedin') return <LinkedInBrandIcon key={p} className="w-3.5 h-3.5 text-brand-linkedin shrink-0" />;
                                                    return <ClockIcon key={p} className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
                                                })}
                                            </div>
                                            <span className="font-bold text-xs tracking-tight">{displayTime}</span>
                                        </button>

                                        {/* Combined Cancel Hover Popover Card */}
                                        {cancelHoverPost === hKey && (
                                            <div
                                                className="absolute bottom-full left-0 mb-2 z-50 w-60 bg-card border border-border rounded-2xl shadow-2xl p-3 animate-in fade-in slide-in-from-bottom-2 duration-150"
                                                onClick={e => e.stopPropagation()}
                                            >
                                                <div className="flex items-center justify-between pb-1.5 border-b border-border/50 mb-2 pr-5">
                                                    <span className="text-xs font-bold text-foreground uppercase tracking-wider">Scheduled Posts</span>
                                                    <button 
                                                        onClick={() => setCancelHoverPost(null)}
                                                        className="absolute top-2 right-2 p-1 rounded-full hover:bg-muted text-muted-foreground transition-colors"
                                                    >
                                                        <XMarkIcon className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                                <div className="text-xs text-muted-foreground mb-1.5">
                                                    Time: <span className="font-bold text-foreground">{timeStr}</span>
                                                </div>

                                                <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                                                    {items.map(item => (
                                                        <div key={item.platform} className="flex items-center justify-between bg-muted/40 rounded-lg px-2 py-1.5 border border-border/30">
                                                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                                {item.platform === 'telegram' && <TelegramBrandIcon className="w-3 h-3 shrink-0" />}
                                                                {(item.platform === 'x' || item.platform === 'twitter') && <XBrandIcon className="w-3 h-3 shrink-0" />}
                                                                {item.platform === 'linkedin' && <LinkedInBrandIcon className="w-3 h-3 shrink-0" />}
                                                                <span>{PLATFORM_LABEL[item.platform as SendPlatform] || item.platform}</span>
                                                            </div>
                                                            <button
                                                                onClick={async () => {
                                                                    await onCancelSchedule(opp.id, item.platform as SendPlatform, item.jobId || '');
                                                                    const updated = (scheduledPostsForOpp || []).filter(s => s.time > Date.now() && s.platform !== item.platform);
                                                                    if (updated.filter(s => s.time === timeNum).length === 0) {
                                                                        setCancelHoverPost(null);
                                                                    }
                                                                }}
                                                                className="p-1 rounded text-error hover:bg-error/10 transition-colors shrink-0"
                                                                title="Cancel schedule"
                                                            >
                                                                <TrashIcon className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            });
                        })()}
                    </div>

                    {/* Copy icons with hover preview captions (only shown when card is selected) */}
                    {isActive && (
                        <div className="flex items-center gap-2 md:gap-3 shrink-0 animate-in fade-in duration-200" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => onCopy(formatSingleCaption(opp, 'whatsapp'), `wa_${opp.id}`)} className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title={formatSingleCaption(opp, 'whatsapp')}>
                                {copiedStates[`wa_${opp.id}`] ? <CheckIcon className="w-4 h-4 md:w-5 md:h-5 text-success" /> : <WhatsAppBrandIcon className="w-4 h-4 md:w-5 md:h-5" />}
                            </button>
                            <button onClick={() => onCopy(formatSingleCaption(opp, 'telegram'), `tg_${opp.id}`)} className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title={formatSingleCaption(opp, 'telegram')}>
                                {copiedStates[`tg_${opp.id}`] ? <CheckIcon className="w-4 h-4 md:w-5 md:h-5 text-success" /> : <TelegramBrandIcon className="w-4 h-4 md:w-5 md:h-5" />}
                            </button>
                            <button onClick={() => onCopy(formatSingleCaption(opp, 'twitter'), `tw_${opp.id}`)} className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title={formatSingleCaption(opp, 'twitter')}>
                                {copiedStates[`tw_${opp.id}`] ? <CheckIcon className="w-4 h-4 md:w-5 md:h-5 text-success" /> : <XBrandIcon className="w-4 h-4 md:w-5 md:h-5" />}
                            </button>
                            <button onClick={() => onCopy(formatSingleCaption(opp, 'linkedin'), `li_${opp.id}`)} className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title={formatSingleCaption(opp, 'linkedin')}>
                                {copiedStates[`li_${opp.id}`] ? <CheckIcon className="w-4 h-4 md:w-5 md:h-5 text-success" /> : <LinkedInBrandIcon className="w-4 h-4 md:w-5 md:h-5" />}
                            </button>
                            <button onClick={() => onCopy(getOpportunityUrl(opp), `link_${opp.id}`)} className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title={getOpportunityUrl(opp)}>
                                {copiedStates[`link_${opp.id}`] ? <CheckIcon className="w-4 h-4 md:w-5 md:h-5 text-success" /> : <LinkIcon className="w-4 h-4 md:w-5 md:h-5" />}
                            </button>
                            {isAdmin && (
                                <Link 
                                    href={`/admin/push${pushQuery}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="p-1.5 md:p-2 rounded-md bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
                                    title="Send Push Notification"
                                >
                                    <BellIcon className="w-4 h-4 md:w-5 md:h-5" />
                                </Link>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
