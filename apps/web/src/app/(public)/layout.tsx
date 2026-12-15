import { SiteFooter } from '@/features/shell/SiteFooter';
import { PublicShell } from './_components/PublicShell';

/**
 * Server layout for the public route group. Pathname-dependent shell
 * decisions (profile-page bypass, footer gate) live in the one client
 * leaf (PublicShell); this layout stays a Server Component and renders
 * the footer itself so it never enters the client bundle.
 */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
    return (
        <PublicShell footer={<SiteFooter />}>
            {children}
        </PublicShell>
    );
}