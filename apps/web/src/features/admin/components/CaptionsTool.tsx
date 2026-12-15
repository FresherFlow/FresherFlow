'use client';

import { useState } from 'react';
import {
    ClipboardIcon,
    CheckIcon,
    ChevronDownIcon,
    PaperAirplaneIcon,
    ArrowPathIcon,
    ExclamationTriangleIcon,
    ClockIcon,
    TrashIcon,
} from '@heroicons/react/24/outline';
import { CheckCircleIcon } from '@heroicons/react/24/solid';

import { adminApi } from '@/lib/api/admin';
import CompanyLogo from '@/features/companies/components/CompanyLogo';
import { useTheme } from '@/lib/providers/ThemeContext';
import { ThemeSwitcher } from '@/ui/ThemeSwitcher';
import {
    PROD_SITE_URL,
    formatSingleCaption,
    getBatchYearsText,
} from './captionsToolUtils';
import { LinkedInBrandIcon, TelegramBrandIcon, WhatsAppBrandIcon, XBrandIcon } from './CaptionsToolParts';
import { CaptionOpportunityList } from './CaptionOpportunityList';
import { CaptionSearchSelectBar } from './CaptionSearchSelectBar';
import { CaptionHeader } from './CaptionHeader';
import { CaptionMobileBulkFab } from './CaptionMobileBulkFab';
import { CaptionScheduleTimePickerModal } from './CaptionScheduleTimePickerModal';
import { CaptionBulkPanel } from './CaptionBulkPanel';
import { CaptionMobileBulkModal } from './CaptionMobileBulkModal';
import {
    useCaptionsToolState,
    executeMasterSend,
    getActiveSendTargets,
    getMasterSendKey,
    getMasterSendPlatformKey,
    getMobileMasterSendKey,
    getMobileMasterSendPlatformKey,
    type SendPlatform,
} from './useCaptionsToolState';
import { useCaptionSchedulePicker } from './useCaptionSchedulePicker';
import { useCaptionCopy } from './useCaptionCopy';
import { useCaptionSelection } from './useCaptionSelection';

type Platform = 'whatsapp' | 'telegram' | 'twitter' | 'linkedin';

