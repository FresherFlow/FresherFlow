/**
 * The object key for a generated OG card.
 *
 * One stable key per card, overwritten on every render:
 *
 *   og/{opportunityId}.png
 *   og/companies/{companySlug}.png
 *
 * The objects are uploaded with a short max-age, not 'immutable', so an edit is
 * visible within minutes. An earlier version embedded updatedAt in the key to
 * make an immutable cache safe, which forced the web app, the worker and the
 * feed to agree on a timestamp format across separate deployments. When they
 * disagreed, every shared card 404'd with no error on either side. A stable key
 * cannot desynchronise: once the card has been rendered, the URL stays valid.
 *
 * This lives in its own module because the worker writes the object and the web
 * app advertises it, and neither can import from the other.
 */

export type OgCardRef =
    | { kind: 'job'; id: string }
    | { kind: 'company'; slug: string };

/** The R2 object key for a card. */
export function ogCardKey(ref: OgCardRef): string {
    if (ref.kind === 'job') return 'og/' + ref.id + '.png';
    return 'og/companies/' + ref.slug + '.png';
}

/** The public URL for a card. cdnBase may carry a trailing slash. */
export function ogCardUrl(cdnBase: string, ref: OgCardRef): string {
    return cdnBase.replace(/\/+$/, '') + '/' + ogCardKey(ref);
}
