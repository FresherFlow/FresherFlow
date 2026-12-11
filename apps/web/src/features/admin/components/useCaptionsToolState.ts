import { useEffect, useRef, useState } from 'react';

import { Opportunity } from '@fresherflow/types';
import toast from 'react-hot-toast';
import { getErrorMessage } from '@/lib/utils/error';

// ─── Types ───────────────────────────────────────────────────────────────────
export type SendPlatform = 'telegram' | 'x' | 'linkedin';
export type SendStatus = 'idle' | 'sending' | 'sent' | 'error';
export type PlatformAvailability = Record<SendPlatform, boolean>;
export const PLATFORM_LABEL: Record<SendPlatform, string> = { telegram: 'Telegram', x: 'X / Twitter', linkedin: 'LinkedIn' };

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
