import type { Service } from '../../types';

export type SelectedMarker =
    | { type: 'service'; service: Service }
    | { type: 'city'; city: string; services: Service[] }
    | null;

export interface MapViewProps {
    services: Service[];
    onServiceClick: (service: Service) => void;
    centerCity?: string;
    hoveredServiceId?: string | null;
    onBoundsChange?: (visibleServices: Service[]) => void;
    onMarkerSelect?: (item: SelectedMarker) => void;
    onMapReady?: (map: google.maps.Map) => void;
}

export interface MarkerSpec {
    id: string;
    lat: number;
    lng: number;
    /** 'fan' = kreski i kropka wachlarza (oferty w jednym punkcie), rysowane pod jego cenami */
    type: 'price' | 'cluster' | 'fan';
    service?: Service;
    count?: number;
    city?: string;
    /** cena w wachlarzu: przesunięcie w px od (lat, lng) – prawdziwego punktu; stałe przy każdym przybliżeniu */
    offset?: { x: number; y: number };
    /** wachlarz: przesunięcia w px jego cen (końce kresek) */
    pins?: { x: number; y: number }[];
    /** kolejność w wachlarzu – lekkie opóźnienie rozkwitania kolejnych cen */
    order?: number;
}

export interface MarkerEntry {
    outer: HTMLDivElement;
    pillEl: HTMLElement | null;
    arrowEl: HTMLElement | null;
    lat: number;
    lng: number;
    /** cena w wachlarzu: element przesuwany o `offset` (animacja rozkwitania / zwijania) */
    offsetEl?: HTMLElement;
    offset?: { x: number; y: number };
    /** wachlarz: grupa SVG z kreskami (animacja rozkwitania / zwijania) */
    fanEl?: SVGGElement;
    removeTimer?: ReturnType<typeof setTimeout>;
}
