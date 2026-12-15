import { describe, expect, it } from 'vitest';
import { toOpportunityCardDTO, type Opportunity } from '@fresherflow/types';
import { FeedGeneratorService } from '../infrastructure/services/opportunity/feedGenerator.service';

describe('public feed-index projection', () => {
    it('maps driveDetails into the card DTO when walkInDetails is absent', () => {
        const opp = {
            id: 'drive-1',
            slug: 'drive-1',
            status: 'PUBLISHED',
            recruitmentMethod: 'WALK_IN',
            title: 'Graduate Engineer',
            company: 'Acme',
            driveDetails: {
                dates: ['2026-12-01'],
                dateRange: '1 Dec 2026',
                venueAddress: 'HITEC City, Hyderabad',
                latitude: 17.4474,
                longitude: 78.3762,
                city: 'Hyderabad',
            },
        } as unknown as Opportunity;

        const dto = toOpportunityCardDTO(opp);

        expect(dto.walkInDetails).toMatchObject({
            dates: ['2026-12-01'],
            dateRange: '1 Dec 2026',
            venueAddress: 'HITEC City, Hyderabad',
            latitude: 17.4474,
            longitude: 78.3762,
            city: 'Hyderabad',
        });
    });

    it('retains recruitmentMethod for clients that read the CDN index', () => {
        const [projected] = FeedGeneratorService.projectFeedIndex([
            { id: 'job-1', category: 'WALKIN', status: 'PUBLISHED', recruitmentMethod: 'WALK_IN' },
        ]);

        expect(projected).toMatchObject({ type: 'WALKIN', recruitmentMethod: 'WALK_IN' });
    });

    it('retains the salary, venue and government fields the index advertises', () => {
        const [mapped] = FeedGeneratorService.mapFeedOpportunities([
            {
                id: 'job-1',
                category: 'WALKIN',
                status: 'PUBLISHED',
                recruitmentMethod: 'WALK_IN',
                sector: 'GOVERNMENT',
                salaryRange: '5-7 LPA',
                stipend: '20,000/month',
                driveDetails: { venueAddress: 'Acme Office, Hyderabad', dates: ['2026-12-01'] },
                governmentJobDetails: { department: 'Railways' },
            },
        ]);
        const [projected] = FeedGeneratorService.projectFeedIndex([mapped]);

        // These were destructured out of the mapped row, so the index listed
        // them in FEED_INDEX_FIELDS but always wrote nothing — every card had no
        // salary, every drive no venue and every government listing no details.
        expect(projected).toMatchObject({
            sector: 'GOVERNMENT',
            salaryRange: '5-7 LPA',
            stipend: '20,000/month',
            driveDetails: { venueAddress: 'Acme Office, Hyderabad' },
            governmentJobDetails: { department: 'Railways' },
        });
    });

    it('selects driveDetails and projects trimmed venue logistics with the drive mirrors', () => {
        // The bulk select must fetch the relation and both mirrors, or the
        // mapper below has nothing to emit (the original CDN omission).
        expect(FeedGeneratorService.getFeedSelectFields()).toMatchObject({
            driveDetails: true,
            driveCity: true,
            nextDriveAt: true,
        });

        const nextDriveAt = new Date('2026-12-20T00:00:00.000Z');
        const [mapped] = FeedGeneratorService.mapFeedOpportunities([
            {
                id: 'walkin-1',
                category: 'WALKIN',
                status: 'PUBLISHED',
                recruitmentMethod: 'WALK_IN',
                nextDriveAt,
                driveCity: 'Hyderabad',
                driveDetails: {
                    dates: ['2026-12-20'],
                    dateRange: '20 Dec 2026',
                    timeRange: '9:30 AM - 1:00 PM',
                    reportingTime: '9:00 AM',
                    venueAddress: 'HITEC City, Hyderabad',
                    venueLink: 'https://maps.example.test/hitec',
                    city: 'Hyderabad',
                    clusterName: 'HITEC City / Mindspace',
                    // Read at runtime off the selected relation; the mapper
                    // must carry it without assuming the column's type.
                    pincode: '500032',
                    latitude: 17.4474,
                    longitude: 78.3762,
                    landmark: 'Cyber Towers',
                    contactPerson: 'A. Recruiter',
                    contactPhone: '+91-9000000000',
                    requiredDocuments: ['Aadhaar', 'Resume'],
                },
            },
        ]);
        const [projected] = FeedGeneratorService.projectFeedIndex([mapped]);

        expect(projected.nextDriveAt).toEqual(nextDriveAt);
        expect(projected.driveCity).toBe('Hyderabad');
        expect(projected.driveDetails).toMatchObject({
            dates: ['2026-12-20'],
            dateRange: '20 Dec 2026',
            timeRange: '9:30 AM - 1:00 PM',
            reportingTime: '9:00 AM',
            venueAddress: 'HITEC City, Hyderabad',
            venueLink: 'https://maps.example.test/hitec',
            city: 'Hyderabad',
            clusterName: 'HITEC City / Mindspace',
            pincode: '500032',
            latitude: 17.4474,
            longitude: 78.3762,
            landmark: 'Cyber Towers',
        });
        // Public bulk payload: venue logistics yes, personal contact no.
        const details = projected.driveDetails as Record<string, unknown>;
        expect(details).not.toHaveProperty('contactPerson');
        expect(details).not.toHaveProperty('contactPhone');
        expect(details).not.toHaveProperty('requiredDocuments');
    });
});
