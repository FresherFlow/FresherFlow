export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

export const getContributorRankTitle = (sharesCount: number) => {
    if (sharesCount === 0) return 'Newbie';
    if (sharesCount < 5) return 'Seed Contributor';
    if (sharesCount < 10) return 'Active Contributor';
    if (sharesCount < 25) return 'Star Sharer';
    return 'Community Champion';
};
