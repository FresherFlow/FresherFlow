'use client';

import { ArrowPathIcon, CheckIcon, ClipboardIcon } from '@heroicons/react/24/outline';
import { CheckCircleIcon } from '@heroicons/react/24/solid';

import { Opportunity } from '@fresherflow/types';
import { formatBulkCaption } from './captionsToolUtils';
import { LinkedInBrandIcon, TelegramBrandIcon, WhatsAppBrandIcon, XBrandIcon } from './CaptionsToolParts';
import type { PlatformAvailability, SendPlatform, SendStatus } from './useCaptionsToolState';

export type CaptionBulkPreviewPlatform = 'whatsapp' | 'telegram' | 'twitter' | 'linkedin';

export interface CaptionBulkPanelProps {
    opportunities: Opportunity[];
    selectedOppIds: string[];
    bulkPreviewPlatform: CaptionBulkPreviewPlatform;
    copiedStates: Record<string, boolean>;
    workerOnline: boolean;
    platforms: PlatformAvailability;
    sendStatuses: Record<string, SendStatus>;
    onBulkPreviewPlatformChange: (platform: CaptionBulkPreviewPlatform) => void;
    onCopy: (text: string, key: string) => Promise<void>;
    onSendCaption: (platform: SendPlatform, text: string, key: string) => Promise<void>;
}

// Desktop bulk panel extracted verbatim from CaptionsTool. The parent
// keeps bulkPreviewPlatform, selection, worker/platform and send-status
// state (via useCaptionsToolState) and arrive here as props; the
// formatBulkCaption previews/copy text and the bulk_send_telegram
// blast-send IIFE stay as implemented.
export function CaptionBulkPanel({ opportunities, selectedOppIds, bulkPreviewPlatform, copiedStates, workerOnline, platforms, sendStatuses, onBulkPreviewPlatformChange, onCopy, onSendCaption }: CaptionBulkPanelProps) {
    return (
        <div className="rounded-2xl border border-border bg-surface-warm dark:bg-card p-4 shadow-sm space-y-3 flex flex-col">
            {/* Bulk Job Updates — with blast send */}
            <div className="flex items-center justify-between border-b border-border pb-2">
                <div>
                    <h3 className="text-sm font-bold text-foreground">{"Today's Bulk Job Updates"}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Selected: <span className="font-semibold text-foreground">{selectedOppIds.length} job(s)</span>
                    </p>
                </div>
                <button
                    disabled={selectedOppIds.length === 0}
                    onClick={() => onCopy(formatBulkCaption(opportunities, selectedOppIds, bulkPreviewPlatform), 'bulk')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold transition-all duration-200 shadow-sm"
                >
                    {copiedStates['bulk'] ? <><CheckIcon className="h-3.5 w-3.5" /> Copied</> : <><ClipboardIcon className="h-3.5 w-3.5" /> Copy Bulk</>}
                </button>
            </div>
            <div className="flex gap-2 h-48">
                <div className="flex-1 bg-muted/20 border border-border rounded-xl p-3 text-xs font-mono whitespace-pre-wrap break-words overflow-y-auto select-text">
                    {selectedOppIds.length > 0 ? formatBulkCaption(opportunities, selectedOppIds, bulkPreviewPlatform) : <span className="text-muted-foreground/50">Check boxes next to jobs on the left to generate bulk captions.</span>}
                </div>
                <div className="flex flex-col gap-1.5 bg-muted/30 border border-border rounded-xl p-1.5 justify-center">
                    {([
                        { p: 'whatsapp' as CaptionBulkPreviewPlatform, icon: <WhatsAppBrandIcon className="w-4 h-4" /> },
                        { p: 'telegram' as CaptionBulkPreviewPlatform, icon: <TelegramBrandIcon className="w-4 h-4" /> },
                        { p: 'twitter' as CaptionBulkPreviewPlatform, icon: <XBrandIcon className="w-4 h-4" /> },
                        { p: 'linkedin' as CaptionBulkPreviewPlatform, icon: <LinkedInBrandIcon className="w-4 h-4" /> },
                    ]).map(({ p, icon }) => (
                        <button
                            key={p}
                            onClick={() => onBulkPreviewPlatformChange(p)}
                            className={`p-2 rounded-lg transition-all ${bulkPreviewPlatform === p ? 'bg-surface-warm dark:bg-card shadow-sm text-foreground border border-border' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent'}`}
                            title={`Preview for ${p}`}
                        >
                            {icon}
                        </button>
                    ))}
                </div>
            </div>

            {/* Publish Bulk to Telegram */}
            {workerOnline && (
                <div className="pt-2 border-t border-border">
                    {(() => {
                        const sKey = `bulk_send_telegram`;
                        const status = sendStatuses[sKey];
                        const isSent = status === 'sent';
                        const sending = status === 'sending';
                        
                        const publishBulkToTg = async () => {
                            const text = formatBulkCaption(opportunities, selectedOppIds, bulkPreviewPlatform, 'telegram');
                            await onSendCaption('telegram', text, sKey);
                        };

                        return (
                            <button
                                disabled={!platforms.telegram || sending || selectedOppIds.length === 0}
                                onClick={publishBulkToTg}
                                className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm ${
                                    isSent ? 'bg-success/10 border border-success/30 text-success'
                                    : 'bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-md'
                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                            >
                                {sending
                                    ? <><ArrowPathIcon className="w-4 h-4 animate-spin" /> Publishing to TG…</>
                                    : isSent
                                    ? <><CheckCircleIcon className="w-4 h-4" /> Published to TG</>
                                    : <><TelegramBrandIcon className="w-4 h-4" /> Publish Bulk to TG</>}
                            </button>
                        );
                    })()}
                </div>
            )}
        </div>
    );
}
