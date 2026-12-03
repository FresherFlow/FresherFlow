export type OgElement = {
    type: string;
    props: Record<string, unknown>;
};

export type OgChild = OgElement | string | number | null | undefined | false;

/**
 * Build a satori element without React.
 *
 * Cards are shared by the API, the worker and the web preview. Only the web
 * app has a JSX transform, so the low-level element shape is the common
 * language: `{ type, props }` is exactly what satori reads.
 */
export function h(
    type: string,
    props: Record<string, unknown> = {},
    ...children: OgChild[]
): OgElement {
    const kept = children.filter(
        (child): child is OgElement | string | number =>
            child !== null && child !== undefined && child !== false && child !== ''
    );

    return {
        type,
        props: kept.length > 0
            ? { ...props, children: kept.length === 1 ? kept[0] : kept }
            : props,
    };
}