import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { Opportunity } from '@fresherflow/types';
import toast from 'react-hot-toast';
import { getErrorMessage } from '@/lib/utils/error';

// ─── Types ───────────────────────────────────────────────────────────────────
export type SendPlatform = 'telegram' | 'x' | 'linkedin';
export type SendStatus = 'idle' | 'sending' | 'sent' | 'error';
export type PlatformAvailability = Record<SendPlatform, boolean>;
export const PLATFORM_LABEL: Record<SendPlatform, string> = { telegram: 'Telegram', x: 'X / Twitter', linkedin: 'LinkedIn' };

// ─── Master send (publish/schedule to all platforms) ─────────────────────────
// Extracted verbatim from the CaptionsTool desktop preview pane IIFE (and the
// mobile publish-all IIFE, which is the same logic with the mob_ keys). The
// caller supplies the opportunity, caption formatter, active targets, the
// master/per-platform status keys, both status setters, and the hook's
// sendCaption/scheduleCaption; this module owns only the orchestration:
// early-return on no targets, master sending, Promise.allSettled per platform
// (partial failures never abort and there is no master error state), then
// master sent -> idle after 4000ms. Per-platform statuses/timings stay with
// sendCaption/scheduleCaption below.

/** Matches formatSingleCaption's signature in captionsToolUtils. */
export type MasterCaptionFormatter = (
    opportunity: Opportunity,
    platform: 'whatsapp' | 'telegram' | 'twitter' | 'linkedin',
) => string;

export interface ExecuteMasterSendArgs {
    opportunity: Opportunity;
    formatCaption: MasterCaptionFormatter;
    activeTargets: SendPlatform[];
    isScheduleActive: boolean;
    masterKey: string;
    buildPlatformKey: (platform: SendPlatform) => string;
    setSendStatuses: Dispatch<SetStateAction<Record<string, SendStatus>>>;
    setScheduleStatuses: Dispatch<SetStateAction<Record<string, SendStatus>>>;
    sendCaption: (platform: SendPlatform, text: string, key: string) => Promise<void>;
    scheduleCaption: (platform: SendPlatform, text: string, key: string) => Promise<void>;
}

export const getActiveSendTargets = (platforms: PlatformAvailability): SendPlatform[] =>
    (['telegram', 'x', 'linkedin'] as SendPlatform[]).filter((p) => platforms[p]);

export const getMasterSendKey = (isScheduleActive: boolean, opportunityId: string) =>
    isScheduleActive ? `master_schedule_${opportunityId}` : `master_publish_${opportunityId}`;

export const getMobileMasterSendKey = (opportunityId: string) => `mob_master_publish_${opportunityId}`;

export const getMasterSendPlatformKey = (isScheduleActive: boolean, opportunityId: string, platform: SendPlatform) =>
    isScheduleActive ? `sched_${platform}_${opportunityId}` : `panel_send_${platform}_${opportunityId}`;

export const getMobileMasterSendPlatformKey = (opportunityId: string, platform: SendPlatform) =>
    `mob_send_${platform}_${opportunityId}`;

export async function executeMasterSend({
    opportunity,
    formatCaption,
    activeTargets,
    isScheduleActive,
    masterKey,
    buildPlatformKey,
    setSendStatuses,
    setScheduleStatuses,
    sendCaption,
    scheduleCaption,
}: ExecuteMasterSendArgs): Promise<void> {
    if (activeTargets.length === 0) return;
    const setMasterStatus = isScheduleActive ? setScheduleStatuses : setSendStatuses;
    const sendToPlatform = isScheduleActive ? scheduleCaption : sendCaption;
    setMasterStatus((prev) => ({ ...prev, [masterKey]: 'sending' }));
    await Promise.allSettled(activeTargets.map((p) => {
        const text = formatCaption(opportunity, p === 'x' ? 'twitter' : p);
        return sendToPlatform(p, text, buildPlatformKey(p));
    }));
    setMasterStatus((prev) => ({ ...prev, [masterKey]: 'sent' }));
    setTimeout(() => setMasterStatus((prev) => ({ ...prev, [masterKey]: 'idle' })), 4000);
}

export interface UseCaptionsToolStateArgs {
    activeOpportunity: Pick<Opportunity, 'id'> | null;
    isScheduleActive: boolean;
    scheduledAt: string;
}

/**
 * Worker health, direct-send, and scheduled-post state/logic extracted
 * verbatim from CaptionsTool. The schedule time-picker state
 * (scheduleDay/Hour/Minute/AmPm, scheduledAt derivation, picker visibility)
 * lives in useCaptionSchedulePicker, composed beside this hook by the
 * component; this hook receives isScheduleActive/scheduledAt/
 * activeOpportunity as arguments.
 */
