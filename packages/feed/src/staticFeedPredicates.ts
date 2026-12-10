import { OpportunityStatus, RecruitmentMethod, Sector } from '@fresherflow/types';

/**
 * `opp.type` no longer exists — the taxonomy split it into independent
 * dimensions, and it is not in getFeedSelectFields(). Every predicate that
 * tested `opp.type === '…'` therefore evaluated to false forever, which left
 * sitemap-walkins.xml empty and sent every government job to a /jobs/ URL.
 * These mirror the DB-mode generators (feedGenerator.service.ts) so the CDN
 * snapshot and the API cannot disagree about what counts as what.
 */
type FeedRow = {
    type?: string;
    sector?: string;
    recruitmentMethod?: string;
    driveDetails?: unknown;
    governmentJobDetails?: unknown;
};

export const isWalkinRow = (opp: unknown): boolean => {
    const row = (opp ?? {}) as FeedRow;
    return row.recruitmentMethod === RecruitmentMethod.WALK_IN || Boolean(row.driveDetails);
};

export const isGovernmentRow = (opp: unknown): boolean => {
    const row = (opp ?? {}) as FeedRow;
    return row.sector === Sector.GOVERNMENT || Boolean(row.governmentJobDetails);
};

// 3. Split live vs dead in memory. The consolidated query above
// intentionally still fetches every live-status row (dead rows are
// needed below for the expired feed + per-job shards), so this
// filter is what decides live membership. It mirrors
// FeedGeneratorService.baseLiveWhere: sweeper stamp, main
// deadline, and the three secondary deadline axes. Only
// membership tightens — row shape is unchanged.
export const isBaseLive = (opp: { status?: string; deletedAt?: string | Date | null; expiredAt?: string | Date | null; expiresAt?: string | Date | null; registrationDeadline?: string | Date | null; applicationDeadline?: string | Date | null; endsAt?: string | Date | null }, nowMs: number): boolean => {
    if (opp.status !== OpportunityStatus.PUBLISHED) return false;
    if (opp.deletedAt) return false;
    if (opp.expiredAt) return false;
    const deadlines = [opp.expiresAt, opp.registrationDeadline, opp.applicationDeadline, opp.endsAt];
    for (const d of deadlines) {
        if (d == null) continue;
        const ms = new Date(d as string | Date).getTime();
        if (Number.isNaN(ms) || ms <= nowMs) return false;
    }
    return true;
};

// Drive-date rule, mirroring liveDriveWhere: a null nextDriveAt
// passes only when there is no DriveDetails at all. Applied to
// the index + walk-in subsets only, exactly like the generators.
export const hasLiveDrive = (opp: { nextDriveAt?: unknown; driveDetails?: unknown }, nowMs: number): boolean => {
    if (opp.nextDriveAt != null) {
        const ms = new Date(opp.nextDriveAt as string | Date).getTime();
        return !Number.isNaN(ms) && ms >= nowMs;
    }
    return opp.driveDetails == null;
};
