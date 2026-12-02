import { useSyncExternalStore } from 'react';

/**
 * Offers opened during this visit, newest first — sent to /services/recommended so "Polecane" shows similar offers
 * right away (also without an account). Kept only in the page's memory: nothing is written to the device
 * (no cookie / localStorage), it disappears when the page or app is closed.
 */
const MAX = 10;
let viewed: string[] = [];
const listeners = new Set<() => void>();

export function markViewed(publicId: string) {
    if (viewed[0] === publicId) return;
    viewed = [publicId, ...viewed.filter(id => id !== publicId)].slice(0, MAX);
    listeners.forEach(l => l());
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => viewed;
const serverSnapshot: string[] = [];

export const useRecentlyViewed = () => useSyncExternalStore(subscribe, snapshot, () => serverSnapshot);

/**
 * Kopia „obejrzanych”, z której korzysta lista główna. Zmienia się tylko na wyraźny sygnał: zmiana filtrów,
 * wyszukiwania lub sortowania albo powrót do aplikacji po przerwie. Dzięki temu lista nie przetasowuje się
 * po powrocie z oferty (§11 ust. 4 Regulaminu dalej obowiązuje – podobne trafiają na górę przy następnym odświeżeniu).
 * Trzymana w pamięci modułu, a nie w komponencie: strona przeglądarki montuje listę od nowa po powrocie z oferty.
 */
export const VIEWED_BREAK_MS = 30 * 60 * 1000;
let applied: string[] = [];
let hiddenAt: number | null = null;
const appliedListeners = new Set<() => void>();

export function applyViewed() {
    if (applied === viewed) return;
    applied = viewed;
    appliedListeners.forEach(l => l());
}

/** Aplikacja / karta schowana – zapamiętujemy kiedy, żeby po dłuższej przerwie odświeżyć „Polecane”. */
export function onAppHidden() { hiddenAt = Date.now(); }
export function onAppVisible() {
    if (hiddenAt !== null && Date.now() - hiddenAt >= VIEWED_BREAK_MS) applyViewed();
    hiddenAt = null;
}

const subscribeApplied = (l: () => void) => { appliedListeners.add(l); return () => { appliedListeners.delete(l); }; };
export const useAppliedViewed = () => useSyncExternalStore(subscribeApplied, () => applied, () => serverSnapshot);
