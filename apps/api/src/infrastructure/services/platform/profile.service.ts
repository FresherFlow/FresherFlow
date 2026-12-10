/**
 * Profile service facade.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * them and delegates the ProfileService statics so existing imports from
 * './profile.service' keep working. Shared types/helpers live in
 * ./profileShared (types re-exported below, helpers not).
 */

import type { Profile } from '@fresherflow/types';
import { getProfile, updateProfile, updateEducation, updatePreferences, updateReadiness, updateDemographics, getCompletion } from './profileCore.service';
import { getShares, createShare } from './profileShares.service';
import { registerPushToken } from './profilePush.service';
import { checkUsername, claimUsername } from './profileUsername.service';
import { getPublicProfileByUsername, pushProfileToR2, publishProfile } from './profilePublic.service';
import type { ProfileUpdateData, ProfilePreferencesData, ProfileReadinessData, ProfileDemographicsData, ReferralData } from './profileShared';

export * from './profileCore.service';
export * from './profileShares.service';
export * from './profilePush.service';
export * from './profileUsername.service';
export * from './profilePublic.service';
export type { ProfileUpdateData, ProfilePreferencesData, ProfileReadinessData, ProfileDemographicsData, ReferralData };

export class ProfileService {
    static async getProfile(userId: string): Promise<Profile> {
        return getProfile(userId);
    }

    static async updateProfile(userId: string, data: ProfileUpdateData): Promise<{ profile: Profile, newCompletion: number }> {
        return updateProfile(userId, data);
    }

    static async updateEducation(userId: string, data: ProfileUpdateData): Promise<{ profile: Profile, newCompletion: number }> {
        return updateEducation(userId, data);
    }

    static async updatePreferences(userId: string, data: ProfilePreferencesData): Promise<{ profile: Profile, newCompletion: number }> {
        return updatePreferences(userId, data);
    }

    static async updateReadiness(userId: string, data: ProfileReadinessData): Promise<{ profile: Profile, newCompletion: number }> {
        return updateReadiness(userId, data);
    }

    static async updateDemographics(userId: string, data: ProfileDemographicsData): Promise<{ profile: Profile, newCompletion: number }> {
        return updateDemographics(userId, data);
    }

    static async getCompletion(userId: string): Promise<{ completionPercentage: number, isComplete: boolean }> {
        return getCompletion(userId);
    }

    static async registerPushToken(userId: string, token: string, platform: string, userAgent?: string): Promise<void> {
        return registerPushToken(userId, token, platform, userAgent);
    }

    static async getShares(userId: string, page: number, limit: number): Promise<{
        shares: unknown[],
        resources: unknown[],
        stats: { totalShared: number, totalPublished: number, approvalRate: number },
        total: number,
        totalResources: number,
        hasMore: boolean
    }> {
        return getShares(userId, page, limit);
    }

    static async createShare(userId: string, data: { url?: string | null, referral?: ReferralData, rawUrl?: string | null }): Promise<unknown> {
        return createShare(userId, data);
    }

    static async checkUsername(username: string): Promise<boolean> {
        return checkUsername(username);
    }

    static async claimUsername(userId: string, username: string, cooldownDays: number): Promise<string> {
        return claimUsername(userId, username, cooldownDays);
    }

    static async getPublicProfileByUsername(rawUsername: string) {
        return getPublicProfileByUsername(rawUsername);
    }

    public static async pushProfileToR2(userId: string): Promise<void> {
        return pushProfileToR2(userId);
    }

    static async publishProfile(userId: string): Promise<{ publishedAt: Date }> {
        return publishProfile(userId);
    }
}
