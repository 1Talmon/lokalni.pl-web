'use client';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ClientPortal } from '../../components/ui/ClientPortal';
import {
    Camera, Settings,
    ClipboardList,
    Eye, Layout, LogOut, Copy,
    Tag, Megaphone, Sparkles, Gift, Check, Loader2, Trash2, Instagram
} from 'lucide-react';
import { motion, AnimatePresence, Variants } from 'framer-motion';
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { readNavState } from '../../utils/navState';
import { useSwipeBack } from '@/hooks/useSwipeBack';
import { Service, UserProfile } from '@/types';
import { authService } from '@/services/authService';
import { apiClient } from '@/services/apiClient';
import { getCroppedImg, type PixelCrop } from '@/utils/cropImage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CertEntry } from './components/Settings/CertificateSection';

// IMPORTY KOMPONENTÓW
import { DashboardHome } from './components/DashboardHome';
import { ServicesSection } from './components/ServicesSection';
import { ReservationsSection } from './components/ReservationsSection';
import { SettingsSection } from './components/SettingsSection';
import { PostsSection, type PostMedia } from './components/PostSection';

// IMPORTY UI
import { LoadingScreen } from '../../components/ui/LoadingScreen';
import { BottomSheetHandle } from '../../components/ui/BottomSheetHandle';
import { useBottomSheet } from '../../hooks/useBottomSheet';
import { PremiumGate } from '../../components/premium/PremiumGate';
import { PremiumUpgradeModal } from '../../components/premium/PremiumUpgradeModal';

// IMPORTY DETALI
import { EarningsDetail } from './subviews/EarningsDetail';
import { ReviewsDetail } from './subviews/ReviewsDetail';
import { AnalyticsDetail } from './subviews/AnalyticsDetail';

// IMPORTY MODALI
import { CertificatePreviewModal } from '../../components/modals/CertificatePreviewModal';
import { AvatarEditModal } from '../../components/modals/AvatarEditModal';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import { StoryGeneratorModal } from '../../components/modals/StoryGeneratorModal';
import { CATEGORIES_DATA } from '../../data/categories';
import { polishPlural } from '../../utils/helpers';
import { dataUrlToFile } from '../../utils/imageUtils';
import { tokenUtils } from '@/utils/tokenUtils';

// DEFINICJA TYPU DLA TABÓW I WIDOKÓW
type ActiveTab = 'dashboard' | 'services' | 'orders' | 'posts' | 'settings';
type DetailView = 'none' | 'earnings' | 'reviews' | 'analytics';

