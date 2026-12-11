import { describe, expect, it, vi } from 'vitest';
import {
    buildInterviewExperiencePayload,
    buildSubmissionPayload,
    resolveDerivedTitle,
    resolveGuessedCompany,
    scrollToFirstError,
} from './contributeSheetUtils';

describe('resolveGuessedCompany', () => {
    it('guesses the company from the link host while company is empty', () => {
        expect(
            resolveGuessedCompany({
                company: '',
                sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
            }),
        ).toBe('Acme');
    });

    it('treats a whitespace-only company as empty', () => {
        expect(resolveGuessedCompany({ company: '   ', sourceUrl: 'https://acme.com/careers' })).toBe('Acme');
    });

    it('returns an empty guess when the user already picked a company', () => {
        expect(
            resolveGuessedCompany({ company: 'Globex', sourceUrl: 'https://careers.acme.com/jobs/1' }),
        ).toBe('');
    });

    it('returns an empty guess for ATS hosts where the host is the platform', () => {
        expect(resolveGuessedCompany({ company: '', sourceUrl: 'https://jobs.lever.co/acme/123' })).toBe('');
    });

    it('humanises hyphenated hostnames, including co.uk-style hosts', () => {
        expect(resolveGuessedCompany({ company: '', sourceUrl: 'https://www.acme-corp.co.uk/jobs/123456' })).toBe(
            'Acme Corp',
        );
    });

    it('returns an empty guess for missing or unparsable links', () => {
        expect(resolveGuessedCompany({ company: '', sourceUrl: '' })).toBe('');
        expect(resolveGuessedCompany({ company: '', sourceUrl: 'not-a-url' })).toBe('');
        expect(resolveGuessedCompany({})).toBe('');
        expect(resolveGuessedCompany({ company: undefined, sourceUrl: undefined })).toBe('');
    });
});

