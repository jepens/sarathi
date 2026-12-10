'use client';

import { useSyncExternalStore } from 'react';

// Tailwind's `md` breakpoint: from here up the inbox shows two panes.
const QUERY = '(min-width: 768px)';

function subscribe(onChange: () => void) {
    const mql = window.matchMedia(QUERY);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
}

// True on a laptop-sized window. Used where the two layouts need different
// components mounted (each owning its own data), which CSS alone cannot do.
// The server assumes a laptop, the main device.
export function useIsDesktop(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(QUERY).matches,
        () => true,
    );
}
