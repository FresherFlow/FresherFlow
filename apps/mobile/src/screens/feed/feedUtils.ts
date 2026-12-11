// Hex-append alpha for the feed screens. Deliberately not the `@/theme`
// alpha, which converts hex to `rgba(...)`: feed call sites emit an `AA`
// byte (e.g. `#F5F7F80c`), and unifying the formats would change their
// rendered opacity.
export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};
