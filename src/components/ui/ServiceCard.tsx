'use client';
import { Globe, MapPin, Star, CreditCard, MessageCircle } from 'lucide-react';
import { Service } from '../../types';
import { createServiceUrl } from '../../utils/helpers';
import { ImageWithSkeleton } from './ImageWithSkeleton';
import { UserAvatar } from './UserAvatar';

interface ServiceCardProps {
    service: Service;
    onServiceClick: (service: Service) => void;
    onStartChat: (service: Service) => void;
    onMouseEnter?: () => void;
    onMouseLeave?: () => void;
    priority?: boolean;
}

export function ServiceCard({ service, onServiceClick, onStartChat, onMouseEnter, onMouseLeave, priority = false }: ServiceCardProps) {
    const isRemote = !!service.isRemote;
    const isUserActive = service.isOnline === true;
    const isOffer = (service.type || 'offer') === 'offer';

    const handleCardClick = (e: React.MouseEvent) => {
        if (e.ctrlKey || e.metaKey) {
            window.open(`/service/${createServiceUrl(service.title, service.publicId ?? '')}`, '_blank');
        } else {
            onServiceClick(service);
        }
    };

    return (
        <div
            onClick={handleCardClick}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            className={`relative bg-white rounded-3xl overflow-hidden shadow-lg md:transition-[transform,box-shadow] md:duration-300 md:hover:-translate-y-2 md:hover:shadow-2xl md:hover:z-30 cursor-pointer md:transform-gpu md:will-change-transform ${service.isMine ? 'ring-2 ring-[#6366F1]' : ''}`}
        >
            <div className="relative h-48 w-full bg-gray-200">
                <ImageWithSkeleton src={service.cover || service.image} alt={service.title} priority={priority} />
                <div className="absolute top-3 left-3 right-12 flex flex-wrap gap-1.5 z-10 items-start pointer-events-none">
                    {isRemote ? (
                        <div className="bg-black/80 backdrop-blur text-white px-2 py-0.5 md:px-2.5 md:py-1 rounded-lg text-[10px] md:text-xs font-semibold flex items-center gap-1 shadow-sm shrink-0 max-w-full">
                            <Globe size={10} className="shrink-0" /><span className="truncate">Zdalnie</span>
                        </div>
                    ) : (
                        <div className="bg-black/80 backdrop-blur text-white px-2 py-0.5 md:px-2.5 md:py-1 rounded-lg text-[10px] md:text-xs font-semibold flex items-center gap-1 shadow-sm shrink-0 max-w-full">
                            <MapPin size={10} className="shrink-0" /><span className="truncate">{service.city}</span>{service.radius > 0 ? ` +${service.radius}km` : ''}
                        </div>
                    )}
                    <div className={`px-2 py-0.5 md:px-2.5 md:py-1 rounded-lg text-[10px] md:text-xs font-semibold flex items-center gap-1 shadow-sm shrink-0 ${isOffer ? 'bg-indigo-500 text-white' : 'bg-violet-600 text-white'}`}>
                        {isOffer ? 'Oferta' : 'Zlecenie'}
                    </div>
                    {service.provider?.isPremium && (
                        <div className="px-2 py-0.5 md:px-2.5 md:py-1 rounded-lg text-[10px] md:text-xs font-bold flex items-center gap-1 shadow-sm shrink-0 bg-white text-violet-700 border border-violet-200" title="Promowane: Usługodawca płaci za pakiet Plus, dzięki któremu oferta jest wyżej w sortowaniu „Polecane”">
                            ✦ Promowane · Plus
                        </div>
                    )}
                </div>
                <div className="absolute bottom-3 right-3 z-10">
                    <div className="bg-white px-3 py-2 md:px-4 md:py-3 rounded-xl shadow-sm text-right">
                        <div className="font-bold text-lg md:text-xl text-gray-900">{service.price} zł</div>
                        <div className="text-[10px] md:text-xs text-gray-500">{service.priceUnit}</div>
                    </div>
                </div>
            </div>

            <div className="p-4 md:p-5">
                <div className="flex items-start justify-between mb-2 md:mb-3">
                    <div className="flex items-center gap-2 md:gap-3">
                        <div className="relative">
                            <UserAvatar src={service.provider.avatar} name={service.provider.name} size={36} className="rounded-full border-2 border-white shadow" />
                            {isUserActive && <span className="absolute bottom-0 right-0 block h-2.5 w-2.5 rounded-full ring-2 ring-white bg-green-500" />}
                        </div>
                        <div><div className="font-bold text-sm md:text-base text-gray-900">{service.provider.name}</div></div>
                    </div>
                    {service.rating > 0 ? (
                        <div className="flex items-center gap-1 bg-amber-50 text-amber-900 px-2 py-1 md:px-3 md:py-1.5 rounded-lg">
                            <Star size={12} fill="currentColor" /><span className="font-bold text-xs md:text-sm">{Number(service.rating).toFixed(1)}</span>
                        </div>
                    ) : service.isNew ? (
                        <div className="bg-indigo-50 text-indigo-600 px-2 py-1 md:px-3 md:py-1.5 rounded-lg" aria-label="Nowe ogłoszenie, brak ocen">
                            <span className="font-bold text-[11px] md:text-xs">Nowe</span>
                        </div>
                    ) : null}
                </div>
                <h3 className="font-bold text-base md:text-lg text-gray-900 mb-1 md:mb-2 line-clamp-1">
                    {/* Real link so crawlers see the offer page; a plain click still goes through the card's
                        onClick (prepared navigation), Ctrl/Cmd/middle click opens a new tab natively */}
                    {service.publicId ? (
                        <a
                            href={`/service/${createServiceUrl(service.title, service.publicId)}`}
                            onClick={(e) => { if (e.ctrlKey || e.metaKey) e.stopPropagation(); else e.preventDefault(); }}
                        >
                            {service.title}
                        </a>
                    ) : service.title}
                </h3>
                <p className="text-gray-600 text-xs md:text-sm mb-3 md:mb-4 line-clamp-2 min-h-[32px] md:min-h-[40px]">{service.description}</p>
                <div className="flex gap-2 md:gap-3">
                    <button
                        onClick={(e) => { e.stopPropagation(); onServiceClick(service); }}
                        className={`flex-1 text-white py-2.5 md:py-3 rounded-xl font-bold text-sm md:text-base flex items-center justify-center gap-2 transition-colors active:scale-95 ${isOffer ? 'bg-gray-900 hover:bg-gray-800' : 'bg-[#6366F1] hover:bg-[#4F46E5]'}`}
                    >
                        <CreditCard size={16} />{isOffer ? 'Zarezerwuj' : 'Zgłoś się'}
                    </button>
                    {!service.isMine && (
                        <button
                            onClick={(e) => { e.stopPropagation(); onStartChat(service); }}
                            aria-label={`Napisz do ${service.provider.name}`}
                            className="w-10 md:w-12 bg-gray-100 border border-gray-200 rounded-xl hover:bg-gray-200 flex items-center justify-center transition-colors active:scale-95"
                        >
                            <MessageCircle size={18} className="text-gray-700" />
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
