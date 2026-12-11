export const getRelativeTime = (date: string | Date) => {
    const now = new Date();
    const sent = new Date(date);
    const diffInSecs = Math.floor((now.getTime() - sent.getTime()) / 1000);

    if (diffInSecs < 60) return 'just now';
    if (diffInSecs < 3600) return `${Math.floor(diffInSecs / 60)}m ago`;
    if (diffInSecs < 86400) return `${Math.floor(diffInSecs / 3600)}h ago`;
    if (diffInSecs < 604800) return `${Math.floor(diffInSecs / 86400)}d ago`;
    return sent.toLocaleDateString();
};

export const getPostedDateString = (date: string | Date) => {
    const d = new Date(date);
    const now = new Date();

    // Calculate the difference in calendar days
    const utc1 = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const utc2 = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.floor((utc2 - utc1) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'today';
    if (diffDays === 1) return 'yesterday';
    if (diffDays > 1 && diffDays < 7) return `${diffDays} days ago`;

    return `on ${d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`;
};
