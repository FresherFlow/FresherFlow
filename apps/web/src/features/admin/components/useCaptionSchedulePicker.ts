import { useEffect, useState } from 'react';

import { getHourOptions, getMinOptions } from './captionsToolUtils';

/**
 * Schedule time-picker state/logic extracted verbatim from CaptionsTool.
 * Self-contained: no external state is read, only the pure day/hour/minute
 * helpers from captionsToolUtils. The component composes this hook beside
 * useCaptionsToolState and feeds isScheduleActive/scheduledAt into it.
 * The scheduled-post hover card (cancelHoverPost) stays in the component:
 * its click-outside effect targets .schedule-badge-container, not the
 * time picker (which closes via its backdrop onClick).
 */
export function useCaptionSchedulePicker() {
    // ─── Schedule caption states ───────────────────────────────────────────────
    const [isScheduleActive, setIsScheduleActive] = useState(false);
    const [scheduledAt, setScheduledAt] = useState('');
    const [scheduleDay, setScheduleDay] = useState<'today' | 'tomorrow' | string>('today');
    const [scheduleHour, setScheduleHour] = useState('09');
    const [scheduleMinute, setScheduleMinute] = useState('00');
    const [scheduleAmPm, setScheduleAmPm] = useState<'AM' | 'PM'>('AM');
    const [isTimePickerOpen, setIsTimePickerOpen] = useState(false);

    // Auto-initialize default time on load
    useEffect(() => {
        const now = new Date();
        let nextHour = now.getHours() + 1;
        let ampm: 'AM' | 'PM' = 'AM';

        if (nextHour >= 24) {
            setScheduleDay('tomorrow');
            nextHour = 9;
            ampm = 'AM';
        } else {
            if (nextHour >= 12) {
                ampm = 'PM';
                if (nextHour > 12) nextHour -= 12;
            } else if (nextHour === 0) {
                nextHour = 12;
            }
        }
        setScheduleHour(String(nextHour).padStart(2, '0'));
        setScheduleMinute('00');
        setScheduleAmPm(ampm);
    }, []);

    // Effect to validate and adjust selected schedule time automatically
    useEffect(() => {
        const now = new Date();
        const cur24 = now.getHours();
        const curIsPM = cur24 >= 12;

        if (scheduleDay === 'today') {
            // 1. Check AM/PM
            const validAmPm = curIsPM ? 'PM' : scheduleAmPm;
            if (scheduleAmPm !== validAmPm) {
                setScheduleAmPm(validAmPm);
                return;
            }

            // 2. Check Hour
            const validHours = getHourOptions(scheduleDay, scheduleAmPm);
            if (validHours.length > 0 && !validHours.includes(scheduleHour)) {
                setScheduleHour(validHours[0]);
                return;
            }

            // 3. Check Minutes
            let selHr24 = parseInt(scheduleHour);
            if (scheduleAmPm === 'PM' && selHr24 < 12) selHr24 += 12;
            if (scheduleAmPm === 'AM' && selHr24 === 12) selHr24 = 0;

            if (selHr24 === cur24) {
                const validMins = getMinOptions(scheduleDay, scheduleHour, scheduleAmPm);
                if (validMins.length > 0 && !validMins.includes(scheduleMinute)) {
                    setScheduleMinute(validMins[0]);
                } else if (validMins.length === 0) {
                    // No remaining minutes in this hour, increment hour
                    const nextHrIdx = validHours.indexOf(scheduleHour) + 1;
                    if (nextHrIdx < validHours.length) {
                        setScheduleHour(validHours[nextHrIdx]);
                        setScheduleMinute('00');
                    } else {
                        // Switch to tomorrow
                        setScheduleDay('tomorrow');
                        setScheduleHour('09');
                        setScheduleMinute('00');
                        setScheduleAmPm('AM');
                    }
                }
            }
        }
    }, [scheduleDay, scheduleHour, scheduleMinute, scheduleAmPm]); // eslint-disable-line react-hooks/exhaustive-deps

    // Derive scheduledAt whenever day/time changes
    useEffect(() => {
        const baseDate = new Date();
        if (scheduleDay === 'tomorrow') {
            baseDate.setDate(baseDate.getDate() + 1);
        } else if (scheduleDay !== 'today') {
            const [y, m, d] = scheduleDay.split('-').map(Number);
            baseDate.setFullYear(y, m - 1, d);
        }

        let hr = parseInt(scheduleHour);
        if (scheduleAmPm === 'PM' && hr < 12) hr += 12;
        if (scheduleAmPm === 'AM' && hr === 12) hr = 0;

        baseDate.setHours(hr, parseInt(scheduleMinute), 0, 0);
        setScheduledAt(baseDate.toISOString());
    }, [scheduleDay, scheduleHour, scheduleMinute, scheduleAmPm]);

    return {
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
    };
}