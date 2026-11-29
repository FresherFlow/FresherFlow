'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useIsMobile } from '@/hooks/useMediaQuery';
import Link from 'next/link';
import Image from 'next/image';
import toast from 'react-hot-toast';
import { ExternalLink, Pencil, Plus, X } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { UsernameGate } from '@/features/auth/components/ProfileGate';
import { apiClient } from '@/lib/api/core';
import { profileApi } from '@/lib/api/client';
import { DIPLOMA_DEGREES, UG_DEGREES, PG_DEGREES, getSpecializations, validateEducationData } from '@fresherflow/utils';
import { INDIAN_STATES } from '@fresherflow/constants';
import { buildCollegeSearchUrl, COLLEGE_SEARCH_DEBOUNCE_MS, type CollegeItem } from '@/features/profile/education';
import { buildPreferencesPayload } from '@/features/profile/preferences';
import {
    EDUCATION_LEVELS,
    AVAILABILITY_OPTIONS,
    OPPORTUNITY_TYPES,
    WORK_MODES,
    MAX_SKILLS,
} from '@/features/profile/profileConstants';
import { AVAILABILITY_LABEL } from '@/features/profile/publicProfile';
import { useProfileForm } from '@/features/profile/hooks/useProfileForm';
import PublicProfileClient from '@/features/profile/components/public/PublicProfileClient';
import { toPublicProfile, toPublicProfileData } from '@/features/profile/mapToPublicProfile';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/Select';
import { Drawer, DrawerContent, DrawerTitle } from '@/ui/drawer';
import { Textarea } from '@/ui/Textarea';
import { Checkbox } from '@/ui/Checkbox';
import { Skeleton } from '@/ui/Skeleton';
import { SkillPill } from '@/features/jobs/components/SkillPill';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/ui/Dialog';

const STEPS = ['Identity', 'About', 'Education', 'Skills', 'Preferences', 'Links & work'] as const;

const YEAR_OPTIONS = (() => {
    const max = new Date().getFullYear() + 2;
    return Array.from({ length: max - 1980 + 1 }, (_, index) => String(max - index));
})();

const EDIT_INDEX: Record<'identity' | 'about' | 'education' | 'skills' | 'preferences' | 'links', number> = {
    identity: 0, about: 1, education: 2, skills: 3, preferences: 4, links: 5,
};

type ProjectDraft = {
    id: string;
    title: string;
    description: string;
    githubUrl: string;
    liveUrl: string;
    isNew?: boolean;
};

type EditableProject = {
    id?: string;
    title?: string;
    name?: string;
    description?: string | null;
    githubUrl?: string | null;
    liveUrl?: string | null;
};

function readable(value: string): string {
    return value.replace(/_/g, ' ').toLowerCase();
}

function levelLabel(value: string): string {
    return ({
        TENTH: 'Class 10',
        INTER: 'Class 12',
        DIPLOMA: 'Diploma',
        DEGREE: 'Degree',
        PG: 'Post graduation',
    } as Record<string, string>)[value] ?? readable(value);
}

