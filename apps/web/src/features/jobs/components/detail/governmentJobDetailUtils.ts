import type { GovernmentExamDates, GovernmentExamStage, GovernmentRequiredDocument } from '@fresherflow/types';

// Precise shapes for the JSON fields read by this view. GovernmentJobDetails
// types most of these loosely in @fresherflow/types, so the component narrows
// to the fields it actually renders at the `details` boundary below.
export interface FaqItem {
    question?: string;
    q?: string;
    answer?: string;
    a?: string;
}

export interface ImportantDateItem {
    label?: string;
    title?: string;
    date?: string;
    description?: string;
    notes?: string;
}

export interface AgeRelaxationRule {
    category?: string;
    relaxationYears?: number | string;
    relaxation?: string;
    notes?: string;
}

export interface ExamPatternSubject {
    name?: string;
    questions?: number | string;
    marks?: number | string;
    sectionTimeMinutes?: number;
    syllabus?: string[];
}

export interface ExamPatternTier {
    name?: string;
    mode?: string;
    durationMinutes?: number | string;
    totalQuestions?: number | string;
    totalMarks?: number | string;
    notes?: string;
    subjects?: ExamPatternSubject[];
}

export interface SelectionStageItem {
    name: string;
    qualifying?: boolean;
    description?: string;
    notes?: string;
}

export type SelectionStage = string | SelectionStageItem;

export interface SkillTestItem {
    name: string;
    mandatory?: boolean;
    qualifying?: boolean;
    durationMinutes?: number | string;
}

export interface QualificationDetailItem {
    post?: string;
    postName?: string;
    requirement?: string;
    qualification?: string;
}

export interface PhysicalStandardsDetails {
    notes?: string;
    applicablePosts?: string[];
}

export type EducationItem = string | { requirement?: string; degree?: string };

export interface EligibilityDetailsView {
    education?: EducationItem[];
    age?: {
        min?: number;
        max?: number;
        notes?: string;
    };
}

export interface StructuredFeeRow {
    category: string;
    amount: string | number;
}

export interface StructuredFeeDetails {
    rows: StructuredFeeRow[];
    notes?: string;
    paymentModes?: string[];
}

// Category-keyed fee map (e.g. General/OBC/SC amounts) — genuinely dynamic keys.
export type FeeCategoryMap = Record<string, string | number>;
export type FeeDetails = StructuredFeeDetails | FeeCategoryMap;

export interface VacancyTableDataView {
    columns: string[];
    rows: (string | number)[][];
    notes?: string;
}

export type LegacyVacancyRow = Record<string, string | number>;
export type VacancyTableRow = Record<string, string | number>;

export interface VacancyTrendEntry {
    year?: string | number;
    vacancies?: string | number;
    count?: string | number;
}

export interface PostWiseSalaryRow {
    post?: string;
    payLevel?: string | number;
    payScale?: string | number;
    grossSalary?: string | number;
}

export interface CutOffRow {
    post: string;
    category: string;
    marks: string | number;
}

export interface CutOffTier {
    year?: string | number;
    tier?: string;
    data?: CutOffRow[];
}

export interface ExamCenterRegion {
    region?: string;
    states?: string[] | string;
    website?: string;
}

export interface GovernmentExtraMetadataView {
    vacancyTrend?: Record<string, string | number> | VacancyTrendEntry[];
    rules?: Record<string, string> | string[];
    examCenterRegions?: ExamCenterRegion[];
    regions?: ExamCenterRegion[];
    helpline?: string;
    postWiseSalary?: PostWiseSalaryRow[];
    promotionPath?: string | string[];
    promotionOpportunities?: string | string[];
    careerGrowth?: string | string[];
    importance?: string | string[];
    whyApply?: string | string[];
    highlights?: string | string[];
    preparationTips?: string | string[];
    prepTips?: string | string[];
    studyStrategy?: string | string[];
    languages?: string | string[];
    examLanguages?: string | string[];
    faq?: FaqItem[];
    applicationProcess?: string[];
    [key: string]: unknown;
}

