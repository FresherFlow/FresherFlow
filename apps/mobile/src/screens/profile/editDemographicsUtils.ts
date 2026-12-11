export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

// ─── Constants ────────────────────────────────────────────────────────────────

export const GENDER_OPTIONS = [
    { label: 'Male', value: 'MALE' },
    { label: 'Female', value: 'FEMALE' },
    { label: 'Other', value: 'OTHER' },
];

export const CATEGORY_OPTIONS = [
    { label: 'General', value: 'GENERAL' },
    { label: 'OBC (Non-Creamy Layer)', value: 'OBC' },
    { label: 'SC', value: 'SC' },
    { label: 'ST', value: 'ST' },
    { label: 'EWS', value: 'EWS' },
];

export const YEARS = Array.from({ length: 70 }, (_, i) => String(2018 - i));

export const MONTHS = [
    { label: 'January', value: '01' },
    { label: 'February', value: '02' },
    { label: 'March', value: '03' },
    { label: 'April', value: '04' },
    { label: 'May', value: '05' },
    { label: 'June', value: '06' },
    { label: 'July', value: '07' },
    { label: 'August', value: '08' },
    { label: 'September', value: '09' },
    { label: 'October', value: '10' },
    { label: 'November', value: '11' },
    { label: 'December', value: '12' },
];

export const DAYS = Array.from({ length: 31 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    return { label: String(i + 1), value: d };
});

export const INDIAN_STATES = [
    'Andaman & Nicobar Islands',
    'Andhra Pradesh',
    'Arunachal Pradesh',
    'Assam',
    'Bihar',
    'Chandigarh',
    'Chhattisgarh',
    'Dadra & Nagar Haveli and Daman & Diu',
    'Delhi',
    'Goa',
    'Gujarat',
    'Haryana',
    'Himachal Pradesh',
    'Jammu & Kashmir',
    'Jharkhand',
    'Karnataka',
    'Kerala',
    'Ladakh',
    'Lakshadweep',
    'Madhya Pradesh',
    'Maharashtra',
    'Manipur',
    'Meghalaya',
    'Mizoram',
    'Nagaland',
    'Odisha',
    'Puducherry',
    'Punjab',
    'Rajasthan',
    'Sikkim',
    'Tamil Nadu',
    'Telangana',
    'Tripura',
    'Uttar Pradesh',
    'Uttarakhand',
    'West Bengal'
];

export const formatDob = (dob: Date | string | null | undefined): string => {
    if (!dob) return 'Not set';
    try {
        return new Date(dob).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
    } catch {
        return String(dob);
    }
};

export const getGenderLabel = (g: string | null | undefined): string => {
    if (!g) return 'Not set';
    return GENDER_OPTIONS.find(o => o.value === g)?.label ?? g;
};

export const getCategoryLabel = (c: string | null | undefined): string => {
    if (!c) return 'Not set';
    return CATEGORY_OPTIONS.find(o => o.value === c)?.label ?? c;
};