function CollegePicker({
    name,
    state,
    onName,
    onState,
    onId,
}: {
    name: string;
    state: string;
    onName: (value: string) => void;
    onState: (value: string) => void;
    onId: (value: string) => void;
}) {
    const [results, setResults] = useState<CollegeItem[]>([]);
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const url = buildCollegeSearchUrl(name, state);
        const controller = new AbortController();
        if (!url) {
            fetch('/api/colleges/search?limit=15', { signal: controller.signal })
                .then((response) => (response.ok ? response.json() : []))
                .then((list: CollegeItem[]) => setResults(Array.isArray(list) ? list : []))
                .catch(() => setResults([]));
            return () => controller.abort();
        }
        const timer = window.setTimeout(() => {
            fetch(url, { signal: controller.signal })
                .then((response) => (response.ok ? response.json() : []))
                .then((list: CollegeItem[]) => setResults(Array.isArray(list) ? list : []))
                .catch(() => setResults([]));
        }, COLLEGE_SEARCH_DEBOUNCE_MS);
        return () => { window.clearTimeout(timer); controller.abort(); };
    }, [name, state]);

    useEffect(() => {
        const close = (event: MouseEvent) => {
            if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, []);

    return (
        <div ref={box} className="space-y-2">
            <Field label="College" htmlFor="edit-college">
                <Input
                    id="edit-college"
                    value={name}
                    onChange={(e) => { onName(e.target.value); onId(''); setOpen(true); }}
                    onFocus={() => setOpen(true)}
                    autoComplete="off"
                    placeholder="Search your college"
                />
            </Field>
            <Field label="College state" htmlFor="edit-collegestate">
                <Select value={state || undefined} onValueChange={(v) => { onState(v); setOpen(true); }}>
                            <SelectTrigger id="edit-collegestate"><SelectValue placeholder="Select" /></SelectTrigger>
                            <SelectContent>
                    
                    {INDIAN_STATES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                </SelectContent>
                        </Select>
            </Field>
            {open && results.length > 0 && (
                <ul className="max-h-48 overflow-y-auto rounded-md border border-border bg-card">
                    {results.map((college) => (
                        <li key={college.id || college.name}>
                            <button
                                type="button"
                                onClick={() => { onId(college.id || college.name); onName(college.name); if (college.state) onState(college.state); setOpen(false); }}
                                className="block w-full px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {college.name}{college.state ? ` · ${college.state}` : ''}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/**
 * /profile — the page you read is the page you get.
 *
 * One Edit profile button opens one guided flow. The flow holds a local draft;
 * nothing is written until the single Save profile button is pressed. Leaving
 * with a dirty draft asks before closing. Desktop uses a side panel, mobile a
 * bottom sheet; the step content is written once.
 */
export default function ProfileEditor() {
    const { user, profile, isLoading, updateProfileState, refreshProfile } = useAuth();
    const isMobile = useIsMobile();
    const form = useProfileForm(5);

    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [confirmExit, setConfirmExit] = useState(false);
    const [saving, setSaving] = useState(false);
    const [stepErrors, setStepErrors] = useState<Record<number, string>>({});
    const [avatarUrl, setAvatarUrl] = useState('');
    const [projects, setProjects] = useState<ProjectDraft[]>([]);
    const [snapshot, setSnapshot] = useState('');

    const hydrate = useCallback(() => {
        if (!profile) return;
        form.hydrateFromProfile(profile, user?.fullName || '');
        setAvatarUrl(profile.avatarUrl || '');
        setProjects((profile.projects as EditableProject[] | undefined)?.map((project) => ({
            id: project.id || '',
            title: project.title || project.name || '',
            description: project.description || '',
            githubUrl: project.githubUrl || '',
            liveUrl: project.liveUrl || '',
        })) ?? []);
    }, [profile, user?.fullName, form.hydrateFromProfile]);

    useEffect(() => { hydrate(); }, [hydrate]);


    const draft = useMemo(() => JSON.stringify({
        fullName: form.fullName, headline: form.headline, about: form.about, avatarUrl,
        educationLevel: form.educationLevel, tenthYear: form.tenthYear, twelfthYear: form.twelfthYear,
        gradCourse: form.gradCourse, gradSpecialization: form.gradSpecialization, gradYear: form.gradYear,
        collegeId: form.collegeId, collegeName: form.collegeName, collegeState: form.collegeState,
        hasPG: form.hasPG, pgCourse: form.pgCourse, pgSpecialization: form.pgSpecialization, pgYear: form.pgYear,
        availability: form.availability, skills: form.skills,
        interestedIn: form.interestedIn, preferredCities: form.preferredCities, workModes: form.workModes,
        expectedCtc: form.expectedCtc, resumeUrl: form.resumeUrl, willingToRelocate: form.willingToRelocate,
        linkedinUrl: form.linkedinUrl, githubUrl: form.githubUrl, portfolioUrl: form.portfolioUrl,
        projects,
    }), [form, avatarUrl, projects]);

    const isDirty = open && snapshot !== '' && draft !== snapshot;

    const previewData = useMemo(
        () => toPublicProfileData(toPublicProfile(profile, user)),
        [profile, user],
    );

    const openEditor = (index: number) => {
        if (!open) {
            hydrate();
            setStepErrors({});
            setSnapshot(draft);
        }
        setActive(index);
        setOpen(true);
    };

    const requestClose = () => {
        if (isDirty) setConfirmExit(true);
        else setOpen(false);
    };

    const discardAndClose = () => {
        hydrate();
        setConfirmExit(false);
        setOpen(false);
        setStepErrors({});
    };

    useEffect(() => {
        if (!isDirty) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [isDirty]);

    const validate = (): boolean => {
        const errors: Record<number, string> = {};
        if (!form.fullName.trim()) errors[0] = 'Full name is required.';

        const education = validateEducationData({
            educationLevel: form.educationLevel,
            tenthYear: form.tenthYear,
            twelfthYear: form.twelfthYear,
            gradCourse: form.gradCourse,
            gradSpecialization: form.gradSpecialization,
            gradYear: form.gradYear,
            hasPG: form.hasPG,
            pgCourse: form.pgCourse,
            pgSpecialization: form.pgSpecialization,
            pgYear: form.pgYear,
        });
        if (!education.valid) errors[2] = education.error || 'Check your education details.';

        if (!form.availability) errors[3] = 'Choose your availability.';
        if (form.skills.length === 0) errors[3] = 'Add at least one skill.';
        if (form.skills.length > MAX_SKILLS) errors[3] = `Maximum ${MAX_SKILLS} skills allowed.`;

        if (form.preferredCities.length > 5) errors[4] = 'Choose up to 5 cities.';
        const ctc = form.expectedCtc === '' || form.expectedCtc == null ? null : Number(form.expectedCtc);
        if (ctc !== null && (!Number.isFinite(ctc) || ctc < 0 || ctc > 200)) errors[4] = 'CTC must be between 0 and 200 LPA.';
        const resume = (form.resumeUrl || '').trim();
        if (resume && !/^https?:\/\//i.test(resume)) errors[4] = 'Resume link must start with http:// or https://';

        if (projects.some((project) => !project.title.trim())) errors[5] = 'Every project needs a title.';

        setStepErrors(errors);
        const first = Object.keys(errors).map(Number).sort((a, b) => a - b)[0];
        if (first !== undefined) { setActive(first); return false; }
        return true;
    };

    const saveAll = async () => {
        if (!validate()) { toast.error('Check the highlighted step.'); return; }
        setSaving(true);
        try {
            const payload: Record<string, unknown> = {
                fullName: form.fullName.trim(),
                headline: (form.headline || '').trim() || null,
                about: (form.about || '').trim() || null,
                avatarUrl: avatarUrl.trim() || null,
                linkedinUrl: (form.linkedinUrl || '').trim() || null,
                githubUrl: (form.githubUrl || '').trim() || null,
                portfolioUrl: (form.portfolioUrl || '').trim() || null,
            };
            await profileApi.updateProfile(payload as never);

            const education = validateEducationData({
                educationLevel: form.educationLevel,
                tenthYear: form.tenthYear,
                twelfthYear: form.twelfthYear,
                gradCourse: form.gradCourse,
                gradSpecialization: form.gradSpecialization,
                gradYear: form.gradYear,
                hasPG: form.hasPG,
                pgCourse: form.pgCourse,
                pgSpecialization: form.pgSpecialization,
                pgYear: form.pgYear,
            });
            const years = education.years!;
            const educationPayload: Record<string, unknown> = {
                educationLevel: form.educationLevel,
                tenthYear: years.tenthYear,
                ...(years.twelfthYear !== undefined ? { twelfthYear: years.twelfthYear } : {}),
            };
            if (education.includeGrad) {
                Object.assign(educationPayload, {
                    gradCourse: form.gradCourse,
                    gradSpecialization: form.gradSpecialization,
                    gradYear: years.gradYear,
                    collegeId: form.collegeId || null,
                    collegeName: form.collegeName || null,
                    collegeState: form.collegeState || null,
                });
            }
            if (education.includePG) {
                Object.assign(educationPayload, {
                    pgCourse: form.pgCourse || null,
                    pgSpecialization: form.pgSpecialization || null,
                    pgYear: years.pgYear ?? null,
                });
            }
            await profileApi.updateEducation(educationPayload as never);

            const ctcValue = form.expectedCtc === '' || form.expectedCtc == null ? null : Number(form.expectedCtc);
            await Promise.all([
                profileApi.updatePreferences(buildPreferencesPayload({
                    interestedIn: form.interestedIn,
                    preferredCities: form.preferredCities,
                    workModes: form.workModes,
                })),
                profileApi.updateReadiness({
                    availability: form.availability,
                    skills: form.skills,
                    expectedCtc: ctcValue,
                    resumeUrl: (form.resumeUrl || '').trim() || null,
                    willingToRelocate: form.willingToRelocate !== false,
                } as never),
            ]);

            const original = new Set((profile?.projects as EditableProject[] | undefined)?.flatMap((project) => (project.id ? [project.id] : [])) ?? []);
            const kept = new Set(projects.map((project) => project.id));
            for (const id of original) {
                if (!kept.has(id)) await apiClient(`/api/candidate/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
            }
            for (const project of projects) {
                const body = JSON.stringify({
                    title: project.title.trim(),
                    description: project.description.trim() || null,
                    githubUrl: project.githubUrl.trim() || null,
                    liveUrl: project.liveUrl.trim() || null,
                    skills: [],
                });
                if (project.isNew) await apiClient('/api/candidate/projects', { method: 'POST', body });
                else if (project.id) await apiClient(`/api/candidate/projects/${encodeURIComponent(project.id)}`, { method: 'PATCH', body });
            }

            updateProfileState({ ...payload, ...educationPayload } as never);
            await refreshProfile().catch(() => undefined);
            setSnapshot(JSON.stringify({
                ...JSON.parse(draft),
                projects: projects.map(({ isNew: _isNew, ...rest }) => rest),
            }));
            setConfirmExit(false);
            setOpen(false);
            toast.success('Profile saved. Your public page is up to date.');
        } catch {
            toast.error('Could not save everything. Your changes are still here — try again.');
        } finally {
            setSaving(false);
        }
    };

    const fieldError = stepErrors[active];

    const pane = (
        <div className="mx-auto w-full max-w-2xl px-6 pb-8">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-foreground">{isMobile ? STEPS[active] : 'Edit profile'}</h2>
                    <p className="text-xs text-muted-foreground">{isMobile ? `Step ${active + 1} of ${STEPS.length}` : 'One place for all your details'}</p>
                </div>
                <button type="button" onClick={requestClose} aria-label="Close editor" className="inline-flex rounded-md p-2 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>
            </div>
            <nav aria-label="Profile sections to edit" className="mt-4 hidden flex-wrap gap-1 lg:flex">
                {STEPS.map((label, index) => (
                    <button
                        key={label}
                        type="button"
                        onClick={() => setActive(index)}
                        aria-current={active === index ? 'step' : undefined}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active === index ? 'bg-surface-active text-surface-active-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                    >
                        {label}
                    </button>
                ))}
            </nav>

            <form onSubmit={(event) => { event.preventDefault(); void saveAll(); }} className="mt-6 space-y-4">
                {fieldError && <p role="alert" className="text-sm text-destructive">{fieldError}</p>}

                {active === 0 && (
                    <>
                        <Field label="Full name" htmlFor="edit-name" required>
                            <Input id="edit-name" value={form.fullName} onChange={(e) => form.setFullName(e.target.value)} autoComplete="name" />
                        </Field>
                        <Field label="Avatar URL" htmlFor="edit-avatar">
                            <Input id="edit-avatar" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" />
                        </Field>
                    </>
                )}

                {active === 1 && (
                    <>
                        <Field label="Headline" htmlFor="edit-headline" description="One line that says what you do.">
                            <Input id="edit-headline" value={form.headline || ''} maxLength={120} onChange={(e) => form.setHeadline(e.target.value)} placeholder="Final-year CSE student" />
                        </Field>
                        <Field label="About" htmlFor="edit-about">
                            <Textarea id="edit-about" value={form.about || ''} rows={5} onChange={(e) => form.setAbout(e.target.value)} />
                        </Field>
                    </>
                )}

                 {active === 2 && (
                    <div className="space-y-6">
                        <fieldset className="space-y-4">
                            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">School</legend>
                            <Field label="Highest education" htmlFor="edit-level">
                                <Select value={form.educationLevel || undefined} onValueChange={(v) => form.setEducationLevel(v)}>
                                    <SelectTrigger id="edit-level"><SelectValue placeholder="Select" /></SelectTrigger>
                                    <SelectContent>
                                        {EDUCATION_LEVELS.map((level) => <SelectItem key={level} value={level}>{levelLabel(level)}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </Field>
                            <div className="grid gap-5 pb-2 sm:grid-cols-2">
                                <Field label="Class 10 year" htmlFor="edit-10">
                                    <Select value={form.tenthYear || undefined} onValueChange={(v) => form.setTenthYear(v)}>
                                        <SelectTrigger id="edit-10"><SelectValue placeholder="Select year" /></SelectTrigger>
                                        <SelectContent>{YEAR_OPTIONS.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}</SelectContent>
                                    </Select>
                                </Field>
                                {form.educationLevel !== 'TENTH' && (
                                    <Field label="Class 12 year" htmlFor="edit-12">
                                        <Select value={form.twelfthYear || undefined} onValueChange={(v) => form.setTwelfthYear(v)}>
                                            <SelectTrigger id="edit-12"><SelectValue placeholder="Select year" /></SelectTrigger>
                                            <SelectContent>{YEAR_OPTIONS.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                )}
                            </div>
                        </fieldset>

                        {['DIPLOMA', 'DEGREE', 'PG'].includes(form.educationLevel || '') && (
                            <fieldset className="space-y-3">
                                <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Graduation</legend>
                                <div className="grid gap-5 pb-2 sm:grid-cols-2">
                                    <div className="sm:col-span-2">
                                        <CollegePicker
                                            name={form.collegeName || ''}
                                            state={form.collegeState || ''}
                                            onName={form.setCollegeName}
                                            onState={form.setCollegeState}
                                            onId={form.setCollegeId}
                                        />
                                    </div>
                                    <Field label="Course" htmlFor="edit-course">
                                        <Select value={form.gradCourse || undefined} onValueChange={(v) => { form.setGradCourse(v); form.setGradSpecialization(''); }}>
                                            <SelectTrigger id="edit-course"><SelectValue placeholder="Select course" /></SelectTrigger>
                                            <SelectContent>{(form.educationLevel === 'DIPLOMA' ? DIPLOMA_DEGREES : UG_DEGREES).map((course) => <SelectItem key={course} value={course}>{course}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                    <Field label="Specialization" htmlFor="edit-special">
                                        <Select value={form.gradSpecialization || undefined} onValueChange={(v) => form.setGradSpecialization(v)}>
                                            <SelectTrigger id="edit-special"><SelectValue placeholder="Select specialization" /></SelectTrigger>
                                            <SelectContent>{getSpecializations(form.gradCourse || '').map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                    <Field label="Graduation year" htmlFor="edit-gradyear">
                                        <Select value={form.gradYear || undefined} onValueChange={(v) => form.setGradYear(v)}>
                                            <SelectTrigger id="edit-gradyear"><SelectValue placeholder="Select year" /></SelectTrigger>
                                            <SelectContent>{YEAR_OPTIONS.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                </div>
                            </fieldset>
                        )}

                        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.hasPG} onCheckedChange={(checked) => form.setHasPG(Boolean(checked))} />I have a post-graduation degree</label>

                        {form.hasPG && (
                            <fieldset className="space-y-3">
                                <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Post graduation</legend>
                                <div className="grid gap-5 pb-2 sm:grid-cols-2">
                                    <Field label="PG course" htmlFor="edit-pg">
                                        <Select value={form.pgCourse || undefined} onValueChange={(v) => { form.setPgCourse(v); form.setPgSpecialization(''); }}>
                                            <SelectTrigger id="edit-pg"><SelectValue placeholder="Select course" /></SelectTrigger>
                                            <SelectContent>{PG_DEGREES.map((course) => <SelectItem key={course} value={course}>{course}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                    <Field label="PG specialization" htmlFor="edit-pgspec">
                                        <Select value={form.pgSpecialization || undefined} onValueChange={(v) => form.setPgSpecialization(v)}>
                                            <SelectTrigger id="edit-pgspec"><SelectValue placeholder="Select specialization" /></SelectTrigger>
                                            <SelectContent>{getSpecializations(form.pgCourse || '').map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                    <Field label="PG year" htmlFor="edit-pgyear">
                                        <Select value={form.pgYear || undefined} onValueChange={(v) => form.setPgYear(v)}>
                                            <SelectTrigger id="edit-pgyear"><SelectValue placeholder="Select year" /></SelectTrigger>
                                            <SelectContent>{YEAR_OPTIONS.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </Field>
                                </div>
                            </fieldset>
                        )}
                    </div>
                )}

                {active === 3 && (
                    <>
                        <Field label="Availability" htmlFor="edit-availability">
                            <Select value={form.availability || undefined} onValueChange={(v) => form.setAvailability(v)}>
                            <SelectTrigger id="edit-availability"><SelectValue placeholder="Select" /></SelectTrigger>
                            <SelectContent>
                                
                                {AVAILABILITY_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        </Field>
                        <Field label="Skills" htmlFor="edit-skill" description={`Add up to ${MAX_SKILLS}.`}>
                            <div className="flex gap-2">
                                <Input id="edit-skill" value={form.skillInput} onChange={(e) => form.setSkillInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); form.addSkillFromInput(); } }} placeholder="Type a skill and press Enter" />
                                <Button type="button" variant="outline" size="sm" onClick={form.addSkillFromInput} aria-label="Add skill"><Plus className="h-4 w-4" /></Button>
                            </div>
                        </Field>
                        <ul className="flex flex-wrap gap-2">
                            {form.skills.map((skill) => (
                                <li key={skill} className="inline-flex items-center gap-1">
                                    <SkillPill skill={skill} size="xs" />
                                    <button type="button" onClick={() => form.setSkills(form.skills.filter((item) => item !== skill))} aria-label={`Remove ${skill}`} className="rounded-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-3.5 w-3.5" /></button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}

                {active === 4 && (
                    <>
                        <Field label="Preferred cities" htmlFor="edit-city" description="Up to 5.">
                            <div className="flex gap-2">
                                <Input id="edit-city" value={form.cityInput} onChange={(e) => form.setCityInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); form.addCityFromInput(); } }} />
                                <Button type="button" variant="outline" size="sm" onClick={form.addCityFromInput} aria-label="Add city"><Plus className="h-4 w-4" /></Button>
                            </div>
                        </Field>
                        <ul className="flex flex-wrap gap-2">
                            {form.preferredCities.map((city) => <li key={city}><button type="button" onClick={() => form.togglePreferredCity(city)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs">{city}<X className="h-3 w-3" /></button></li>)}
                        </ul>
                        <fieldset className="space-y-2">
                            <legend className="text-sm font-medium text-muted-foreground/80">Work modes</legend>
                            <div className="flex flex-wrap gap-4">
                                {WORK_MODES.map((mode) => (
                                    <label key={mode} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={form.workModes.includes(mode)} onCheckedChange={() => form.setWorkModes(form.workModes.includes(mode) ? form.workModes.filter((item) => item !== mode) : [...form.workModes, mode])} />
                                        {readable(mode)}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        <fieldset className="space-y-2">
                            <legend className="text-sm font-medium text-muted-foreground/80">Interested in</legend>
                            <div className="flex flex-wrap gap-4">
                                {OPPORTUNITY_TYPES.map((type) => (
                                    <label key={type} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={form.interestedIn.includes(type)} onCheckedChange={() => form.setInterestedIn(form.interestedIn.includes(type) ? form.interestedIn.filter((item) => item !== type) : [...form.interestedIn, type])} />
                                        {readable(type)}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        <div className="grid gap-5 pb-2 sm:grid-cols-2">
                            <Field label="Expected CTC (LPA)" htmlFor="edit-ctc"><Input id="edit-ctc" inputMode="numeric" value={form.expectedCtc ?? ''} onChange={(e) => form.setExpectedCtc(e.target.value)} /></Field>
                            <Field label="Resume link" htmlFor="edit-resume"><Input id="edit-resume" value={form.resumeUrl || ''} onChange={(e) => form.setResumeUrl(e.target.value)} placeholder="https://…" /></Field>
                        </div>
                        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.willingToRelocate !== false} onCheckedChange={(checked) => form.setWillingToRelocate(Boolean(checked))} />Open to relocation</label>
                    </>
                )}

                {active === 5 && (
                    <>
                        <Field label="LinkedIn" htmlFor="edit-linkedin"><Input id="edit-linkedin" value={form.linkedinUrl || ''} onChange={(e) => form.setLinkedinUrl(e.target.value)} placeholder="linkedin.com/in/you" /></Field>
                        <Field label="GitHub" htmlFor="edit-github"><Input id="edit-github" value={form.githubUrl || ''} onChange={(e) => form.setGithubUrl(e.target.value)} placeholder="github.com/you" /></Field>
                        <Field label="Portfolio" htmlFor="edit-portfolio"><Input id="edit-portfolio" value={form.portfolioUrl || ''} onChange={(e) => form.setPortfolioUrl(e.target.value)} placeholder="yoursite.com" /></Field>
                        <fieldset className="space-y-4">
                            <legend className="text-sm font-medium text-muted-foreground/80">Projects</legend>
                            {projects.map((project, index) => (
                                <div key={project.id} className="space-y-2 rounded-md border border-border p-3">
                                    <div className="flex items-center gap-2">
                                        <Input aria-label={`Project ${index + 1} title`} value={project.title} onChange={(e) => setProjects((list) => list.map((item, i) => i === index ? { ...item, title: e.target.value } : item))} placeholder="Project title" />
                                        <Button type="button" variant="ghost" size="iconSm" onClick={() => setProjects((list) => list.filter((_, i) => i !== index))} aria-label={`Remove ${project.title}`}><X className="h-4 w-4" /></Button>
                                    </div>
                                    <Input aria-label={`Project ${index + 1} description`} value={project.description} onChange={(e) => setProjects((list) => list.map((item, i) => i === index ? { ...item, description: e.target.value } : item))} placeholder="What it does" />
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        <Input aria-label={`Project ${index + 1} code link`} value={project.githubUrl} onChange={(e) => setProjects((list) => list.map((item, i) => i === index ? { ...item, githubUrl: e.target.value } : item))} placeholder="Code link" />
                                        <Input aria-label={`Project ${index + 1} live link`} value={project.liveUrl} onChange={(e) => setProjects((list) => list.map((item, i) => i === index ? { ...item, liveUrl: e.target.value } : item))} placeholder="Live link" />
                                    </div>
                                </div>
                            ))}
                            <Button type="button" variant="outline" size="sm" onClick={() => setProjects((list) => [...list, { id: `new-${Date.now()}`, title: '', description: '', githubUrl: '', liveUrl: '', isNew: true }])}><Plus className="h-4 w-4" />Add project</Button>
                        </fieldset>
                    </>
                )}


                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                    <Button type="button" variant="outline" size="sm" onClick={requestClose}>Cancel</Button>
                    <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
                </div>
            </form>
        </div>
    );

    const readSection = (id: string, title: string, index: number, children: React.ReactNode) => (
        <section id={id} className={cnSection(id)}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                    <span className="inline-block h-4 w-1 rounded-full bg-primary" aria-hidden="true" />
                    {title}
                </h2>
                <button
                    type="button"
                    onClick={() => openEditor(index)}
                    aria-label={`Edit ${title.toLowerCase()}`}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit
                </button>
            </div>
            <div className="mt-4">{children}</div>
        </section>
    );

    return (
        <UsernameGate>
            {isLoading ? (
                <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-10"><Skeleton className="h-20 w-full" /><Skeleton className="h-48 w-full" /></div>
            ) : !user ? (
                <div className="mx-auto w-full max-w-3xl px-4 py-10 text-sm text-muted-foreground">Could not load your account. Try signing in again.</div>
            ) : (
                <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 ${open ? 'lg:grid lg:grid-cols-5 lg:items-start lg:gap-8' : 'pb-12'}`}>
                    {!(open && isMobile) && (
    <div className={`min-w-0 ${open ? 'lg:col-span-3 lg:min-w-0 lg:ff-editor-pane lg:border-r lg:border-border lg:pr-8' : ''}`}>
        <div className="flex items-center justify-between gap-3 py-4">
            <Link href="/account" onClick={(event) => { if (isDirty) { event.preventDefault(); setConfirmExit(true); } }} className="rounded-sm text-sm font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">← Back to account</Link>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Preview</p>
        </div>
        <div className={open ? '' : 'mx-auto max-w-3xl'}>
            {previewData ? <PublicProfileClient data={previewData} variant="preview" onEdit={(section) => openEditor(EDIT_INDEX[section])} /> : null}
        </div>
    </div>
                    )}
                    {open && !isMobile && (
                        <aside aria-label="Edit profile" className="lg:col-span-2 lg:min-w-0 lg:ff-editor-pane">
                            {pane}
                        </aside>
                    )}
                </div>
            )}

            <Drawer open={open && isMobile} onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }} modal={false}>
                <DrawerContent variant="panelTall" className="lg:hidden overscroll-contain">
                    <DrawerTitle className="sr-only">Edit profile</DrawerTitle>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{pane}</div>
                </DrawerContent>
            </Drawer>

            <Dialog open={confirmExit} onOpenChange={setConfirmExit}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Unsaved changes</DialogTitle>
                        <DialogDescription>You changed your profile but have not saved it. Your public page still shows the saved version.</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" size="sm" onClick={() => setConfirmExit(false)}>Keep editing</Button>
                        <Button variant="outline" size="sm" onClick={discardAndClose}>Discard changes</Button>
                        <Button size="sm" onClick={() => void saveAll()}>Save profile</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </UsernameGate>
    );
}

function cnSection(id: string): string {
    return `scroll-mt-20 py-8 ${id === 'links' ? '' : 'border-b border-border'}`;
}