export interface GovernmentDetailsView {
    basicPay?: number;
    payLevel?: string;
    allowances?: string[];
    extraMetadata?: GovernmentExtraMetadataView;
    importantDates?: ImportantDateItem[];
    applicationStartDate?: string;
    applicationEndDate?: string;
    examDate?: string;
    examDates?: GovernmentExamDates;
    notificationIssuedDate?: string;
    admitCardDate?: string;
    resultDate?: string;
    totalVacancies?: number | string;
    minimumQualification?: string;
    applicationProcess?: string[];
    vacancyBreakdown?: VacancyTableDataView | LegacyVacancyRow[];
    examStages?: GovernmentExamStage[];
    ageRelaxationRules?: AgeRelaxationRule[];
    examPattern?: { tiers?: ExamPatternTier[] };
    requiredDocuments?: string[];
    requiredDocumentDetails?: GovernmentRequiredDocument[];
    eligibilityDetails?: EligibilityDetailsView;
    ageMin?: number;
    ageMax?: number;
    ageRelaxation?: string;
    feeBreakdown?: FeeDetails;
    applicationFeeDetails?: FeeDetails;
    applicationFee?: string;
    cutOffMarks?: CutOffTier[];
    physicalStandards?: PhysicalStandardsDetails;
    qualificationDetails?: QualificationDetailItem[];
    selectionStages?: SelectionStage[];
    skillTests?: SkillTestItem[];
    examCenters?: string[];
    admitCardUrl?: string;
    answerKeyUrl?: string;
    resultUrl?: string;
    officialNotificationUrl?: string;
    notificationPdfUrl?: string;
    syllabusUrl?: string;
    previousPapersUrl?: string;
    officialWebsiteUrl?: string;
    applicationStatus?: string;
    governmentLevel?: string;
    vacancyNature?: string;
    jobCategory?: string[];
    organization?: string;
    recruitingBody?: string;
    applicationMode?: string;
    officialSourceVerified?: boolean;
    sourceLastCheckedAt?: string | Date;
    reservationNotes?: string;
    importantInstructions?: string;
}

// Helper to clean leading asterisk from text
export const cleanAsteriskPrefix = (text: string) => {
    if (!text) return '';
    const trimmed = text.trim();
    return trimmed.startsWith('*') ? trimmed.slice(1).trim() : trimmed;
};

// Helper to format date safely
export const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'TBA';
    try {
        return new Date(dateStr).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
    } catch {
        return dateStr;
    }
};

// Helper to extract a date from importantDates by keyword
export const findDateByKeyword = (details: GovernmentDetailsView, keywords: string[]) => {
    if (!details.importantDates || !Array.isArray(details.importantDates)) return null;
    const match = details.importantDates.find((item) => {
        const label = (item.label || item.title || '').toLowerCase();
        return keywords.some(keyword => label.includes(keyword));
    });
    return match && match.date ? formatDate(match.date) : null;
};

export const parseKeyDates = (details: GovernmentDetailsView) => {
    const parsedStartDate = details.applicationStartDate
        ? formatDate(details.applicationStartDate)
        : (findDateByKeyword(details, ['starts', 'open', 'registration start', 'apply start']) || 'To Be Announced');

    const parsedEndDate = details.applicationEndDate
        ? formatDate(details.applicationEndDate)
        : (findDateByKeyword(details, ['ends', 'last date', 'closes', 'registration end', 'apply end']) || 'To Be Announced');

    const parsedExamDate = details.examDate
        ? formatDate(details.examDate)
        : (details.examDates?.prelims
            ? formatDate(details.examDates.prelims)
            : (findDateByKeyword(details, ['exam', 'tier 1', 'tier i', 'examination']) || 'To Be Announced'));

    const parsedNotificationIssuedDate = (details.notificationIssuedDate && details.notificationIssuedDate.trim() !== '')
        ? formatDate(details.notificationIssuedDate)
        : (findDateByKeyword(details, ['released', 'issued', 'advertisement', 'notification date']) || 'Refer to Notice');

    const parsedAdmitCardDate = (details.admitCardDate && details.admitCardDate.trim() !== '')
        ? formatDate(details.admitCardDate)
        : (findDateByKeyword(details, ['admit card', 'hall ticket', 'call letter']) || 'Available Soon');

    const parsedResultDate = (details.resultDate && details.resultDate.trim() !== '')
        ? formatDate(details.resultDate)
        : (findDateByKeyword(details, ['result', 'declaration']) || 'To Be Announced');
    return { parsedStartDate, parsedEndDate, parsedExamDate, parsedNotificationIssuedDate, parsedAdmitCardDate, parsedResultDate };
};

export const getKeyChanges = (details: GovernmentDetailsView) => {
    // Dynamic extraction of metadata keys
    const changesKey = Object.keys(details.extraMetadata || {}).find(key => key.startsWith('changesIn'));
    const keyChangesList = changesKey ? (details.extraMetadata?.[changesKey] as string[]) : null;
    const keyChangesYear = changesKey ? changesKey.replace('changesIn', '') : '';
    return { keyChangesList, keyChangesYear };
};

