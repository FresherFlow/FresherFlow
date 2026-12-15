// Shared Types - Single Source of Truth
// Apps can import from here. This package NEVER imports from apps.

// ========================================
// ENUMS - Re-exported from single source of truth
// ========================================

import {
    OpportunityCategory,
    EmploymentType,
    RecruitmentMethod,
    Sector,
    ExperienceLevel,
    OpportunitySourceKind,
    ApplicationStage,
    CompensationType,
    EquityUnit,
    GovernmentApplicationStatus,
    GovernmentLevel,
    VacancyNature,
    Role,
    ReservationCategory,
    Gender,
    UserTrustLevel,
    OpportunityStatus,
    EducationLevel,
    WorkMode,
    SalaryPeriod,
    Availability,
    ActionType,
    OpportunityEventType,
    FeedbackReason,
    AppFeedbackType,
    LinkHealth,
    SocialPlatform,
    SocialPostStatus,
    RawOpportunityStatus,
    OrganizationType,
    OrgRole,
    MembershipStatus,
    CommentType,
    CommentVoteValue,
    JobSignalType,
    NotificationType,
    CommunityPostCategory,
    CommunityPostStatus,
    InterviewResult,
    InterviewDifficulty,
    ApplicationStatus,
    ReferralRequestStatus,
    SalaryReportType
} from './enums.js';

export * from './enums.js';

/**
 * A JSON-serializable value.
 *
 * The loose government detail blocks on `GovernmentJobDetails` below are
 * `z.any()` in the API's `opportunitySchema` and stored in Prisma `Json`
 * columns, so the real contract is "whatever JSON the payload carried".
 * `JsonValue` states that contract without `any` (mirrors the API's
 * `AdminJsonValue`): consumers must narrow before reading sub-fields.
 */
export type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | { [key: string]: JsonValue };

// ========================================
// CORE ENTITY TYPES
// ========================================

export interface User {
    id: string;
    email?: string;
    fullName: string | null;
    firstName?: string | null;
    lastName?: string | null;
    role: Role;
    trustLevel?: UserTrustLevel;
    createdAt: Date | string;
    profile?: Profile;
    isTwoFactorEnabled?: boolean;
    isAnonymous: boolean;
    anon_id?: string;
    username: string | null;
    usernameUpdatedAt?: Date | string | null;
    lastLogin?: Date | string;
    isOptimistic?: boolean;
}

export interface Profile {
    id: string;
    userId: string;
    completionPercentage: number;

    // Education (40% weight)
    educationLevel: EducationLevel | null;
    tenthYear: number | null;
    twelfthYear: number | null;
    gradCourse: string | null;
    gradSpecialization: string | null;
    gradYear: number | null;
    collegeId?: string | null;
    collegeName?: string | null;
    collegeState?: string | null;
    pgCourse: string | null;
    pgSpecialization: string | null;
    pgYear: number | null;

    // Preferences (40% weight)
    interestedIn: OpportunityCategory[];
    preferredCities: string[];
    workModes: WorkMode[];

    // Readiness (20% weight)
    availability: Availability | null;
    skills: string[];
    skillTags?: string[]; // UI Mapping alias

    // Government Job Eligibility Fields
    dob?: Date | string | null;
    gender?: Gender | null;
    category?: ReservationCategory | null;
    isPwBD?: boolean | null;
    isExServicemen?: boolean | null;
    homeState?: string | null;

    // Derived & Candidate V1 Identity Fields
    headline?: string | null;
    about?: string | null;
    githubUrl?: string | null;
    linkedinUrl?: string | null;
    portfolioUrl?: string | null;
    avatarUrl?: string | null;
    githubPinnedRepos?: JsonValue | null;
    openToRecruiters?: boolean | null;
    expectedCtc?: number | null;
    resumeUrl?: string | null;
    willingToRelocate?: boolean | null;
    profilePublic?: boolean | null;
    profilePublishedAt?: Date | string | null;
    visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' | null;
    projects?: Project[];
}

export interface Admin {
    id: string;
    email: string;
    fullName: string;
    role: Role;
    createdAt: Date;
    isTwoFactorEnabled?: boolean;
    totpEnabled?: boolean;
    totpEnabledAt?: Date | string | null;
}

export interface Opportunity {
    id: string;
    slug: string; // SEO-friendly URL slug
    // Classification (v2): independent dimensions instead of one mixed enum.
    category: OpportunityCategory;
    employmentTypes: EmploymentType[];
    recruitmentMethod?: RecruitmentMethod | null;
    sector: Sector;
    experienceLevel?: ExperienceLevel | null;
    sourceKind: OpportunitySourceKind;
    sourceExternalId?: string | null;
    status: OpportunityStatus;

    // Basic Info
    title: string;
    company: string;
    companyWebsite?: string;
    companyLogoUrl?: string | null;
    companyStage?: string;
    companySize?: string;
    companyIndustry?: string[];
    companyTopics?: string[];
    description: string;

    // Eligibility
    allowedDegrees: EducationLevel[];
    allowedCourses: string[];
    allowedSpecializations?: string[];
    allowedPassoutYears: number[];
    passoutYearMin?: number | null;
    passoutYearMax?: number | null;
    allowedAvailability?: string | null;
    requiredSkills: string[];

    // Location
    locations: string[];
    applicantLocationRequirements?: string[];
    workMode?: WorkMode;
    experienceMin?: number;
    experienceMax?: number;

    // Compensation
    salaryMin?: number;
    salaryMax?: number;
    salaryRange?: string;
    salaryPeriod?: SalaryPeriod;
    incentives?: string;
    jobFunction?: string;
    selectionProcess?: string;
    notesHighlights?: string;
    stipend?: string;
    tags?: string[];

    // Deadlines & time-bounded events
    applicationStartDate?: string | null;
    applicationDeadline?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
    registrationDeadline?: string | null;

    // Kind-specific long tail (no migration needed to add a new kind)
    attributes?: Record<string, unknown> | null;

    // UI Mapping Support
    salary?: {
        min: number;
        max: number;
        currency?: string;
    } | null;

    // Selection criteria
    experienceRange?: {
        min: number;
        max: number;
    };
    normalizedRole?: string;

    // Application
    sourceLink?: string;
    applyLink?: string;

    // Health Tracking (Verification Bot)
    linkHealth: LinkHealth;
    verificationFailures: number;
    lastVerifiedAt: Date | string;

    // User State (Dynamic)
    isSaved?: boolean;
    actions?: UserAction[];

    // Administrative
    postedAt: Date | string;
    publishedAt?: Date | string | null;
    deletedAt?: Date | string | null;
    deletionReason?: string | null;
    expiresAt?: Date | string | null;

    // Engagement Stats
    sharesCount: number;
    savesCount: number;
    clicksCount: number;
    commentsCount: number;
    trendingScore: number;
    appliedCount?: number;
    selectedCount?: number;

