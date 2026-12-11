'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';

import { getHourOptions, getMinOptions, getNext7Days } from './captionsToolUtils';
import { PillDropdown } from './CaptionsToolParts';

export interface CaptionScheduleTimePickerModalProps {
    scheduledAt: string;
    scheduleDay: string;
    scheduleHour: string;
    scheduleMinute: string;
    scheduleAmPm: 'AM' | 'PM';
    onClose: () => void;
    onScheduleDayChange: (day: string) => void;
    onScheduleHourChange: (hour: string) => void;
    onScheduleMinuteChange: (minute: string) => void;
    onScheduleAmPmChange: (ampm: 'AM' | 'PM') => void;
}

// Center-screen Global Time Picker Modal, extracted verbatim from
// CaptionsTool. The parent keeps the {isTimePickerOpen && ...} mount gate;
// schedule state stays in useCaptionSchedulePicker and arrives via props.
export function CaptionScheduleTimePickerModal({
    scheduledAt,
    scheduleDay,
    scheduleHour,
    scheduleMinute,
    scheduleAmPm,
    onClose,
    onScheduleDayChange,
    onScheduleHourChange,
    onScheduleMinuteChange,
    onScheduleAmPmChange,
}: CaptionScheduleTimePickerModalProps) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <div 
                className="fixed inset-0 bg-black/50 dark:bg-black/70 backdrop-blur-sm transition-opacity" 
                onClick={() => onClose()}
            />
            
            {/* Modal container */}
            <div className="relative w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl overflow-visible z-10 p-5 flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200">
                {/* Close button X */}
                <button
                    onClick={() => onClose()}
                    className="absolute top-4 right-4 p-1 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors z-20"
                    title="Close"
                >
                    <XMarkIcon className="w-5 h-5" />
                </button>

                {/* Title & Info */}
                <div className="space-y-1">
                    <p className="text-xs font-bold text-foreground uppercase tracking-wider">Schedule Time</p>
                    <p className="text-xs text-muted-foreground font-medium">
                        {new Date(scheduledAt).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' })}
                    </p>
                </div>

                {/* Dropdown Pickers */}
                <div className="flex items-end justify-between gap-1.5 pt-2 border-t border-border/40">
                    <PillDropdown
                        label="Day"
                        value={(() => {
                            const days = getNext7Days();
                            if (scheduleDay === 'today') return days[0]?.label ?? 'Today';
                            if (scheduleDay === 'tomorrow') return days[1]?.label ?? 'Tomorrow';
                            return days.find(d => d.value === scheduleDay)?.label ?? scheduleDay;
                        })()}
                        options={getNext7Days().map(d => d.label)}
                        onChange={(label) => {
                            const days = getNext7Days();
                            const day = days.find(d => d.label === label);
                            if (!day) return;
                            if (day.label === 'Today') onScheduleDayChange('today');
                            else if (day.label === 'Tomorrow') onScheduleDayChange('tomorrow');
                            else onScheduleDayChange(day.value);
                        }}
                        className="min-w-26"
                    />
                    <PillDropdown 
                        label="Hour" 
                        value={scheduleHour} 
                        options={getHourOptions(scheduleDay, scheduleAmPm)} 
                        onChange={onScheduleHourChange} 
                    />
                    <span className="text-muted-foreground font-bold text-sm pb-2 shrink-0">:</span>
                    <PillDropdown 
                        label="Min" 
                        value={scheduleMinute} 
                        options={getMinOptions(scheduleDay, scheduleHour, scheduleAmPm)} 
                        onChange={onScheduleMinuteChange} 
                    />
                    <PillDropdown 
                        label="AM/PM" 
                        value={scheduleAmPm} 
                        options={scheduleDay === 'today' && new Date().getHours() >= 12 ? ['PM'] : ['AM', 'PM']} 
                        onChange={(v) => onScheduleAmPmChange(v as 'AM' | 'PM')} 
                    />
                </div>

                {/* Confirm Button */}
                <button
                    onClick={() => onClose()}
                    className="w-full mt-2 py-3 rounded-xl bg-primary text-primary-foreground text-xs font-bold transition-all hover:opacity-90 shadow-md"
                >
                    Confirm Schedule Time
                </button>
            </div>
        </div>
    );
}
