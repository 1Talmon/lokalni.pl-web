'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { appStoreUrl } from '@/lib/appStore';

/**
 * Baner „Pobierz apkę” na telefonach z iOS: w przeglądarce TikToka (kanał nr 1 pobrań) i w innych przeglądarkach
 * bez własnego banera (Chrome, Instagram, Facebook…). Zwykły Safari pomijamy — pokazuje natywny Smart App Banner
 * z `apple-itunes-app` (layout.tsx), dwa paski naraz byłyby irytujące.
 * Wykrywanie wyłącznie po stronie klienta: HTML jest cache'owany na brzegu CF i wspólny dla wszystkich.
 */

const DISMISS_KEY = 'app-banner-dismissed-at';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

// Strony, na których baner przeszkadza (logowanie, linki z maili, dokumenty prawne).
const HIDDEN_PREFIXES = [
    'auth', 'reset-password', 'verify-email', 'delete-account', 'delete-account-confirm', 'review',
    'regulamin', 'polityka-prywatnosci', 'zgoda-rodzica', 'invite', 'r',
];

/** Kampania w App Store Connect; null = nie pokazuj banera. */
function detectCampaign(): string | null {
    const ua = navigator.userAgent;
    // `?appbanner=1` — wymuszenie do testów na podglądzie (dev), bez wpływu na produkcyjny ruch.
    if (new URLSearchParams(window.location.search).get('appbanner') === '1') return 'web_baner';
    // iPadOS w trybie „strona na komputer” podaje się za Maca, ale ma ekran dotykowy.
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    if (!ios) return null;
    if (/musical_ly|BytedanceWebview|TikTok|trill/i.test(ua)) return 'tiktok_baner';
    const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    return safari ? null : 'web_baner';
}

function wasDismissedRecently(): boolean {
    try {
        const at = Number(window.localStorage.getItem(DISMISS_KEY));
        return at > 0 && Date.now() - at < DISMISS_MS;
    } catch {
        return false;
    }
}

function track(event: string, campaign: string): void {
    // gtag istnieje tylko po zgodzie na analitykę; bez zgody `ga-disable` i tak blokuje wysyłkę.
    if (typeof window.gtag === 'function') window.gtag('event', event, { campaign });
}

export default function AppDownloadBanner() {
    const pathname = usePathname();
    const [campaign, setCampaign] = useState<string | null>(null);
    const [scrolledAway, setScrolledAway] = useState(false);

    useEffect(() => {
        if (wasDismissedRecently()) return;
        const found = detectCampaign();
        if (!found) return;
        setCampaign(found);
        track('app_banner_view', found);
    }, []);

    // Po przewinięciu w dół baner znika (nie zasłania treści), wraca po powrocie na górę strony.
    // Zdarzenie `scroll` nie bąbelkuje, a część widoków (np. strona główna z zakładkami) przewija się w własnym
    // kontenerze, nie w oknie — dlatego nasłuch w fazie przechwytywania na `window`.
    useEffect(() => {
        if (!campaign) return;
        const onScroll = (e: Event) => {
            const t = e.target;
            const y = t instanceof Element ? t.scrollTop : window.scrollY;
            setScrolledAway(y > 80);
        };
        window.addEventListener('scroll', onScroll, { passive: true, capture: true });
        return () => window.removeEventListener('scroll', onScroll, { capture: true });
    }, [campaign]);

    if (!campaign || HIDDEN_PREFIXES.includes(pathname.split('/')[1] ?? '')) return null;

    const dismiss = () => {
        try {
            window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
        } catch {
            // bez zapisu baner zniknie do końca wizyty
        }
        setCampaign(null);
        track('app_banner_dismiss', campaign);
    };

    return (
        <div
            role="region"
            aria-label="Pobierz aplikację MyLokalni"
            // Układ strony ma stały pasek nawigacji (fixed top-0), więc baner siedzi tuż pod nim — jak MaintenanceBanner.
            className={`fixed left-0 right-0 z-40 flex items-center gap-3 bg-white border-b border-gray-100 px-4 py-2 shadow-sm transition-transform duration-200 ${scrolledAway ? '-translate-y-full pointer-events-none' : 'translate-y-0'}`}
            style={{ top: 'var(--total-nav-h, calc(var(--nav-content-h, 73px) + env(safe-area-inset-top, 0px)))' }}
        >
            <img
                src="/icons/web-app-manifest-192x192.png"
                alt=""
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-xl shadow-sm"
            />
            <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-black text-gray-900">MyLokalni</p>
                <p className="truncate text-xs text-gray-500">Lokalne usługi w Twojej okolicy</p>
            </div>
            <a
                href={appStoreUrl(campaign)}
                onClick={() => track('app_banner_click', campaign)}
                className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white shadow-sm shadow-indigo-200 hover:bg-indigo-700 active:scale-95"
            >
                Pobierz
            </a>
            <button
                type="button"
                onClick={dismiss}
                aria-label="Zamknij"
                className="-mr-1 shrink-0 rounded-full p-2 text-gray-400 hover:bg-gray-100 active:scale-95"
            >
                <X size={16} />
            </button>
        </div>
    );
}