    postedByUserId: string;
    adminId: string;
    admin?: Admin;
    user?: {
        username: string | null;
        fullName: string | null;
    };

    // Drive details for campus / off-campus / walk-in recruitment
    // (`recruitmentMethod` drives *why*; these carry *when and where*).
    //
    // The feed and the Prisma relation both call this `driveDetails`. The older
    // `walkInDetails` below is still emitted by some DTO mappers, so consumers
    // must read through a normaliser rather than trusting either key.
    driveDetails?: DriveDetails;
    // @deprecated Legacy spelling. Prefer `driveDetails`, read via the
    // walk-in normaliser so either payload shape resolves.
    walkInDetails?: WalkInDetails;
    governmentJobDetails?: GovernmentJobDetails;
    applicationDetails?: ApplicationDetails | null;
    events?: OpportunityEvent[];
    socialPosts?: SocialPost[];
    shareCount?: number;
    isReferral?: boolean;
    referredByUsername?: string;
    rawIngestions?: Array<{
        creator?: {
            id: string;
            fullName: string | null;
            username?: string | null;
        } | null;
    }>;
}

export interface GovernmentApplicationFee {
    general?: number;
    obc?: number;
    ews?: number;
    sc?: number;
    st?: number;
    pwd?: number;
    female?: number;
    other?: Record<string, number>;
}

export interface GovernmentVacancy {
    postName: string;
    total?: number;
    categoryBreakup?: Record<string, number>;
    qualification?: string;
    age?: string;
}

export interface GovernmentExamDates {
    [key: string]: string | undefined;
    prelims?: string;
    mains?: string;
    skillTest?: string;
    interview?: string;
    medical?: string;
    documentVerification?: string;
    other?: string;
}

export interface GovernmentExamStage {
    name: string;
    date?: string;
    notes?: string;
}

export interface GovernmentRequiredDocument {
    name: string;
    mandatory?: boolean;
    notes?: string;
}

export interface GovernmentEligibilityDetails {
    education?: string[];
    age?: {
        min?: number;
        max?: number;
        notes?: string;
    };
    experience?: string[];
    additional?: string[];
}

export interface GovernmentAgeRelaxationRule {
    category?: string;
    years?: number | string;
    relaxation?: string | number;
    relaxationYears?: string | number;
    rule?: string;
    notes?: string;
    [key: string]: unknown;
}

export interface GovernmentFeeRow {
    category: string;
    amount: string | number;
}

export interface GovernmentFeeBreakdown {
    rows?: GovernmentFeeRow[];
    paymentModes?: string[];
    notes?: string;
    [key: string]: unknown;
}

export interface GovernmentPhysicalStandardRow {
    category?: string;
    value?: string | number;
}

export interface GovernmentPhysicalRunningRow {
    category?: string;
    distance?: string | number;
    time?: string | number;
    duration?: string | number;
}

export interface GovernmentPhysicalVisionRow {
    standard?: string;
    category?: string;
    value?: string | number;
    distant?: string | number;
    near?: string | number;
}

export interface GovernmentPhysicalStandards {
    height?: GovernmentPhysicalStandardRow[];
    chest?: GovernmentPhysicalStandardRow[];
    weight?: GovernmentPhysicalStandardRow[];
    running?: GovernmentPhysicalRunningRow[];
    vision?: GovernmentPhysicalVisionRow[];
    medical?: string;
    notes?: string;
    [key: string]: unknown;
}

export interface GovernmentImportantDates {
    applicationStartDate?: string;
    applicationEndDate?: string;
    examDate?: string;
    admitCardDate?: string;
    resultDate?: string;
    notificationDate?: string;
    feePaymentDeadline?: string;
    [key: string]: unknown;
}

export interface GovernmentExamSubject {
    name?: string;
    questions?: number | string;
    marks?: number | string;
    sectionTimeMinutes?: number;
    syllabus?: string[];
}

export interface GovernmentExamTier {
    name?: string;
    mode?: string;
    durationMinutes?: number | string;
    totalQuestions?: number | string;
    totalMarks?: number | string;
    negativeMarking?: number | string | null;
    notes?: string;
    subjects?: GovernmentExamSubject[];
}

export interface GovernmentExamPattern {
    tiers?: GovernmentExamTier[];
    [key: string]: unknown;
}

export interface GovernmentSelectionStage {
    name?: string;
    qualifying?: boolean;
    description?: string;
    notes?: string;
}

export interface GovernmentExamCenterRegion {
    region: string;
    states?: string | string[];
    website: string;
}

export interface GovernmentFaq {
    question: string;
    answer: string;
}

export interface GovernmentExtraMetadata {
    salaryTable?: unknown;
    syllabusTable?: unknown;
    promotionPath?: string | string[];
    regions?: GovernmentExamCenterRegion[] | string;
    examCenterRegions?: GovernmentExamCenterRegion[];
    preparationTips?: string | string[];
    faqs?: GovernmentFaq[];
    postWiseSalary?: Array<{
        post?: string;
        payLevel?: string | number;
        payScale?: string | number;
        grossSalary?: string | number;
    }>;
    helpline?: string;
    [key: string]: unknown;
}

export interface GovernmentJobDetails {
    id?: string;
    opportunityId?: string;
    department?: string;
    organization?: string;
    recruitingBody?: string;
    officialWebsiteUrl?: string;
    officialNotificationUrl?: string;
    advertisementNumber?: string;
    notificationIssuedDate?: string;
    applicationMode?: string;
    applicationStatus?: GovernmentApplicationStatus;
    governmentLevel?: GovernmentLevel;
    jobCategory?: string[];
    govtCategory?: string | null;  // canonical sub-category: UPSC, SSC, Banking, Railways, State PSC, Defence, Teaching, Police, Engineering, Nursing
    examName?: string;        // e.g. "SSC CGL", "RRB ALP"
    postName?: string;        // e.g. "Assistant Section Officer"
    
    vacancyCount?: number;
    vacancyNature?: VacancyNature;
    vacancyBreakdown?: JsonValue;
    categoryVacancies?: JsonValue;
    cutOffMarks?: JsonValue; // e.g. [{ year, category, marks }] or cutoff tiers; shape varies by posting
    
    payLevel?: string;
    payScale?: string;
    basicPay?: number;
    allowances?: string[];
    
    applicationFee?: string;
    applicationFeeDetails?: GovernmentApplicationFee;
    feeBreakdown?: GovernmentFeeBreakdown;
    
    ageMin?: number;
    ageMax?: number;
    ageRelaxation?: string;
    ageRelaxationRules?: GovernmentAgeRelaxationRule[];
    
    eligibilityDetails?: GovernmentEligibilityDetails;
    qualificationDetails?: JsonValue;
    physicalStandards?: GovernmentPhysicalStandards;
    