export default function CaptionsTool({ isAdmin = false }: { isAdmin?: boolean }) {
    const { theme, toggleTheme } = useTheme();

    const {
        opportunities,
        loading,
        searchQuery,
        setSearchQuery,
        selectedOppIds,
        activeOppId,
        setActiveOppId,
        collapsedCategories,
        toggleCollapseCategory,
        filteredOpportunities,
        activeOpportunity,
        groupedOpportunities,
        sortedCategories,
        handleSelectAll,
        toggleSelectOpp,
        toggleSelectDateGroup,
    } = useCaptionSelection({ fetchBootstrapFeed: adminApi.getBootstrapFeed });
    const [isSingleModalOpen, setIsSingleModalOpen] = useState(false);
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);

    const [bulkPreviewPlatform, setBulkPreviewPlatform] = useState<Platform>('whatsapp');

    // ─── Schedule caption states ─────────────────────────────────────────────────────────────────────
    const {
        isScheduleActive,
        setIsScheduleActive,
        scheduledAt,
        scheduleDay,
        setScheduleDay,
        scheduleHour,
        setScheduleHour,
        scheduleMinute,
        setScheduleMinute,
        scheduleAmPm,
        setScheduleAmPm,
        isTimePickerOpen,
        setIsTimePickerOpen,
    } = useCaptionSchedulePicker();

    const {
        workerOnline,
        workerUptime,
        platforms,
        statusLoading,
        sendStatuses,
        setSendStatuses,
        scheduleStatuses,
        setScheduleStatuses,
        scheduledPosts,
        checkWorkerHealth,
        sendCaption,
        scheduleCaption,
        cancelSchedule,
    } = useCaptionsToolState({ activeOpportunity, isScheduleActive, scheduledAt });

    const { copiedStates, copyToClipboard } = useCaptionCopy();

    // The lock has been moved up to the parent page route.
    
    return (
        <div className="animate-in fade-in duration-500 text-foreground">
            {loading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3">
                    <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-muted-foreground animate-pulse">Fetching live opportunities from CDN...</span>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                    {/* Left: Feed opportunities selector */}
                    <div className="lg:col-span-2 h-screen sm:h-auto rounded-none sm:rounded-2xl border-y sm:border border-x-0 sm:border-border bg-surface-warm dark:bg-card p-3 sm:p-4 shadow-none sm:shadow-sm flex flex-col space-y-4 overflow-hidden">
                        <CaptionHeader
                            statusLoading={statusLoading}
                            workerOnline={workerOnline}
                            workerUptime={workerUptime}
                            onRefresh={() => { void checkWorkerHealth(); }}
                            isAdmin={isAdmin}
                            themeSwitcher={<ThemeSwitcher/>}
                        />

                        <CaptionSearchSelectBar
                            searchQuery={searchQuery}
                            onSearchQueryChange={setSearchQuery}
                            isAllFilteredSelected={selectedOppIds.length === filteredOpportunities.length}
                            onSelectAll={handleSelectAll}
                        />

                        <CaptionOpportunityList
                            groupedOpportunities={groupedOpportunities}
                            sortedCategories={sortedCategories}
                            collapsedCategories={collapsedCategories}
                            selectedOppIds={selectedOppIds}
                            activeOppId={activeOppId}
                            scheduledPosts={scheduledPosts}
                            copiedStates={copiedStates}
                            isAdmin={isAdmin}
                            onToggleCollapse={toggleCollapseCategory}
                            onToggleGroupSelect={toggleSelectDateGroup}
                            onActivate={setActiveOppId}
                            onActivateAndOpen={(oppId) => { setActiveOppId(oppId); setIsSingleModalOpen(true); }}
                            onToggleSelect={toggleSelectOpp}
                            onCopy={copyToClipboard}
                            onCancelSchedule={cancelSchedule}
                        />
                    </div>

                    {/* Right: Single preview + Bulk */}
                    <div className="hidden lg:block space-y-4">

                        {/* Active job — Publish Actions */}
                        {activeOpportunity && (
                            <div className="rounded-2xl border border-border bg-surface-warm dark:bg-card p-4 shadow-sm space-y-3">
                                <div className="space-y-3">
                                    <div className="flex items-center gap-3">
                                        <CompanyLogo
                                            companyName={activeOpportunity!.company}
                                            companyWebsite={activeOpportunity!.companyWebsite}
                                            companyLogoUrl={activeOpportunity!.companyLogoUrl}
                                            applyLink={activeOpportunity!.applyLink}
                                            className="w-10 h-10 shrink-0"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <h3 className="text-sm font-bold text-foreground leading-tight truncate">{activeOpportunity!.company}</h3>
                                            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{activeOpportunity!.title}</p>
                                        </div>
                                    </div>

                                    <div className="space-y-3 border-t border-border/50 pt-3">
                                        {/* Send / Schedule Tabs */}
                                        <div className="flex rounded-xl border border-border/80 overflow-hidden bg-background p-0.5 h-8 shrink-0">
                                            <button
                                                onClick={() => { setIsScheduleActive(false); setIsTimePickerOpen(false); }}
                                                className={`flex-1 text-xs font-bold rounded-lg transition-all ${
                                                    !isScheduleActive 
                                                    ? 'bg-primary text-primary-foreground shadow-sm' 
                                                    : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                                                }`}
                                            >
                                                Send Now
                                            </button>
                                            <button
                                                onClick={() => { setIsScheduleActive(true); }}
                                                className={`flex-1 text-xs font-bold rounded-lg transition-all ${
                                                    isScheduleActive 
                                                    ? 'bg-primary text-primary-foreground shadow-sm' 
                                                    : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                                                }`}
                                            >
                                                Schedule
                                            </button>
                                        </div>

                                        {/* Schedule time trigger — shows current time, click opens picker */}
                                        {workerOnline && isScheduleActive && (
                                            <div className="relative">
                                                <button
                                                    onClick={() => setIsTimePickerOpen(v => !v)}
                                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border transition-all text-xs font-semibold ${
                                                        isTimePickerOpen
                                                        ? 'border-primary/60 bg-primary/5 text-primary'
                                                        : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-1.5">
                                                        <ClockIcon className="w-3.5 h-3.5 shrink-0" />
                                                        <span>{new Date(scheduledAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                    </div>
                                                    <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${isTimePickerOpen ? 'rotate-180' : ''}`} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground text-center mb-1 shrink-0">
                                        {isScheduleActive ? 'Schedule to Platform' : 'Publish to Platform'}
                                    </p>

                                    {workerOnline ? (
                                        <div className="grid gap-2 shrink-0">
                                            {([
                                                { p: 'telegram' as SendPlatform, label: 'Telegram', icon: <TelegramBrandIcon className="w-4 h-4" /> },
                                                { p: 'x' as SendPlatform, label: 'X (Twitter)', icon: <XBrandIcon className="w-4 h-4" /> },
                                                { p: 'linkedin' as SendPlatform, label: 'LinkedIn', icon: <LinkedInBrandIcon className="w-4 h-4" /> },
                                            ]).map(({ p, label, icon }) => {
                                                const cap = formatSingleCaption(activeOpportunity!, p === 'x' ? 'twitter' : p);
                                                const sKey = isScheduleActive ? `sched_${p}_${activeOpportunity!.id}` : `panel_send_${p}_${activeOpportunity!.id}`;
                                                const status = isScheduleActive ? scheduleStatuses[sKey] : sendStatuses[sKey];
                                                const canSend = platforms[p];

                                                // Check if already scheduled for this platform
                                                const oppScheds = scheduledPosts[activeOpportunity!.id] || [];
                                                const existingSched = oppScheds.find(s => s.platform === p && s.time > Date.now());
                                                const isAlreadyScheduled = isScheduleActive && !!existingSched;

                                                if (isAlreadyScheduled) {
                                                    return (
                                                        <button
                                                            key={p}
                                                            onClick={() => cancelSchedule(activeOpportunity!.id, p, existingSched.jobId || '')}
                                                            className="flex items-center justify-between py-2 px-3 rounded-xl border border-error/30 bg-error/10 hover:bg-error/20 text-error transition-all shadow-sm"
                                                            title={`Cancel scheduled ${label} post`}
                                                        >
                                                            <div className="flex items-center gap-2.5">
                                                                {icon}
                                                                <span className="text-xs font-bold">{label}</span>
                                                                <span className="text-xs opacity-70">{new Date(existingSched.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                                                                <TrashIcon className="w-3.5 h-3.5" />
                                                                Cancel
                                                            </div>
                                                        </button>
                                                    );
                                                }
                                                
                                                return (
                                                    <button
                                                        key={p}
                                                        disabled={!canSend || status === 'sending'}
                                                        onClick={() => {
                                                            if (isScheduleActive) {
                                                                scheduleCaption(p, cap, sKey);
                                                            } else {
                                                                sendCaption(p, cap, sKey);
                                                            }
                                                        }}
                                                        className={`flex items-center justify-between py-2 px-3 rounded-xl border transition-all ${
                                                            !canSend ? 'border-border bg-muted/20 opacity-50 cursor-not-allowed'
                                                            : status === 'sent' ? 'border-success/30 bg-success/10 text-success shadow-sm'
                                                            : status === 'error' ? 'border-error/30 bg-error/10 text-error shadow-sm'
                                                            : 'border-border bg-surface-warm dark:bg-card hover:bg-muted/50 hover:border-primary/30 shadow-sm group'
                                                        }`}
                                                        title={!canSend ? 'Platform not configured' : isScheduleActive ? `Schedule to ${label}` : `Publish directly to ${label}`}
                                                    >
                                                        <div className="flex items-center gap-2.5">
                                                            {icon}
                                                            <span className="text-xs font-bold text-foreground">{label}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            {p === 'x' && cap.length > 280 && (
                                                                <span className="text-xs font-bold text-warning bg-warning/10 px-1.5 py-0.5 rounded-md">
                                                                    {cap.length}/280
                                                                </span>
                                                            )}
                                                            <span className={`text-xs font-semibold flex items-center gap-1 ${
                                                                !canSend ? 'text-muted-foreground' : 'text-primary opacity-80 group-hover:opacity-100'
                                                            }`}>
                                                                {status === 'sending' ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                                                    : status === 'sent' ? <CheckCircleIcon className="w-3.5 h-3.5 text-success" />
                                                                    : status === 'error' ? <ExclamationTriangleIcon className="w-3.5 h-3.5 text-error" />
                                                                    : isScheduleActive ? <ClockIcon className="w-3.5 h-3.5" />
                                                                    : <PaperAirplaneIcon className="w-3.5 h-3.5" />}
                                                                {!canSend ? 'Offline' : status === 'sent' ? 'Sent' : status === 'error' ? 'Retry' : status === 'sending' ? 'Sending…' : isScheduleActive ? 'Schedule' : 'Send'}
                                                            </span>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                            {(() => {
                                                const activeTargets = getActiveSendTargets(platforms);
                                                const masterKey = getMasterSendKey(isScheduleActive, activeOpportunity!.id);
                                                const masterStatus = isScheduleActive ? scheduleStatuses[masterKey] : sendStatuses[masterKey];
                                                const masterSending = masterStatus === 'sending';
                                                const masterSent = masterStatus === 'sent';

                                                return (
                                                    <button
                                                        disabled={activeTargets.length === 0 || masterSending}
                                                        onClick={() => executeMasterSend({
                                                            opportunity: activeOpportunity!,
                                                            formatCaption: formatSingleCaption,
                                                            activeTargets,
                                                            isScheduleActive,
                                                            masterKey,
                                                            buildPlatformKey: (p) => getMasterSendPlatformKey(isScheduleActive, activeOpportunity!.id, p),
                                                            setSendStatuses,
                                                            setScheduleStatuses,
                                                            sendCaption,
                                                            scheduleCaption,
                                                        })}
                                                        className={`w-full flex items-center justify-center gap-2 py-2 mt-1 rounded-xl text-xs font-bold transition-all shadow-sm ${
                                                            masterSent ? 'bg-success/10 border border-success/30 text-success'
                                                            : 'bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-md'
                                                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                                                    >
                                                        {masterSending
                                                            ? <><ArrowPathIcon className="w-4 h-4 animate-spin" /> {isScheduleActive ? 'Scheduling All…' : 'Publishing All…'}</>
                                                            : masterSent
                                                            ? <><CheckCircleIcon className="w-4 h-4" /> {isScheduleActive ? 'Scheduled to All' : 'Published to All'}</>
                                                            : <><PaperAirplaneIcon className="w-4 h-4" /> {isScheduleActive ? 'Schedule to All' : 'Publish to All'}</>}
                                                    </button>
                                                );
                                            })()}
                                        </div>
                                    ) : (
                                        <div className="py-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-muted/15">
                                            Worker offline. Cannot publish.
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        <CaptionBulkPanel
                            opportunities={opportunities}
                            selectedOppIds={selectedOppIds}
                            bulkPreviewPlatform={bulkPreviewPlatform}
                            copiedStates={copiedStates}
                            workerOnline={workerOnline}
                            platforms={platforms}
                            sendStatuses={sendStatuses}
                            onBulkPreviewPlatformChange={setBulkPreviewPlatform}
                            onCopy={copyToClipboard}
                            onSendCaption={sendCaption}
                        />
                    </div>
                </div>
            )}

            {/* Mobile FAB — bulk only */}
            <CaptionMobileBulkFab
                selectedCount={selectedOppIds.length}
                onOpen={() => setIsBulkModalOpen(true)}
            />

            {/* Mobile Single Caption Bottom Sheet */}
            {isSingleModalOpen && activeOpportunity! && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end justify-center lg:hidden"
                    onClick={() => setIsSingleModalOpen(false)}
                >
                    <div
                        className="bg-surface-warm dark:bg-card w-full max-w-md rounded-t-3xl p-5 space-y-3 animate-in slide-in-from-bottom duration-300 shadow-2xl border-t border-border"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center gap-3 pb-3 border-b border-border">
                            <CompanyLogo
                                companyName={activeOpportunity!.company}
                                companyWebsite={activeOpportunity!.companyWebsite}
                                companyLogoUrl={activeOpportunity!.companyLogoUrl}
                                applyLink={activeOpportunity!.applyLink}
                                className="w-9 h-9 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                                <h3 className="text-sm font-bold text-foreground truncate">{activeOpportunity!.company}</h3>
                                <p className="text-xs text-muted-foreground truncate">{activeOpportunity!.title}</p>
                            </div>
                            <button onClick={() => setIsSingleModalOpen(false)} className="p-1.5 rounded-lg bg-muted text-muted-foreground">
                                <CheckIcon className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Mobile Send / Schedule Tabs */}
                        {workerOnline && (
                            <div className="pb-3 border-b border-border space-y-2">
                                <div className="flex rounded-xl border border-border/80 overflow-hidden bg-background p-0.5 h-8">
                                    <button
                                        onClick={() => setIsScheduleActive(false)}
                                        className={`flex-1 text-xs font-bold rounded-lg transition-all ${
                                            !isScheduleActive 
                                            ? 'bg-primary text-primary-foreground shadow-sm' 
                                            : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                                        }`}
                                    >
                                        Send Now
                                    </button>
                                    <button
                                        onClick={() => setIsScheduleActive(true)}
                                        className={`flex-1 text-xs font-bold rounded-lg transition-all ${
                                            isScheduleActive 
                                            ? 'bg-primary text-primary-foreground shadow-sm' 
                                            : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                                        }`}
                                    >
                                        Schedule
                                    </button>
                                </div>

                                {isScheduleActive && (
                                    <div className="relative">
                                        <button
                                            onClick={() => setIsTimePickerOpen(v => !v)}
                                            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border transition-all text-xs font-semibold ${
                                                isTimePickerOpen
                                                ? 'border-primary/60 bg-primary/5 text-primary'
                                                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                            }`}
                                        >
                                            <div className="flex items-center gap-1.5">
                                                <ClockIcon className="w-3.5 h-3.5 shrink-0" />
                                                <span>{new Date(scheduledAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                            </div>
                                            <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${isTimePickerOpen ? 'rotate-180' : ''}`} />
                                        </button>
                                    </div>
                                )}

                            </div>
                        )}

                        {/* Per-platform rows */}
                        {([
                            { p: 'whatsapp' as const, label: 'WhatsApp', icon: <WhatsAppBrandIcon className="w-4 h-4" /> },
                            { p: 'telegram' as const, label: 'Telegram', icon: <TelegramBrandIcon className="w-4 h-4" />, sendP: 'telegram' as SendPlatform },
                            { p: 'twitter' as const, label: 'X / Twitter', icon: <XBrandIcon className="w-4 h-4" />, sendP: 'x' as SendPlatform },
                            { p: 'linkedin' as const, label: 'LinkedIn', icon: <LinkedInBrandIcon className="w-4 h-4" />, sendP: 'linkedin' as SendPlatform },
                        ] as { p: 'whatsapp'|'telegram'|'twitter'|'linkedin'; label: string; icon: React.ReactNode; sendP?: SendPlatform }[]).map(({ p, label, icon, sendP }) => {
                            const cap = formatSingleCaption(activeOpportunity!, p);
                            const copyKey = `mob_${p}_${activeOpportunity!.id}`;
                            const sKey = sendP ? (isScheduleActive ? `mob_sched_${sendP}_${activeOpportunity!.id}` : `mob_send_${sendP}_${activeOpportunity!.id}`) : '';
                            const status = sKey ? (isScheduleActive ? scheduleStatuses[sKey] : sendStatuses[sKey]) : undefined;
                            const canSend = workerOnline && sendP && platforms[sendP];

                            const oppScheds = scheduledPosts[activeOpportunity!.id] || [];
                            const existingSched = sendP ? oppScheds.find(s => s.platform === sendP && s.time > Date.now()) : undefined;
                            const isAlreadyScheduled = isScheduleActive && !!existingSched;

                            return (
                                <div key={p} className="flex items-center gap-3 py-2 border-b border-border/40 last:border-0">
                                    <span className="shrink-0">{icon}</span>
                                    <span className="flex-1 text-xs font-medium text-muted-foreground">{label}</span>
                                    <button
                                        onClick={() => copyToClipboard(cap, copyKey)}
                                        className="p-2 rounded-xl bg-muted/50 hover:bg-muted text-muted-foreground transition-colors"
                                        title={`Copy ${label}`}
                                    >
                                        {copiedStates[copyKey] ? <CheckIcon className="w-4 h-4 text-success" /> : <ClipboardIcon className="w-4 h-4" />}
                                    </button>
                                    {canSend && (
                                        isAlreadyScheduled ? (
                                            <button
                                                onClick={() => cancelSchedule(activeOpportunity!.id, sendP!, existingSched.jobId || '')}
                                                className="flex items-center justify-center p-2 rounded-xl text-xs font-semibold bg-error/10 hover:bg-error/20 text-error px-3 transition-all"
                                                title={`Cancel scheduled ${label} post`}
                                            >
                                                <TrashIcon className="w-3.5 h-3.5 mr-1" />
                                                Cancel
                                            </button>
                                        ) : (
                                            <button
                                                disabled={status === 'sending'}
                                                onClick={() => {
                                                    if (isScheduleActive) {
                                                        scheduleCaption(sendP!, cap, sKey);
                                                    } else {
                                                        sendCaption(sendP!, cap, sKey);
                                                    }
                                                }}
                                                className={`flex items-center justify-center p-2 rounded-xl text-xs font-semibold transition-all ${
                                                    status === 'sent' ? 'bg-success/10 text-success px-3'
                                                    : status === 'error' ? 'bg-error/10 text-error px-3'
                                                    : 'bg-primary text-primary-foreground hover:bg-primary/90'
                                                } disabled:opacity-60`}
                                                title={isScheduleActive ? 'Schedule post' : 'Send to platform'}
                                            >
                                                {status === 'sending' ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                                    : status === 'sent' ? <CheckCircleIcon className="w-3.5 h-3.5 text-success" />
                                                    : status === 'error' ? <ExclamationTriangleIcon className="w-3.5 h-3.5 text-error" />
                                                    : isScheduleActive ? <ClockIcon className="w-3.5 h-3.5 text-primary-foreground" />
                                                    : <PaperAirplaneIcon className="w-3.5 h-3.5 text-primary-foreground" />}
                                                {status === 'sent' ? <span className="ml-1">Sent</span> : status === 'error' ? <span className="ml-1">Retry</span> : null}
                                            </button>
                                        )
                                    )}
                                </div>
                            );
                        })}
                        
                        {/* Master Publish All Button for Mobile */}
                        {!isScheduleActive && (() => {
                            const activeTargets = getActiveSendTargets(platforms);
                            const masterKey = getMobileMasterSendKey(activeOpportunity!.id);
                            const masterStatus = sendStatuses[masterKey];
                            const masterSending = masterStatus === 'sending';
                            const masterSent = masterStatus === 'sent';

                            return workerOnline && (
                                <button
                                    disabled={activeTargets.length === 0 || masterSending}
                                    onClick={() => executeMasterSend({
                                        opportunity: activeOpportunity!,
                                        formatCaption: formatSingleCaption,
                                        activeTargets,
                                        isScheduleActive,
                                        masterKey,
                                        buildPlatformKey: (p) => getMobileMasterSendPlatformKey(activeOpportunity!.id, p),
                                        setSendStatuses,
                                        setScheduleStatuses,
                                        sendCaption,
                                        scheduleCaption,
                                    })}
                                    className={`w-full flex items-center justify-center gap-2 py-3 mt-2 rounded-xl text-xs font-bold transition-all shadow-sm ${
                                        masterSent ? 'bg-success/10 border border-success/30 text-success'
                                        : 'bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-md'
                                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                                >
                                    {masterSending
                                        ? <><ArrowPathIcon className="w-4 h-4 animate-spin" /> Publishing All…</>
                                        : masterSent
                                        ? <><CheckCircleIcon className="w-4 h-4" /> Published to All</>
                                        : <><PaperAirplaneIcon className="w-4 h-4" /> Publish to All</>}
                                </button>
                            );
                        })()}

                    </div>
                </div>
            )}

            {/* Mobile Bulk Caption Modal */}
            {isBulkModalOpen && (
                <CaptionMobileBulkModal
                    opportunities={opportunities}
                    selectedOppIds={selectedOppIds}
                    bulkPreviewPlatform={bulkPreviewPlatform}
                    copiedStates={copiedStates}
                    workerOnline={workerOnline}
                    platforms={platforms}
                    sendStatuses={sendStatuses}
                    onCopy={copyToClipboard}
                    onSendCaption={sendCaption}
                    onClose={() => setIsBulkModalOpen(false)}
                />
            )}






            {/* Center-screen Global Time Picker Modal */}
            {isTimePickerOpen && (
                <CaptionScheduleTimePickerModal
                    scheduledAt={scheduledAt}
                    scheduleDay={scheduleDay}
                    scheduleHour={scheduleHour}
                    scheduleMinute={scheduleMinute}
                    scheduleAmPm={scheduleAmPm}
                    onClose={() => setIsTimePickerOpen(false)}
                    onScheduleDayChange={setScheduleDay}
                    onScheduleHourChange={setScheduleHour}
                    onScheduleMinuteChange={setScheduleMinute}
                    onScheduleAmPmChange={setScheduleAmPm}
                />
            )}

        </div>
    );
}


