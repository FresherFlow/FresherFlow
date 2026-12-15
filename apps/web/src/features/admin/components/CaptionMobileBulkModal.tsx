'use client';

import { ArrowPathIcon, CheckIcon, ClipboardIcon } from '@heroicons/react/24/outline';
import { CheckCircleIcon } from '@heroicons/react/24/solid';

import { Opportunity } from '@fresherflow/types';
import { formatBulkCaption } from './captionsToolUtils';
import { TelegramBrandIcon } from './CaptionsToolParts';
import type { CaptionBulkPreviewPlatform } from './CaptionBulkPanel';
import type { PlatformAvailability, SendPlatform, SendStatus } from './useCaptionsToolState';

export interface CaptionMobileBulkModalProps {
    opportunities: Opportunity[];
    selectedOppIds: string[];
    bulkPreviewPlatform: CaptionBulkPreviewPlatform;
    copiedStates: Record<string, boolean>;
    workerOnline: boolean;
    platforms: PlatformAvailability;
    sendStatuses: Record<string, SendStatus>;
    onCopy: (text: string, key: string) => Promise<void>;
    onSendCaption: (platform: SendPlatform, text: string, key: string) => Promise<void>;
    onClose: () => void;
}

// Mobile bulk modal extracted verbatim from CaptionsTool. The parent
// keeps isBulkModalOpen, bulkPreviewPlatform, selection, worker/platform
// and send-status state (via useCaptionsToolState) and passes them here
// as props; the backdrop close, the bulk_m copy button and the
// bulk_send_telegram blast-send IIFE stay as implemented.
export function CaptionMobileBulkModal({ opportunities, selectedOppIds, bulkPreviewPlatform, copiedStates, workerOnline, platforms, sendStatuses, onCopy, onSendCaption, onClose }: CaptionMobileBulkModalProps) {
    return (
        <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end justify-center lg:hidden"
            onClick={() => onClose()}
        >
            <div
                className="bg-surface-warm dark:bg-card w-full max-w-md rounded-t-3xl p-5 space-y-3 animate-in slide-in-from-bottom duration-300 shadow-2xl border-t border-border"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between pb-3 border-b border-border">
                    <div>
                        <h3 className="text-sm font-bold text-foreground">Bulk Job Updates</h3>
                        <p className="text-xs text-muted-foreground mt-0.5">Selected: <span className="font-semibold text-foreground">{selectedOppIds.length} job(s)</span></p>
                    </div>
                    <button
                        onClick={() => onCopy(formatBulkCaption(opportunities, selectedOppIds, bulkPreviewPlatform), 'bulk_m')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted hover:bg-muted/80 border border-border text-xs font-semibold"
                    >
                        {copiedStates['bulk_m'] ? <><CheckIcon className="h-3.5 w-3.5 text-success" /> Copied</> : <><ClipboardIcon className="h-3.5 w-3.5" /> Copy</>}
                    </button>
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
                                    className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold transition-all shadow-sm ${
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

                <button
                    onClick={() => onClose()}
                    className="w-full py-2.5 rounded-xl border border-border bg-muted hover:bg-muted/80 text-xs font-semibold"
                >
                    Close
                </button>
            </div>
        </div>
    );
}