    cadreDetails?: JsonValue;
    postPreferences?: JsonValue;
    serviceBond?: JsonValue;
    
    reservationNotes?: string;
    reservationDetails?: JsonValue;
    importantInstructions?: string;
    
    applicationStartDate?: string;
    applicationEndDate?: string;
    examDate?: string;
    examDates?: GovernmentExamDates;
    examStages?: GovernmentExamStage[];
    importantDates?: GovernmentImportantDates;
    admitCardDate?: string;
    resultDate?: string;
    
    examCenters?: string[];
    examPattern?: GovernmentExamPattern;
    selectionStages?: Array<string | GovernmentSelectionStage>;
    skillTests?: JsonValue;
    
    requiredDocuments?: string[];
    requiredDocumentDetails?: GovernmentRequiredDocument[];
    
    referenceLinks?: JsonValue;
    officialSourceVerified?: boolean;
    sourceLastCheckedAt?: string | Date;
    notificationPdfUrl?: string;
    admitCardUrl?: string;
    resultUrl?: string;
    answerKeyUrl?: string;
    syllabusUrl?: string;
    previousPapersUrl?: string;
    
    extraMetadata?: GovernmentExtraMetadata;
    seoTags?: string[];
    
    extractionConfidence?: number;
}

export interface ApplicationDetails {
    method?: 'DIRECT' | 'FORM' | 'ASSESSMENT';
    platform?: string;
    estimatedMinutes?: number;
    requiredItems?: string[];
}


export interface SocialPost {
    id: string;
    opportunityId: string;
    platform: SocialPlatform;
    status: SocialPostStatus;
    externalPostId?: string | null;
    errorMessage?: string | null;
    publishedAt?: Date | string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
    retryCount: number;
    dedupeKey: string;
    opportunity?: {
        id: string;
        title: string;
        company: string;
    } | null;
    payload?: unknown;
}

export interface OpportunityEvent {
    id: string;
    opportunityId: string;
    eventType: OpportunityEventType;
    eventDate: Date | string;
    title: string;
    notes?: string;
    sourceLink?: string;
    createdAt: Date | string;
    updatedAt: Date | string;
}

export interface WalkInDetails {
    id: string;
    opportunityId: string;
    dates: string[];
    dateRange?: string;
    timeRange?: string;
    venueAddress: string;
    venueLink?: string;
    latitude?: number;
    longitude?: number;
    techCluster?: string;
    selectionProcess?: string;
    expiryDate?: Date | string;
    reportingTime: string;
    requiredDocuments: string[];
    contactPerson?: string;
    contactPhone?: string;
    landmark?: string;
    transitInfo?: string;
}

export interface UserAction {
    id: string;
    userId: string;
    opportunityId: string;
    actionType: ActionType;
    createdAt: Date | string;
    opportunity?: Opportunity;
}

export interface SavedOpportunity {
    id: string;
    userId: string;
    opportunityId: string;
    createdAt: Date | string;
    opportunity?: Opportunity;
}

export interface ListingFeedback {
    id: string;
    userId: string;
    opportunityId: string;
    reason: FeedbackReason;
    description?: string | null;
    createdAt: Date;
    user?: User;
    opportunity?: Opportunity;
}

export interface AppFeedback {
    id: string;
    userId: string;
    type: AppFeedbackType;
    rating?: number | null;
    message: string;
    pageUrl?: string | null;
    createdAt: Date | string;
    user?: User;
}

export interface RawOpportunity {
    id: string;
    sourceId: string;
    ingestionRunId?: string | null;
    sourceExternalId?: string | null;
    status: RawOpportunityStatus;
    rawPayload: unknown;
    title?: string | null;
    company?: string | null;
    sourceLink?: string | null;
    applyLink?: string | null;
    suggestedCategory?: OpportunityCategory | null;
    fresherScore?: number | null;
    reasonFlags: string[];
    mappedOpportunityId?: string | null;
    createdByUserId?: string | null;
    errorMessage?: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;

    // Included relations
    createdBy?: {
        id: string;
        fullName: string | null;
        email: string | null;
    } | null;
}

