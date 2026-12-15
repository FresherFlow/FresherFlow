'use client';

import type { ReactNode } from 'react';
import { ArrowPathIcon, SignalIcon, SignalSlashIcon, SparklesIcon } from '@heroicons/react/24/outline';

import { formatUptime } from './captionsToolUtils';

export interface CaptionHeaderProps {
    statusLoading: boolean;
    workerOnline: boolean;
    workerUptime: number | null;
    onRefresh: () => void;
    isAdmin: boolean;
    themeSwitcher: ReactNode;
}

export function CaptionHeader({
    statusLoading,
    workerOnline,
    workerUptime,
    onRefresh,
    isAdmin,
    themeSwitcher,
}: CaptionHeaderProps) {
    return (
        <div className="border-b border-border pb-3 shrink-0 flex items-start justify-between gap-4">
            <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                    <SparklesIcon className="h-5 w-5 text-primary" />
                    Social Captions Generator
                </h1>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <p className="text-xs text-muted-foreground">
                        Generate &amp; send captions to Telegram, X, LinkedIn.
                    </p>
                    {/* Inline worker status */}
                    <span className="flex items-center gap-1 text-xs font-medium">
                        {statusLoading
                            ? <ArrowPathIcon className="w-3 h-3 animate-spin text-muted-foreground" />
                            : workerOnline
                            ? <SignalIcon className="w-3 h-3 text-success" />
                            : <SignalSlashIcon className="w-3 h-3 text-error" />}
                        <span className={workerOnline ? 'text-success dark:text-success' : 'text-muted-foreground'}>
                            {statusLoading ? 'checking…' : workerOnline ? `worker online${workerUptime ? ` · ${formatUptime(workerUptime)}` : ''}` : 'worker offline'}
                        </span>
                        <button onClick={onRefresh} className="text-muted-foreground hover:text-foreground" title="Refresh">
                            <ArrowPathIcon className="w-2.5 h-2.5" />
                        </button>
                    </span>
                </div>
            </div>
            {!isAdmin && (
                <div className="shrink-0 pt-0.5">
                    {themeSwitcher}
                </div>
            )}
        </div>
    );
}
