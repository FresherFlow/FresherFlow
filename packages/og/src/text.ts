/**
 * Trim to `max` characters, ending with a single ellipsis. Used for values
 * whose length comes from user or employer content, never for the headline
 * split (that keeps whole words).
 */
export function truncate(value: string, max: number): string {
    const text = value.trim();
    if (text.length <= max) return text;
    return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}\u2026`;
}

/**
 * Split a headline into at most two lines on word boundaries.
 *
 * When it has to wrap, the break is chosen near the visual middle rather than
 * after the first line that fits: greedy wrapping leaves a bare last word
 * ("...(Prime +" / "Digital)"), which reads like a mistake on a social card.
 * The second line is the only one that may end in an ellipsis.
 */
export function wrapTwoLines(value: string, maxCharsPerLine: number): [string] | [string, string] {
    const words = value.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];

    const full = words.join(' ');
    if (full.length <= maxCharsPerLine) return [full];

    // Prefer the split that makes the two lines closest in length, while both
    // still fit. This keeps whole words and never starts a line mid-word.
    let bestBreak = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    let firstLength = 0;

    for (let index = 0; index < words.length - 1; index += 1) {
        firstLength += (index === 0 ? 0 : 1) + words[index].length;
        const secondLength = full.length - firstLength - 1;

        if (firstLength <= maxCharsPerLine && secondLength <= maxCharsPerLine) {
            const score = Math.abs(firstLength - secondLength);
            if (score < bestScore) {
                bestScore = score;
                bestBreak = index;
            }
        }
    }

    if (bestBreak >= 0) {
        return [
            words.slice(0, bestBreak + 1).join(' '),
            words.slice(bestBreak + 1).join(' '),
        ];
    }

    // No balanced split fits (a single very long word, or a title far over the
    // budget). Fall back to greedy: fill the first line, then truncate the rest.
    const lines: string[] = [''];
    for (const word of words) {
        const current = lines[lines.length - 1];
        const candidate = current ? `${current} ${word}` : word;

        if (!current || candidate.length <= maxCharsPerLine) {
            lines[lines.length - 1] = candidate;
        } else if (lines.length === 1) {
            lines.push(word);
        } else {
            lines[1] = `${lines[1]} ${word}`;
        }
    }

    return [truncate(lines[0], maxCharsPerLine), truncate(lines[1], maxCharsPerLine)];
}