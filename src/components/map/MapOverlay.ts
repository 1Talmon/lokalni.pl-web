import type { Service } from '../../types';
import type { MarkerSpec, MarkerEntry } from './types';
import { FONT } from './constants';

// Compile-time only — erased in JS output, no runtime `google` reference at module level
export interface ILKOverlay {
    update(specs: MarkerSpec[]): void;
    setSelected(id: string | null): void;
    setHovered(id: string | null): void;
    setMap(map: google.maps.Map | null): void;
}

/**
 * Factory — class definition is deferred inside the function body.
 * `google.maps.OverlayView` is only evaluated when this function is called
 * (from onLoad, after the Maps API has loaded), never at module import time.
 */
const BLOOM_IN_MS = 320;
const BLOOM_OUT_MS = 180;

export function makeLKOverlay(onClickMarker: (id: string) => void): ILKOverlay {
    class LKOverlay extends google.maps.OverlayView {
        private readonly markerContainer: HTMLDivElement;
        private readonly pool: Map<string, MarkerEntry> = new Map();
        private readonly removing: Set<string> = new Set();
        private selectedId: string | null = null;
        private hoveredId: string | null = null;

        constructor() {
            super();
            this.markerContainer = document.createElement('div');
            this.markerContainer.style.cssText =
                'position:absolute;left:0;top:0;pointer-events:none;overflow:visible;';
            this.markerContainer.addEventListener('click', (e) => {
                const el = (e.target as Element).closest('[data-mid]');
                if (el) {
                    e.stopPropagation();
                    onClickMarker(el.getAttribute('data-mid')!);
                }
            });
        }

        onAdd() {
            this.getPanes()!.overlayMouseTarget.appendChild(this.markerContainer);
        }

        draw() {
            const proj = this.getProjection();
            if (!proj) return;
            this.pool.forEach((entry, id) => {
                if (this.removing.has(id)) return;
                const pt = proj.fromLatLngToDivPixel(
                    new google.maps.LatLng(entry.lat, entry.lng),
                );
                if (pt) {
                    entry.outer.style.transform = `translate(${Math.round(pt.x)}px,${Math.round(pt.y)}px)`;
                }
            });
        }

        onRemove() {
            this.markerContainer.remove();
            this.pool.clear();
            this.removing.clear();
        }

        // ── Public API ────────────────────────────────────────────────────────

        update(specs: MarkerSpec[]) {
            const incoming = new Set(specs.map((s) => s.id));

            this.pool.forEach((entry, id) => {
                if (!incoming.has(id) && !this.removing.has(id)) {
                    this.removing.add(id);
                    this.animateOut(entry);
                    entry.removeTimer = setTimeout(() => {
                        entry.outer.remove();
                        this.pool.delete(id);
                        this.removing.delete(id);
                    }, BLOOM_OUT_MS);
                }
            });

            for (const spec of specs) {
                const existing = this.pool.get(spec.id);
                if (existing) {
                    // wraca w trakcie znikania (np. szybkie przybliż–oddal) – anulujemy usunięcie zamiast zostawić dziurę
                    if (this.removing.has(spec.id)) {
                        clearTimeout(existing.removeTimer);
                        this.removing.delete(spec.id);
                        this.animateIn(existing, spec);
                    }
                    // ta sama oferta może zmienić miejsce (np. z zwykłej ceny na cenę w wachlarzu i odwrotnie)
                    existing.lat = spec.lat;
                    existing.lng = spec.lng;
                    if (existing.offsetEl && spec.offset && (existing.offset?.x !== spec.offset.x || existing.offset?.y !== spec.offset.y)) {
                        existing.offset = spec.offset;
                        existing.offsetEl.style.transform = `translate(${spec.offset.x}px,${spec.offset.y}px)`;
                    }
                    if (!!existing.offsetEl !== !!spec.offset) {
                        // zmiana rodzaju (zwykła cena ↔ cena w wachlarzu) – budujemy znacznik od nowa
                        existing.outer.remove();
                        this.pool.delete(spec.id);
                    } else {
                        continue;
                    }
                }
                const entry = this.buildMarker(spec);
                this.pool.set(spec.id, entry);
                this.markerContainer.appendChild(entry.outer);
                this.animateIn(entry, spec);
            }

            this.draw();
        }

        /** Pojawienie się: zwykłe znaczniki – przenikanie; wachlarz – ceny wyrastają ze środka, kreski rosną razem z nimi. */
        private animateIn(entry: MarkerEntry, spec: MarkerSpec) {
            const delay = (spec.order ?? 0) * 28;
            if (entry.offsetEl && entry.offset) {
                const { x, y } = entry.offset;
                entry.offsetEl.style.transition = 'none';
                entry.offsetEl.style.transform = 'translate(0px,0px) scale(.35)';
                entry.offsetEl.style.opacity = '0';
                entry.outer.style.opacity = '1';
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    if (!entry.offsetEl) return;
                    entry.offsetEl.style.transition = `transform ${BLOOM_IN_MS}ms cubic-bezier(.34,1.45,.64,1) ${delay}ms, opacity 160ms ease ${delay}ms`;
                    entry.offsetEl.style.transform = `translate(${x}px,${y}px) scale(1)`;
                    entry.offsetEl.style.opacity = '1';
                }));
                return;
            }
            if (entry.fanEl) {
                const g = entry.fanEl;
                g.style.transition = 'none';
                g.style.transform = 'scale(0)';
                g.style.opacity = '0';
                entry.outer.style.opacity = '1';
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    // ta sama krzywa i czas co ceny – kreski rosną razem z nimi, nie przed nimi
                    g.style.transition = `transform ${BLOOM_IN_MS}ms cubic-bezier(.34,1.45,.64,1), opacity 160ms ease`;
                    g.style.transform = 'scale(1)';
                    g.style.opacity = '1';
                }));
                return;
            }
            entry.outer.style.transition = 'none';
            entry.outer.style.opacity = '0';
            requestAnimationFrame(() => {
                entry.outer.style.transition = 'opacity 180ms ease';
                entry.outer.style.opacity = '1';
                setTimeout(() => {
                    if (entry.outer.isConnected) entry.outer.style.transition = '';
                }, 220);
            });
        }

        /** Znikanie: ceny z wachlarza wracają do środka, kreski się zwijają; reszta przenika. */
        private animateOut(entry: MarkerEntry) {
            if (entry.offsetEl) {
                entry.offsetEl.style.transition = `transform ${BLOOM_OUT_MS}ms cubic-bezier(.4,0,1,1), opacity ${BLOOM_OUT_MS}ms ease`;
                entry.offsetEl.style.transform = 'translate(0px,0px) scale(.35)';
                entry.offsetEl.style.opacity = '0';
                return;
            }
            if (entry.fanEl) {
                entry.fanEl.style.transition = `transform ${BLOOM_OUT_MS}ms cubic-bezier(.4,0,1,1), opacity ${BLOOM_OUT_MS}ms ease`;
                entry.fanEl.style.transform = 'scale(0)';
                entry.fanEl.style.opacity = '0';
                return;
            }
            entry.outer.style.transition = `opacity ${BLOOM_OUT_MS}ms ease`;
            entry.outer.style.opacity = '0';
            if (entry.pillEl) entry.pillEl.style.transform = 'scale(0.75)';
        }

        setSelected(id: string | null) {
            const prev = this.selectedId;
            this.selectedId = id;
            if (prev) this.refreshVisual(prev);
            if (id && id !== prev) this.refreshVisual(id);
        }

        setHovered(id: string | null) {
            const prev = this.hoveredId;
            this.hoveredId = id;
            if (prev) this.refreshVisual(prev);
            if (id && id !== prev) this.refreshVisual(id);
        }

        // ── Private ───────────────────────────────────────────────────────────

        private refreshVisual(id: string) {
            const e = this.pool.get(id);
            if (!e?.pillEl) return;
            const sel = this.selectedId === id;
            const hov = !sel && this.hoveredId === id;

            const bg     = sel ? '#6366F1' : hov ? '#f1f5f9' : '#ffffff';
            const shadow = sel
                ? '0 0 0 2.5px rgba(99,102,241,.3),0 6px 20px rgba(99,102,241,.45)'
                : hov
                ? '0 4px 16px rgba(0,0,0,.22),0 1px 4px rgba(0,0,0,.1)'
                : '0 2px 8px rgba(0,0,0,.16),0 1px 3px rgba(0,0,0,.09)';
            const scale  = sel
                ? 'scale(1.1) translateY(-3px)'
                : hov
                ? 'scale(1.05) translateY(-1px)'
                : 'scale(1) translateY(0)';

            e.pillEl.style.background = bg;
            e.pillEl.style.boxShadow  = shadow;
            e.pillEl.style.transform  = scale;

            const textEl = e.pillEl.querySelector('.lk-label') as HTMLElement | null;
            if (textEl) textEl.style.color = sel ? '#fff' : '#0f172a';

            const dotEl = e.pillEl.querySelector('.lk-dot') as HTMLElement | null;
            if (dotEl) {
                const col = (dotEl as HTMLElement & { dataset: DOMStringMap }).dataset.col ?? '#6366F1';
                dotEl.style.background = sel ? 'rgba(255,255,255,.85)' : col;
            }

            if (e.arrowEl) e.arrowEl.style.borderTopColor = bg;
        }

        private buildMarker(spec: MarkerSpec): MarkerEntry {
            const outer = document.createElement('div');
            outer.setAttribute('data-mid', spec.id);
            outer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:auto;cursor:pointer;';

            let pillEl: HTMLElement | null = null;
            let arrowEl: HTMLElement | null = null;

            // kolejność warstw: kreski wachlarza < klastry < ceny < ceny w wachlarzu
            if (spec.type === 'fan') {
                outer.style.zIndex = '1';
                outer.style.pointerEvents = 'none';
                outer.removeAttribute('data-mid');
                const fanEl = this.buildFan(outer, spec.pins ?? []);
                return { outer, pillEl, arrowEl, lat: spec.lat, lng: spec.lng, fanEl };
            }
            if (spec.type === 'price' && spec.service) {
                if (spec.offset) {
                    outer.style.zIndex = '4';
                    const offsetEl = document.createElement('div');
                    offsetEl.style.cssText = 'position:absolute;left:0;top:0;will-change:transform,opacity;';
                    outer.appendChild(offsetEl);
                    ({ pillEl, arrowEl } = this.buildPriceBubble(offsetEl, spec.service, spec.id, true));
                    return { outer, pillEl, arrowEl, lat: spec.lat, lng: spec.lng, offsetEl, offset: spec.offset };
                }
                outer.style.zIndex = '3';
                ({ pillEl, arrowEl } = this.buildPriceBubble(outer, spec.service, spec.id));
            } else if (spec.type === 'cluster') {
                outer.style.zIndex = '2';
                pillEl = this.buildClusterBubble(outer, spec.count ?? 0, spec.city);
            }

            return { outer, pillEl, arrowEl, lat: spec.lat, lng: spec.lng };
        }

        /** Kreski od prawdziwego punktu do każdej ceny + kropka w punkcie (SVG w px, rośnie ze środka). */
        private buildFan(outer: HTMLDivElement, pins: { x: number; y: number }[]): SVGGElement {
            const NS = 'http://www.w3.org/2000/svg';
            const r = Math.max(10, ...pins.map((p) => Math.hypot(p.x, p.y))) + 4;
            const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('width', String(r * 2));
            svg.setAttribute('height', String(r * 2));
            svg.setAttribute('viewBox', `${-r} ${-r} ${r * 2} ${r * 2}`);
            svg.style.cssText = `position:absolute;left:${-r}px;top:${-r}px;overflow:visible;pointer-events:none;`;
            const g = document.createElementNS(NS, 'g');
            g.style.transformOrigin = '0px 0px';
            g.style.willChange = 'transform,opacity';
            for (const p of pins) {
                const line = document.createElementNS(NS, 'line');
                line.setAttribute('x1', '0'); line.setAttribute('y1', '0');
                line.setAttribute('x2', String(p.x)); line.setAttribute('y2', String(p.y));
                line.setAttribute('stroke', '#6366F1'); line.setAttribute('stroke-opacity', '0.5');
                line.setAttribute('stroke-width', '1.5'); line.setAttribute('stroke-linecap', 'round');
                g.appendChild(line);
            }
            const dot = document.createElementNS(NS, 'circle');
            dot.setAttribute('r', '5'); dot.setAttribute('fill', '#6366F1');
            dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '2');
            g.appendChild(dot);
            svg.appendChild(g);
            outer.appendChild(svg);
            return g;
        }

        /** `fan` = cena w wachlarzu: bez szpilki, wyśrodkowana na końcu kreski (równy „kwiatek”, kreska chowa się pod nią). */
        private buildPriceBubble(
            outer: HTMLDivElement,
            svc: Service,
            id: string,
            fan = false,
        ): { pillEl: HTMLElement; arrowEl: HTMLElement } {
            const sel = this.selectedId === id;
            const bg  = sel ? '#6366F1' : '#ffffff';

            const wrap = document.createElement('div');
            wrap.style.cssText =
                'position:absolute;left:0;top:0;' +
                (fan ? 'transform:translate(-50%,-50%);' : 'transform:translate(-50%,-100%);') +
                'display:flex;flex-direction:column;align-items:center;' +
                'user-select:none;touch-action:none;';

            const pill = document.createElement('div');
            pill.style.cssText = [
                `background:${bg};`,
                'display:inline-flex;align-items:center;gap:5px;',
                'border-radius:20px;padding:6px 11px 6px 9px;',
                sel
                    ? 'transform:scale(1.1) translateY(-3px);box-shadow:0 0 0 2.5px rgba(99,102,241,.3),0 6px 20px rgba(99,102,241,.45);'
                    : 'transform:scale(1) translateY(0);box-shadow:0 2px 8px rgba(0,0,0,.16),0 1px 3px rgba(0,0,0,.09);',
                'transition:background .15s ease,box-shadow .15s ease,transform .22s cubic-bezier(.34,1.56,.64,1);',
                `font-family:${FONT};white-space:nowrap;`,
            ].join('');

            const priceEl = document.createElement('span');
            priceEl.className = 'lk-label';
            priceEl.style.cssText = `font-size:12px;font-weight:700;color:${sel ? '#fff' : '#0f172a'};line-height:1;letter-spacing:-.02em;`;
            priceEl.textContent = `${svc.price} zł`;

            pill.append(priceEl);

            const arrow = document.createElement('div');
            arrow.style.cssText = `width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${bg};margin-top:-1px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.08));`;

            if (fan) arrow.style.display = 'none';
            wrap.append(pill, arrow);
            outer.appendChild(wrap);

            return { pillEl: pill, arrowEl: arrow };
        }

        private buildClusterBubble(
            outer: HTMLDivElement,
            count: number,
            city?: string,
        ): HTMLElement {
            const sz = count >= 100 ? 56 : count >= 50 ? 50 : count >= 20 ? 44 : count >= 10 ? 40 : count >= 5 ? 34 : 30;
            const fz = count >= 10 ? 13 : 12;

            const wrap = document.createElement('div');
            wrap.style.cssText =
                'position:absolute;left:0;top:0;' +
                'transform:translate(-50%,-50%);' +
                'display:flex;flex-direction:column;align-items:center;gap:5px;' +
                'user-select:none;touch-action:none;';

            const circle = document.createElement('div');
            circle.style.cssText = [
                `width:${sz}px;height:${sz}px;border-radius:50%;`,
                'background:#6366F1;border:2.5px solid #fff;',
                'box-shadow:0 2px 10px rgba(99,102,241,.5),0 1px 3px rgba(0,0,0,.12);',
                'display:flex;align-items:center;justify-content:center;',
                'transition:transform .22s cubic-bezier(.34,1.56,.64,1),box-shadow .15s ease;',
            ].join('');

            const countEl = document.createElement('span');
            countEl.style.cssText = `font-size:${fz}px;font-weight:800;color:#fff;line-height:1;font-family:${FONT};letter-spacing:-.02em;`;
            countEl.textContent = count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
            circle.appendChild(countEl);
            wrap.appendChild(circle);

            if (city) {
                const label = document.createElement('div');
                label.style.cssText =
                    'background:#fff;border-radius:8px;padding:3px 8px;' +
                    'box-shadow:0 2px 6px rgba(0,0,0,.12);';
                const lspan = document.createElement('span');
                lspan.style.cssText = `font-size:10px;font-weight:700;color:#334155;font-family:${FONT};white-space:nowrap;letter-spacing:.01em;`;
                lspan.textContent = city;
                label.appendChild(lspan);
                wrap.appendChild(label);
            }

            outer.appendChild(wrap);

            outer.addEventListener('mouseenter', () => {
                circle.style.transform = 'scale(1.12) translateY(-2px)';
                circle.style.boxShadow = '0 6px 20px rgba(99,102,241,.55),0 1px 4px rgba(0,0,0,.14)';
            });
            outer.addEventListener('mouseleave', () => {
                circle.style.transform = 'scale(1) translateY(0)';
                circle.style.boxShadow = '0 2px 10px rgba(99,102,241,.5),0 1px 3px rgba(0,0,0,.12)';
            });

            return circle;
        }
    }

    return new LKOverlay();
}
