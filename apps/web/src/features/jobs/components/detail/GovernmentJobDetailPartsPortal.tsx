'use client';

import React from 'react';
import type { ActionType, User } from '@fresherflow/types';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import AcademicCapIcon from '@heroicons/react/24/outline/AcademicCapIcon';
import ArrowTopRightOnSquareIcon from '@heroicons/react/24/outline/ArrowTopRightOnSquareIcon';
import BookmarkIcon from '@heroicons/react/24/outline/BookmarkIcon';
import { BookmarkIcon as BookmarkSolidIcon } from '@heroicons/react/24/solid';
import CheckCircleIcon from '@heroicons/react/24/outline/CheckCircleIcon';
import ClipboardDocumentCheckIcon from '@heroicons/react/24/outline/ClipboardDocumentCheckIcon';
import ClockIcon from '@heroicons/react/24/outline/ClockIcon';
import DocumentTextIcon from '@heroicons/react/24/outline/DocumentTextIcon';
import GlobeAltIcon from '@heroicons/react/24/outline/GlobeAltIcon';
import LinkIcon from '@heroicons/react/24/outline/LinkIcon';
import ShareIcon from '@heroicons/react/24/outline/ShareIcon';
import type { GovernmentDetailsView } from './governmentJobDetailUtils';
// Important links portal (phase-aware CTA + link rows + save/share/copy + tracker)
export interface GovernmentApplyPortalTracker {
    options: Array<{ key: ActionType; label: string }>;
    currentAction: ActionType | null;
    isUpdatingAction: boolean;
    onSetAction: (actionType: ActionType) => void;
}

export interface GovernmentApplyPortalProps {
    details: GovernmentDetailsView;
    applyLink?: string | null;
    hasApplyLink: boolean;
    listingState: string;
    onApply: () => void;
    isSaved: boolean;
    onToggleSave: () => void;
    onShare: () => void;
    onCopyLink: () => void;
    isMounted: boolean;
    user: User | null;
    tracker: GovernmentApplyPortalTracker;
}