export function useCaptionsToolState({ activeOpportunity, isScheduleActive, scheduledAt }: UseCaptionsToolStateArgs) {
    // Worker + platform send state
    const [workerOnline, setWorkerOnline] = useState<boolean>(false);
    const [workerUptime, setWorkerUptime] = useState<number | null>(null);
    const [platforms, setPlatforms] = useState<PlatformAvailability>({ telegram: false, x: false, linkedin: false });
    const [statusLoading, setStatusLoading] = useState(true);
    const [sendStatuses, setSendStatuses] = useState<Record<string, SendStatus>>({});
    const healthIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // ─── Local state to persist scheduled posts ────────────────────────────────
    const [scheduledPosts, setScheduledPosts] = useState<Record<string, { platform: string; time: number; jobId?: string }[]>>(() => {
        if (typeof window === 'undefined') return {};
        try {
            return JSON.parse(localStorage.getItem('captions_scheduled_posts') || '{}');
        } catch {
            return {};
        }
    });

    // ─── Worker health ────────────────────────────────────────────────────────
    const checkWorkerHealth = async () => {
        try {
            const [healthRes, platRes] = await Promise.all([
                fetch('/api/admin/social/worker-health'),
                fetch('/api/admin/social/platforms'),
            ]);
            const health = await healthRes.json() as { online: boolean; uptime?: number | null };
            const plat = await platRes.json() as PlatformAvailability;
            setWorkerOnline(health.online);
            setWorkerUptime(health.uptime ?? null);
            setPlatforms(plat);
        } catch {
            setWorkerOnline(false);
        } finally {
            setStatusLoading(false);
        }
    };

    useEffect(() => {
        void checkWorkerHealth();
        healthIntervalRef.current = setInterval(() => { void checkWorkerHealth(); }, 300_000);
        return () => { if (healthIntervalRef.current) clearInterval(healthIntervalRef.current); };
    }, []);
    // ─── Send caption ─────────────────────────────────────────────────────────
    const sendCaption = async (platform: SendPlatform, text: string, key: string) => {
        setSendStatuses(prev => ({ ...prev, [key]: 'sending' }));
        try {
            const res = await fetch('/api/admin/social/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ platform, text }),
            });
            const data = await res.json() as { ok?: boolean; error?: string };
            if (!res.ok || !data.ok) throw new Error(data.error ?? 'Send failed');
            setSendStatuses(prev => ({ ...prev, [key]: 'sent' }));
            toast.success(`Sent to ${PLATFORM_LABEL[platform]}!`);
            setTimeout(() => setSendStatuses(prev => ({ ...prev, [key]: 'idle' })), 4000);
        } catch (err: unknown) {
            const msg = getErrorMessage(err);
            setSendStatuses(prev => ({ ...prev, [key]: 'error' }));
            toast.error(`${PLATFORM_LABEL[platform]} failed: ${msg}`);
            setTimeout(() => setSendStatuses(prev => ({ ...prev, [key]: 'idle' })), 5000);
        }
    };
    // ─── Schedule caption statuses ─────────────────────────────────────────────
    const [scheduleStatuses, setScheduleStatuses] = useState<Record<string, SendStatus>>({});

    const scheduleCaption = async (platform: SendPlatform, text: string, key: string) => {
        if (!isScheduleActive || !scheduledAt) { toast.error('Pick a date/time first'); return; }
        const timeMs = new Date(scheduledAt).getTime();
        setScheduleStatuses(prev => ({ ...prev, [key]: 'sending' }));
        try {
            const res = await fetch('/api/admin/social/schedule', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ platform, text, scheduledAt: timeMs }),
            });
            const data = await res.json() as { ok?: boolean; error?: string; jobId?: string };
            if (!res.ok || !data.ok) throw new Error(data.error ?? 'Schedule failed');
            setScheduleStatuses(prev => ({ ...prev, [key]: 'sent' }));
            
            // Persist the scheduled post in state and localStorage with its jobId
            setScheduledPosts(prev => {
                const updated = { ...prev };
                const oppId = activeOpportunity!.id;
                const platformList = updated[oppId] || [];
                const filtered = platformList.filter(item => item.platform !== platform);
                updated[oppId] = [...filtered, { platform, time: timeMs, jobId: data.jobId || '' }];
                localStorage.setItem('captions_scheduled_posts', JSON.stringify(updated));
                return updated;
            });

            toast.success(`Scheduled to ${PLATFORM_LABEL[platform]}!`);
            setTimeout(() => setScheduleStatuses(prev => ({ ...prev, [key]: 'idle' })), 4000);
        } catch (err: unknown) {
            const msg = getErrorMessage(err);
            setScheduleStatuses(prev => ({ ...prev, [key]: 'error' }));
            toast.error(`Schedule failed: ${msg}`);
            setTimeout(() => setScheduleStatuses(prev => ({ ...prev, [key]: 'idle' })), 5000);
        }
    };

    const cancelSchedule = async (oppId: string, platform: string, jobId: string) => {
        if (!jobId || jobId.trim() === '') {
            setScheduledPosts(prev => {
                const updated = { ...prev };
                const list = updated[oppId] || [];
                updated[oppId] = list.filter(item => item.platform !== platform);
                localStorage.setItem('captions_scheduled_posts', JSON.stringify(updated));
                return updated;
            });
            toast.success(`Cancelled schedule for ${PLATFORM_LABEL[platform as SendPlatform] || platform}`);
            return;
        }
        try {
            const res = await fetch('/api/admin/social/schedule', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jobId }),
            });
            const data = await res.json() as { ok?: boolean; error?: string };
            if (!res.ok || !data.ok) throw new Error(data.error ?? 'Cancel failed');
            
            setScheduledPosts(prev => {
                const updated = { ...prev };
                const list = updated[oppId] || [];
                updated[oppId] = list.filter(item => item.platform !== platform);
                localStorage.setItem('captions_scheduled_posts', JSON.stringify(updated));
                return updated;
            });
            toast.success(`Cancelled schedule for ${PLATFORM_LABEL[platform as SendPlatform] || platform}`);
        } catch (err: unknown) {
            const msg = getErrorMessage(err);
            toast.error(`Could not cancel: ${msg}`);
        }
    };

    return {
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
    };
}
