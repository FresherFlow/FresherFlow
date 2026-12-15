'use client';

import { useEffect } from 'react';
import type LenisType from 'lenis';

/**
 * Lenis smooth scrolling for the landing page (the standard on modern
 * marketing sites). Disabled entirely under prefers-reduced-motion and on
 * coarse-pointer (touch) devices, which get native scrolling. The library
 * itself is imported dynamically inside the effect so its chunk is not in
 * the landing page's initial JS.
 */
export function SmoothScroll() {
    useEffect(() => {
        let cancelled = false;
        let cleanup: (() => void) | undefined;

        void (async () => {
            const finePointer = window.matchMedia('(pointer: fine)');
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            if (!finePointer.matches) return;

            const { default: Lenis } = await import('lenis');
            if (cancelled) return;

            const lenis: LenisType = new Lenis({
                duration: 1.2, // eased, not instant — the "expensive site" feel
                easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                touchMultiplier: 1.4,
            });

            // An unconditional rAF loop ran for the entire lifetime of the
            // landing page: a wakeup every frame even with no scroll in flight,
            // and continued while the tab was backgrounded. Gated on visibility
            // so a hidden tab costs nothing, and the loop is torn down on unmount.
            let raf = 0;
            let running = true;

            const loop = (time: number) => {
                lenis.raf(time);
                raf = requestAnimationFrame(loop);
            };
            const start = () => {
                if (running) return;
                running = true;
                raf = requestAnimationFrame(loop);
            };
            const stop = () => {
                if (!running) return;
                running = false;
                cancelAnimationFrame(raf);
            };

            const onVisibilityChange = () => {
                if (document.hidden) {
                    stop();
                    lenis.stop();
                } else {
                    lenis.start();
                    start();
                }
            };

            if (document.hidden) {
                running = false;
            } else {
                raf = requestAnimationFrame(loop);
            }
            document.addEventListener('visibilitychange', onVisibilityChange);

            cleanup = () => {
                stop();
                document.removeEventListener('visibilitychange', onVisibilityChange);
                lenis.destroy();
            };
        })();

        return () => {
            cancelled = true;
            cleanup?.();
        };
    }, []);

    return null;
}