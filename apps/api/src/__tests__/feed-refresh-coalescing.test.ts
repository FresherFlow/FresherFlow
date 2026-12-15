import { describe, expect, it } from 'vitest';
import {
    FEED_REFRESH_DEDUPLICATION_PREFIX,
    buildFeedRefreshJobOptions,
    feedRefreshDeduplicationId,
    parseFeedRefreshDebounceMs,
} from '@fresherflow/queue';
import { isUnchangedObject, md5HexEtag } from '@fresherflow/feed';

/**
 * Slice A coalescing + skip-unchanged contract, tested at the pure-helper
 * seam — no Redis, no R2.
 *
 * The queue behaviour itself (dedup while delayed, keepLastIfActive
 * follow-up) is BullMQ 5.x deduplication semantics, verified against the
 * installed bullmq types (DeduplicationOptions): at most 2 jobs per dedup
 * id (1 active + 1 waiting, latest data kept), key cleaned up on
 * completion/failure. What this suite pins is OUR decision surface: the
 * options enqueueFeedRefresh hands to BullMQ for each target, and the
 * ETag comparison that decides a jobs/ shard PUT can be skipped.
 */
describe('feed refresh coalescing options', () => {
    it('delays by the debounce window and dedupes per target for the job lifecycle', () => {
        expect(buildFeedRefreshJobOptions('bootstrap', 5000)).toEqual({
            delay: 5000,
            deduplication: {
                id: 'feed-refresh:bootstrap',
                keepLastIfActive: true,
            },
        });
    });

    it('coalesces targets independently: a resources refresh is never swallowed by a bootstrap one', () => {
        expect(feedRefreshDeduplicationId('resources')).toBe(
            `${FEED_REFRESH_DEDUPLICATION_PREFIX}resources`,
        );
        expect(feedRefreshDeduplicationId('resources')).not.toBe(
            feedRefreshDeduplicationId('bootstrap'),
        );
        expect(buildFeedRefreshJobOptions('resources', 5000).deduplication?.id).toBe(
            'feed-refresh:resources',
        );
    });

    it('falls back to bootstrap identity for an empty target', () => {
        expect(feedRefreshDeduplicationId('')).toBe('feed-refresh:bootstrap');
    });

    it('parses the debounce env like the old in-process debounce (default 5s)', () => {
        expect(parseFeedRefreshDebounceMs(undefined)).toBe(5000);
        expect(parseFeedRefreshDebounceMs('')).toBe(5000);
        expect(parseFeedRefreshDebounceMs('2000')).toBe(2000);
        expect(parseFeedRefreshDebounceMs('0')).toBe(0);
        expect(parseFeedRefreshDebounceMs('not-a-number')).toBe(5000);
        expect(parseFeedRefreshDebounceMs('-1500')).toBe(5000);
    });
});

describe('jobs/ shard skip-unchanged (MD5 ETag proof)', () => {
    // RFC 1321 / well-known MD5 test vectors.
    it('computes the MD5 hex S3/R2 returns as the ETag for a single-part PUT', () => {
        expect(md5HexEtag('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
        expect(md5HexEtag('hello')).toBe('5d41402abc4b2a76b9719d911017c592');
    });

    it('skips only on an exact ETag (quoted or not) + length match', () => {
        const body = '{"id":"job-1","title":"Engineer"}';
        const etag = md5HexEtag(body);
        const bytes = Buffer.byteLength(body, 'utf8');

        expect(isUnchangedObject({ ETag: etag, ContentLength: bytes }, body)).toBe(true);
        expect(isUnchangedObject({ ETag: '"' + etag + '"', ContentLength: bytes }, body)).toBe(true);
    });

    it('never skips on doubt: changed body, missing head, missing/non-MD5 ETag, wrong length', () => {
        const body = '{"id":"job-1","title":"Engineer"}';
        const etag = md5HexEtag(body);
        const bytes = Buffer.byteLength(body, 'utf8');

        expect(isUnchangedObject({ ETag: etag, ContentLength: bytes }, body + ' ')).toBe(false);
        expect(isUnchangedObject(null, body)).toBe(false);
        expect(isUnchangedObject({}, body)).toBe(false);
        expect(isUnchangedObject({ ETag: 'not-an-md5-etag', ContentLength: bytes }, body)).toBe(false);
        expect(isUnchangedObject({ ETag: etag, ContentLength: bytes + 1 }, body)).toBe(false);
    });
});
