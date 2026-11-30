import { NextResponse, type NextRequest } from 'next/server';

// Social bots that need og: tags in <head> — rewrite to /og/* which is a
// top-level server component where generateMetadata lands in <head>, not after
// the (app)/ 'use client' layout RSC payload.
// Applebot is Apple's search crawler (Spotlight/Siri), not a link-preview bot — it gets the real page.
const SOCIAL_BOT_RE = /facebookexternalhit|Facebot|Twitterbot|LinkedInBot|WhatsApp|Slackbot|TelegramBot|redditbot/i;

// Landing slug pattern: single lowercase path segment (/hydraulik-warszawa)
const LANDING_SLUG_RE = /^\/[a-z][a-z0-9-]*$/;
// Paginated landing slug: /hydraulik-warszawa/2
const PAGINATED_SLUG_RE = /^\/[a-z][a-z0-9-]*\/\d+$/;

// Known app routes that share the single-segment pattern — must not get ISR cache headers.
// These are served by (app)/ or (public)/ layouts, not (seo)/[slug].
const APP_SEGMENTS = new Set([
    'chat', 'calendar', 'favorites', 'dashboard', 'booking-form', 'support',
    'faq', 'regulamin', 'polityka-prywatnosci', 'o-nas', 'zasady-bezpieczenstwa',
    'jak-to-dziala', 'zgoda-rodzica', 'auth', 'reset-password', 'verify-email',
    'delete-account', 'delete-account-confirm', 'invite', 'r',
    'service', 'profile', 'og', 'api', 'wpis', 'wpisy',
]);

// Legacy root-level service URL: /<title-slug>-<publicId> (publicId = 10 chars, nanoid alphabet,
// at least one uppercase letter). Anything else with uppercase (/FAQ) is a normal 404, not a service.
function isLegacyServicePath(pathname: string): boolean {
    if (!/^\/(?:[a-z0-9-]*-)?[A-Za-z0-9_-]{10}$/.test(pathname)) return false;
    return /[A-Z]/.test(pathname.slice(-10));
}

function buildCsp(): string {
    const isDev = process.env.NODE_ENV === 'development';
    return [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://connect.facebook.net https://accounts.google.com https://maps.googleapis.com https://www.googletagmanager.com`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        "connect-src 'self' https://api.mylokalni.pl wss://api.mylokalni.pl https://accounts.google.com https://maps.googleapis.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com",
        "frame-src 'self' https://accounts.google.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

// public/_headers only reaches static assets on Pages — rendered pages get these here
function applySecurityHeaders(headers: Headers, csp: string) {
    headers.set('Content-Security-Policy', csp);
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=()');
}

// Linki śledzące TikTok → App Store. `public/_redirects` nie działa z _worker.js (next-on-pages),
// dlatego tutaj. Statystyki: App Store Connect → Analytics → Campaigns (ct), pt = token dostawcy.
const APP_STORE_BASE = 'https://apps.apple.com/pl/app/mylokalni/id6788702057?l=pl&mt=8&pt=129137868';
const TIKTOK_LINKS: Record<string, string> = {
    '/tt1': 'tiktok1',
    '/tt2': 'tiktok2',
    '/tt3': 'tiktok3',
    '/tt4': 'tiktok4',
};

export function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    const tiktokCampaign = TIKTOK_LINKS[pathname];
    if (tiktokCampaign) {
        const res = NextResponse.redirect(`${APP_STORE_BASE}&ct=${tiktokCampaign}`, 302);
        res.headers.set('Cache-Control', 'public, max-age=0, s-maxage=3600');
        return res;
    }

    // _next/data is the legacy Pages Router data-fetching format.
    // App Router doesn't generate these — stale Googlebot/browser cache hits
    // land here and the CF Worker would otherwise return 500.
    if (pathname.startsWith('/_next/data/')) {
        return new NextResponse(null, { status: 404 });
    }

    // Service slugs at root level (e.g. /title-words-PublicId) come from old
    // indexed URLs or links. Service slugs always contain a mixed-case publicId
    // (uppercase letters), while landing slugs (keywords/cities) are lowercase.
    // Redirect permanently to /service/<slug> to preserve SEO link equity.
    if (isLegacyServicePath(pathname)) {
        const slug = pathname.slice(1);
        return NextResponse.redirect(new URL(`/service/${slug}`, request.url), 301);
    }

    const csp = buildCsp();

    const ua = request.headers.get('user-agent') ?? '';
    const isSocialBot = SOCIAL_BOT_RE.test(ua);

    // Rewrite social bot requests to /og/* — lightweight server pages where og:
    // tags land in <head> synchronously (not streamed after (app)/ RSC payload).
    if (isSocialBot) {
        if (pathname.startsWith('/service/') || pathname.startsWith('/profile/')) {
            const res = NextResponse.rewrite(new URL(`/og${pathname}`, request.url));
            applySecurityHeaders(res.headers, csp);
            return res;
        }
        // Landing slug pages: /auto-gdansk, /auto, /gdansk etc. (not app routes like /faq — those
        // are plain server pages with og: tags in <head> already)
        if (LANDING_SLUG_RE.test(pathname) && !APP_SEGMENTS.has(pathname.slice(1))) {
            const res = NextResponse.rewrite(new URL(`/og${pathname}`, request.url));
            applySecurityHeaders(res.headers, csp);
            return res;
        }
    }

    // Set edge Cache-Control headers for public SEO pages — not for social bots
    // (they get internally rewritten to /og/* which has its own cache policy).
    // ISR revalidate=3600 on pages; stale-while-revalidate allows CF edge to serve
    // stale content while regenerating, eliminating cold-miss latency spikes.
    if (!isSocialBot) {
        const firstSegment = pathname.split('/')[1] ?? '';
        const isLandingSlug =
            (LANDING_SLUG_RE.test(pathname) || PAGINATED_SLUG_RE.test(pathname)) &&
            !APP_SEGMENTS.has(firstSegment);

        if (isLandingSlug) {
            // Landing pages: ISR 1h, stale served for 24h, error fallback 7 days
            const response = NextResponse.next();
            response.headers.set(
                'Cache-Control',
                'public, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800',
            );
            applySecurityHeaders(response.headers, csp);
            return response;
        }

        if (pathname.startsWith('/service/') || pathname.startsWith('/profile/')) {
            // Service/profile: ISR 1h, stale served 30min (fresher — user-generated content)
            const response = NextResponse.next();
            response.headers.set(
                'Cache-Control',
                'public, s-maxage=3600, stale-while-revalidate=1800, stale-if-error=86400',
            );
            applySecurityHeaders(response.headers, csp);
            return response;
        }

        if (pathname === '/' || pathname === '/wpisy' || pathname.startsWith('/wpis/')) {
            // Home + posts: rendered on every hit otherwise (~20 ms CPU vs the 10 ms Workers Free
            // limit → intermittent 503). 5 min at the CF edge; cache is purged after each deploy.
            const response = NextResponse.next();
            response.headers.set(
                'Cache-Control',
                'public, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400',
            );
            applySecurityHeaders(response.headers, csp);
            return response;
        }
    }

    const response = NextResponse.next();
    applySecurityHeaders(response.headers, csp);
    return response;
}

export const config = {
    matcher: [
        '/_next/data/:path*',
        '/((?!_next|api|sitemap|robots|favicon|og-image|og-default|icons|manifest|.*\\.txt).*)',
    ],
};