export const GovernmentApplyPortal = ({
    details,
    applyLink,
    hasApplyLink,
    listingState,
    onApply,
    isSaved,
    onToggleSave,
    onShare,
    onCopyLink,
    isMounted,
    user,
    tracker,
}: GovernmentApplyPortalProps) => {
    const { options: trackerOptions, currentAction, isUpdatingAction, onSetAction: handleSetAction } = tracker;

    // Guests are handled by the handler itself: it opens the auth modal and
    // replays the intent on return. No toast here, that would double-prompt.
    const handleSaveClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        void onToggleSave();
    };

    const applicationStatus = details.applicationStatus as string | undefined;

    // Phase-aware primary CTA
    const renderPhaseCTA = () => {
        const base = 'w-full h-11 text-xs font-semibold uppercase tracking-widest flex items-center justify-center gap-2 shadow-sm rounded-lg border transition-colors';

        if (applicationStatus === 'ADMIT_CARD_RELEASED' && details.admitCardUrl) {
            return (
                <a href={details.admitCardUrl} target="_blank" rel="noopener noreferrer" className={`${base} bg-primary hover:bg-primary/90 text-primary-foreground border-transparent`}>
                     Download Admit Card
                    <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                </a>
            );
        }
        if (applicationStatus === 'ANSWER_KEY_RELEASED' && details.answerKeyUrl) {
            return (
                <a href={details.answerKeyUrl} target="_blank" rel="noopener noreferrer" className={`${base} bg-brand-discord hover:bg-brand-discord text-paper border-brand-discord`}>
                     View Answer Key
                    <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                </a>
            );
        }
        if (applicationStatus === 'RESULT_DECLARED' && details.resultUrl) {
            return (
                <a href={details.resultUrl} target="_blank" rel="noopener noreferrer" className={`${base} bg-warning hover:bg-warning text-paper border-warning`}>
                      View Result
                    <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                </a>
            );
        }
        if (['COUNSELLING', 'DOCUMENT_VERIFICATION'].includes(applicationStatus || '')) {
            return (
                <a href={details.officialWebsiteUrl || applyLink || '#'} target="_blank" rel="noopener noreferrer" className={`${base} bg-secondary hover:bg-secondary/80 text-secondary-foreground border-transparent`}>
                     Visit Official Portal
                    <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                </a>
            );
        }
        if (applicationStatus === 'UPCOMING') {
            return (
                <div className="w-full h-11 rounded-lg border border-signal-heat/30 bg-signal-heat/10 text-signal-heat dark:text-signal-heat flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider">
                    ⏰ Applications Not Started Yet
                </div>
            );
        }
        if (applicationStatus === 'CLOSED' || applicationStatus === 'CANCELLED' || applicationStatus === 'COMPLETED') {
            return (
                <div className="w-full h-11 rounded-lg border border-border bg-muted text-muted-foreground flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider">
                    Application Window Closed
                </div>
            );
        }
        // Default: show apply button if link available
        if (!hasApplyLink) return null;
        if (listingState === 'EXPIRED') {
            return (
                <div className="w-full h-11 rounded-lg border border-destructive/20 bg-destructive/5 text-destructive flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider cursor-not-allowed">
                    <ClockIcon className="w-4 h-4" />
                    Closed
                </div>
            );
        }
        return (
            <Button size="sm" onClick={onApply} className="w-full">
                Apply Online
                <ArrowTopRightOnSquareIcon className="w-4 h-4" />
            </Button>
        );
    };

    return (
        <div id="important-links" className="bg-card border-2 border-primary/20 rounded-xl overflow-hidden shadow-sm scroll-mt-24">
            <div className="bg-primary/5 border-b-2 border-primary/20 p-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-primary uppercase tracking-widest">Important Links</h3>
            </div>

            <div className="p-3 space-y-3">
                {/* Phase-aware primary CTA */}
                {renderPhaseCTA()}

                {/* Important Links List */}
                {(details.officialNotificationUrl || details.officialWebsiteUrl || details.notificationPdfUrl || details.admitCardUrl || details.resultUrl || details.answerKeyUrl || details.syllabusUrl || details.previousPapersUrl) && (
                    <div className="divide-y divide-border/50 border border-border rounded-lg overflow-hidden">
                        {/* Download Notification */}
                        {(details.notificationPdfUrl || details.officialNotificationUrl) && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Download Notice</span>
                                <a href={details.notificationPdfUrl || details.officialNotificationUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <DocumentTextIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* Download Admit Card */}
                        {details.admitCardUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Admit Card</span>
                                <a href={details.admitCardUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <ArrowTopRightOnSquareIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* Check Exam Result */}
                        {details.resultUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Exam Result</span>
                                <a href={details.resultUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <CheckCircleIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* View Answer Key */}
                        {details.answerKeyUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Answer Key</span>
                                <a href={details.answerKeyUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <ClipboardDocumentCheckIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* View Exam Syllabus */}
                        {details.syllabusUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Exam Syllabus</span>
                                <a href={details.syllabusUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <AcademicCapIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* Previous Question Papers */}
                        {details.previousPapersUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Previous Papers</span>
                                <a href={details.previousPapersUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <DocumentTextIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                        {/* Official Website */}
                        {details.officialWebsiteUrl && (
                            <div className="flex justify-between items-center p-2.5 gap-2 hover:bg-muted/10 transition-colors bg-card">
                                <span className="font-bold text-foreground text-xs sm:text-xs uppercase tracking-wider">Official Website</span>
                                <a href={details.officialWebsiteUrl} target="_blank" rel="noreferrer" className="text-primary font-bold text-xs uppercase hover:underline inline-flex items-center gap-1 bg-muted hover:bg-primary/20 transition-colors px-2 py-1 rounded">
                                    Click Here <GlobeAltIcon className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        )}
                    </div>
                )}

                {/* Share and Copy Links */}
                <div className="grid grid-cols-3 gap-2 pt-1 mt-4">
                    <button
                        type="button"
                        onClick={handleSaveClick}
                        aria-pressed={isSaved}
                        className={cn(
                            "flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-bold uppercase tracking-wider transition-colors",
                            isSaved
                                ? "border-border bg-accent text-accent-foreground"
                                : "border-border bg-muted/20 text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                    >
                        {isSaved ? <BookmarkSolidIcon className="w-3.5 h-3.5" /> : <BookmarkIcon className="w-3.5 h-3.5" />}
                        {isSaved ? 'Saved' : 'Save'}
                    </button>
                    <button
                        onClick={onShare}
                        className="flex items-center justify-center gap-1.5 h-9 rounded-lg border border-border bg-muted/20 text-muted-foreground hover:bg-muted hover:text-foreground text-xs font-bold uppercase tracking-wider transition-colors"
                    >
                        <ShareIcon className="w-3.5 h-3.5" />
                        Share
                    </button>
                    <button
                        onClick={onCopyLink}
                        className="flex items-center justify-center gap-1.5 h-9 rounded-lg border border-border bg-muted/20 text-muted-foreground hover:bg-muted hover:text-foreground text-xs font-bold uppercase tracking-wider transition-colors"
                    >
                        <LinkIcon className="w-3.5 h-3.5" />
                        Copy Link
                    </button>
                </div>

                {/* Progress Tracking */}
                {isMounted && user && (
                    <div className="space-y-2 pt-3 border-t border-border/50">
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Track Application</p>
                        <div className="grid grid-cols-2 gap-1.5">
                            {trackerOptions.map((option) => {
                                const isActive = currentAction === option.key;
                                return (
                                    <button
                                        key={option.key}
                                        onClick={() => handleSetAction(option.key)}
                                        disabled={isUpdatingAction}
                                        className={cn(
                                            "h-8 rounded text-xs font-bold uppercase tracking-wider transition-colors",
                                            isActive
                                                ? "bg-primary text-primary-foreground border border-primary"
                                                : "bg-muted/30 border border-border/60 text-muted-foreground hover:bg-muted",
                                            isUpdatingAction && "opacity-50 cursor-not-allowed"
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