describe('resolveDerivedTitle', () => {
    it('derives the title from a meaningful path segment when the title is empty', () => {
        expect(
            resolveDerivedTitle({
                sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
                title: '',
            }),
        ).toBe('Software Development Engineer');
    });

    it('treats a whitespace-only title as empty', () => {
        expect(resolveDerivedTitle({ sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer', title: '  ' })).toBe(
            'Software Development Engineer',
        );
    });

    it('never overwrites a title the user already typed', () => {
        expect(
            resolveDerivedTitle({
                sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
                title: 'My Role',
            }),
        ).toBeNull();
    });

    it('returns null until the link is a valid http(s) URL', () => {
        expect(resolveDerivedTitle({ sourceUrl: '', title: '' })).toBeNull();
        expect(resolveDerivedTitle({ sourceUrl: 'not-a-url', title: '' })).toBeNull();
        expect(resolveDerivedTitle({})).toBeNull();
    });

    it('falls back to "<Company> Job Opening" for generic paths', () => {
        expect(resolveDerivedTitle({ sourceUrl: 'https://acme.com/careers', title: '' })).toBe('Acme Job Opening');
    });

    it('prefers a title-like query param over the path', () => {
        expect(
            resolveDerivedTitle({ sourceUrl: 'https://example.com/apply?title=Product%20Designer', title: '' }),
        ).toBe('Product Designer');
    });
});

describe('scrollToFirstError', () => {
    const fakeElement = () => ({ scrollIntoView: vi.fn(), focus: vi.fn() });
    const fakeDoc = (elements: Record<string, ReturnType<typeof fakeElement>>) => ({
        getElementById: vi.fn((id: string) => elements[id] ?? null),
    });

    it('scrolls to and focuses the first error in form order, not object order', () => {
        const sourceUrl = fakeElement();
        const title = fakeElement();
        const doc = fakeDoc({ 'cs-sourceUrl': sourceUrl, 'cs-title': title });

        scrollToFirstError({ title: 'Add a title', sourceUrl: 'Paste the link' }, doc as unknown as Document);

        expect(doc.getElementById).toHaveBeenCalledWith('cs-sourceUrl');
        expect(sourceUrl.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
        expect(sourceUrl.focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(title.scrollIntoView).not.toHaveBeenCalled();
    });

    it('orders experienceMin before experienceMax, as the form reads', () => {
        const min = fakeElement();
        const doc = fakeDoc({ 'cs-experienceMin': min, 'cs-experienceMax': fakeElement() });

        scrollToFirstError({ experienceMax: 'bad', experienceMin: 'bad' }, doc as unknown as Document);

        expect(doc.getElementById).toHaveBeenCalledWith('cs-experienceMin');
        expect(min.scrollIntoView).toHaveBeenCalledTimes(1);
    });

    it('falls through to unlisted error keys after the ordered ones', () => {
        const el = fakeElement();
        const doc = fakeDoc({ 'cs-title': el });

        scrollToFirstError({ somethingElse: 'bad', title: 'bad' }, doc as unknown as Document);

        expect(doc.getElementById).toHaveBeenCalledWith('cs-title');
    });

    it('does nothing when there are no errors', () => {
        const doc = fakeDoc({});

        scrollToFirstError({}, doc as unknown as Document);

        expect(doc.getElementById).not.toHaveBeenCalled();
    });

    it('does nothing when the field element is not mounted', () => {
        const doc = fakeDoc({});

        expect(() => scrollToFirstError({ title: 'bad' }, doc as unknown as Document)).not.toThrow();
        expect(doc.getElementById).toHaveBeenCalledWith('cs-title');
    });

    it('is a no-op without a document (server render)', () => {
        expect(() => scrollToFirstError({ title: 'bad' })).not.toThrow();
    });
});

describe('buildSubmissionPayload', () => {
    it('builds the empty JOB payload with undefined optionals and null scalars', () => {
        const payload = buildSubmissionPayload({}, 'JOB');

        expect(payload).toEqual({
            sourceUrl: '',
            applyUrl: undefined,
            title: '',
            company: undefined,
            category: 'EMPLOYMENT',
            recruitmentMethod: 'REGULAR',
            employmentTypes: null,
            description: undefined,
            locations: undefined,
            workMode: '',
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            stipend: null,
            experienceMin: null,
            experienceMax: null,
            requiredSkills: undefined,
            tags: undefined,
            allowedCourses: undefined,
            allowedPassoutYears: undefined,
            jobFunction: null,
            selectionProcess: null,
            notesHighlights: null,
            expiresAt: null,
            dateRange: null,
            timeRange: null,
            venueAddress: null,
            submitterName: null,
            contact: null,
        });
        // toEqual ignores undefined-valued keys, so pin their presence: the
        // keys are sent (and dropped by JSON.stringify) exactly as before.
        expect(Object.keys(payload)).toContain('applyUrl');
        expect(Object.keys(payload)).toContain('company');
        expect(payload.applyUrl).toBeUndefined();
    });

    it('trims text, splits CSV fields and coerces numbers for a representative JOB', () => {
        const payload = buildSubmissionPayload(
            {
                sourceUrl: '  https://careers.acme.com/jobs/software-development-engineer  ',
                title: '  Software Development Engineer ',
                company: ' Acme ',
                description: ' Build things ',
                locations: 'Bangalore, Remote, , Pune',
                workMode: 'REMOTE',
                salaryMin: '300000',
                salaryMax: '800000',
                stipend: '   ',
                experienceMin: '1',
                experienceMax: '3',
                requiredSkills: 'TypeScript, React',
                tags: 'Backend, Hiring',
                allowedCourses: 'B.Tech, MCA',
                allowedPassoutYears: '2024, 2025',
                jobFunction: 'Engineering',
                selectionProcess: 'Aptitude > Technical > HR',
                notesHighlights: 'Bond, training',
                expiresAt: '2026-12-31',
                submitterName: ' Jane ',
                contact: ' jane@example.com ',
            },
            'JOB',
        );

        expect(payload).toEqual({
            sourceUrl: 'https://careers.acme.com/jobs/software-development-engineer',
            applyUrl: undefined,
            title: 'Software Development Engineer',
            company: 'Acme',
            category: 'EMPLOYMENT',
            recruitmentMethod: 'REGULAR',
            employmentTypes: null,
            description: 'Build things',
            locations: ['Bangalore', 'Remote', 'Pune'],
            workMode: 'REMOTE',
            salaryRange: null,
            salaryMin: 300000,
            salaryMax: 800000,
            stipend: null,
            experienceMin: 1,
            experienceMax: 3,
            requiredSkills: ['TypeScript', 'React'],
            tags: ['Backend', 'Hiring'],
            allowedCourses: ['B.Tech', 'MCA'],
            allowedPassoutYears: [2024, 2025],
            jobFunction: 'Engineering',
            selectionProcess: 'Aptitude > Technical > HR',
            notesHighlights: 'Bond, training',
            expiresAt: '2026-12-31',
            dateRange: null,
            timeRange: null,
            venueAddress: null,
            submitterName: 'Jane',
            contact: 'jane@example.com',
        });
    });

    it('never sends stale applyUrl / salaryRange / employmentType keys from old drafts', () => {
        const payload = buildSubmissionPayload(
            {
                applyUrl: 'https://evil.example/apply',
                salaryRange: '3-5 LPA',
                employmentType: 'FULL_TIME',
            },
            'JOB',
        );

        expect(payload.applyUrl).toBeUndefined();
        expect(payload.salaryRange).toBeNull();
        expect(payload).not.toHaveProperty('employmentType');
    });

    it('maps an INTERNSHIP oppType (any case, padded) to employmentTypes, else null', () => {
        expect(buildSubmissionPayload({ oppType: ' internship ' }, 'JOB').employmentTypes).toBe('INTERNSHIP');
        expect(buildSubmissionPayload({ oppType: 'JOB' }, 'JOB').employmentTypes).toBeNull();
        expect(buildSubmissionPayload({}, 'JOB').employmentTypes).toBeNull();
        expect(buildSubmissionPayload({ stipend: ' 10k/month ' }, 'JOB').stipend).toBe('10k/month');
    });

    it('treats a null type like JOB for taxonomy (the sheet memo runs before a type is picked)', () => {
        const payload = buildSubmissionPayload({}, null);
        expect(payload.recruitmentMethod).toBe('REGULAR');
        expect(payload.employmentTypes).toBeNull();
        expect(payload.category).toBe('EMPLOYMENT');
    });

    it('forces WALK_IN recruitment and derives drive ranges from the pickers for WALKIN', () => {
        const payload = buildSubmissionPayload(
            {
                oppType: 'INTERNSHIP',
                driveStartDate: ' 2026-08-10 ',
                driveEndDate: '2026-08-11',
                driveStartTime: '09:00',
                driveEndTime: '17:00',
                venueAddress: ' Hall 1, Tech Park ',
                dateRange: 'legacy dates ignored',
                timeRange: 'legacy time ignored',
            },
            'WALKIN',
        );

        expect(payload.recruitmentMethod).toBe('WALK_IN');
        expect(payload.employmentTypes).toBeNull();
        expect(payload.dateRange).toBe('2026-08-10 \u2013 2026-08-11');
        expect(payload.timeRange).toBe('09:00 \u2013 17:00');
        expect(payload.venueAddress).toBe('Hall 1, Tech Park');
    });

    it('collapses equal picker start/end, falls back to legacy text without a picker start', () => {
        expect(
            buildSubmissionPayload(
                { driveStartDate: '2026-08-10', driveEndDate: '2026-08-10', driveStartTime: '09:00', driveEndTime: '09:00' },
                'WALKIN',
            ).dateRange,
        ).toBe('2026-08-10');
        expect(
            buildSubmissionPayload(
                { driveStartDate: '2026-08-10', driveEndDate: '2026-08-10', driveStartTime: '09:00', driveEndTime: '09:00' },
                'WALKIN',
            ).timeRange,
        ).toBe('09:00');
        expect(buildSubmissionPayload({ driveStartDate: '2026-08-10' }, 'WALKIN').dateRange).toBe('2026-08-10');

        const legacy = buildSubmissionPayload(
            {
                driveEndDate: '2026-08-11',
                driveEndTime: '17:00',
                dateRange: ' 10-11 Aug ',
                timeRange: ' 9 to 5 ',
            },
            'WALKIN',
        );
        expect(legacy.dateRange).toBe('10-11 Aug');
        expect(legacy.timeRange).toBe('9 to 5');
    });

    it('omits whitespace-only optional fields exactly as empty ones (undefined vs null per key)', () => {
        const payload = buildSubmissionPayload(
            {
                sourceUrl: '   ',
                title: ' ',
                company: ' ',
                description: ' ',
                locations: ' ',
                requiredSkills: ' ',
                tags: ' ',
                allowedCourses: ' ',
                stipend: ' ',
                jobFunction: ' ',
                selectionProcess: ' ',
                notesHighlights: ' ',
                expiresAt: ' ',
                venueAddress: ' ',
                submitterName: ' ',
                contact: ' ',
                allowedPassoutYears: ' ',
            },
            'JOB',
        );

        expect(payload.sourceUrl).toBe('');
        expect(payload.title).toBe('');
        expect(payload.company).toBeUndefined();
        expect(payload.description).toBeUndefined();
        expect(payload.locations).toBeUndefined();
        expect(payload.requiredSkills).toBeUndefined();
        expect(payload.tags).toBeUndefined();
        expect(payload.allowedCourses).toBeUndefined();
        expect(payload.allowedPassoutYears).toBeUndefined();
        expect(payload.stipend).toBeNull();
        expect(payload.jobFunction).toBeNull();
        expect(payload.selectionProcess).toBeNull();
        expect(payload.notesHighlights).toBeNull();
        expect(payload.expiresAt).toBeNull();
        expect(payload.venueAddress).toBeNull();
        expect(payload.submitterName).toBeNull();
        expect(payload.contact).toBeNull();
    });

    it('caps CSV lists: locations 15, tags/courses 20, skills at the shared csv cap of 30', () => {
        const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => prefix + (i + 1)).join(', ');
        const payload = buildSubmissionPayload(
            {
                locations: many('L', 17),
                tags: many('T', 22),
                allowedCourses: many('C', 22),
                requiredSkills: many('S', 32),
            },
            'JOB',
        );

        expect(payload.locations).toHaveLength(15);
        expect(payload.locations?.[14]).toBe('L15');
        expect(payload.tags).toHaveLength(20);
        expect(payload.tags?.[19]).toBe('T20');
        expect(payload.allowedCourses).toHaveLength(20);
        expect(payload.allowedCourses?.[19]).toBe('C20');
        expect(payload.requiredSkills).toHaveLength(30);
        expect(payload.requiredSkills?.[29]).toBe('S30');
    });

    it('keeps only integer passout years in 1990\u20132100', () => {
        const payload = buildSubmissionPayload(
            { allowedPassoutYears: '1989, 1990, 2024, abc, 2025.5, 2100, 2101, , 2026' },
            'JOB',
        );
        expect(payload.allowedPassoutYears).toEqual([1990, 2024, 2100, 2026]);
        expect(buildSubmissionPayload({ allowedPassoutYears: 'abc, 1800' }, 'JOB').allowedPassoutYears).toBeUndefined();
    });

    it('coerces salary via numOrNull and experience via Number, as implemented', () => {
        const payload = buildSubmissionPayload(
            { salaryMin: 'abc', salaryMax: ' 800000.5 ', experienceMin: ' 2 ', experienceMax: 'abc', workMode: ' REMOTE ' },
            'JOB',
        );
        expect(payload.salaryMin).toBeNull();
        expect(payload.salaryMax).toBe(800000.5);
        expect(payload.experienceMin).toBe(2);
        // Not numOrNull: a non-numeric experience stays NaN in the payload
        // (handleSubmit validation rejects it before anything is sent).
        expect(payload.experienceMax).toBeNaN();
        // workMode is cast through untouched: no trim, no validation.
        expect(payload.workMode).toBe(' REMOTE ');
        expect(buildSubmissionPayload({ salaryMin: '', salaryMax: '' }, 'JOB').salaryMin).toBeNull();
    });
});

describe('buildInterviewExperiencePayload', () => {
    it('builds the representative payload: slug, trimmed role/notes, numeric batch, mapped rounds', () => {
        const rounds = [
            { name: ' Online Assessment ', questions: 'Two sum\n\n SQL joins \n' },
            { name: '   ', questions: 'ignored round' },
            { name: 'HR', questions: '' },
        ];

        const payload = buildInterviewExperiencePayload(
            {
                opportunitySlug: '/jobs/acme-swe-2026',
                iexRole: ' Software Engineer ',
                iexBatch: '2026',
                iexDifficulty: 'HARD',
                iexResult: 'SELECTED',
                iexNotes: ' Be ready to explain your projects ',
            },
            rounds,
        );

        expect(payload).toEqual({
            opportunityId: 'acme-swe-2026',
            role: 'Software Engineer',
            batch: 2026,
            difficulty: 'HARD',
            result: 'SELECTED',
            overallNotes: 'Be ready to explain your projects',
            rounds: [
                { name: 'Online Assessment', questions: ['Two sum', 'SQL joins'] },
                { name: 'HR', questions: [] },
            ],
        });
        // Pure: the caller's rounds state is not mutated.
        expect(rounds[0].name).toBe(' Online Assessment ');
    });

    it('builds the empty payload with undefined optionals', () => {
        expect(buildInterviewExperiencePayload({}, [])).toEqual({
            opportunityId: '',
            role: '',
            batch: undefined,
            difficulty: undefined,
            result: undefined,
            overallNotes: undefined,
            rounds: [],
        });
    });

    it('extracts the slug from a full fresherflow.in URL and from a bare slug', () => {
        expect(
            buildInterviewExperiencePayload({ opportunitySlug: 'https://fresherflow.in/jobs/acme-swe' }, []).opportunityId,
        ).toBe('acme-swe');
        expect(buildInterviewExperiencePayload({ opportunitySlug: 'acme-swe' }, []).opportunityId).toBe('acme-swe');
    });

    it('omits blank difficulty/result/notes and coerces batch exactly as implemented', () => {
        const payload = buildInterviewExperiencePayload(
            { iexBatch: ' 2026 ', iexDifficulty: '', iexResult: '', iexNotes: '   ' },
            [],
        );
        expect(payload.batch).toBe(2026);
        expect(payload.difficulty).toBeUndefined();
        expect(payload.result).toBeUndefined();
        expect(payload.overallNotes).toBeUndefined();
        expect(buildInterviewExperiencePayload({ iexBatch: '' }, []).batch).toBeUndefined();
    });
});
