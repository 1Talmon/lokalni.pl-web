'use client';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { Search, Filter, ArrowUpDown, Info, MapPin, X, ChevronDown, Check, LocateFixed, Loader2 } from 'lucide-react';
import { useState, useMemo, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { useAppliedViewed, applyViewed, onAppHidden, onAppVisible } from '../utils/recentlyViewed';
import { ClientPortal } from '../components/ui/ClientPortal';
import { CityAutocomplete } from '../components/ui/CityAutocomplete';
import { cityService } from '../services/cityService';
import { ServiceSearchAutocomplete } from '../components/ui/ServiceSearchAutocomplete';
import { Service, Category } from '../types';
import { MobileMapSheet } from '../components/map/MobileMapSheet';
import { ServiceCard } from '../components/ui/ServiceCard';
import { serviceService, mapApiService } from '../services/serviceService';
import { apiClient } from '../services/apiClient';
import { CATEGORY_SLUG } from '../lib/seo-data';


// Typed one by one into the search placeholder — services young people actually offer here
const SEARCH_EXAMPLES = [
    'koszenie trawnika', 'paznokcie hybrydowe', 'korepetycje z matmy', 'detailing auta',
    'wyprowadzanie psa', 'montaż rolek', 'sesja zdjęciowa', 'tort na urodziny',
    'DJ na osiemnastkę', 'social media dla firm', 'mycie okien', 'składanie mebli',
    'lekcje gitary', 'opieka nad kotem', 'strona internetowa', 'makijaż na wesele',
];

// ── Custom sort dropdown — zastępuje brzydki natywny <select> na Androidzie ──
type SortBy = 'rating' | 'price-low' | 'distance' | 'verified';
const SORT_OPTS: { value: SortBy; label: string }[] = [
    { value: 'rating',    label: 'Polecane'   },
    { value: 'distance',  label: 'Odległość'  },
    { value: 'price-low', label: 'Cena'       },
    { value: 'verified',  label: 'Plus najpierw' },
];
const SortDropdown = ({ value, onChange, hasLocation }: { value: SortBy; onChange: (v: SortBy) => void; hasLocation: boolean }) => {
    // „Odległość” tylko z wybraną lokalizacją – bez niej nie ma od czego liczyć
    const opts = hasLocation ? SORT_OPTS : SORT_OPTS.filter(o => o.value !== 'distance');
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);
    const label = SORT_OPTS.find(o => o.value === value)?.label ?? 'Polecane';
    return (
        <div ref={ref} className="relative shrink-0 ml-3">
            <button
                onClick={() => setOpen(p => !p)}
                className="flex items-center gap-1.5 bg-white px-3 py-2 rounded-xl border border-gray-200 shadow-sm active:bg-gray-50 transition-colors"
            >
                <ArrowUpDown size={13} className="text-gray-400 shrink-0" />
                <span className="text-xs font-bold text-gray-700 whitespace-nowrap">{label}</span>
                <ChevronDown size={12} className={`text-gray-400 transition-transform duration-200 ${open ? '-rotate-180' : ''}`} />
            </button>
            <AnimatePresence>
                {open && (
                    <motion.ul
                        initial={{ opacity: 0, y: -6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.96 }}
                        transition={{ duration: 0.14, ease: 'easeOut' }}
                        className="absolute right-0 top-[calc(100%+6px)] bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden z-50 min-w-[150px] py-1"
                    >
                        {opts.map(opt => (
                            <li key={opt.value}>
                                <button
                                    onClick={() => {
                                        onChange(opt.value);
                                        setOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-sm font-semibold transition-colors ${
                                        opt.value === value
                                            ? 'text-[#6366F1] bg-indigo-50'
                                            : 'text-gray-700 active:bg-gray-50'
                                    }`}
                                >
                                    {opt.label}
                                    {opt.value === value && <Check size={14} className="text-[#6366F1] shrink-0" />}
                                </button>
                            </li>
                        ))}
                    </motion.ul>
                )}
            </AnimatePresence>
        </div>
    );
};

interface HomeViewProps {
    services: Service[];
    categories: Category[];
    activeCategory: string;
    setActiveCategory: (id: string) => void;
    searchQuery: string;
    setSearchQuery: (query: string) => void;
    searchDisplay: string;
    setSearchDisplay: (v: string) => void;
    location: string;
    setLocation: (loc: string) => void;
    setLocationCoords: (coords: { lat: number; lng: number } | null) => void;
    filterType: 'all' | 'offer' | 'request';
    setFilterType: (type: 'all' | 'offer' | 'request') => void;
    sortBy: 'rating' | 'price-low' | 'distance' | 'verified';
    setSortBy: (sort: 'rating' | 'price-low' | 'distance' | 'verified') => void;
    loadedCount: number;
    setLoadedCount: React.Dispatch<React.SetStateAction<number>>;
    onServiceClick: (service: Service) => void;
    onToggleFavorite: (id: string) => void;
    onStartChat: (service: Service, msg?: string) => void | Promise<void>;
    favorites: string[] | number[];
    isLoggedIn: boolean;
    showOnlineOnly: boolean;
    setShowOnlineOnly: (val: boolean) => void;
    onSearch?: (phrase: string, category: string) => void;
    skipInitialAnimation?: boolean;
    /** Wszystkie oferty (wszystkie strony API) dla mapy; bez tego mapa używa listy z ekranu. */
    mapServices?: Service[];
    setMapWanted?: (wanted: boolean) => void;
}

const HomeView = ({
    services,
    categories,
    activeCategory,
    setActiveCategory,
    searchQuery,
    setSearchQuery,
    searchDisplay,
    setSearchDisplay,
    location,
    setLocation,
    setLocationCoords,
    filterType,
    setFilterType,
    sortBy,
    setSortBy,
    loadedCount,
    setLoadedCount,
    onServiceClick,
    onToggleFavorite: _onToggleFavorite,
    onStartChat,
    favorites: _favorites,
    isLoggedIn,
    showOnlineOnly,
    setShowOnlineOnly,
    skipInitialAnimation,
    mapServices,
    setMapWanted,
}: HomeViewProps) => {
    // Oferty obejrzane w tej wizycie (tylko pamięć). Lista używa zamrożonej kopii (useAppliedViewed): „Polecane” zmieniają się
    // przy zmianie filtrów/wyszukiwania/sortowania albo po powrocie do karty po przerwie – nie po powrocie z oferty
    // (ta strona montuje listę od nowa, dlatego kopia żyje w module, nie w komponencie).
    const appliedViewed = useAppliedViewed();
    const { data: recommendedData } = useQuery({
        queryKey: ['recommended', isLoggedIn, appliedViewed.join(',')],
        queryFn:  () => serviceService.getRecommendedServices(appliedViewed),
        staleTime: 5 * 60 * 1000,
        placeholderData: keepPreviousData,
    });
    const recommendedServices = useMemo(() => (recommendedData?.data ?? []) as unknown as Service[], [recommendedData?.data]);
    const personalized = recommendedData?.source === 'personalized';

    // zmiana filtrów / wyszukiwania / sortowania = nowy układ (pierwszy przebieg, w tym ponowny montaż po powrocie z oferty, pomijamy)
    const filtersMounted = useRef(false);
    useEffect(() => {
        if (!filtersMounted.current) { filtersMounted.current = true; return; }
        applyViewed();
    }, [searchQuery, activeCategory, filterType, showOnlineOnly, location, sortBy]);

    // powrót do karty po dłuższej przerwie (VIEWED_BREAK_MS) = świeży układ
    useEffect(() => {
        const onVis = () => { if (document.visibilityState === 'visible') onAppVisible(); else onAppHidden(); };
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    // Category landings that exist (≥1 public offer): their chips render as real links so crawlers see the
    // site structure (/motoryzacja…). Chips without a landing stay buttons — no links to 404 pages.
    const { data: categoryLandingSlugs } = useQuery({
        queryKey: ['public-landings-categories'],
        queryFn: async () => {
            const res = await apiClient.get('/public/landings');
            if (!res.ok) return [] as string[];
            const json = await res.json();
            return ((json.data ?? []) as { slug: string; type: string }[]).filter(g => g.type === 'category').map(g => g.slug);
        },
        staleTime: 10 * 60 * 1000,
    });
    const categoryHref = (id: string): string | null => {
        const slug = CATEGORY_SLUG[id];
        return slug && categoryLandingSlugs?.includes(slug) ? `/${slug}` : null;
    };

    // "Polecane" (§11 ust. 4 Regulaminu): offers similar to the recently viewed ones go first (up to 6).
    // Only for the default order without a search phrase — on top of price/distance sorting or a search they'd break the order.
    const displayServices = useMemo(() => {
        if (searchQuery || sortBy !== 'rating' || recommendedServices.length === 0) return services;
        const noFilters = activeCategory === 'all' && filterType === 'all' && !showOnlineOnly && !location;
        const byId = new Map(services.map(s => [s.publicId, s]));
        if (!personalized) {
            // no history yet: popular offers missing from the first page are added on top (as before)
            if (!noFilters) return services;
            return [...recommendedServices.filter(s => !byId.has(s.publicId)).slice(0, 6), ...services];
        }
        // with filters only offers already in the results move up (they match the filters); without filters others can join
        const picks = recommendedServices.filter(s => noFilters || byId.has(s.publicId)).slice(0, 6);
        if (picks.length === 0) return services;
        const pickedIds = new Set(picks.map(s => s.publicId));
        return [...picks.map(s => byId.get(s.publicId) ?? s), ...services.filter(s => !pickedIds.has(s.publicId))];
    }, [recommendedServices, personalized, services, searchQuery, activeCategory, filterType, showOnlineOnly, location, sortBy]);

    const [rankingInfoOpen, setRankingInfoOpen] = useState(false);
    const rankingInfoRef = useRef<HTMLDivElement>(null);
    // ⓘ przy sortowaniu: zamknij po kliknięciu poza dymkiem lub klawiszem Esc
    useEffect(() => {
        if (!rankingInfoOpen) return;
        const onPointer = (e: PointerEvent) => {
            if (rankingInfoRef.current && !rankingInfoRef.current.contains(e.target as Node)) setRankingInfoOpen(false);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setRankingInfoOpen(false); };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [rankingInfoOpen]);
    const [showMap, setShowMap] = useState(false);
    // Mapa pobiera wszystkie strony ofert dopiero po otwarciu (lista na ekranie to tylko pierwsza strona).
    useEffect(() => { setMapWanted?.(showMap); }, [showMap, setMapWanted]);
    const pathname = usePathname();
    const HeroHeading = pathname === '/' ? 'h1' : 'p';
    useEffect(() => { if (pathname !== '/') setShowMap(false); }, [pathname]);

    const [, setHoveredServiceId] = useState<string | null>(null);
    const queryClient = useQueryClient();
    const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleCardMouseEnter = (publicId: string) => {
        setHoveredServiceId(publicId);
        prefetchTimerRef.current = setTimeout(() => {
            queryClient.prefetchQuery({
                queryKey: ['service', publicId],
                queryFn: async () => {
                    const res = await apiClient.get(`/services/${publicId}?track=0`);
                    if (!res.ok) throw new Error(`server_${res.status}`);
                    const json = await res.json();
                    return mapApiService(json.data ?? json);
                },
                staleTime: 10 * 60 * 1000,
            });
        }, 150);
    };
    const handleCardMouseLeave = () => {
        setHoveredServiceId(null);
        if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
    };
    const [, setIsMobile] = useState(false);
    const [isGpsLoading, setIsGpsLoading] = useState(false);
    const heroRef = useRef<HTMLDivElement>(null);
    const sentinelRef = useRef<HTMLDivElement>(null);

    // Resolves false when no position was obtained (denied / timeout); true once coords are set
    const handleGps = (): Promise<boolean> => {
        if (isGpsLoading) return Promise.resolve(true);
        setIsGpsLoading(true);
        return new Promise<boolean>(resolve => {
            navigator.geolocation.getCurrentPosition(
                async (pos) => {
                    const { latitude, longitude } = pos.coords;
                    setLocationCoords({ lat: latitude, lng: longitude });
                    // Reverse geocode is cosmetic (city label) — on failure keep the GPS coords as "Moja okolica"
                    const result = await cityService.getCityByLocation(latitude, longitude).catch(() => null);
                    setLocation(result ? result.nazwa : 'Moja okolica');
                    setIsGpsLoading(false);
                    resolve(true);
                },
                () => { setIsGpsLoading(false); resolve(false); },
                { timeout: 10000, maximumAge: 60000 },
            );
        });
    };

    const handleSortChange = (newSort: typeof sortBy) => {
        const prevSort = sortBy;
        setSortBy(newSort);
        // Distance needs a location — without one the list would silently stay in "newest" order
        // under a "Odległość" label, so fall back to the previous sort if GPS gives nothing
        if (newSort === 'distance' && !location) {
            handleGps().then(ok => { if (!ok) setSortBy(prevSort); });
        }
    };

    useEffect(() => {
        const check = () => setIsMobile(window.innerWidth < 768);
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, []);


    useEffect(() => {
        const p = new URLSearchParams(window.location.search);
        if (p.get('from') === 'lp') {
            window.history.replaceState({}, '', '/');
            setTimeout(() => {
                document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth' });
            }, 500);
        }
    }, []);

    const handleSearchClick = (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!searchDisplay.trim()) {
            setSearchQuery('');
            setSearchDisplay('');
            setActiveCategory('all');
            return;
        }
        // In-app: update state in-place — no navigation, no flash
        // External links (/keyword-city URLs) continue to work via SSR + AppShell pre-fill
        setSearchQuery(searchDisplay.trim());
        document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth' });
    };

    const nextBatchToPreload = services.slice(loadedCount, loadedCount + 24);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting && services.length > loadedCount) {
                    setLoadedCount(c => c + 24);
                }
            },
            { rootMargin: '400px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [services.length, loadedCount, setLoadedCount]);

    // Animate when the shown results actually change, not when a filter is tapped: while the new list loads the
    // previous one stays on screen (keepPreviousData), so a filter-based key faded the old cards out, faded the same
    // cards back in and then swapped them abruptly when the data arrived — 2–3 flashes per category change.
    // First 12 ids only, so a longer list growing at the end doesn't re-animate everything.
    const animationKey = useMemo(() => displayServices.slice(0, 12).map(s => s.publicId).join(','), [displayServices]);

    return (
        <motion.div
            initial={skipInitialAnimation ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
            className="pb-24 md:pb-32 bg-[#F4F4F9]"
        >
        
        {/* HERO SECTION */}
        <div ref={heroRef} className="bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] text-white py-8 md:py-16 px-4 md:px-6 rounded-b-[2rem] md:rounded-b-[3rem] shadow-2xl mb-6 md:mb-8 relative">
          
          <div className="absolute inset-0 overflow-hidden rounded-b-[2rem] md:rounded-b-[3rem] pointer-events-none">
              <div className="absolute top-[-10%] right-[-5%] w-64 h-64 bg-white opacity-5 rounded-full blur-3xl"></div>
              <div className="absolute bottom-[-10%] left-[-10%] w-80 h-80 bg-indigo-900 opacity-20 rounded-full blur-3xl"></div>
          </div>

          <div className="max-w-7xl mx-auto text-center md:text-left relative z-10">
            {/* HomeView stays mounted (hidden) behind other routes — only "/" may own the page's H1 */}
            <HeroHeading className="text-3xl md:text-6xl font-black mb-3 md:mb-4 leading-tight">
                Zarabiaj na tym, co umiesz, <br className="hidden md:block"/> lub znajdź kogoś tuż obok.
            </HeroHeading>
            <p className="text-white/90 text-base md:text-lg mb-8">
                Lokalne usługi od młodych z Twojej okolicy – od koszenia trawnika po montaż rolek.
            </p>

            <div className="bg-white rounded-2xl p-3 md:p-4 shadow-xl relative z-50">
              
              <form onSubmit={handleSearchClick} className="flex flex-col md:flex-row items-stretch md:items-center gap-3 md:gap-4 divide-y md:divide-y-0 md:divide-x divide-gray-100 relative">
                
                {/* 1. INPUT WYSZUKIWANIA */}
                <div className="flex-[1.5] w-full text-gray-900 pb-2 md:pb-0 md:pr-4 relative flex flex-col justify-center min-h-[60px] md:min-h-0">
                  <div className="flex items-center gap-2 md:gap-3 mb-1">
                    <Search className="text-gray-400" size={18} />
                    <label className="text-xs md:text-sm text-gray-500 font-medium">Czego szukasz?</label>
                  </div>
                  <div className="relative flex items-center">
                    <ServiceSearchAutocomplete
                        value={searchDisplay}
                        onChange={(v) => { setSearchDisplay(v); setSearchQuery(v); }}
                        onSelect={(phrase, category) => {
                            setSearchDisplay(phrase);
                            setSearchQuery(phrase);
                            if (category && category !== 'all') {
                                setActiveCategory(category);
                                serviceService.trackEvent('search', category);
                            }
                        }}
                        placeholder="Np. koszenie trawnika, paznokcie, korepetycje..."
                        placeholderExamples={SEARCH_EXAMPLES}
                        inputClassName="text-base md:text-lg border-none pr-8"
                    />
                    {searchDisplay && (
                        <button
                            type="button"
                            onClick={() => { setSearchDisplay(''); setSearchQuery(''); setActiveCategory('all'); }}
                            className="absolute right-0 text-gray-300 hover:text-gray-500 transition-colors p-1 z-10"
                        >
                            <X size={18} />
                        </button>
                    )}
                  </div>
                </div>

                {/* 2. LOKALIZACJA */}
                <div className="flex-1 w-full text-gray-900 pt-2 md:pt-0 md:px-4 relative z-10 flex flex-col justify-center min-h-[60px] md:min-h-0">
                    <div className={`flex flex-col justify-center ${showOnlineOnly ? 'opacity-50 pointer-events-none' : ''}`}>
                        <div className="flex items-center gap-2 md:gap-3 mb-1">
                            <MapPin className="text-gray-400" size={18} />
                            <label className="text-xs md:text-sm text-gray-500 font-medium">
                                {showOnlineOnly ? "Cała Polska" : "Lokalizacja"}
                            </label>
                        </div>
                        <div className="relative flex items-center">
                            <CityAutocomplete
                                value={location}
                                onChange={v => { setLocation(v); setLocationCoords(null); }}
                                onSelect={v => { setLocation(v); setLocationCoords(null); }}
                                onSelectWithCoords={(name, lat, lng) => {
                                    setLocation(name);
                                    setLocationCoords({ lat, lng });
                                }}
                                placeholder="Wpisz miasto..."
                                inputClassName="text-base md:text-lg py-1 pr-11"
                            />
                            {isGpsLoading ? (
                                <span className="absolute right-0 w-11 h-11 flex items-center justify-center">
                                    <Loader2 size={16} className="text-[#6366F1] animate-spin" />
                                </span>
                            ) : location && !showOnlineOnly ? (
                                <button
                                    type="button"
                                    onClick={() => { setLocation(''); setLocationCoords(null); }}
                                    className="absolute right-0 w-11 h-11 flex items-center justify-center text-gray-300 hover:text-gray-500 transition-colors"
                                >
                                    <X size={16}/>
                                </button>
                            ) : !showOnlineOnly ? (
                                <button
                                    type="button"
                                    onClick={handleGps}
                                    title="Użyj mojej lokalizacji"
                                    className="absolute right-0 w-11 h-11 flex items-center justify-center text-gray-300 hover:text-[#6366F1] transition-colors"
                                >
                                    <LocateFixed size={16}/>
                                </button>
                            ) : null}
                        </div>
                    </div>
                </div>

                {/* 3. PRZYCISKI SZUKAJ + MAPA */}
                <div className="pt-2 md:pt-0 md:pl-4 flex gap-2">
                    <button
                        type="submit"
                        className="bg-[#6366F1] text-white px-6 md:px-10 py-3 rounded-xl font-bold text-base md:text-lg hover:bg-[#4F46E5] w-full md:w-auto h-12 md:h-14 shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2"
                    >
                        <Search size={20} className="hidden md:block"/> Szukaj
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowMap(v => !v)}
                        title={showMap ? 'Ukryj mapę' : 'Pokaż mapę'}
                        className={`h-12 md:h-14 w-12 md:w-14 rounded-xl font-bold transition-all active:scale-95 flex items-center justify-center shrink-0 border-2 ${
                            showMap
                                ? 'bg-[#6366F1] border-[#6366F1] text-white shadow-lg'
                                : 'bg-white border-gray-200 text-gray-500 hover:border-[#6366F1] hover:text-[#6366F1]'
                        }`}
                    >
                        <MapPin size={20} />
                    </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        {/* MAPA — modal (wszystkie urządzenia) */}
        <ClientPortal>
            <AnimatePresence>
                {showMap && (
                    <MobileMapSheet
                        key="map-sheet"
                        services={mapServices && mapServices.length > 0 ? mapServices : displayServices}
                        onServiceClick={(s) => { setShowMap(false); onServiceClick(s); }}
                        location={location}
                        onClose={() => setShowMap(false)}
                    />
                )}
            </AnimatePresence>
        </ClientPortal>

        {/* KATEGORIE */}
        <div className="px-4 md:px-6 py-4 md:py-6 max-w-7xl mx-auto">
          <h2 className="text-lg md:text-xl font-bold text-gray-900 mb-3 md:mb-4">Kategorie</h2>
          <div className="flex gap-3 md:gap-4 overflow-x-auto pt-2 pb-4 md:pb-6 -mx-4 px-4 md:-mx-6 md:px-6 md:grid md:grid-cols-8 md:overflow-visible md:pb-0 scrollbar-hide snap-x">
            {categories.slice(0, 16).map((category) => {
              const href = categoryHref(category.id);
              // Colors switch instantly: animating background and text together passed through the same grey,
              // so for a few frames the tapped chip was a blank grey tile. Only lift/press stays animated.
              const chipClass = `min-w-[90px] md:min-w-0 p-2 md:p-3 rounded-2xl flex flex-col items-center justify-center transition-[transform,box-shadow] duration-200 h-24 md:h-28 snap-center border md:hover:-translate-y-1 active:scale-95 ${activeCategory === category.id ? 'bg-gray-900 text-white border-gray-900 shadow-lg' : 'bg-white text-gray-700 border-gray-100 shadow-sm'}`;
              const chipContent = (
                <>
                  <div className="mb-1 md:mb-2 text-xl md:text-2xl">
                      {category.icon}
                  </div>
                  <span className="font-semibold text-xs md:text-sm text-center leading-tight">{category.name}</span>
                </>
              );
              // A plain click filters in place as before; Ctrl/Cmd/middle click opens the landing natively.
              // stopImmediatePropagation: nextjs-toploader's document click listener (registered after React's
              // root listener) would start the top bar for this same-origin link and never finish it — no navigation.
              return href ? (
                <a
                  key={category.id}
                  href={href}
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey) return;
                    e.preventDefault();
                    e.nativeEvent.stopImmediatePropagation();
                    setActiveCategory(category.id);
                  }}
                  draggable={false}
                  style={{ WebkitTouchCallout: 'none' }}
                  className={chipClass}
                >
                  {chipContent}
                </a>
              ) : (
                <button key={category.id} onClick={() => setActiveCategory(category.id)} className={chipClass}>
                  {chipContent}
                </button>
              );
            })}
          </div>
        </div>

        {/* data-nosnippet: Google builds the home/landing snippet from our description, not from a list of offer
            cards (names, "Promowane"); each offer still has its own indexed page */}
        <div id="results-section" data-nosnippet="" className="px-4 md:px-6 py-4 md:py-6 max-w-7xl mx-auto">
          {/* FILTRY */}
          <div className="mb-6 md:mb-8">
              {/* Tytuł + Sortowanie */}
              <div className="flex items-center justify-between mb-3 md:mb-5">
                  <h2 className="text-lg md:text-3xl font-bold text-gray-900 leading-tight">
                      {location && !showOnlineOnly ? `Wyniki: ${location}` : 'Polecane usługi'}
                  </h2>
                  <div className="relative flex items-center gap-1 shrink-0">
                      {/* Zasady kolejności i oznaczenia „Promowane” (u.p.n.p.r. art. 6 ust. 3 i zał. pkt 11a) */}
                      <div ref={rankingInfoRef} className="shrink-0">
                          <button type="button" onClick={() => setRankingInfoOpen(o => !o)} aria-label="Jak ustalamy kolejność ofert" aria-expanded={rankingInfoOpen}
                              className="w-9 h-9 flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors">
                              <Info size={17} />
                          </button>
                          {rankingInfoOpen && (
                              <div className="absolute right-0 top-12 z-30 w-72 max-w-[calc(100vw-2rem)] bg-white border border-gray-200 rounded-2xl shadow-xl p-4 text-xs text-gray-600 leading-relaxed">
                                  Kolejność „Polecane” zależy głównie od ocen i liczby zrealizowanych rezerwacji, a na górze pokazujemy oferty podobne do ostatnio oglądanych. Oferty oznaczone <span className="font-bold text-violet-600">✦ Promowane</span> należą do Usługodawców z płatnym pakietem Plus, który podnosi ich pozycję. Po wybraniu miejsca domyślnie sortujemy od najbliższych.
                                  <Link href="/regulamin#ranking" className="block mt-2 font-semibold text-[#6366F1] hover:underline">Zasady kolejności w Regulaminie</Link>
                              </div>
                          )}
                      </div>
                      <SortDropdown value={sortBy} onChange={handleSortChange} hasLocation={!!location && !showOnlineOnly} />
                  </div>
              </div>

              {/* Segmented control + Zdalnie */}
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0 pb-0.5">
                  <div className="flex bg-gray-100 p-1 rounded-xl shrink-0">
                      <button onClick={() => setFilterType('all')} className={`px-3.5 py-1.5 md:px-5 md:py-2 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap active:scale-95 ${filterType === 'all' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                          Wszystkie
                      </button>
                      <button onClick={() => setFilterType('offer')} className={`px-3.5 py-1.5 md:px-5 md:py-2 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap active:scale-95 ${filterType === 'offer' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                          Oferty
                      </button>
                      <button onClick={() => setFilterType('request')} className={`px-3.5 py-1.5 md:px-5 md:py-2 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap active:scale-95 ${filterType === 'request' ? 'bg-white text-violet-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                          Zlecenia
                      </button>
                  </div>

                  <button onClick={() => setShowOnlineOnly(!showOnlineOnly)} style={{ willChange: 'transform' }} className="relative flex items-center gap-1.5 px-3.5 py-1.5 md:px-4 md:py-2 rounded-xl text-sm font-bold active:scale-95 whitespace-nowrap shrink-0">
                      <div style={{ willChange: 'transform' }} className={`absolute inset-0 rounded-xl pointer-events-none transition-colors ${showOnlineOnly ? 'bg-green-50' : 'bg-white'}`} />
                      <div style={{ willChange: 'transform' }} className={`absolute inset-0 rounded-xl border pointer-events-none transition-colors ${showOnlineOnly ? 'border-green-300' : 'border-gray-200'}`} />
                      <div style={{ willChange: 'transform' }} className={`relative w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${showOnlineOnly ? 'bg-green-500' : 'bg-gray-300'}`} />
                      <span style={{ willChange: 'transform' }} className={`relative transition-colors ${showOnlineOnly ? 'text-green-700' : 'text-gray-500'}`}>Zdalnie</span>
                  </button>
              </div>
          </div>

          {/* LISTA WYNIKÓW - KRÓL RESPONSYWNOŚCI (ZERO LAGÓW) */}
          <AnimatePresence mode="wait">
             <motion.div
                key={animationKey} 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.1 } }} // Wjazd 0.1s
                exit={{ opacity: 0, transition: { duration: 0.05 } }}  // Wyjazd 0.05s (Błyskawicznie)
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6"
             >
                {services.length === 0 && (
                  <div className="col-span-full flex flex-col items-center justify-center py-16 md:py-24 bg-white rounded-3xl border border-dashed border-gray-300">
                    <div className="bg-gray-50 p-4 rounded-full mb-4"><Filter size={32} className="text-gray-300" /></div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">Brak wyników</h3>
                    <p className="text-gray-400 font-medium text-center max-w-xs">Nie znaleziono usług spełniających Twoje kryteria. Spróbuj zmienić filtry lub lokalizację.</p>
                    <button onClick={() => { setFilterType('all'); setSearchQuery(''); setShowOnlineOnly(false); setLocation(''); setLocationCoords(null); }} className="mt-6 text-[#6366F1] font-bold hover:underline">Wyczyść filtry</button>
                  </div>
                )}

                {displayServices.slice(0, loadedCount).map((service, i) => (
                    <ServiceCard
                        key={service.publicId}
                        service={service}
                        onServiceClick={onServiceClick}
                        onStartChat={onStartChat}
                        onMouseEnter={() => service.publicId && handleCardMouseEnter(service.publicId)}
                        onMouseLeave={handleCardMouseLeave}
                        priority={i < 3}
                    />
                ))}
             </motion.div>
          </AnimatePresence>

          <div ref={sentinelRef} className="h-px" />
        </div>

        <div style={{ position: 'absolute', width: 0, height: 0, opacity: 0, overflow: 'hidden' }}>
            {nextBatchToPreload.map(service => (
                <img key={`preload-${service.publicId}`} src={service.image} alt="" loading="eager" />
            ))}
        </div>

      </motion.div>
    );
}

export default HomeView;
