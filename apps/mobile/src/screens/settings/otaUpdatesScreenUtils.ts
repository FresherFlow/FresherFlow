export type UpdateState = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'no-update' | 'error';

export type OtaManifest = {
    metadata?: { version?: string };
    extra?: { expoClient?: { version?: string }; eas?: { message?: string } };
    createdAt?: string;
    id?: string;
    message?: string;
};

export type OtaUpdateMetadata = {
    version: string;
    createdAt: string;
    message: string;
};

export const formatOtaDate = (value: string | Date): string =>
    new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });

export const getPendingUpdateMetadata = (): OtaUpdateMetadata => ({
    version: 'New Version Available',
    createdAt: formatOtaDate(new Date()),
    message: 'A background update has been downloaded and is ready to apply.',
});

export const buildUpdateMetadataFromManifest = (
    manifest: OtaManifest | null | undefined,
    fallbackVersion: string,
): OtaUpdateMetadata => {
    const version = manifest?.metadata?.version || manifest?.extra?.expoClient?.version || fallbackVersion;
    const createdAt = manifest?.createdAt
        ? formatOtaDate(manifest.createdAt)
        : formatOtaDate(new Date());

    return {
        version: manifest?.id ? `${version} (${manifest.id.substring(0, 8)})` : version,
        createdAt: createdAt,
        message: manifest?.message || manifest?.extra?.eas?.message || 'New update version released.',
    };
};

export const isUpdateCheckRejection = (rawMessage: string): boolean =>
    rawMessage.includes('rejected') || rawMessage.includes('Failed to check for update');
