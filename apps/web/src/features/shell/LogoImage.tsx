'use client';

import Image from 'next/image';
import { cn } from "@/ui/cn";

interface LogoImageProps {
    width: number;
    height: number;
    className?: string;
    /** The first logo in the viewport loads eagerly; the footer copy stays lazy. */
    priority?: boolean;
}

export function LogoImage({ width, height, className, priority = false }: LogoImageProps) {
    return (
        <div className="flex items-center justify-center rounded-lg bg-logo-bg p-1 shrink-0 shadow-sm">
            <picture>
                <source srcSet="/logo-white-optimized.webp" type="image/webp" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src="/logo-white-optimized.png"
                    alt="FresherFlow Logo"
                    width={width}
                    height={height}
                    loading={priority ? 'eager' : 'lazy'}
                    fetchPriority={priority ? 'high' : undefined}
                    className={cn("object-contain", className)}
                />
            </picture>
        </div>
    );
}

export default LogoImage;







