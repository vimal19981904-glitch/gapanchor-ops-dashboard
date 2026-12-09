'use client';

import { useEffect } from 'react';

/**
 * Lightweight Visual Viewport keyboard & scroll stability guard for mobile/PWA.
 * - Keeps `--vvh` synced to `window.visualViewport.height` on mobile viewports so
 *   dialogs/drawers remain accessible above the virtual keyboard.
 * - Ensures the focused input stays visible without disturbing desktop layouts.
 */
export function ViewportStability() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const root = document.documentElement;
    let rafId = 0;

    const isMobileViewport = () => window.innerWidth <= 1024 || window.matchMedia('(pointer: coarse)').matches;

    const syncViewportHeight = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (!isMobileViewport()) {
          root.style.removeProperty('--vvh');
          return;
        }
        const height = vv ? vv.height : window.innerHeight;
        root.style.setProperty('--vvh', `${Math.round(height)}px`);

        // Guard against accidental horizontal drift when keyboard opens
        if (window.scrollX !== 0) {
          window.scrollTo({ left: 0, top: window.scrollY, behavior: 'instant' as ScrollBehavior });
        }
      });
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isMobileViewport()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;

      // Allow keyboard animation to settle, then ensure active input is visible
      setTimeout(() => {
        if (document.activeElement === target) {
          target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        }
      }, 120);
    };

    syncViewportHeight();
    vv?.addEventListener('resize', syncViewportHeight, { passive: true });
    document.addEventListener('focusin', handleFocusIn, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', syncViewportHeight);
      document.removeEventListener('focusin', handleFocusIn);
      root.style.removeProperty('--vvh');
    };
  }, []);

  return null;
}