// vacancyTrend: support both array [{year,vacancies}] and legacy object {year: count}
export const normalizeVacancyTrends = (details: GovernmentDetailsView) => {
    const raw = details.extraMetadata?.vacancyTrend;
    if (!raw) return null;
    if (Array.isArray(raw)) {
        // Convert [{year, vacancies}] → { year: count }
        const obj: Record<string, number> = {};
        raw.forEach((e) => { if (e.year) obj[String(e.year)] = Number(e.vacancies ?? e.count ?? 0); });
        return obj;
    }
    return raw as Record<string, number>;
};

// rules: support both array of strings and legacy keyed object
export const normalizeExamRules = (details: GovernmentDetailsView) => {
    const raw = details.extraMetadata?.rules;
    if (!raw) return null;
    if (Array.isArray(raw) && raw.length > 0) {
        // Render as numbered list; convert to object for existing renderer
        const obj: Record<string, string> = {};
        raw.forEach((r, i) => { obj[`step${i + 1}`] = r; });
        return obj;
    }
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, string>;
    return null;
};

// Helper to format fee values safely
export const formatFee = (value: number | string | undefined | null) => {
    if (value === undefined || value === null) return 'N/A';
    return value === 0 || value === '0' || String(value).toLowerCase() === 'nil' ? 'Free' : `₹${value}`;
};

export const getFeeDetails = (details: GovernmentDetailsView) => {
    // Category-wise fee details (supporting both feeBreakdown and applicationFeeDetails)
    const feeDetails = details.feeBreakdown || details.applicationFeeDetails;
    const isStructuredFee = !!(feeDetails && typeof feeDetails === 'object' && 'rows' in feeDetails && Array.isArray((feeDetails as StructuredFeeDetails).rows));
    const hasFees = feeDetails && (
        isStructuredFee
            ? ((feeDetails as StructuredFeeDetails).rows.length > 0)
            : (Object.keys(feeDetails).length > 0)
    );
    return { feeDetails, isStructuredFee, hasFees };
};

// Group categories with identical formatted fee amounts
export const groupFeesByAmount = (feeDetails: FeeDetails | undefined, isStructuredFee: boolean) => {
    if (!feeDetails || isStructuredFee) return [];
    const groups: { [amount: string]: string[] } = {};
    Object.entries(feeDetails as FeeCategoryMap).forEach(([category, amount]) => {
        if (amount && typeof amount === 'object') return;
        const formatted = formatFee(amount);
        if (!groups[formatted]) {
            groups[formatted] = [];
        }
        groups[formatted].push(category);
    });
    return Object.entries(groups);
};

export const getAgeLabel = (details: GovernmentDetailsView) => {
    return details.eligibilityDetails?.age
        ? `${details.eligibilityDetails.age.min ?? details.ageMin ?? '?'} - ${details.eligibilityDetails.age.max ?? details.ageMax ?? '?'} Years`
        : details.ageMin != null || details.ageMax != null
            ? `${details.ageMin ?? '?'} - ${details.ageMax ?? '?'} Years`
            : null;
};

export const getExamLanguagesLabel = (details: GovernmentDetailsView) => {
    const examLanguagesValue = details.extraMetadata?.languages || details.extraMetadata?.examLanguages;
    const examLanguagesLabel = examLanguagesValue
        ? (Array.isArray(examLanguagesValue) ? examLanguagesValue.join(', ') : String(examLanguagesValue))
        : null;
    return examLanguagesLabel;
};

