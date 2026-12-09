// src/hooks/useAppLogic.ts
import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { navPush } from '../utils/navState';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { usePersistedState } from './usePersistedState';
import { useMyProfile } from './useMyProfile';
import { useNotifications } from './useNotifications';
import { usePushNotifications } from './usePushNotifications';
import { usePublicProfile } from './usePublicProfile';
import { useWebSocket } from './useWebSocket';
import { authService } from '../services/authService';
import { notificationService } from '../services/notificationService';
import { serviceService, mapApiService, type ApiService } from '../services/serviceService';
import { chatService, type ApiChatSession } from '../services/chatService';
import { apiClient, refreshSession } from '../services/apiClient';
import { unregisterPushToken, takePendingNavigation, setActiveChatId } from '../services/pushNotificationService';
import { createServiceUrl } from '../utils/helpers';
import { isRemoteService } from '../utils/serviceUtils';
import { CITY_COORDS } from '../data/constants';
import { Service, UserProfile } from '../types';
import { tokenUtils } from '../utils/tokenUtils';
import { secureStorage } from '../utils/secureStorage';
import { submitBooking, executeBookingAction, rescheduleBooking } from './domain/bookingActions';
import { submitService } from './domain/serviceActions';
import { startChatWith, sendMessage } from './domain/chatActions';
import { useToastState } from './domain/useToastState';
import { useModalState } from './domain/useModalState';
import { navigateWhenReady, prepareServicePage } from '../utils/navPrepare';
import { loginHref } from '../utils/authRedirect';


