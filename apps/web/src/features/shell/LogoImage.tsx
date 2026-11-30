import Image from 'next/image';
import { cn } from '@/ui/cn';

interface LogoImageProps {
    width: number;
    height: number;
    className?: string;
    /** The first logo in the viewport loads eagerly; the footer copy stays lazy. */
    priority?: boolean;
}

/**
 * The tracked PNG is the one source. A previous version added a <picture> source
 * pointing at an untracked webp, so production 404'd the source and showed a
 * broken image instead of falling back to the <img>.
 */
export function LogoImage({ width, height, className, priority = false }: LogoImageProps) {
    return (
        <div className="flex items-center justify-center rounded-lg bg-logo-bg p-1 shrink-0 shadow-sm">
            <Image
                src="/logo-white-optimized.png"
                alt="FresherFlow Logo"
                width={width}
                height={height}
                priority={priority}
                className={cn('object-contain', className)}
            />
        </div>
    );
}

export default LogoImage;