// Safe parsing for array data types in Json fields
// Normalize vacancyBreakdown to the generic { columns, rows } contract.
// Handles both the new shape and legacy array-of-objects.
export const normalizeVacancyTableData = (details: GovernmentDetailsView) => {
    const raw = details.vacancyBreakdown;
    if (!raw) return null;
    // New shape: { columns: string[], rows: (string | number)[][], notes?: string }
    if (!Array.isArray(raw) && Array.isArray(raw.columns) && Array.isArray(raw.rows)) {
        return raw;
    }
    // Legacy shape: array of objects — auto-derive columns from first item's keys
    if (Array.isArray(raw) && raw.length > 0) {
        const keys = Object.keys(raw[0]);
        const columns = keys.map((k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim());
        const rows = raw.map((item) => keys.map((k) => item[k] ?? '-'));
        return { columns, rows };
    }
    return null;
};

export const isHeavyVacancyTable = (vacancyTableData: VacancyTableDataView | null) => {
    if (!vacancyTableData) return false;
    const colMaxLens = vacancyTableData.columns.map((col, colIdx) => {
        const rowLens = vacancyTableData.rows.map(row => {
            const cellVal = row[colIdx];
            return cellVal != null ? String(cellVal).length : 0;
        });
        return Math.max(col.length, ...rowLens);
    });
    const totalWidth = colMaxLens.reduce((sum, len) => sum + len, 0);
    return totalWidth > 65;
};

// Mapping important dates timeline
export const getTimelineEvents = (details: GovernmentDetailsView) => {
    return (Array.isArray(details.importantDates) ? details.importantDates : []).map((d) => ({
        label: d.label || d.title || 'Event',
        date: d.date ? formatDate(d.date) : 'TBA',
        description: d.description || d.notes || '',
    }));
};

// Mapping age relaxation rules
export const hasRelaxationNotes = (details: GovernmentDetailsView) => {
    return (Array.isArray(details.ageRelaxationRules) ? details.ageRelaxationRules : []).some(
        (r) => r.notes && r.notes.trim() !== '' && r.notes.trim() !== '-'
    );
};

export const getTightDescription = (desc?: string) => {
    if (!desc) return '';
    const sentences = desc.split(/(?<=\.)\s+/);
    if (sentences.length > 0) {
        return sentences[0] + '.';
    }
    return desc;
};

export const getStageSubLabel = (stageName: string, qualifying?: boolean) => {
    const name = stageName.toLowerCase();
    if (name.includes('tier 1') || name.includes('tier i') || name.includes('phase 1') || name.includes('phase i')) {
        return 'Objective CBT';
    }
    if (name.includes('tier 2') || name.includes('tier ii') || name.includes('phase 2') || name.includes('phase ii')) {
        return 'Merit Determining Stage';
    }
    if (name.includes('document verification') || name.includes('dv')) {
        return 'Final Eligibility Check';
    }
    return qualifying ? 'Qualifying Stage' : 'Merit Determining Stage';
};

export const parseInstructions = (text?: string) => {
    if (!text) return [];
    return text
        .split(/(?<=\.)\s+/)
        .map(s => s.trim())
        .filter(s => s.length > 0 && s !== '.');
};

// Filter documents checklist to avoid empty layouts
export const getValidRequiredDocuments = (details: GovernmentDetailsView) => {
    return (Array.isArray(details.requiredDocuments) ? details.requiredDocuments : []).filter((doc: string) => doc && doc.trim() !== "");
};

export const getValidRequiredDocumentDetails = (details: GovernmentDetailsView) => {
    return Array.isArray(details.requiredDocumentDetails)
        ? details.requiredDocumentDetails.filter((doc) => doc && doc.name && doc.name.trim() !== "")
        : [];
};

export const getDocumentsAndInstructions = (oppTitle: string, validRequiredDocuments: string[], instructionBullets: string[]) => {
    const title = oppTitle.toLowerCase();

    // SSC CGL specific overrides
    if (title.includes('ssc') && (title.includes('cgl') || title.includes('combined graduate level'))) {
        return {
            documents: [
                'Graduation Marksheet (or equivalent degree certificate)',
                'Valid Photo ID Proof (Aadhaar, PAN, Voter ID, etc.)',
                'Category Certificate (SC/ST/OBC/EWS, if applicable)',
                'Scanned Photograph (Recent passport-size, clear background)',
                'Scanned Signature (Sign in black ink on white paper)',
                '10th & 12th Class Marksheets (for DOB & board proof)',
                'PwD Certificate (if claiming disability reservation)'
            ],
            instructions: [
                'One-Time Registration (OTR) is mandatory on the new SSC website.',
                'Live photo capture required using a webcam or smartphone camera.',
                'Verify all details carefully before final submission (No changes allowed after lock).',
                'Ensure signature file matches the exact 1–12 KB size limit.',
                'Obtain category certificates before the specified cutoff/closing date.'
            ]
        };
    }

    // Clean fallback
    const cleanDocs = validRequiredDocuments.map((doc: string) => {
        let clean = doc;
        if (clean.toLowerCase().includes('signature (')) {
            clean = 'Scanned Signature';
        } else if (clean.toLowerCase().includes('photograph (')) {
            clean = 'Scanned Photograph';
        } else if (clean.toLowerCase().includes('id proof (')) {
            clean = 'Valid ID Proof';
        }
        return clean;
    });

    const defaultDocs = cleanDocs.length > 0 ? cleanDocs : [
        'Graduation Marksheet',
        'Valid ID Proof',
        'Category Certificate',
        'Photograph',
        'Signature'
    ];

    const defaultInstructions = instructionBullets.length > 0 ? instructionBullets : [
        'OTR (One-Time Registration) mandatory',
        'Capture live photo if required by portal',
        'Verify details before final submit'
    ];

    return {
        documents: defaultDocs,
        instructions: defaultInstructions
    };
};

// Strict formatting: replace empty, null, undefined, or malformed strings with hyphen
export const formatCellValue = (val: string | number | null | undefined) => {
    if (val === null || val === undefined) return '-';
    const strVal = String(val).trim();
    if (strVal === '' || strVal === '-') return '-';
    return val;
};