export const useAppLogic = () => {
    const router = useRouter();
    const pathname = usePathname();
    const queryClient = useQueryClient();

    // --- STAN UI ---
    const [activeCategory, setActiveCategory] = useState('all');
    const [searchQuery, setSearchQuery] = useState(() => {
        if (typeof window === 'undefined') return '';
        const p = new URLSearchParams(window.location.search);
        return p.get('q') ?? '';
    });
    const [searchDisplay, setSearchDisplay] = useState(() => {
        if (typeof window === 'undefined') return '';
        const p = new URLSearchParams(window.location.search);
        return p.get('q') ?? '';
    });
    const [location, setLocation] = usePersistedState('user_location', '');
    const [pickedCoords, setPickedCoords] = usePersistedState<{ lat: number; lng: number } | null>('user_location_coords', null);
    // With a chosen place the nearest offers come first (owner's decision 2026-10-28) — the list also holds
    // providers from nearby towns whose travel radius covers the place; "Polecane" stays one tap away.
    const [sortBy, setSortBy] = useState<'rating' | 'price-low' | 'distance' | 'verified'>(() => (location ? 'distance' : 'rating'));
    const prevLocationRef = useRef(location);
    useEffect(() => {
        if (prevLocationRef.current === location) return;
        prevLocationRef.current = location;
        // A new place → nearest first; place cleared → "distance" has nothing to measure from → back to "Polecane"
        setSortBy(prev => (location ? 'distance' : prev === 'distance' ? 'rating' : prev));
    }, [location]);
    const [filterType, setFilterType] = useState<'all' | 'offer' | 'request'>('all');
    const [showOnlineOnly, setShowOnlineOnly] = useState(false);
    const [isLoggedIn, setIsLoggedIn] = usePersistedState('is_logged_in', false);
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const { toasts, addToast, removeToast } = useToastState();
    const {
        activeModal, setActiveModal,
        showNotifications, setShowNotifications,
        reportData, supportContext,
        activeSupportTicketId, setActiveSupportTicketId,
        editingServiceId, setEditingServiceId,
        editingServiceFull, setEditingServiceFull,
        openReportModal, openSupportModal,
        openSupportTicket, closeSupportTicket,
    } = useModalState();
    const [loadedCount, setLoadedCount] = useState(48);
    const [isBookingLoading, setIsBookingLoading] = useState(false);
    const [initialChatText, setInitialChatText] = useState<string>('');
    const [selectedService, setSelectedService] = useState<Service | null>(null);
    const [currentChatId, setCurrentChatId] = useState<string | null>(null);
    const [currentChatServiceId, setCurrentChatServiceId] = useState<string | null>(null);

    // --- STARTUP SILENT REFRESH ───────────────────────────────────────────────
    // accessToken lives ONLY in memory (XSS-safe). On page refresh the token is
    // gone → we silently restore it via the httpOnly refreshToken cookie before
    // rendering any authenticated content or opening the WebSocket.
    const [isLoadingApp, setIsLoadingApp] = useState(true);
    // Start true on service/profile routes so there's no flash between startup loading and page loading
    const [isNavLoading, setIsNavLoading] = useState(
        () => pathname.startsWith('/service/') || pathname.startsWith('/profile/')
    );

    useEffect(() => {
        if (!isLoggedIn) { setIsLoadingApp(false); return; }
        if (tokenUtils.get()) { setIsLoadingApp(false); return; } // already in memory (fresh login)

        (async () => {
            try {
                // Same single refresh as apiClient's 401 retry — two parallel refreshes = "theft" → logout
                const outcome = await refreshSession();
                if (outcome === 'unauthorized') {
                    setIsLoggedIn(false);
                    setUserProfile(null);
                    setActiveModal('none');
                    setCurrentChatId(null);
                    tokenUtils.clearAll();
                    await secureStorage.removeRefreshToken();
                    queryClient.clear();
                    // Stay on the current page as a guest — a visitor from Google must not be
                    // bounced to /auth just because an old session expired.
                }
                // 'error' (no network / 5xx) → stay signed in, the next request retries
            } catch {
                // Błąd sieci — NIE wylogowuj
            } finally {
                setIsLoadingApp(false);
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // --- LOGOUT wymuszony przez apiClient (wygasły RT w trakcie sesji) ─────────
    useEffect(() => {
        const handle = () => {
            // Zapisz token push i JWT zanim zostaną wyczyszczone
            const pushToken = localStorage.getItem('push_device_token');
            const jwt = tokenUtils.get();
            localStorage.removeItem('push_device_token');
            if (pushToken && jwt) {
                const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.mylokalni.pl/api';
                fetch(`${apiUrl}/notifications/device-token`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${jwt}` },
                    credentials: 'include',
                    body: JSON.stringify({ token: pushToken }),
                }).catch(() => {});
            }
            setIsLoggedIn(false);
            setUserProfile(null);
            setActiveModal('none');
            setCurrentChatId(null);
            tokenUtils.clearAll();
            secureStorage.removeRefreshToken().catch(() => {});
            queryClient.clear();
            router.push(loginHref());
        };
        window.addEventListener('auth:logout-required', handle);
        return () => window.removeEventListener('auth:logout-required', handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // --- PUSH NOTIFICATION — wspólna logika nawigacji ─────────────────────────
    // fromKilledApp=true: review_received/reply kieruje na stronę usługi zamiast dashboardu
    const handlePushData = useCallback(async (data: Record<string, string>, fromKilledApp = false) => {
        if (data.type === 'message' && data.sessionId) {
            setCurrentChatId(data.sessionId);
            setActiveModal('chat_detail');
            router.push('/chat');
        } else if (data.type === 'like' && data.sessionId) {
            setCurrentChatId(data.sessionId);
            setActiveModal('chat_detail');
            router.push('/chat');
        } else if (data.type === 'booking') {
            if (data.bookingId) router.push(`/dashboard?tab=orders&bookingId=${encodeURIComponent(data.bookingId)}`);
            else navPush(router, '/dashboard', { openTab: 'orders', bookingTab: data.bookingTab || 'incoming' });
        } else if (data.type === 'review_reply' && data.servicePublicId) {
            // reply to my review → the offer where it's shown
            router.push(`/service/${data.servicePublicId}`);
        } else if (data.type === 'review_received' || data.type === 'review_reply') {
            if (fromKilledApp && data.servicePublicId) router.push(`/service/${data.servicePublicId}`);
            else navPush(router, '/dashboard', { openDetail: 'reviews' });
        } else if (data.type === 'review' && data.bookingId) {
            router.push(`/review/${data.bookingId}`);
        } else if (data.type === 'review') {
            navPush(router, '/dashboard', { openTab: 'orders', bookingTab: 'outgoing' });
        } else if (data.type === 'post' && data.providerUid) {
            router.push(`/profile/${data.providerUid}`);
        } else if (data.type === 'system' || data.type === 'premium') {
            router.push('/dashboard');
        } else if (data.type === 'support_ticket' && data.ticketId) {
            setActiveSupportTicketId(data.ticketId);
            router.push('/dashboard');
        }
    }, [router])

    // --- PUSH NOTIFICATION TAP — nawigacja po kliknięciu ─────────────────────
    useEffect(() => {
        const handle = (e: Event) => {
            if (!isLoggedIn) return
            const data = (e as CustomEvent<Record<string, string>>).detail
            if (!data) return
            handlePushData(data)
        }
        window.addEventListener('push:navigate', handle)
        return () => window.removeEventListener('push:navigate', handle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoggedIn])

    // Killed app case — sprawdź pending nawigację gdy auth się przywróci
    useEffect(() => {
        if (!isLoggedIn || isLoadingApp) return
        const data = takePendingNavigation()
        if (!data) return
        handlePushData(data, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoggedIn, isLoadingApp])

    // --- WEBSOCKET — real-time push ───────────────────────────────────────────
    // Pass token only after startup restore is complete to avoid connecting with null token
    const wsToken = isLoggedIn && !isLoadingApp ? tokenUtils.get() : null;
    useWebSocket(isLoggedIn && !isLoadingApp, wsToken);

    // --- PROFIL I NOTYFIKACJE ---
    // Blokuj wszystkie authenticated queries podczas isLoadingApp — token jeszcze nie wróciło z refresh.
    // Bez tego useMyProfile/useNotifications strzelają 401, apiClient próbuje refresh równolegle
    // z startup refresh → ten sam RT użyty dwa razy → theft detection → SESSION_COMPROMISED.
    const authReady = isLoggedIn && !isLoadingApp;
    const { data: freshUser } = useMyProfile(authReady);
    const { unreadNotifications, hasUnreadMessages, notificationList } = useNotifications(authReady);

    useEffect(() => {
        if (!freshUser) return;
        setUserProfile(prev => {
            if (!prev) return freshUser;
            const updates: Record<string, unknown> = {};
            if (freshUser.isPremium !== undefined && freshUser.isPremium !== prev.isPremium) updates.isPremium = freshUser.isPremium;
            if (freshUser.zdjecieTla !== undefined) updates.zdjecieTla = freshUser.zdjecieTla;
            return Object.keys(updates).length ? { ...prev, ...updates } : prev;
        });
        const bgUrl: string | null = freshUser.zdjecieTla ?? null;
        if (bgUrl) { const img = new Image(); img.src = bgUrl; }
    }, [freshUser]);

    // --- USŁUGI Z API ---
    const apiSort = sortBy === 'rating' ? 'rating'
        : sortBy === 'price-low' ? 'price_asc'
        : sortBy === 'distance' ? 'distance'
        : sortBy === 'verified' ? 'verified'
        : 'newest';

    // Koordynaty dla filtrowania geo: picked z autocomplete (wszystkie 259 miast z DB)
    // albo fallback na CITY_COORDS (38 hardkodowanych — dla odtworzonych z localStorage)
    const userCoords = useMemo(() => {
        if (!location) return null;
        if (pickedCoords) return pickedCoords;
        // "Moja okolica" (GPS without a resolved city) only makes sense with its coords
        if (location === 'Moja okolica') return null;
        const raw = CITY_COORDS[location];
        if (!raw) return null;
        const [lat, lng] = raw.split(',').map(Number);
        if (isNaN(lat) || isNaN(lng)) return null;
        return { lat, lng };
    }, [location, pickedCoords]);

    const { data: servicesData, isLoading: servicesLoading } = useQuery({
        queryKey: ['services', activeCategory, filterType, location, userCoords?.lat, userCoords?.lng, showOnlineOnly, searchQuery, apiSort],
        queryFn: () => serviceService.getServices({
            limit: 50,
            category: activeCategory !== 'all' ? activeCategory : undefined,
            type: filterType !== 'all' ? filterType : undefined,
            // Z geo/onlineOnly: nie filtrujemy po mieście (zdalne nie mają miasta)
            // Bez geo: fallback na city ILIKE
            city: (userCoords || showOnlineOnly) ? undefined : (location && location !== 'Moja okolica' ? location : undefined),
            query: searchQuery.trim() || undefined,
            sort: apiSort,
            onlineOnly: showOnlineOnly || undefined,
            userLat: userCoords?.lat,
            userLng: userCoords?.lng,
        }),
        staleTime: 1000 * 30,
        // Keep the current cards on screen while a new sort/filter loads — otherwise the list
        // empties for a moment and flashes "Brak wyników" before the new order arrives
        placeholderData: keepPreviousData,
    });

    const allServices: Service[] = useMemo(() => (servicesData?.data ?? []) as unknown as Service[], [servicesData]);

    // Mapa: lista na ekranie głównym to jedna strona (limit 50), a mapa ma pokazać wszystkie oferty z tymi samymi filtrami.
    // Pobieramy wszystkie strony dopiero po otwarciu mapy (HomeView woła setMapWanted).
    const [mapWanted, setMapWanted] = useState(false);
    const { data: mapServicesData } = useQuery({
        queryKey: ['services-map', activeCategory, filterType, location, userCoords?.lat, userCoords?.lng, showOnlineOnly, searchQuery],
        queryFn: () => serviceService.getAllServices({
            category: activeCategory !== 'all' ? activeCategory : undefined,
            type: filterType !== 'all' ? filterType : undefined,
            city: (userCoords || showOnlineOnly) ? undefined : (location && location !== 'Moja okolica' ? location : undefined),
            query: searchQuery.trim() || undefined,
            sort: apiSort,
            onlineOnly: showOnlineOnly || undefined,
            userLat: userCoords?.lat,
            userLng: userCoords?.lng,
        }),
        enabled: mapWanted,
        staleTime: 1000 * 30,
        placeholderData: keepPreviousData,
    });
    const mapServices: Service[] | undefined = useMemo(() => mapServicesData as unknown as Service[] | undefined, [mapServicesData]);

    // --- MOJE USŁUGI ---
    const { data: myServicesData, refetch: refetchMyServices } = useQuery({
        queryKey: ['my-services'],
        queryFn: () => serviceService.getMyServices(),
        enabled: authReady,
        staleTime: 1000 * 30,
    });
    const myServices: Service[] = useMemo(() => (myServicesData ?? []) as unknown as Service[], [myServicesData]);

    // --- ULUBIONE ---
    const { data: favoritesData, refetch: refetchFavorites } = useQuery({
        queryKey: ['favorites'],
        queryFn: async () => {
            const res = await apiClient.get('/favorites');
            if (!res.ok) throw new Error(`Błąd pobierania ulubionych (${res.status})`);
            const json = await res.json();
            return (json.data ?? []).map((s: ApiService) => mapApiService(s));
        },
        enabled: authReady,
        staleTime: 1000 * 60,
    });
    const favServices: Service[] = useMemo(() => (favoritesData ?? []) as unknown as Service[], [favoritesData]);
    const favoriteIds: Set<string> = useMemo(() => new Set(favServices.map(s => s.publicId).filter((id): id is string => !!id)), [favServices]);

    // App-level optimistic toggles — survive navigation (unlike component useState)
    const [pendingToggles, setPendingToggles] = useState<Map<string, boolean>>(new Map());
    const effectiveFavoriteIds: Set<string> = useMemo(() => {
        const result = new Set(favoriteIds);
        // Seed from allServices.isFavorite so hearts are correct as soon as the services
        // list loads — no need to wait for the separate ['favorites'] query to resolve.
        if (isLoggedIn) {
            allServices.forEach(s => {
                if (s.isFavorite && s.publicId && !pendingToggles.has(s.publicId)) result.add(s.publicId);
            });
        }
        pendingToggles.forEach((isFav, publicId) => { if (isFav) result.add(publicId); else result.delete(publicId); });
        return result;
    }, [favoriteIds, pendingToggles, allServices, isLoggedIn]);

    // --- CHATY ---
    const { data: chatSessionsData, refetch: refetchChats } = useQuery({
        queryKey: ['chats'],
        queryFn: () => chatService.getSessions(),
        enabled: authReady,
        refetchInterval: false,
        refetchOnWindowFocus: true,
        staleTime: 5000,
    });
    const chatSessions = useMemo(() => chatSessionsData ?? [], [chatSessionsData]);

    // --- MUTACJE ---
    const toggleFavoriteMutation = useMutation({
        mutationFn: async ({ publicId, remove }: { publicId: string; remove: boolean }) => {
            const res = remove
                ? await apiClient.delete(`/favorites/${publicId}`)
                : await apiClient.put(`/favorites/${publicId}`, {});
            if (!res.ok) throw new Error(`favorite_error_${res.status}`);
        },
        onMutate: ({ publicId, remove }) => {
            if (remove) {
                queryClient.setQueryData<ReturnType<typeof mapApiService>[]>(['favorites'], (old) =>
                    old ? old.filter(s => s.publicId !== publicId) : old
                );
            } else {
                const serviceData = queryClient.getQueryData<ReturnType<typeof mapApiService>>(['service', state.selectedService?.publicId ?? '']);
                if (serviceData) {
                    queryClient.setQueryData<ReturnType<typeof mapApiService>[]>(['favorites'], (old) =>
                        old ? [{ ...serviceData, isFavorite: true }, ...old] : [{ ...serviceData, isFavorite: true }]
                    );
                }
            }
            setPendingToggles(prev => new Map(prev).set(publicId, !remove));
        },
        onSuccess: async (_data, { publicId }) => {
            // zdarzenie „ulubione” zapisuje serwer (PUT /favorites/:id)
            await refetchFavorites();
            setPendingToggles(prev => { const m = new Map(prev); m.delete(publicId); return m; });
            queryClient.invalidateQueries({ queryKey: ['service'] });
        },
        onError: (_err, { publicId }) => {
            refetchFavorites();
            setPendingToggles(prev => { const m = new Map(prev); m.delete(publicId); return m; });
        },
    });

    const deleteServiceMutation = useMutation({
        mutationFn: (publicId: string) => serviceService.deleteService(publicId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['services'] });
            queryClient.invalidateQueries({ queryKey: ['my-services'] });
        },
    });

    // --- FILTROWANIE (backup — już zrobione przez API) ---
    const filteredServices = useMemo(() => {
        return allServices.filter(service => {
            if (showOnlineOnly) return isRemoteService(service);
            // lokalizację filtruje API (także wpisane ręcznie miasto → współrzędne, Regulamin §11 ust. 2): w wynikach są też
            // usługodawcy z okolicznych miejscowości, którzy dojeżdżają – filtr po nazwie miasta tutaj by ich wyciął
            return true;
        });
    }, [allServices, showOnlineOnly]);

    usePushNotifications(authReady, addToast);

    // Synchronizuj aktywny czat z serwisem push — wycisza powiadomienia od rozmówcy
    useEffect(() => {
        setActiveChatId(activeModal === 'chat_detail' ? currentChatId : null);
    }, [currentChatId, activeModal]);

    // Gdy panel powiadomień się zamyka → oznacz wszystkie jako przeczytane
    const prevShowNotifications = useRef(false);
    useEffect(() => {
        const wasOpen = prevShowNotifications.current;
        prevShowNotifications.current = showNotifications;
        if (wasOpen && !showNotifications) {
            notificationService.markAllAsRead().then(() => {
                queryClient.invalidateQueries({ queryKey: ['notification-counts'] });
                queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
            });
        }
    }, [showNotifications, queryClient]);

    // --- LOGOUT ---
    const handleLogout = async () => {
        await unregisterPushToken().catch(() => {});
        try { await authService.logout(); } catch { /* best-effort */ }
        setIsLoggedIn(false);
        setUserProfile(null);
        setActiveModal('none');
        setCurrentChatId(null);
        queryClient.clear();
        router.push('/');
        addToast("Wylogowano");
    };

    // --- OGŁOSZENIA: submit przez API + upload zdjęć ---
    const handleServiceSubmit = useCallback(async (rawData: unknown) => {
        await submitService(rawData, { addToast, queryClient, refetchMyServices, userProfile, freshUser, setActiveModal });
    }, [addToast, queryClient, refetchMyServices, freshUser, userProfile]);

    // --- CHAT: otwórz / stwórz sesję ---
    const startChat = useCallback(async (s: Service, msg: string = '') => {
        await startChatWith(s, msg, { isLoggedIn, router, chatSessions: chatSessions as ApiChatSession[], setInitialChatText, setCurrentChatServiceId, setCurrentChatId, setActiveModal });
    }, [isLoggedIn, router, chatSessions]);

    // --- BOOKING ---
    const handleBookingSubmit = useCallback(async (e: React.FormEvent) => {
        await submitBooking(e, { selectedService, addToast, router, refetchChats, setCurrentChatId, setCurrentChatServiceId, setIsBookingLoading });
    }, [selectedService, addToast, router, refetchChats]);

    const handleBookingAction = useCallback(async (
        chatId: string | null,
        bookingId: number | string,
        action: 'accept' | 'decline' | 'cancel' | 'complete'
    ) => {
        await executeBookingAction(chatId, bookingId, action, { addToast, queryClient, setCurrentChatId, setActiveModal });
    }, [addToast, queryClient]);

    // =================== STATE + ACTIONS ===================

    const state = {
        isLoggedIn, userProfile, freshUser, unreadNotifications, hasUnreadMessages, notificationList,
        showNotifications, location, favorites: Array.from(effectiveFavoriteIds), chatSessions, selectedService,
        isBookingLoading, servicesLoading, toasts, activeModal, currentChatId, currentChatServiceId,
        initialChatText, editingServiceId, editingServiceFull, allServices, reportData, supportContext, activeSupportTicketId, isLoadingApp, isNavLoading,
        myDashboardServices: myServices,
        favServices,
        homeProps: {
            services: filteredServices, activeCategory, searchQuery, searchDisplay, location,
            filterType, sortBy, loadedCount, favorites: Array.from(effectiveFavoriteIds),
            isLoggedIn, showOnlineOnly, mapServices,
        },
        isFullScreen: ['/auth', '/login', '/register', '/booking-form', '/verify-email']
            .some(p => pathname.startsWith(p)),
    };

    const actions = {
        addToast,
        handleLogout,
        removeToast,
        onServiceClick: (s: Service) => {
            setSelectedService(s);
            setIsNavLoading(true);
            const url = `/service/${createServiceUrl(s.title, s.publicId ?? '')}`;
            // The current page stays (top progress bar) until the offer's data and main photo are ready
            navigateWhenReady(router, url, prepareServicePage(queryClient, s.publicId ?? ''));
        },
        toggleFavorite: (publicId: string) => {
            if (!isLoggedIn) { router.push(loginHref()); return; }
            toggleFavoriteMutation.mutate({ publicId, remove: effectiveFavoriteIds.has(publicId) });
        },
        handleLoginSuccess: (u: UserProfile | null, redirectTo = '/') => {
            setIsLoggedIn(true);
            setUserProfile(u);
            router.push(redirectTo);
            addToast("Zalogowano pomyślnie");
        },
        handleNotificationClick: () => setShowNotifications(!showNotifications),
        handleNotificationItemClick: async (id: number, cId?: string, type?: string, bookingId?: string | null, bookingTab?: string | null, servicePublicId?: string | null, serviceIsMine?: boolean) => {
            await notificationService.markAsRead(id);
            queryClient.invalidateQueries({ queryKey: ['notification-counts'] });
            queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
            setShowNotifications(false);
            if (type === 'booking') {
                // the reservation itself: the dashboard picks its tab and highlights it
                if (bookingId) router.push(`/dashboard?tab=orders&bookingId=${encodeURIComponent(bookingId)}`);
                else navPush(router, '/dashboard', { openTab: 'orders', bookingTab: bookingTab ?? 'incoming' });
                return;
            }
            // a reply to MY review → that offer (where the reply is); a review of my offer → my reviews
            if (type === 'review' && servicePublicId && serviceIsMine === false) { router.push(`/service/${servicePublicId}`); return; }
            if (type === 'review' && servicePublicId) { navPush(router, '/dashboard', { openDetail: 'reviews' }); return; }
            if (type === 'review' && bookingId) { router.push(`/review/${bookingId}`); return; }
            if (type === 'review') { navPush(router, '/dashboard', { openTab: 'orders', bookingTab: 'outgoing' }); return; }
            if (cId) {
                setCurrentChatId(cId); setActiveModal('chat_detail');
                return;
            }
        },
        onMarkAllRead: async () => {
            queryClient.setQueryData(['notifications-list'], (old: unknown) => {
                if (!Array.isArray(old)) return old;
                return old.map((n: { read: boolean }) => ({ ...n, read: true }));
            });
            queryClient.setQueryData(['notification-counts'], (old: unknown) => {
                if (!old || typeof old !== 'object') return old;
                return { ...(old as object), unreadNotifications: 0 };
            });
            notificationService.markAllAsRead().then(() => {
                queryClient.invalidateQueries({ queryKey: ['notification-counts'] });
                queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
            });
        },
        getCurrentViewName: () => {
            if (pathname === '/') return 'home';
            return pathname.substring(1).split('/')[0];
        },
        changeView: (v: string) => {
            setActiveModal('none');
            router.push(v === 'profile' ? (isLoggedIn ? '/dashboard' : loginHref('/dashboard')) : `/${v === 'home' ? '' : v}`);
        },
        openAddServiceModal: () => {
            if (!isLoggedIn) { router.push(loginHref()); return; }
            if (activeModal === 'add_service') { setActiveModal('none'); return; }
            setEditingServiceId(null);
            setActiveModal('add_service');
        },
        openEditServiceModal: (s: Service) => {
            setEditingServiceId(s.publicId ?? null);
            setEditingServiceFull(s);
            setActiveModal('add_service');
        },
        deleteService: (publicId: string) => {
            deleteServiceMutation.mutate(publicId);
            addToast("Usunięto ogłoszenie");
        },
        handleUpgradeToPremium: async () => {
            // Wołane po aktywacji darmowego miesiąca w PremiumUpgradeModal (POST /users/me/premium/trial).
            await queryClient.invalidateQueries({ queryKey: ['my-profile'] });
            addToast('MyLokalni Plus aktywne przez 30 dni!', 'success');
        },
        startChat,
        openReportModal,
        openSupportModal,
        openSupportTicket,
        closeSupportTicket,
        handleBookingSubmit,
        handleBookingAction,
        handleCreateBookingForClient: async (sessionId: string, date: string, time: string | undefined, servicePublicId: string, recurrence?: { interval: 'weekly' | 'biweekly' | 'monthly'; count: number }) => {
            const res = await apiClient.post('/bookings/for-client', { sessionId, servicePublicId, date, time, recurrence });
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error((errJson as { error?: string; message?: string }).error || (errJson as { message?: string }).message || 'Błąd tworzenia rezerwacji');
            }
            queryClient.invalidateQueries({ queryKey: ['chat-messages', sessionId] });
            queryClient.invalidateQueries({ queryKey: ['chats'] });
            queryClient.invalidateQueries({ queryKey: ['bookings'] });
            addToast(recurrence ? `Dodano ${recurrence.count} rezerwacji!` : 'Rezerwacja dodana!', 'success');
        },
        handleBookingReschedule: (_chatId: string | null, bookingId: number | string, newDate: string, newTime?: string) =>
            rescheduleBooking(_chatId, bookingId, newDate, newTime, { addToast, queryClient, setCurrentChatId, setActiveModal }),
        homeActions: {
            setActiveCategory, setSearchQuery, setSearchDisplay, setLocation, setFilterType,
            setSortBy, setLoadedCount, setShowOnlineOnly, setMapWanted,
            setLocationCoords: setPickedCoords,
            onToggleFavorite: (publicId: string) => {
                if (!isLoggedIn) { router.push(loginHref()); return; }
                toggleFavoriteMutation.mutate({ publicId, remove: effectiveFavoriteIds.has(publicId) });
            },
        },
        usePublicProfileHook: usePublicProfile,
        handleServiceSubmit,
        handleSendMessage: (text: string | null, imageUrl: string | null) =>
            sendMessage(text, imageUrl, { currentChatId, currentChatServiceId, addToast, queryClient, refetchChats, setCurrentChatId }),
        setSelectedService,
        setShowNotifications,
        setCurrentChatId,
        setActiveModal,
        setNavLoading: setIsNavLoading,
        handleAvatarUpdate: async (url: string) => {
            setUserProfile(prev => prev ? { ...prev, avatar: url } : prev);
        },
    };

    return { state, actions };
};