export const UserProfileView = ({
                                    user, isLoggedIn, myServices, onLogout, onAvatarChange, onAddService, onEditService, onDeleteService, addToast, onBookingAction, onReschedule, onUpgrade, onOpenChat, onOpenSupport, onOpenTicket
                                }: {
    user: UserProfile | null,
    isLoggedIn: boolean,
    myServices: Service[],
    onLogin: () => void,
    onLogout: () => void,
    onAvatarChange: (newUrl: string) => void,
    onAddService: () => void,
    onEditService: (s: Service) => void,
    onDeleteService: (publicId: string) => void,
    addToast?: (msg: string, type?: import('@/types').ToastType) => void,
    onBookingAction?: (chatId: string | null, bookingId: number | string, action: 'accept' | 'decline' | 'cancel' | 'complete') => Promise<void>,
    onReschedule?: (chatId: string | null, bookingId: number | string, newDate: string, newTime?: string) => void,
    onUpgrade?: () => void,
    onOpenChat?: (chatId: string) => void,
    onOpenSupport?: () => void,
    onOpenTicket?: (id: string) => void,
}) => {
    const router = useRouter();
    const queryClient = useQueryClient();
    const pathname = usePathname();

    const contentAnchorRef = useRef<HTMLDivElement>(null);
    const mobileNavRef = useRef<HTMLDivElement>(null);
    const desktopScrollAnchorRef = useRef<HTMLDivElement>(null);
    const profileCardRef = useRef<HTMLDivElement>(null);
    const sidebarSpacerRef = useRef<HTMLDivElement>(null);
    const sidebarRef = useRef<HTMLDivElement>(null);

    // NAPRAWA TYPU USERDATA
    const userData = user;
    const currentPhone = userData?.phone || "";

    const isPremium = !!(userData?.isPremium);
    const [showPlusModal, setShowPlusModal] = useState(false);

    const hasBio = !!(userData?.bio || userData?.opis || userData?.biografia);
    const hasSocial = !!(userData?.instagram || userData?.facebook || userData?.tiktok || userData?.website || userData?.web || userData?.socialLinks?.fb || userData?.socialLinks?.ig || userData?.socialLinks?.tt || userData?.socialLinks?.web);
    const hasPhoto = !!(userData?.profilowe || userData?.avatar);
    const hasPhone = !!currentPhone;
    const hasPasswordMethod = userData?.ustawionehaslo === true;
    // kropka na zębatce = coś do uzupełnienia W USTAWIENIACH (zdjęcie ma własną kropkę przy awatarze)
    const settingsBadge = !hasBio || !hasSocial || !hasPasswordMethod || !hasPhone;

    const searchParams = useSearchParams();
    const navState = useRef(readNavState<{ openTab?: ActiveTab; openDetail?: DetailView; bookingTab?: 'incoming' | 'outgoing' | 'history' }>(pathname));
    const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
        const tabParam = searchParams.get('tab') as ActiveTab | null;
        const stateTab = tabParam || navState.current?.openTab;
        if (stateTab) return stateTab;
        if (typeof window === 'undefined') return 'dashboard';
        return (sessionStorage.getItem('nav_active_tab_/dashboard') as ActiveTab | null) || 'dashboard';
    });
    useEffect(() => {
        sessionStorage.setItem('nav_active_tab_/dashboard', activeTab);
    }, [activeTab]);
    useEffect(() => {
        const tabParam = searchParams.get('tab') as ActiveTab | null;
        const openTab = tabParam || navState.current?.openTab;
        if (openTab && openTab !== 'dashboard') {
            setActiveTab(openTab);
            setTimeout(() => scrollToNav(), 300);
        }
    }, [searchParams, pathname]);
    const [detailView, setDetailView] = useState<DetailView>(() => navState.current?.openDetail ?? 'none');

    // Jeśli user jest już w cache (localStorage) — startujemy bez loading screen
    const [isAppLoading, setIsAppLoading] = useState(!user);

    useEffect(() => {
        const saved = sessionStorage.getItem('nav_scroll_/dashboard');
        if (!saved) return;
        const y = parseInt(saved, 10);
        sessionStorage.removeItem('nav_scroll_/dashboard');
        let r2 = 0;
        const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => window.scrollTo(0, y)); });
        return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
    }, []);

    useEffect(() => {
        if (!user || !isAppLoading) return;
        const avatarUrl = userData?.profilowe || userData?.avatar;
        let shown = false;
        const showTimer = setTimeout(() => { shown = true; }, 250);
        const done = () => {
            clearTimeout(showTimer);
            if (shown) setTimeout(() => setIsAppLoading(false), 150);
            else setIsAppLoading(false);
        };
        if (avatarUrl) {
            const img = new Image();
            img.src = avatarUrl;
            img.onload = done;
            img.onerror = done;
        } else {
            done();
        }
        return () => clearTimeout(showTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally runs only on user change; isAppLoading in deps would cause loop
    }, [user]);

    // Own smooth scroll instead of scrollIntoView({ behavior: 'smooth' }): the native one fixes
    // its target at the start, so when the page shifts mid-scroll (tab swap) it stops short —
    // in WKWebView a few px. Here the target is re-measured every frame → one motion, exact landing.
    const navScrollTokenRef = useRef(0);
    const smoothScrollToNav = (el: HTMLElement) => {
        const token = ++navScrollTokenRef.current;
        const cancel = () => { navScrollTokenRef.current++; };
        window.addEventListener('touchstart', cancel, { once: true, passive: true });
        window.addEventListener('wheel', cancel, { once: true, passive: true });
        const cleanup = () => {
            window.removeEventListener('touchstart', cancel);
            window.removeEventListener('wheel', cancel);
        };
        const targetY = () => {
            const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
            const maxY = document.documentElement.scrollHeight - window.innerHeight;
            return Math.max(0, Math.min(window.scrollY + el.getBoundingClientRect().top - margin, maxY));
        };
        const startY = window.scrollY;
        const duration = Math.min(650, Math.max(300, 250 + Math.abs(targetY() - startY) * 0.4));
        const t0 = performance.now();
        const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        const step = (now: number) => {
            if (token !== navScrollTokenRef.current) return cleanup();
            const t = Math.min(1, (now - t0) / duration);
            window.scrollTo(0, startY + (targetY() - startY) * ease(t));
            if (t < 1) requestAnimationFrame(step);
            else cleanup();
        };
        requestAnimationFrame(step);
    };

    const scrollToNav = () => {
        const tabNavEl = mobileNavRef.current;
        if (!tabNavEl) return;
        if (tabNavEl.offsetHeight > 0) {
            // Mobile: tab nav widoczny — do scroll-margin-top
            smoothScrollToNav(tabNavEl);
        } else {
            // Desktop: tab nav ukryty (lg:hidden) — scrolluj do gridu treści
            const contentEl = contentAnchorRef.current;
            if (!contentEl) return;
            const navEl = document.querySelector('[data-fixed-nav]') as HTMLElement | null;
            const navH = navEl ? navEl.getBoundingClientRect().height : 73;
            const contentTop = contentEl.getBoundingClientRect().top + window.scrollY;
            window.scrollTo({ top: contentTop - navH - 20, behavior: 'smooth' });
        }
    };

    const handleTabChange = (tab: string) => {
        if (tab === activeTab) {
            // e.g. header gear while Settings is already the (restored) active tab — still bring the nav into place
            if (tab !== 'dashboard') scrollToNav();
            return;
        }
        setActiveTab(tab as ActiveTab);
        if (tab === 'dashboard') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }
        requestAnimationFrame(() => scrollToNav());
    };

    useSwipeBack(activeTab === 'settings' && detailView === 'none', () => handleTabChange('dashboard'));

    const handleOpenDetail = (view: DetailView) => {
        if (view === 'none') return handleBackToDashboard();
        setDetailView(view);
        requestAnimationFrame(() => scrollToNav());
    };

    const handleBackToDashboard = () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setDetailView('none');
    };

    const [accountType, _setAccountType] = useState<'private' | 'business'>(userData?.accountType || 'private');
    const currentUid = userData?.uid;

    const [newPostContent, setNewPostContent] = useState("");

    const { data: postsData, refetch: refetchPosts } = useQuery({
        queryKey: ['my-posts'],
        queryFn: async () => {
            const res = await apiClient.get('/users/me/posts');
            if (!res.ok) return { posts: [] };
            return res.json() as Promise<{ posts: { id: number; content: string; image?: string; video?: string; date: string }[] }>;
        },
        enabled: isLoggedIn,
        staleTime: 30_000,
    });
    const posts = postsData?.posts ?? [];

    const uploadVideoForPost = (file: File): Promise<string | null> =>
        new Promise((resolve) => {
            const token = tokenUtils.get();
            const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.mylokalni.pl/api';
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${apiUrl}/upload/video`);
            if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            xhr.withCredentials = true;
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try { const p = JSON.parse(xhr.responseText); resolve(p?.url ?? null); } catch { resolve(null); }
                } else { resolve(null); }
            };
            xhr.onerror = () => resolve(null);
            const fd = new FormData();
            fd.append('file', file);
            fd.append('context', 'post'); // post video = public content (public bucket, like offer photos)
            xhr.send(fd);
        });

    const handlePublishPost = async (media?: PostMedia) => {
        if (!newPostContent.trim() && !media) return;
        const content = newPostContent;
        try {
            let imageUrl: string | undefined;
            let videoUrl: string | undefined;
            if (media?.type === 'image') {
                const fd = new FormData();
                fd.append('file', dataUrlToFile(media.dataUrl, 'post.jpg'));
                fd.append('context', 'service');
                const uploadRes = await apiClient.postFormData('/upload/image', fd);
                if (uploadRes.ok) {
                    const { url } = await uploadRes.json() as { url: string };
                    imageUrl = url;
                } else {
                    const errBody = await uploadRes.json().catch(() => ({})) as { message?: string };
                    addToast?.(`Błąd uploadu zdjęcia: ${uploadRes.status} ${errBody?.message ?? ''}`, "error");
                    return;
                }
            } else if (media?.type === 'video') {
                addToast?.('Przesyłanie wideo...', 'info');
                videoUrl = await uploadVideoForPost(media.file) ?? undefined;
                if (!videoUrl) {
                    addToast?.('Błąd uploadu wideo. Spróbuj ponownie.', 'error');
                    return;
                }
            }
            const res = await apiClient.post('/users/me/posts', {
                content,
                ...(imageUrl ? { imageUrl } : {}),
                ...(videoUrl ? { videoUrl } : {}),
            });
            if (!res.ok) throw new Error('post failed');
            setNewPostContent('');
            await refetchPosts();
            queryClient.invalidateQueries({ queryKey: ['user-feed', currentUid] });
            addToast?.('Post opublikowany!', 'success');
        } catch (err: unknown) {
            addToast?.((err as Error)?.message || 'Błąd publikacji posta', 'error');
        }
    };

    const handleUpdatePost = async (id: number, content: string, image?: string) => {
        if (!content.trim() && !image) return;
        try {
            let imageUrl: string | undefined;
            if (image) {
                const fd = new FormData();
                fd.append('file', dataUrlToFile(image, 'post.jpg'));
                fd.append('context', 'service');
                const uploadRes = await apiClient.postFormData('/upload/image', fd);
                if (uploadRes.ok) {
                    const { url } = await uploadRes.json() as { url: string };
                    imageUrl = url;
                }
            }
            const res = await apiClient.patch(`/users/me/posts/${id}`, { content, ...(imageUrl ? { imageUrl } : {}) });
            if (!res.ok) throw new Error('update failed');
            await refetchPosts();
            addToast?.("Zaktualizowano", "success");
        } catch {
            addToast?.("Błąd aktualizacji", "error");
        }
    };

    const handleDeletePost = async (id: number) => {
        try {
            await apiClient.delete(`/users/me/posts/${id}`);
            await refetchPosts();
            addToast?.("Usunięto", "success");
        } catch {
            addToast?.("Błąd usuwania", "error");
        }
    };

    const [copiedInvite, setCopiedInvite] = useState(false);

    const buildInviteUrl = () => {
        const code = userData?.linkPolecajacy;
        if (!code) return null;
        return `${window.location.origin}/r/${code}`;
    };

    const handleShareInvite = async () => {
        const url = buildInviteUrl();
        if (!url) return;
        try { await navigator.clipboard.writeText(url); } catch {
            const ta = document.createElement('textarea');
            ta.value = url; ta.style.cssText = 'position:fixed;left:-9999px';
            document.body.appendChild(ta); ta.focus(); ta.select();
            document.execCommand('copy'); document.body.removeChild(ta);
        }
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 2000);
        addToast?.('Link skopiowany!', 'success');
    };

    const [isChangingPassword, setIsChangingPassword] = useState(false);
    const [passwordData, setPasswordData] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
    useEffect(() => {
        if (activeTab === 'settings' && userData && !hasPasswordMethod) {
            setIsChangingPassword(true);
        }
    }, [activeTab, userData, hasPasswordMethod]);
    const [isPasswordLoading, setIsPasswordLoading] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [imgVersion, setImgVersion] = useState<number | null>(null);
    const [isImgLoading, setIsImgLoading] = useState(false);
    const imgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [prevAvatar, setPrevAvatar] = useState<string | null>(userData?.avatar || null);
    const [avatarFailed, setAvatarFailed] = useState(false);

    useEffect(() => {
        if (userData?.avatar && userData.avatar !== prevAvatar) {
            setAvatarFailed(false);
            if (!userData.avatar.startsWith('data:')) setIsImgLoading(true);
            else setPrevAvatar(userData.avatar);
        }
    }, [userData?.avatar, prevAvatar]);

    useEffect(() => { setDetailView('none'); }, [activeTab]);

    const [imageToCrop, setImageToCrop] = useState<string | null>(null);
    const [isDeletingAccount, setIsDeletingAccount] = useState(false);
    const [selectedCert, setSelectedCert] = useState<CertEntry | null>(null);
    const [showAvatarSheet, setShowAvatarSheet] = useState(false);
    const { sheetDragProps: avatarSheetDragProps, startDrag: startAvatarDrag, backdropOpacity: avatarBackdropOpacity, triggerClose: avatarTriggerClose, handleClose: avatarHandleClose } = useBottomSheet(() => setShowAvatarSheet(false), showAvatarSheet);

    useEffect(() => {
        if (showAvatarSheet) lockScroll();
        else unlockScroll();
        return () => unlockScroll();
    }, [showAvatarSheet]);

    useEffect(() => {
        if (!showAvatarSheet) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); avatarTriggerClose(); } };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [showAvatarSheet, avatarTriggerClose]);

    const [dashBgUrl, setDashBgUrl] = useState<string | null>(userData?.zdjecieTla ?? null);
    const [dashBgUploading, setDashBgUploading] = useState(false);
    const dashBgInputRef = useRef<HTMLInputElement>(null);
    const avatarGalleryInputRef = useRef<HTMLInputElement>(null);
    const avatarCameraInputRef = useRef<HTMLInputElement>(null);

    const zdjecieTla = userData?.zdjecieTla ?? null;
    useEffect(() => {
        setDashBgUrl(zdjecieTla);
    }, [zdjecieTla]);

    useEffect(() => {
        const spacer = sidebarSpacerRef.current;
        const sidebar = sidebarRef.current;
        if (!spacer || !sidebar) return;

        let isFixed = false;

        const update = (isResize = false) => {
            const rect = spacer.getBoundingClientRect();
            const navH = parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue('--total-nav-h')
            ) || 73;
            const shouldFix = rect.top <= navH + 20;

            if (shouldFix && !isFixed) {
                isFixed = true;
                sidebar.style.position = 'fixed';
                sidebar.style.top = `calc(var(--total-nav-h, 73px) + 20px)`;
                sidebar.style.width = `${spacer.offsetWidth}px`;
                sidebar.style.left = `${rect.left}px`;
            } else if (!shouldFix && isFixed) {
                isFixed = false;
                sidebar.style.position = '';
                sidebar.style.top = '';
                sidebar.style.width = '';
                sidebar.style.left = '';
            } else if (isFixed && isResize) {
                sidebar.style.width = `${spacer.offsetWidth}px`;
                sidebar.style.left = `${spacer.getBoundingClientRect().left}px`;
            }
        };

        update();
        const onScroll = () => update(false);
        const onResize = () => update(true);
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onResize);
        return () => {
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onResize);
            if (isFixed) {
                sidebar.style.position = '';
                sidebar.style.top = '';
                sidebar.style.width = '';
                sidebar.style.left = '';
            }
        };
    }, []);

    const handleCopyLink = () => {
        if (currentUid) {
            navigator.clipboard.writeText(`${window.location.origin}/profile/${currentUid}`);
            if (addToast) addToast("Skopiowano link!", "success");
        }
    };

    // ── Relacja na Instagram (z ogłoszeniem): kategoria · miasto z ofert, ocena i zdjęcia dociągane po otwarciu ──
    const [storyOpen, setStoryOpen] = useState(false);
    const { data: storyStats } = useQuery({
        queryKey: ['story-profile', currentUid],
        queryFn: async () => {
            const res = await apiClient.get(`/users/${currentUid}/profile`);
            return res.ok ? (res.json() as Promise<{ reviewsCount?: number; avgRating?: number }>) : null;
        },
        enabled: storyOpen && !!currentUid,
        staleTime: 60_000,
    });
    const { data: storyFeedPhotos } = useQuery({
        queryKey: ['story-feed', currentUid],
        queryFn: async () => {
            const res = await apiClient.get(`/users/${currentUid}/feed`);
            if (!res.ok) return [] as string[];
            const json = await res.json() as { items?: { image?: string }[] };
            return (json.items ?? []).map(i => i.image).filter((x): x is string => !!x);
        },
        enabled: storyOpen && !!currentUid && isPremium,
        staleTime: 60_000,
    });
    const storySubtitle = useMemo(() => {
        const cats = [...new Set(myServices.map(s => CATEGORIES_DATA.find(c => c.id === s.category)?.name).filter(Boolean))].slice(0, 2);
        const city = myServices.find(s => !s.isRemote && s.city)?.city;
        return [...cats, city ?? (myServices.length ? 'Zdalnie / Online' : null)].filter(Boolean).join(' · ');
    }, [myServices]);
    const storyRating = storyStats?.reviewsCount
        ? `★ ${Number(storyStats.avgRating ?? 0).toFixed(1).replace('.', ',')} · ${storyStats.reviewsCount} ${polishPlural(storyStats.reviewsCount, 'opinia', 'opinie', 'opinii')}`
        : null;
    const storyPhotos = useMemo(() => [...new Set([
        ...myServices.flatMap(s => s.images?.length ? s.images : s.image ? [s.image] : []),
        ...(dashBgUrl ? [dashBgUrl] : []),
        ...(storyFeedPhotos ?? []),
    ].filter(u => /^https:\/\//.test(u)))].slice(0, 24), [myServices, dashBgUrl, storyFeedPhotos]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => { setImageToCrop(reader.result as string); };
        }
    };

    const handleAvatarSourceSelect = (source: 'camera' | 'photos') => {
        setShowAvatarSheet(false);
        if (source === 'camera') {
            avatarCameraInputRef.current?.click();
        } else {
            avatarGalleryInputRef.current?.click();
        }
    };

    const handleSaveCroppedImage = async (croppedAreaPixels: PixelCrop) => {
        if (!imageToCrop || !croppedAreaPixels) return;
        setIsProcessing(true);
        try {
            const croppedImageBase64 = await getCroppedImg(imageToCrop, croppedAreaPixels);
            // Upload → CDN URL (nie ustawiaj base64 optimistycznie — za duże dla localStorage)
            const updatedUser = await authService.updateAvatar(croppedImageBase64);
            if (updatedUser?.avatar) onAvatarChange(updatedUser.avatar);
            setImgVersion(Date.now());
            await queryClient.invalidateQueries({queryKey: ['my-profile']});
            await queryClient.invalidateQueries({queryKey: ['public-profile', currentUid]});
            if (addToast) addToast("Zdjęcie zmienione", "success");
            setImageToCrop(null);
        } catch {
            if (addToast) addToast("Błąd zmiany zdjęcia", "error");
        } finally { setIsProcessing(false); }
    };

    const handlePasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();
        if (passwordData.newPassword !== passwordData.confirmPassword) return addToast?.("Hasła nie pasują", "error");
        setIsPasswordLoading(true);
        try {
            if (hasPasswordMethod) await authService.changePassword(passwordData.oldPassword, passwordData.newPassword);
            else await authService.setFirstPassword(passwordData.newPassword);
            setIsChangingPassword(false);
            setPasswordData({ oldPassword: '', newPassword: '', confirmPassword: '' });
            void queryClient.invalidateQueries({ queryKey: ['my-profile'] });
            if (addToast) addToast(hasPasswordMethod ? "Hasło zmienione" : "Hasło ustawione", "success");
        } catch (error: unknown) {
            addToast?.((error as Error).message, "error");
        } finally { setIsPasswordLoading(false); }
    };

    const handlePhoneChange = async (newPhone: string) => {
        try {
            await authService.changePhoneNumber(newPhone);
            await queryClient.invalidateQueries({queryKey: ['public-profile', currentUid]});
            void queryClient.invalidateQueries({ queryKey: ['my-profile'] });
            if (addToast) addToast("Numer zmieniony", "success");
        } catch (error: unknown) {
            addToast?.((error as Error).message, "error");
            throw error;
        }
    };

    const { data: certificates = [], isLoading: isCertsLoading } = useQuery({
        queryKey: ['my-certificates'],
        queryFn: () => authService.getCertificates(),
        enabled: isLoggedIn,
        staleTime: 60_000,
    });

    const handleAddCertificate = async (payload: Omit<CertEntry, 'id' | 'status'>): Promise<CertEntry> => {
        const saved = await authService.addCertificate(payload);
        queryClient.invalidateQueries({ queryKey: ['my-certificates'] });
        return saved;
    };

    const handleUpdateCertificateName = async (id: string, name: string): Promise<void> => {
        await authService.updateCertificateName(id, name);
        queryClient.invalidateQueries({ queryKey: ['my-certificates'] });
    };

    const handleDeleteCertificate = async (id: string): Promise<void> => {
        await authService.deleteCertificate(id);
        queryClient.invalidateQueries({ queryKey: ['my-certificates'] });
    };

    const uploadDashBg = async (dataUrlOrFile: string | File) => {
        setDashBgUploading(true);
        try {
            const file = typeof dataUrlOrFile === 'string'
                ? dataUrlToFile(dataUrlOrFile, 'background.jpg')
                : dataUrlOrFile;
            const fd = new FormData();
            fd.append('file', file);
            fd.append('context', 'service');
            const uploadRes = await apiClient.postFormData('/upload/image', fd);
            if (!uploadRes.ok) throw new Error('upload failed');
            const { url } = await uploadRes.json() as { url: string };
            const saveRes = await apiClient.patch('/users/me/background', { imageUrl: url });
            if (!saveRes.ok) throw new Error('save failed');
            setDashBgUrl(url);
            queryClient.invalidateQueries({ queryKey: ['public-profile', currentUid] });
            queryClient.invalidateQueries({ queryKey: ['my-profile'] });
            addToast?.('Tło zaktualizowane', 'success');
        } catch {
            addToast?.('Błąd przesyłania tła', 'error');
        } finally {
            setDashBgUploading(false);
        }
    };

    const handleDashBgClick = () => {
        if (dashBgUploading) return;
        dashBgInputRef.current?.click();
    };

    const handleDashBgChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        await uploadDashBg(file);
    };

    const handleDashBgRemove = async () => {
        setDashBgUploading(true);
        try {
            const res = await apiClient.patch('/users/me/background', { imageUrl: null });
            if (!res.ok) throw new Error('remove failed');
            setDashBgUrl(null);
            queryClient.invalidateQueries({ queryKey: ['public-profile', currentUid] });
            queryClient.invalidateQueries({ queryKey: ['my-profile'] });
            addToast?.('Tło usunięte', 'success');
        } catch {
            addToast?.('Błąd usuwania tła', 'error');
        } finally {
            setDashBgUploading(false);
        }
    };

    const handleRequestAccountDeletion = async () => {
        setIsDeletingAccount(true);
        try {
            await authService.requestAccountDeletion();
            if (addToast) addToast("Sprawdź e-mail, aby potwierdzić usunięcie", "success");
        } catch (error: unknown) {
            if (addToast) addToast((error as Error).message || "Błąd usuwania", "error");
        } finally {
            setIsDeletingAccount(false);
        }
    };

    const listVariants: Variants = {
        hidden: { opacity: 0, y: 6 },
        visible: { opacity: 1, y: 0 },
        exit: { opacity: 0 }
    };

    if (!isLoggedIn || !user) return null;

    const avatarSource = userData?.profilowe || userData?.avatar || null;
    const currentAvatarUrl = (avatarFailed || !avatarSource)
        ? null
        : avatarSource.startsWith('data:')
            ? avatarSource
            : imgVersion
                ? `${avatarSource}${avatarSource.includes('?') ? '&' : '?'}v=${imgVersion}`
                : avatarSource;

    const handlePlusUpgrade = () => {
        setShowPlusModal(false);
        onUpgrade?.();
    };

    return (
        <>
            <LoadingScreen isVisible={isAppLoading} message="Przygotowujemy Twój pulpit..." />
            <PremiumUpgradeModal
                isOpen={showPlusModal}
                onClose={() => setShowPlusModal(false)}
                onSuccess={handlePlusUpgrade}
            />

            <motion.div
                initial={isAppLoading ? { opacity: 0 } : false}
                animate={{ opacity: isAppLoading ? 0 : 1 }}
                transition={{ duration: 0.25 }}
                style={{
                    scrollbarGutter: 'stable',
                    // Usuwamy stąd dynamiczne paddingTop, bo Tailwind zrobi to lepiej klasami
                }}
                className="max-w-7xl mx-auto px-4 md:px-6 md:pt-10 pt-3 pb-32 min-h-screen font-sans antialiased text-left"
            >
                {/* --- NAGŁÓWEK --- */}
                <div ref={profileCardRef} className="bg-white px-5 pb-5 pt-[5.25rem] md:px-8 md:pb-8 md:pt-[6.5rem] rounded-[2.5rem] shadow-sm flex flex-col md:flex-row md:items-start gap-5 md:gap-8 border border-gray-50 relative mb-2 md:mb-12 z-[30]">
                    {/* Cover banner */}
                    <div className="absolute top-0 left-0 right-0 h-16 md:h-20 rounded-t-[2.5rem] overflow-hidden">
                        <div className="w-full h-full bg-gradient-to-br from-indigo-50 to-indigo-100 flex items-center justify-end px-4">
                            {!isPremium && (
                                <button onClick={() => setShowPlusModal(true)} className="flex items-center gap-1.5 text-[10px] font-black text-indigo-400 hover:text-indigo-600 uppercase tracking-widest transition-colors opacity-70 hover:opacity-100">
                                    <Sparkles size={11} /> Dodaj zdjęcie tła
                                </button>
                            )}
                        </div>
                        {isPremium && dashBgUrl && (
                            <img src={dashBgUrl} className="absolute inset-0 w-full h-full object-cover" alt="" />
                        )}
                        {isPremium && (
                            <div className="absolute bottom-2 right-3 flex gap-2 z-10">
                                <button
                                    onClick={handleDashBgClick}
                                    disabled={dashBgUploading}
                                    className="flex items-center gap-1.5 bg-black/40 backdrop-blur-sm text-white text-[11px] font-bold px-3 py-1.5 rounded-xl hover:bg-black/60 transition-colors active:scale-95 disabled:opacity-60"
                                >
                                    {dashBgUploading
                                        ? <><Loader2 size={12} className="animate-spin" /> Przesyłanie...</>
                                        : <><Camera size={12} /> Zmień tło</>
                                    }
                                </button>
                                {dashBgUrl && !dashBgUploading && (
                                    <button
                                        onClick={handleDashBgRemove}
                                        aria-label="Usuń zdjęcie tła"
                                        className="bg-black/40 backdrop-blur-sm text-white/70 hover:text-white p-1.5 rounded-xl hover:bg-black/60 transition-colors active:scale-95"
                                    >
                                        <Trash2 size={12} />
                                    </button>
                                )}
                            </div>
                        )}
                        <input ref={dashBgInputRef} type="file" accept="image/*" className="hidden" onChange={handleDashBgChange} />
                    </div>

                    <div className="absolute top-[4.5rem] right-4 lg:hidden z-40 flex flex-col items-center gap-2">
                        <button onClick={() => handleTabChange('settings')} className="relative p-2.5 bg-gray-50 text-gray-500 rounded-full hover:bg-gray-100 active:scale-95 transition-all shadow-sm border border-gray-100">
                            <Settings size={20} />
                            {settingsBadge && (
                                <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500" />
                                </span>
                            )}
                        </button>
                        {currentUid && (
                            <button
                                onClick={() => { router.push(`/profile/${currentUid}`); }}
                                className="p-2.5 bg-gray-50 text-gray-500 rounded-full hover:bg-gray-100 active:scale-95 transition-all shadow-sm border border-gray-100 flex items-center justify-center"
                            >
                                <Eye size={20} />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-row md:flex-col items-center md:items-start gap-5 md:gap-0 w-full md:w-auto">
                        <div className="relative group shrink-0">
                            {!hasPhoto && (
                                <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 z-30">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-500 border-2 border-white" />
                                </span>
                            )}
                            <div className="w-20 h-20 md:w-32 md:h-32 bg-indigo-100 rounded-full flex items-center justify-center overflow-hidden border-4 border-white shadow-md relative">
                                {isImgLoading && <div className="absolute inset-0 bg-gray-100 animate-pulse rounded-full" />}
                                {currentAvatarUrl ? (
                                    <img
                                        key={currentAvatarUrl}
                                        src={currentAvatarUrl}
                                        fetchPriority="high"
                                        onLoadStart={() => {
                                            imgTimerRef.current = setTimeout(() => setIsImgLoading(true), 250);
                                        }}
                                        onLoad={() => {
                                            if (imgTimerRef.current) clearTimeout(imgTimerRef.current);
                                            setIsImgLoading(false);
                                            setPrevAvatar(avatarSource);
                                        }}
                                        onError={() => { setIsImgLoading(false); setAvatarFailed(true); }}
                                        className="w-full h-full object-cover relative z-10 pointer-events-none"
                                        alt=""
                                    />
                                ) : (
                                    <img src="/default-profile-picture.webp" className="w-full h-full object-cover" alt="" />
                                )}
                            </div>
                            <label className="absolute bottom-1 right-1 p-2 md:p-2.5 bg-[#6366F1] text-white rounded-full cursor-pointer shadow-lg hover:scale-110 transition-transform z-20">
                                <input type="file" accept="image/*" onChange={handleFileChange} className="hidden"/>
                                <Camera size={14} className="md:w-[18px] md:h-[18px]"/>
                            </label>
                        </div>

                        <div className="flex-1 min-w-0 text-left md:hidden">
                            <h2 className="text-xl font-bold text-gray-900 leading-tight flex items-center gap-2 mb-1">
                                <span className="truncate">{userData?.imie ? `${userData.imie} ${userData.nazwisko || ''}` : userData?.name}</span>
                            </h2>
                            <p className="text-gray-500 text-xs font-medium truncate mb-2">{userData?.email}</p>
                            {myServices.length > 0 && (
                                <button
                                    onClick={() => setStoryOpen(true)}
                                    className="text-[11px] font-bold px-3 py-1.5 rounded-xl text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 transition-all inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                                >
                                    <Instagram size={13} /> Relacja na Instagram
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="flex-1 min-w-0 w-full text-center md:text-left">
                        <div className="hidden md:block">
                            <h2 className="text-2xl md:text-3xl font-bold text-gray-900 leading-tight flex items-center justify-center md:justify-start gap-2 mb-2">
                                {userData?.imie ? `${userData.imie} ${userData.nazwisko || ''}` : userData?.name}
                            </h2>
                            <p className="text-gray-500 text-sm md:text-base font-medium mb-5">{userData?.email}</p>
                        </div>

                        <div className="hidden md:flex flex-wrap gap-3 justify-center md:justify-start">
                            <button
                                onClick={() => { if (!currentUid) return; router.push(`/profile/${currentUid}`); }}
                                className="text-xs font-bold px-4 py-2.5 rounded-xl text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 transition-all flex items-center gap-2 shadow-sm"
                            >
                                <Eye size={14}/> Podgląd publiczny
                            </button>
                            <button onClick={handleCopyLink} className="text-xs font-bold px-4 py-2.5 rounded-xl text-gray-600 bg-gray-50 hover:bg-gray-100 border border-gray-100 transition-all flex items-center gap-2 shadow-sm">
                                <Copy size={14}/> Skopiuj link
                            </button>
                            {myServices.length > 0 && (
                                <button onClick={() => setStoryOpen(true)} className="text-xs font-bold px-4 py-2.5 rounded-xl text-white bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] hover:opacity-90 transition-all flex items-center gap-2 shadow-sm">
                                    <Instagram size={14}/> Relacja na Instagram
                                </button>
                            )}
                        </div>
                    </div>

                </div>

                {/* Marker dla scrolla desktopowego — tuż za kartą profilu */}
                <div ref={desktopScrollAnchorRef} className="hidden lg:block" />

                {/* --- TAB NAV --- */}
                <div ref={mobileNavRef} className="lg:hidden mb-6" style={{ scrollMarginTop: 'calc(var(--total-nav-h, calc(var(--nav-content-h, 73px) + env(safe-area-inset-top, 0px))) + 8px)' }}>
                    <div className="bg-white/95 shadow-sm border border-gray-100 rounded-3xl p-1.5">
                        <div className="flex w-full overflow-x-auto no-scrollbar gap-1.5 items-center">
                            {(['dashboard', 'orders', 'services', 'posts'] as ActiveTab[]).map(tab => {
                                const labels: Record<ActiveTab, string> = {
                                    dashboard: 'Pulpit',
                                    orders: 'Rezerwacje',
                                    services: 'Usługi',
                                    posts: 'Posty',
                                    settings: 'Ustawienia'
                                };

                                return (
                                    <MobileTabBtn
                                        key={tab}
                                        active={activeTab === tab}
                                        onClick={() => handleTabChange(tab)}
                                        label={labels[tab]}
                                    />
                                );
                            })}
                        </div>
                    </div>
                </div>

                <div ref={contentAnchorRef} className="grid grid-cols-1 lg:grid-cols-12 gap-8 relative mt-6">
                    <div ref={sidebarSpacerRef} className="hidden lg:block lg:col-span-3">
                    <div
                        ref={sidebarRef}
                        className="flex flex-col gap-6 z-[20]"
                    >
                        <nav className="hidden lg:flex bg-white p-3 rounded-[2rem] shadow-sm border border-gray-100 flex-col gap-1 overflow-hidden">
                            <NavBtn active={activeTab === 'dashboard'} onClick={() => handleTabChange('dashboard')} icon={<Layout size={20}/>} label="Pulpit" />
                            <NavBtn active={activeTab === 'orders'} onClick={() => handleTabChange('orders')} icon={<ClipboardList size={20}/>} label="Rezerwacje" />
                            <NavBtn active={activeTab === 'services'} onClick={() => handleTabChange('services')} icon={<Tag size={20}/>} label="Moje Usługi" />
                            <NavBtn active={activeTab === 'posts'} onClick={() => handleTabChange('posts')} icon={<Megaphone size={20}/>} label="Posty" />
                            <div className="h-px bg-gray-100 my-2 hidden lg:block" />
                            <NavBtn active={activeTab === 'settings'} onClick={() => handleTabChange('settings')} icon={<Settings size={20}/>} label="Ustawienia" badge={settingsBadge} />
                            <div className="h-px bg-gray-100 my-1" />
                            {!isPremium ? (
                                <button onClick={() => setShowPlusModal(true)} className="flex items-center gap-3 px-5 py-3.5 rounded-2xl text-sm font-black bg-gradient-to-r from-violet-500 to-indigo-500 text-white hover:from-violet-400 hover:to-indigo-400 active:scale-95 transition-all shadow-md shadow-indigo-100">
                                    <Sparkles size={16} className="shrink-0" /> Kup MyLokalni Plus
                                </button>
                            ) : (
                                <button onClick={() => setShowPlusModal(true)} className="flex items-center justify-between gap-2 px-5 py-2.5 rounded-2xl text-xs font-black text-violet-600 hover:bg-violet-50 transition-all">
                                    <span className="flex items-center gap-2"><Sparkles size={13} /> MyLokalni Plus aktywny</span>
                                    <span className="text-[11px] text-violet-500/80 font-bold">Zarządzaj ›</span>
                                </button>
                            )}
                            <button onClick={onLogout} className="flex items-center gap-3 px-5 py-4 rounded-2xl text-sm font-bold text-red-500 hover:bg-red-50 transition-all"><LogOut size={20}/> <span>Wyloguj</span></button>
                        </nav>

                        {userData?.linkPolecajacy && (() => {
                            const inviteUrl = buildInviteUrl();
                            return (
                            <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-5">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 bg-indigo-50 rounded-xl flex items-center justify-center shrink-0">
                                            <Gift size={16} className="text-indigo-500" />
                                        </div>
                                        <h4 className="text-sm font-black text-gray-900">Zaproś znajomych</h4>
                                    </div>
                                </div>
                                <p className="text-xs text-gray-500 mb-3 leading-relaxed">
                                    Gdy znajomy dołączy z Twojego linku i potwierdzi e-mail, <strong>oboje dostajecie miesiąc Plus</strong>.
                                </p>
                                <div className="bg-gray-50 border border-gray-100 rounded-xl px-3 py-2 mb-3">
                                    <p className="text-xs text-indigo-500 font-semibold truncate">{inviteUrl}</p>
                                </div>
                                <button
                                    onClick={handleShareInvite}
                                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-2xl text-sm font-bold transition-all ${
                                        copiedInvite
                                            ? 'bg-emerald-500 text-white'
                                            : 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95'
                                    }`}
                                >
                                    {copiedInvite ? <Check size={14} /> : <Copy size={14} />}
                                    {copiedInvite ? 'Skopiowano!' : 'Kopiuj link'}
                                </button>
                                {userData?.polecenia && (userData.polecenia.confirmed > 0 || userData.polecenia.pending > 0 || userData.polecenia.creditDays > 0) && (
                                    <div className="mt-3 text-[11px] font-bold text-gray-400 leading-relaxed">
                                        {userData.polecenia.confirmed > 0 && <p className="text-emerald-600">Dołączyło: {userData.polecenia.confirmed} · miesięcy Plus z poleceń: {Math.min(userData.polecenia.rewarded, userData.polecenia.maxRewards)} z {userData.polecenia.maxRewards}</p>}
                                        {userData.polecenia.pending > 0 && <p>Czeka na potwierdzenie e-maila: {userData.polecenia.pending}</p>}
                                        {userData.polecenia.creditDays > 0 && <p>{userData.polecenia.creditDays} dni Plus włączy się, gdy skończy się Twój obecny pakiet.</p>}
                                    </div>
                                )}
                            </div>
                            );
                        })()}
                    </div>
                    </div>

                    <div className="lg:col-span-9 lg:self-start w-full relative flex flex-col overflow-hidden">
                        <div className="relative w-full min-h-[85vh]">
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={activeTab + detailView}
                                    initial="hidden"
                                    animate="visible"
                                    exit="exit"
                                    variants={listVariants}
                                    transition={{ duration: 0.2 }}
                                    className="w-full flex-grow flex flex-col"
                                >
                                        <div className="w-full h-full">
                                            {activeTab === 'dashboard' && (
                                                <>
                                                    {detailView === 'none' && <DashboardHome servicesCount={myServices.length} onNavigate={handleTabChange} onOpenDetail={handleOpenDetail} user={user} addToast={addToast} />}
                                                    {detailView === 'earnings' && <EarningsDetail onBack={handleBackToDashboard} user={user} addToast={addToast} />}
                                                    {detailView === 'reviews' && <ReviewsDetail onBack={handleBackToDashboard} />}
                                                    {detailView === 'analytics' && <AnalyticsDetail onBack={handleBackToDashboard} />}
                                                </>
                                            )}
                                            {activeTab === 'services' && <ServicesSection myServices={myServices} onAddService={onAddService} onEditService={onEditService} setServiceToDelete={onDeleteService} addToast={addToast} />}
                                            {activeTab === 'orders' && <ReservationsSection isLoggedIn={isLoggedIn} initialTab={navState.current?.bookingTab} initialBookingId={searchParams.get('bookingId') ? Number(searchParams.get('bookingId')) : undefined} onBookingAction={onBookingAction} onReschedule={onReschedule} addToast={addToast} onOpenChat={onOpenChat} />}
                                            {activeTab === 'posts' && (
                                                <PremiumGate isPremium={isPremium} onUpgrade={() => setShowPlusModal(true)} featureName="Aktualności (Posty)" mode="overlay">
                                                    <PostsSection newPostContent={newPostContent} setNewPostContent={setNewPostContent} posts={posts} onPublish={handlePublishPost} onDeletePost={handleDeletePost} onUpdatePost={handleUpdatePost} isLoggedIn={isLoggedIn} userData={userData} />
                                                </PremiumGate>
                                            )}
                                            {activeTab === 'settings' && (
                                                <div>
                                                    <SettingsSection
                                                        isChangingPassword={isChangingPassword}
                                                        setIsChangingPassword={setIsChangingPassword}
                                                        passwordData={passwordData}
                                                        setPasswordData={setPasswordData}
                                                        handlePasswordChange={handlePasswordChange}
                                                        isPasswordLoading={isPasswordLoading}
                                                        hasPasswordMethod={hasPasswordMethod}
                                                        currentPhone={currentPhone}
                                                        onPhoneChange={handlePhoneChange}
                                                        onRequestDeletion={handleRequestAccountDeletion}
                                                        isDeletingAccount={isDeletingAccount}
                                                        isPremium={isPremium}
                                                        onUpgradeToPremium={() => setShowPlusModal(true)}
                                                        hasBio={hasBio}
                                                        hasSocial={hasSocial}
                                                        hasPhone={hasPhone}
                                                        userData={userData}
                                                        addToast={addToast}
                                                        certificates={certificates}
                                                        isCertsLoading={isCertsLoading}
                                                        onCertAdd={handleAddCertificate}
                                                        onCertUpdateName={handleUpdateCertificateName}
                                                        onCertDelete={handleDeleteCertificate}
                                                        onOpenSupport={onOpenSupport}
                                                        onOpenTicket={onOpenTicket}
                                                    />
                                                    <button onClick={onLogout} className="lg:hidden w-full mt-6 p-4 bg-red-50 text-red-500 rounded-2xl font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform">
                                                        <LogOut size={20}/> Wyloguj się
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </motion.div>
                            </AnimatePresence>
                        </div>
                    </div>
                </div>
            </motion.div>

            <AvatarEditModal image={imageToCrop} onClose={() => setImageToCrop(null)} onSave={handleSaveCroppedImage} isProcessing={isProcessing} />
            {currentUid && (
                <StoryGeneratorModal
                    isOpen={storyOpen}
                    onClose={() => setStoryOpen(false)}
                    name={userData?.imie ? `${userData.imie} ${userData.nazwisko || ''}`.trim() : (userData?.name ?? '')}
                    subtitle={storySubtitle}
                    rating={storyRating}
                    avatarUrl={currentAvatarUrl || null}
                    url={`https://mylokalni.pl/profile/${currentUid}?utm_source=instagram&utm_medium=story`}
                    photos={storyPhotos}
                    addToast={addToast}
                />
            )}

            {/* Hidden file inputs for avatar selection on native */}
            <input ref={avatarGalleryInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            <input ref={avatarCameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFileChange} />

            {/* Action sheet — wybór źródła zdjęcia (tylko iOS) */}
            <ClientPortal>
                {showAvatarSheet ? (
                    <div className="fixed inset-0 z-[400]">
                        {/* Backdrop — fades in real time with drag gesture */}
                        <motion.div
                            style={{ opacity: avatarBackdropOpacity }}
                            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
                            onClick={avatarHandleClose}
                        />
                        {/* Sheet */}
                        <motion.div
                            {...avatarSheetDragProps}
                            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl overflow-hidden"
                            onClick={e => e.stopPropagation()}
                        >
                                <BottomSheetHandle onPointerDown={startAvatarDrag} />
                                <div className="px-4" style={{ paddingBottom: 'calc(var(--native-cta-h, var(--bottom-nav-total-h, env(safe-area-inset-bottom))) + 1.5rem)' }}>
                                    <p
                                        className="text-center text-[11px] font-black uppercase tracking-widest text-gray-400 mb-4 cursor-grab active:cursor-grabbing"
                                        style={{ touchAction: 'none' }}
                                        onPointerDown={startAvatarDrag}
                                    >Zdjęcie profilowe</p>
                                    <button
                                        onClick={() => handleAvatarSourceSelect('camera')}
                                        className="w-full flex items-center gap-4 px-4 py-4 rounded-2xl hover:bg-gray-50 active:bg-gray-100 transition-colors"
                                    >
                                        <div className="w-11 h-11 bg-indigo-50 rounded-xl flex items-center justify-center">
                                            <Camera size={22} className="text-[#6366F1]" />
                                        </div>
                                        <div className="text-left">
                                            <p className="font-bold text-gray-900">Zrób zdjęcie</p>
                                            <p className="text-xs text-gray-400">Użyj aparatu</p>
                                        </div>
                                    </button>
                                    <button
                                        onClick={() => handleAvatarSourceSelect('photos')}
                                        className="w-full flex items-center gap-4 px-4 py-4 rounded-2xl hover:bg-gray-50 active:bg-gray-100 transition-colors"
                                    >
                                        <div className="w-11 h-11 bg-indigo-50 rounded-xl flex items-center justify-center">
                                            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[#6366F1]"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                                        </div>
                                        <div className="text-left">
                                            <p className="font-bold text-gray-900">Wybierz z galerii</p>
                                            <p className="text-xs text-gray-400">Zdjęcia i albumy</p>
                                        </div>
                                    </button>
                                    <button
                                        onClick={avatarHandleClose}
                                        className="w-full mt-2 py-4 rounded-2xl bg-gray-100 text-gray-500 font-bold text-sm active:bg-gray-200 transition-colors"
                                    >
                                        Anuluj
                                    </button>
                                </div>
                        </motion.div>
                    </div>
                ) : null}
            </ClientPortal>

            <CertificatePreviewModal cert={selectedCert} onClose={() => setSelectedCert(null)} />
        </>
    );

    function NavBtn({ active, onClick, icon, label, badge }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string, badge?: boolean }) {
        return (
            <button onClick={onClick} className={`relative flex items-center gap-3 px-5 py-4 rounded-2xl text-sm font-bold transition-all ${active ? 'bg-indigo-50 text-[#6366F1]' : 'text-gray-400 hover:bg-gray-50'}`}>
                {icon} <span>{label}</span>
                {badge && (
                    <span className="absolute top-3.5 right-3 flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
                    </span>
                )}
            </button>
        );
    }

    function MobileTabBtn({ active, onClick, label, badge }: { active: boolean, onClick: () => void, label: string, badge?: boolean }) {
        return (
            <button onClick={onClick} className={`relative flex-1 min-w-fit px-2 py-3.5 rounded-full text-[11px] font-bold transition-[background-color,color,box-shadow] active:scale-95 ${active ? 'bg-gray-900 text-white shadow-md' : 'bg-gray-100 text-gray-500'}`}>
                {label}
                {badge && (
                    <span className="absolute top-1 right-1.5 flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                    </span>
                )}
            </button>
        );
    }
};