export interface RawOpportunityListResponse {
    submissions: RawOpportunity[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

// ========================================
// API RESPONSE TYPES
// ========================================

export interface AuthResponse {
    user: User;
    profile?: {
        completionPercentage: number;
    } | Profile;
    accessToken?: string;
    refreshToken?: string;
    firebaseCustomToken?: string;
}

export interface ProfileResponse {
    profile: Profile;
}

export interface OpportunitiesResponse {
    opportunities: Opportunity[];
    total: number;
}

export type OpportunityListResponse = OpportunitiesResponse;

export interface OpportunityDetailResponse {
    opportunity: Opportunity;
    isEligible: boolean;
    userAction?: UserAction;
}

export interface UserStatsResponse {
    appliedCount: number;
    plannedCount: number;
    interviewedCount: number;
    selectedCount: number;
}

// ========================================
// API REQUEST TYPES
// ========================================

export interface RegisterRequest {
    email: string;
    password: string;
    fullName: string;
}

export interface LoginRequest {
    email: string;
    password: string;
}

export interface UpdateEducationRequest {
    educationLevel: EducationLevel;
    course: string;
    specialization: string;
    passoutYear: number;
}

export interface UpdatePreferencesRequest {
    interestedIn: OpportunityCategory[];
    preferredCities: string[];
    workModes: WorkMode[];
}

export interface UpdateReadinessRequest {
    availability: Availability;
    skills: string[];
}

export interface CreateOpportunityRequest {
    category: OpportunityCategory;
    title: string;
    company: string;
    description: string;
    allowedDegrees: EducationLevel[];
    allowedCourses: string[];
    allowedSpecializations?: string[];
    allowedPassoutYears: number[];
    requiredSkills: string[];
    locations: string[];
    workMode?: WorkMode;
    experienceMin?: number;
    experienceMax?: number;
    salaryMin?: number;
    salaryMax?: number;
    salaryPeriod?: SalaryPeriod;
    incentives?: string;
    jobFunction?: string;
    selectionProcess?: string;
    notesHighlights?: string;
    sourceLink?: string;
    applyLink?: string;
    expiresAt?: string;
    walkInDetails?: {
        dates: string[];
        venueAddress: string;
        reportingTime: string;
        requiredDocuments: string[];
        contactPerson?: string;
        contactPhone?: string;
    };
}

export interface TrackActionRequest {
    status: ActionType;
}

export interface SubmitFeedbackRequest {
    reason: FeedbackReason;
}

// ========================================
// FILTER/QUERY TYPES
// ========================================

export interface OpportunityFilters {
    category?: OpportunityCategory;
    city?: string;
    tag?: string;
    closingSoon?: boolean;
}

export interface AdminOpportunityFilters {
    category?: OpportunityCategory;
    status?: OpportunityStatus;
}

export interface StructuredLocation {
    name: string;
    state?: string;
    country?: string;
    type: 'city' | 'state' | 'country' | 'remote';
}

/** Shared output types for raw job extraction. */
export interface ParsedJob {
    company?: string;
    title?: string;
    locations: string[];
    structuredLocations?: StructuredLocation[];
    skills: string[];
    category: OpportunityCategory;
    allowedPassoutYears: number[];
    isFresherOnly: boolean;
    allowedDegrees: string[];
    allowedCourses?: string[];
    allowedSpecializations?: string[];
    isRemote: boolean;
    workMode: WorkMode;
    jobFunction?: string;
    incentives?: string;
    salaryPeriod?: SalaryPeriod;
    salaryMin?: number;
    salaryMax?: number;
    salaryRange?: string;
    experienceMin?: number;
    experienceMax?: number;
    dateRange?: string;
    timeRange?: string;
    venueLink?: string;
    venueAddress?: string;
    expiresAt?: string;
    description?: string;
    duplicateCount?: number;
}
// ========================================
// ALERT & NOTIFICATION TYPES
// ========================================

export type AlertKind = 'NEW_JOB' | 'DAILY_DIGEST' | 'CLOSING_SOON' | 'HIGHLIGHT' | 'APP_UPDATE' | 'EVENT_REMINDER' | 'ALL';

export interface AlertDelivery {
    id: string;
    kind: AlertKind;
    sentAt: string | Date;
    readAt: string | Date | null;
    opportunity: (Partial<Opportunity> & { id: string; isSaved?: boolean }) | null;
}

export interface AlertFeedResponse {
    deliveries: AlertDelivery[];
    unreadCount: number;
    total: number;
    hasMore: boolean;
}

// ========================================
// RESOURCE SHARING TYPES
// ========================================

export interface CreateSharedResourceRequest {
    url: string;
    title?: string;
    company?: string;
    skills?: string[];
}

export enum ResourceItemType {
    PDF = 'PDF',
    FILE = 'FILE',
    YOUTUBE = 'YOUTUBE',
    WEBSITE = 'WEBSITE',
    ROADMAP = 'ROADMAP',
    LINK = 'LINK'
}

export enum ResourceItemStatus {
    PENDING_REVIEW = 'PENDING_REVIEW',
    APPROVED = 'APPROVED'
}

export interface ResourceItem {
    id: string;
    collectionId: string;
    title: string;
    type: ResourceItemType;
    url: string;
    createdAt: string | Date;
    updatedAt: string | Date;
}

export enum ResourceSector {
    PRIVATE = 'PRIVATE',
    GOVERNMENT = 'GOVERNMENT'
}

export interface ResourceCollection {
    id: string;
    title: string;
    description?: string | null;
    company?: string | null;
    skills: string[];
    tags: string[];
    addedByUserId?: string | null;
    addedByUsername?: string | null;
    status: ResourceItemStatus;
    createdAt: string | Date;
    updatedAt: string | Date;
    items: ResourceItem[];
    sector: ResourceSector;
}

export type SharedResource = ResourceCollection;

export interface CompanyResourceMetadata {
    logoUrl?: string | null;
    website?: string | null;
}

export interface ResourcesFeed {
    metadata: {
        version: string;
        updatedAt: number;
    };
    resources: ResourceCollection[];
    companyMetadata: Record<string, CompanyResourceMetadata>;
}

export interface AdminGetResourcesResponse {
    resources: ResourceCollection[];
    pagination: {
        total: number;
        page: number;
        limit: number;
        pages: number;
    };
}

export interface AdminUpdateResourceRequest {
    title?: string;
    description?: string | null;
    company?: string | null;
    skills?: string[];
    tags?: string[];
    status?: ResourceItemStatus;
    sector?: ResourceSector;
    items?: {
        id?: string;
        title: string;
        type: ResourceItemType;
        url: string;
    }[];
}

export interface AdminCreateResourceRequest {
    title: string;
    description?: string;
    company?: string | null;
    skills?: string[];
    tags?: string[];
    status?: ResourceItemStatus;
    sector?: ResourceSector;
    items: {
        title: string;
        type: ResourceItemType;
        url: string;
    }[];
}

// ============================================================================
// COMPANY REGISTRY & ATS TYPES
// ============================================================================

export interface Company {
    id: string;
    name: string;
    slug: string;
    website?: string | null;
    careersUrl?: string | null;
    logo?: string | null;
    industry?: string | null;
    size?: string | null;
    headquarters?: string | null;
    verified: boolean;
    active: boolean;
    createdAt: string | Date;
    updatedAt: string | Date;
    atsSources?: CompanyATS[];
    statistics?: CompanyStatistics | null;
    hiringHistory?: HiringHistory[];
}

export interface CompanyATS {
    id: string;
    companyId: string;
    provider: string;
    apiEndpoint?: string | null;
    boardToken?: string | null;
    careerUrl: string;
    enabled: boolean;
    lastSync?: string | Date | null;
    nextSync?: string | Date | null;
    failureCount: number;
    health: 'healthy' | 'degraded' | 'failing' | 'unknown';
    createdAt: string | Date;
    updatedAt: string | Date;
}

export interface CompanyStatistics {
    id: string;
    companyId: string;
    totalJobs: number;
    avgJobsPerMonth: number;
    lastHiringDate?: string | Date | null;
    medianSalary?: number | null;
    freshersScore: number;
    updatedAt: string | Date;
}

export interface HiringHistory {
    id: string;
    companyId: string;
    role: string;
    startDate?: string;
    endDate?: string;
    description?: string;
    isCurrentRole?: boolean;
}

// ============================================================================
// ORGANIZATION TYPES
// ============================================================================

export interface Organization {
    id: string;
    name: string;
    slug: string;
    type: OrganizationType;
    logo?: string | null;
    website?: string | null;
    description?: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
    createdByUserId: string;
    members?: OrganizationMember[];
}

export interface OrganizationMember {
    id: string;
    organizationId: string;
    userId: string;
    role: OrgRole;
    title?: string | null;
    joinedAt: Date | string;
    user?: User;
}

// ============================================================================
// WORKSPACE/PROJECT TYPES
// ============================================================================

export interface Project {
    id: string;
    name: string;
    description?: string | null;
    userId: string;
    createdAt: Date | string;
    updatedAt: Date | string;
}

// ============================================================================
// CANDIDATE & RECRUITER TYPES
// ============================================================================

export enum CandidateInterestStatus {
    PENDING = 'PENDING',
    ACCEPTED = 'ACCEPTED',
    DECLINED = 'DECLINED',
    EXPIRED = 'EXPIRED',
    INTERVIEW_SCHEDULED = 'INTERVIEW_SCHEDULED',
    OFFER_SENT = 'OFFER_SENT',
    JOINED = 'JOINED',
    REJECTED = 'REJECTED'
}

export interface CandidateInterest {
    id: string;
    organizationId: string;
    recruiterId: string;
    candidateId: string;
    opportunityId?: string | null;
    message?: string | null;
    status: CandidateInterestStatus;
    createdAt: Date | string;
    updatedAt: Date | string;
    organization?: Organization;
    recruiter?: User;
    candidate?: User;
}

export interface SavedCandidate {
    id: string;
    recruiterId: string;
    candidateId: string;
    collectionName?: string | null;
    savedAt: Date | string;
    recruiter?: User;
    candidate?: User;
}

export interface ProfileView {
    id: string;
    candidateId: string;
    organizationId?: string | null;
    recruiterId: string;
    viewedAt: string | Date;
}

export interface OrganizationMembership {
    id: string;
    userId: string;
    organizationId: string;
    role: OrgRole;
    status: MembershipStatus;
    invitedBy?: string | null;
    joinedAt: string | Date;
}

export interface OrganizationInvite {
    id: string;
    organizationId: string;
    email: string;
    role: OrgRole;
    invitedBy: string;
    token: string;
    expiresAt: string | Date;
    acceptedAt?: string | Date | null;
    createdAt: string | Date;
}

export interface CompanyTargetResponse {
    id: string;
    company: string;
    ats: string;
    slug: string;
    active: boolean;
    priority: number;
    lastRunAt?: string;
    lastJobCount?: number;
    createdAt: string;
}

export interface CreateCompanyTargetPayload {
    company: string;
    ats: string;
    slug: string;
    active?: boolean;
    priority?: number;
}

export interface OpportunityCardDTO {
    id: string;
    slug: string;
    category: OpportunityCategory;
    status: OpportunityStatus;
    title: string;
    company: string;
    companyWebsite?: string;
    companyLogoUrl?: string | null;
    companyStage?: string;
    companySize?: string;
    companyIndustry?: string[];
    companyTopics?: string[];
    locations: string[];
    workMode?: WorkMode;
    salaryMin?: number;
    salaryMax?: number;
    salaryRange?: string;
    salaryPeriod?: SalaryPeriod;
    stipend?: string;
    employmentTypes?: EmploymentType[];
    recruitmentMethod?: RecruitmentMethod | null;
    sector?: Sector;
    experienceLevel?: ExperienceLevel | null;
    sourceKind?: OpportunitySourceKind;
    tags?: string[];
    requiredSkills: string[];
    allowedPassoutYears?: number[];
    passoutYearMin?: number | null;
    passoutYearMax?: number | null;
    allowedDegrees?: EducationLevel[];
    allowedCourses?: string[];
    normalizedRole?: string;
    applyLink?: string;
    linkHealth?: LinkHealth;
    verificationFailures?: number;
    postedAt: Date | string;
    expiresAt?: Date | string | null;
    shareCount?: number;
    /** Walk-in event details — required by walk-in cards, date boards, and calendars. */
    walkInDetails?: GroupedWalkInDetails;
    governmentJobDetails?: {
        jobCategory?: string[];
        totalVacancies?: number;
        applicationStatus?: GovernmentApplicationStatus;
        payScale?: string;
    };
}

/**
 * Structural row read by the public feed list (filters, search, cards, walk-in
 * map/board). OpportunityCardDTO plus the fields those list-side readers
 * actually read but the card DTO omits. A full Opportunity is assignable to
 * this row; detail-only fields (e.g. applicationDetails, selectionProcess)
 * are deliberately absent - the detail pane upgrades a row seed to the full
 * record via its shard fetch. vacancyCount (full-row key) and
 * totalVacancies (DTO rename) both appear on government rows.
 */
export interface FeedOpportunityRow extends Omit<OpportunityCardDTO, 'walkInDetails' | 'governmentJobDetails'> {
    walkInDetails?: Omit<GroupedWalkInDetails, 'expiryDate'> & {
        expiryDate?: string | Date | null;
        techCluster?: string | null;
    };
    driveDetails?: DriveDetails;
    governmentJobDetails?: OpportunityCardDTO['governmentJobDetails'] & Partial<GovernmentJobDetails>;
    description?: string | null;
    sourceLink?: string | null;
    experienceMin?: number | null;
    experienceMax?: number | null;
    experienceRange?: { min?: number | null; max?: number | null } | null;
    allowedSpecializations?: string[] | null;
    jobFunction?: string | null;
    salary?: { min?: number | null; max?: number | null } | null;
    events?: OpportunityEvent[];
    isSaved?: boolean;
    actions?: UserAction[];
    distanceKm?: number | null;
    matchScore?: number;
    matchReason?: string;
    isEligible?: boolean;
}

// A user applying to a job, registering for a hackathon and enrolling in a
// scholarship are the same act, so one record covers every category.
export interface OpportunityApplication {
    id: string;
    userId: string;
    opportunityId: string;
    stage: ApplicationStage;
    outcome?: string | null;
    outcomeData?: Record<string, unknown> | null;
    appliedAt: string;
    updatedAt: string;
}

export interface CompensationComponent {
    id: string;
    opportunityId: string;
    type: CompensationType;
    minAmount?: number | null;
    maxAmount?: number | null;
    currency: string;
    period?: SalaryPeriod | null;
    equityMin?: number | null;
    equityMax?: number | null;
    equityUnit?: EquityUnit | null;
    note?: string | null;
    isNegotiable: boolean;
}

export interface Institution {
    id: string;
    name: string;
    slug: string;
    city?: string | null;
    state?: string | null;
    kind: string;
    website?: string | null;
    aliases: string[];
    isActive: boolean;
}

export interface DriveDetails {
    id?: string;
    opportunityId?: string;
    dates: string[];
    dateRange?: string | null;
    timeRange?: string | null;
    venueAddress: string;
    venueLink?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    clusterName?: string | null;
    /** Legacy key for `clusterName`, kept so older payloads still read. */
    techCluster?: string | null;
    city?: string | null;
    reportingTime: string;
    requiredDocuments: string[];
    contactPerson?: string | null;
    contactPhone?: string | null;
    expiryDate?: string | null;
    landmark?: string | null;
    transitInfo?: string | null;
    selectionProcess?: string | null;
}

export interface EventDetails {
    id: string;
    opportunityId: string;
    prizeAmount?: number | null;
    prizeCurrency?: string | null;
    teamSizeMin?: number | null;
    teamSizeMax?: number | null;
    isTeamEvent: boolean;
    participantLimit?: number | null;
    tracks: string[];
    registrationUrl?: string | null;
    platformUrl?: string | null;
    organizerName?: string | null;
}

/** One location signal for walk-in ranking. City first; coordinates are an optional refinement. */
export interface WalkinLocationSignal {
    city?: string;
    area?: string;
    pincode?: string;
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
}

/** The result of ranking one walk-in against a location signal and an optional profile. */
export interface WalkinRankingResult {
    distanceKm: number | null;
    score: number;
    matchReasons: string[];
}

/** Typed public shape for a walk-in drive, shared by web, API and MCP. */
export interface WalkinDriveSummary {
    id: string;
    slug: string;
    title: string;
    company: string;
    locations: string[];
    recruitmentMethod: string | null;
    dates: string[];
    dateRange: string | null;
    timeRange: string | null;
    reportingTime: string | null;
    venueAddress: string | null;
    venueLink: string | null;
    city: string | null;
    landmark: string | null;
    clusterName: string | null;
    /** DriveDetails.pincode when the write path has derived one; null until then. */
    pincode?: string | null;
    /** 'exact' when stored venue coordinates exist, 'cluster' when only a named locality is known, else 'none'. */
    coordSource?: 'exact' | 'cluster' | 'none' | null;
    nextDriveAt?: string | null;
    latitude: number | null;
    longitude: number | null;
    transitInfo: string | null;
    requiredDocuments: string[];
    contactPerson: string | null;
    contactPhone: string | null;
    selectionProcess: string | null;
    distanceKm: number | null;
    score: number;
    matchReasons: string[];
    url: string;
}

export function toOpportunityCardDTO(opp: Opportunity): OpportunityCardDTO {
    // Older payloads use `walkInDetails`; current listings carry `driveDetails`.
    // The DTO wire key stays `walkInDetails` for existing consumers.
    interface WalkinDriveLike {
        dates?: string[];
        dateRange?: string | null;
        timeRange?: string | null;
        venueAddress?: string;
        venueLink?: string | null;
        latitude?: number | null;
        longitude?: number | null;
        clusterName?: string | null;
        techCluster?: string | null;
        city?: string | null;
        reportingTime?: string;
        requiredDocuments?: string[];
        contactPerson?: string | null;
        contactPhone?: string | null;
        expiryDate?: Date | string | null;
        landmark?: string | null;
        transitInfo?: string | null;
        selectionProcess?: string | null;
    }
    const drive = (opp.walkInDetails ?? opp.driveDetails) as WalkinDriveLike | undefined;
    return {
        id: opp.id,
        slug: opp.slug,
        category: opp.category,
        employmentTypes: opp.employmentTypes || [],
        recruitmentMethod: opp.recruitmentMethod,
        sector: opp.sector,
        experienceLevel: opp.experienceLevel,
        sourceKind: opp.sourceKind,
        status: opp.status,
        title: opp.title,
        company: opp.company,
        companyWebsite: opp.companyWebsite,
        companyLogoUrl: opp.companyLogoUrl,
        locations: opp.locations || [],
        workMode: opp.workMode,
        salaryMin: opp.salaryMin,
        salaryMax: opp.salaryMax,
        salaryRange: opp.salaryRange,
        salaryPeriod: opp.salaryPeriod,
        stipend: opp.stipend,
        tags: opp.tags || [],
        requiredSkills: opp.requiredSkills || [],
        allowedPassoutYears: opp.allowedPassoutYears || [],
        passoutYearMin: opp.passoutYearMin,
        passoutYearMax: opp.passoutYearMax,
        allowedDegrees: opp.allowedDegrees || [],
        allowedCourses: opp.allowedCourses || [],
        companyStage: opp.companyStage,
        companySize: opp.companySize,
        companyIndustry: opp.companyIndustry,
        companyTopics: opp.companyTopics,
        normalizedRole: opp.normalizedRole,
        applyLink: opp.applyLink,
        linkHealth: opp.linkHealth,
        verificationFailures: opp.verificationFailures,
        postedAt: opp.postedAt,
        expiresAt: opp.expiresAt,
        shareCount: opp.shareCount,
        walkInDetails: drive ? {
            dates: drive.dates || [],
            dateRange: drive.dateRange ?? undefined,
            timeRange: drive.timeRange ?? undefined,
            venueAddress: drive.venueAddress ?? undefined,
            venueLink: drive.venueLink ?? undefined,
            latitude: drive.latitude ?? undefined,
            longitude: drive.longitude ?? undefined,
            clusterName: drive.techCluster ?? drive.clusterName ?? undefined,
            city: drive.city ?? undefined,
            reportingTime: drive.reportingTime,
            requiredDocuments: drive.requiredDocuments || [],
            contactPerson: drive.contactPerson ?? undefined,
            contactPhone: drive.contactPhone ?? undefined,
            expiryDate: drive.expiryDate ? String(drive.expiryDate) : undefined,
            landmark: drive.landmark ?? undefined,
            transitInfo: drive.transitInfo ?? undefined,
            selectionProcess: drive.selectionProcess ?? undefined,
        } : undefined,
        governmentJobDetails: opp.governmentJobDetails ? {
            jobCategory: opp.governmentJobDetails.jobCategory,
            totalVacancies: opp.governmentJobDetails.vacancyCount,
            applicationStatus: opp.governmentJobDetails.applicationStatus,
            payScale: opp.governmentJobDetails.payScale,
        } : undefined,
    };
}

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================

// ============================================================================
// GROUPED / NESTED DOMAIN TYPES (Getro-style clean API contract)
// ============================================================================

export interface GroupedWalkInDetails {
    dates?: string[];
    dateRange?: string;
    timeRange?: string;
    venueAddress?: string;
    venueLink?: string;
    latitude?: number;
    longitude?: number;
    clusterName?: string;
    city?: string;
    reportingTime?: string;
    requiredDocuments?: string[];
    contactPerson?: string;
    contactPhone?: string;
    expiryDate?: string;
    landmark?: string;
    transitInfo?: string;
    selectionProcess?: string;
}

export interface GroupedGovernmentDetails {
    department?: string;
    organization?: string;
    recruitingBody?: string;
    governmentLevel?: GovernmentLevel;
    jobCategory?: string[];
    examName?: string;
    postName?: string;
    vacancyCount?: number;
    vacancyBreakdown?: JsonValue;
    vacancies?: JsonValue;
    payLevel?: string;
    payScale?: string;
    basicPay?: number;
    applicationFee?: string;
    ageMin?: number;
    ageMax?: number;
    ageRelaxation?: string;
    applicationStartDate?: string;
    applicationEndDate?: string;
    examDate?: string;
    admitCardUrl?: string;
    resultUrl?: string;
    notificationPdfUrl?: string;
}

export interface GroupedOpportunity {
    id: string;
    slug: string;
    category: OpportunityCategory;
    status: OpportunityStatus;
    title: string;
    description?: string | null;
    sourceLink?: string | null;
    applyLink?: string | null;

    // Company & Branding
    company: {
        id?: string | null;
        name: string;
        slug: string;
        website?: string | null;
        logoUrl?: string | null;
        stage?: string | null;
        size?: string | null;
        industryTags: string[];
        topics: string[];
    };

    // Taxonomy & Work Mode
    jobFunction?: string | null;
    employmentTypes?: EmploymentType[];
    recruitmentMethod?: RecruitmentMethod | null;
    sector?: Sector;
    experienceLevel?: ExperienceLevel | null;
    workMode?: WorkMode | null;
    locations: string[];

    // Eligibility (No "allowed" prefix)
    eligibility: {
        experienceMin?: number | null;
        experienceMax?: number | null;
        degrees: EducationLevel[];
        courses: string[];
        specializations: string[];
        batches: number[];
        availability?: string | null;
    };

    // Skills & Discovery Tags
    skills: {
        required: string[];
        tags: string[];
    };

    // Compensation & Stipend
    salary: {
        min?: number | null;
        max?: number | null;
        range?: string | null;
        period?: SalaryPeriod;
        stipend?: string | null;
        incentives?: string | null;
    };

    // Hiring & Selection Workflow
    hiring: {
        selectionProcess?: string | null;
        notesHighlights?: string | null;
        applicationDetails?: ApplicationDetails | null;
    };

    // Engagement & Metrics
    metrics: {
        clicks: number;
        saves: number;
        shares: number;
        comments: number;
        trendingScore: number;
    };

    // Link Health & Verification
    health: {
        linkHealth: LinkHealth;
        verificationFailures: number;
        lastVerifiedAt: Date | string;
    };

    // Lifecycle & Auditing
    lifecycle: {
        postedByUserId: string;
        postedAt: Date | string;
        publishedAt?: Date | string | null;
        expiresAt?: Date | string | null;
        updatedAt?: Date | string;
        deletedAt?: Date | string | null;
        deletionReason?: string | null;
    };

    // Sub-spec extensions (present when applicable)
    walkin?: GroupedWalkInDetails | null;
    govt?: GroupedGovernmentDetails | null;
}

// ============================================================================
// COMPANY GROUPBY RESPONSE TYPES
// ============================================================================

export interface CompanyGroupedItem {
    id?: string | null;
    name: string;
    slug: string;
    website?: string | null;
    logoUrl?: string | null;
    stage?: string | null;
    size?: string | null;
    industryTags: string[];
    topics: string[];
    opportunityCount: number;
    opportunities: GroupedOpportunity[];
}

export interface CompanyGroup {
    company: CompanyMetadata;
    opportunityCount: number;
    opportunities: Opportunity[];
}

export interface CompanyMetadata {
    id?: string;
    name: string;
    slug: string;
    website?: string;
    logoUrl?: string;
    stage?: string;
    size?: string;
    industryTags?: string[];
    topics?: string[];
}

export interface GroupedOpportunitiesResponse {
    grouped: boolean;
    groupBy: 'company' | null;
    companies?: CompanyGroup[];
    opportunities?: Opportunity[];
    total: number;
    timestamp: number;
}

/** Clean grouped response using nested GroupedOpportunity contract. */
export interface CompanyGroupedResponse {
    companies: CompanyGroupedItem[];
    totalOpportunities: number;
    totalCompanies: number;
    timestamp: number;
}

// ========================================
// COMMUNITY (plan 09b section 6.3 / docs 23-24)
// ========================================

export interface CommunityCommentUser {
    id: string;
    fullName?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
}

export interface CommunityComment {
    id: string;
    text: string;
    commentType: CommentType;
    upvotes: number;
    downvotes: number;
    createdAt: string;
    editedAt?: string | null;
    user: CommunityCommentUser;
    myVote: CommentVoteValue | null;
    replies: CommunityComment[];
}

export interface CommentListResult {
    comments: CommunityComment[];
    total: number;
}

/** Batched comment totals for feed cards: { opportunityId: visibleCommentCount }. */
export type CommentCountMap = Record<string, number>;

export interface CommentVoteResult {
    upvotes: number;
    downvotes: number;
    myVote: CommentVoteValue | null;
}

export type SignalSummaryMap = Record<JobSignalType, number>;

export interface SignalState {
    summary: SignalSummaryMap;
    mySignals: JobSignalType[];
}

export interface SubmitJobResult {
    id: string;
    slug: string;
    existing?: boolean;
    /** Lifecycle status of the created submission: PUBLISHED for live listing,
     *  PENDING_REVIEW when the submission awaits moderation. */
    status?: string | null;
}

export type SubmissionViewState = 'PENDING' | 'LIVE' | 'REJECTED' | 'MERGED';

export interface MySubmissionItem {
    id: string;
    sourceLink: string;
    title: string;
    company: string | null;
    status: string;
    viewState: SubmissionViewState;
    createdAt: string;
    mappedOpportunityId: string | null;
    slug: string | null;
    mergedTargetSlug: string | null;
    rejectionReason: string | null;
}

export interface MySubmissionsResult {
    submissions: MySubmissionItem[];
}

export interface MyHiringPost {
    id: string;
    title: string;
    category: string;
    status: string;
    createdAt: string;
}

export interface MyInterviewContribution {
    id: string;
    role: string;
    moderationStatus: string;
    createdAt: string;
    opportunity: { id: string; slug: string; title: string } | null;
}

export interface MyUpdateContribution {
    id: string;
    updateStatus: string;
    description: string | null;
    createdAt: string;
    opportunity: { id: string; slug: string; title: string } | null;
}

export interface MyContributionsResult {
    posts: MyHiringPost[];
    interviews: MyInterviewContribution[];
    updates: MyUpdateContribution[];
}

export interface MyResourceContribution {
    id: string;
    title: string;
    status: string;
    createdAt: string;
    itemCount: number;
}

export interface MyResourcesResult {
    resources: MyResourceContribution[];
}

export interface ReportResult {
    id: string;
    deduped?: boolean;
}

export interface CommunityNotification {
    id: string;
    type: NotificationType;
    actor?: CommunityCommentUser | null;
    opportunity?: { id: string; slug: string; title: string } | null;
    commentId?: string | null;
    payload?: {
        excerpt?: string;
        submissionPublished?: boolean;
        /**
         * A thread-follow fanout row (see `notifyThreadFollowers`). The comment
         * lives in Firebase RTDB, so its id cannot go in `commentId` (a foreign
         * key to the Postgres comment table) and travels here with the thread
         * coordinates instead.
         */
        threadKind?: 'job' | 'company';
        threadId?: string;
        firebaseCommentId?: string;
    } | null;
    readAt: string | null;
    createdAt: string;
}

export interface NotificationListResult {
    notifications: CommunityNotification[];
    unreadCount: number;
}

export interface UserActivityResult {
    user: CommunityCommentUser;
    counts: { comments: number; signals: number; submissions: number };
    comments: Array<{
        id: string;
        text: string;
        commentType: CommentType;
        opportunityId: string;
        createdAt: string;
        opportunity: { id: string; slug: string; title: string } | null;
    }>;
}

// ========================================
// COMMUNITY POST TYPES
// ========================================

export interface CommunityPostUser {
    id: string;
    fullName?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
}

export interface CommunityPost {
    id: string;
    title: string;
    body: string;
    category: CommunityPostCategory;
    tags: string[];
    isAnonymous: boolean;
    anonId?: string | null;
    likesCount: number;
    commentsCount: number;
    status: CommunityPostStatus;
    createdAt: string;
    updatedAt: string;
    expiredAt?: string | null;
    sourceOpportunityId?: string | null;
    author: CommunityPostUser;
    comments: CommunityPostComment[];
    votes: CommunityPostVote[];
}

export interface CommunityPostComment {
    id: string;
    postId: string;
    body: string;
    isAnonymous: boolean;
    anonId?: string | null;
    likesCount: number;
    createdAt: string;
    updatedAt: string;
    deletedAt?: string | null;
    author: CommunityPostUser;
    parent?: CommunityPostComment;
    replies: CommunityPostComment[];
    votes: CommunityPostVote[];
}

export interface CommunityPostVote {
    id: string;
    postId?: string | null;
    commentId?: string | null;
    userId: string;
    value: number;
    createdAt: string;
}

export interface CommunityFeedResult {
    posts: CommunityPost[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

export interface CommunityPostResult {
    post: CommunityPost;
    comments: CommunityPostComment[];
    totalComments: number;
}

// ============================================================================
// PHASE 2: STRUCTURED COMMUNITY ENTITIES
// ============================================================================

export interface InterviewRound {
    name: string;
    questions: string[];
    notes?: string;
}

export interface InterviewExperience {
    id: string;
    opportunityId: string;
    authorId: string;
    role: string;
    batch?: number | null;
    rounds: InterviewRound[];
    difficulty?: InterviewDifficulty | null;
    result?: InterviewResult | null;
    interviewDate?: string | null;
    overallNotes?: string | null;
    upvotes: number;
    downvotes: number;
    createdAt: string;
    updatedAt: string;
    author: CommunityPostUser;
    opportunity?: { id: string; slug: string; title: string; company: string } | null;
    myVote?: number | null;
}

export interface InterviewExperienceListResult {
    experiences: InterviewExperience[];
    total: number;
    summary: {
        total: number;
        selected: number;
        rejected: number;
        waiting: number;
        avgDifficulty: string | null;
    };
}

export interface ApplicationUpdate {
    id: string;
    opportunityId: string;
    authorId: string;
    status: ApplicationStatus;
    description?: string | null;
    evidenceUrl?: string | null;
    createdAt: string;
    author: CommunityPostUser;
    opportunity?: { id: string; slug: string; title: string; company: string } | null;
}

export interface ApplicationUpdateListResult {
    updates: ApplicationUpdate[];
    total: number;
    summary: Record<ApplicationStatus, number>;
}

// ============================================================================
// PHASE 3: ROOMS (Persistent Communities)
// ============================================================================

export interface Room {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
    icon?: string | null;
    // A room is a community described by free-form tags (#2026, #mca, #swe).
    // No RoomType and no criteria: those made a room a saved search in disguise.
    tags: string[];
    memberCount: number;
    postCount: number;
    opportunityCount: number;
    isPublic: boolean;
    status?: string;
    createdAt: string;
    updatedAt: string;
    createdBy?: CommunityPostUser | null;
    isMember?: boolean;
    memberRole?: string | null;
    lastActiveThisWeek?: boolean;
}

export interface RoomListResult {
    rooms: Room[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

export interface RoomDetailResult {
    room: Room;
    recentPosts: CommunityPost[];
    members: Array<{
        user: CommunityPostUser;
        role: string;
        joinedAt: string;
        activeThisWeek?: boolean;
    }>;
    activeThisWeekUserIds: string[];
}

export interface RoomMembersResult {
    members: Array<{
        user: CommunityPostUser;
        role: string;
        joinedAt: string;
        activeThisWeek?: boolean;
    }>;
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

// ============================================================================
// FRESHER NEEDS: Saved searches, referral board, offer transparency
// ============================================================================

export interface SavedSearchFilters {
    type?: string;
    feedType?: string;
    city?: string;
    tag?: string;
    company?: string;
    minSalary?: number;
    maxSalary?: number;
    batch?: number;
    closingSoon?: boolean;
    /** Search text — title/company/skill tokens, mirrored by the matcher. */
    q?: string;
    /** Work modes the searcher will accept (e.g. ["REMOTE", "HYBRID"]). */
    workModes?: string[];
    /** Skill tokens; any overlap with the listing matches, like the feed. */
    skills?: string[];
    /** Role/title tokens; substring match, like the feed. */
    roles?: string[];
    /** Experience bands from the feed's fixed set ("Fresher", "0-1 years", …). */
    experience?: string[];
}
export interface SavedSearch {
    id: string;
    userId: string;
    name: string;
    filters: SavedSearchFilters;
    alertEnabled: boolean;
    lastMatchedAt?: string | null;
    lastNotifiedAt?: string | null;
    createdAt: string;
    updatedAt: string;
    newMatchCount?: number;
}

export interface ReferralRequestItem {
    id: string;
    authorId: string;
    company: string;
    role?: string | null;
    batch?: number | null;
    city?: string | null;
    note?: string | null;
    status: ReferralRequestStatus;
    responseCount: number;
    createdAt: string;
    author: CommunityPostUser;
    responses?: Array<{
        id: string;
        message?: string | null;
        contactHandle?: string | null;
        createdAt: string;
        responder: CommunityPostUser;
    }> | null;
}

export interface ReferralRequestListResult {
    requests: ReferralRequestItem[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

export interface SalaryReportItem {
    id: string;
    opportunityId?: string | null;
    company: string;
    role: string;
    batch?: number | null;
    city?: string | null;
    reportType: SalaryReportType;
    ctcFixed?: number | null;
    ctcVariable?: number | null;
    ctcTotal?: number | null;
    inHandMonthly?: number | null;
    joinBonus?: number | null;
    bondMonths?: number | null;
    notes?: string | null;
    helpfulCount: number;
    createdAt: string;
    author: CommunityPostUser;
    opportunity?: { id: string; slug: string; title: string } | null;
    markedHelpful?: boolean;
}

export interface SalaryReportListResult {
    reports: SalaryReportItem[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
    stats: {
        count: number;
        avgTotal: number | null;
        minTotal: number | null;
        maxTotal: number | null;
        avgInHand: number | null;
        avgBond: number | null;
    };
}
export * from './schemas.js';

