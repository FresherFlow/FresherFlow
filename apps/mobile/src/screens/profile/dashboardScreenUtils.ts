export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

export const getContributorRank = (sharesCount: number) => {
    if (sharesCount === 0) return 'Newbie';
    if (sharesCount < 5) return 'Seed';
    if (sharesCount < 10) return 'Active';
    if (sharesCount < 25) return 'Star';
    return 'Champion';
};
