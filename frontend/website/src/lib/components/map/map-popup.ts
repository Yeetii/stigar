import { TrackPoint, Waypoint } from 'gpx';
import maplibregl from 'maplibre-gl';
import { mount, tick, unmount } from 'svelte';
import { get, writable, type Writable } from 'svelte/store';
import MapPopupComponent from '$lib/components/map/MapPopup.svelte';

export type PopupItem<T = Waypoint | TrackPoint | any> = {
    item: T;
    fileId?: string;
    locationId?: string;
    hide?: () => void;
};

type MapPopupOptions = maplibregl.PopupOptions & {
    hideOnMouseMove?: boolean;
    hideDistance?: number;
    hoverHideDelay?: number;
};

export class MapPopup {
    map: maplibregl.Map;
    popup: maplibregl.Popup;
    item: Writable<PopupItem | null> = writable(null);
    component: ReturnType<typeof mount>;
    hideOnMouseMove: boolean;
    hideDistance: number;
    hoverHideDelay: number;
    pinned: boolean = false;
    hoveringPopup: boolean = false;
    hideTimeout: ReturnType<typeof window.setTimeout> | null = null;
    maybeHideBinded = this.maybeHide.bind(this);
    hideIfEmptyClickBinded = this.hideIfEmptyClick.bind(this);
    handlePopupMouseEnterBinded = this.handlePopupMouseEnter.bind(this);
    handlePopupMouseLeaveBinded = this.handlePopupMouseLeave.bind(this);

    constructor(map: maplibregl.Map, options?: MapPopupOptions) {
        this.map = map;
        const {
            hideOnMouseMove = true,
            hideDistance = 60,
            hoverHideDelay = 180,
            ...popupOptions
        } = options ?? {};
        this.hideOnMouseMove = hideOnMouseMove;
        this.hideDistance = hideDistance;
        this.hoverHideDelay = hoverHideDelay;
        this.popup = new maplibregl.Popup(popupOptions);
        this.component = mount(MapPopupComponent, {
            target: document.body,
            props: {
                item: this.item,
                onContainerReady: (container: HTMLDivElement) => {
                    this.popup.setDOMContent(container);
                    container.removeEventListener('mouseenter', this.handlePopupMouseEnterBinded);
                    container.removeEventListener('mouseleave', this.handlePopupMouseLeaveBinded);
                    container.addEventListener('mouseenter', this.handlePopupMouseEnterBinded);
                    container.addEventListener('mouseleave', this.handlePopupMouseLeaveBinded);
                },
            },
        });
    }

    setItem(item: PopupItem | null, options?: { pinned?: boolean }) {
        this.clearHideTimeout();
        this.pinned = options?.pinned ?? false;
        if (item) item.hide = () => this.hide();
        this.item.set(item);
        if (item === null) {
            this.hide();
        } else {
            tick().then(() => this.show());
        }
    }

    show() {
        const item = get(this.item);
        if (item === null) {
            this.hide();
            return;
        }
        this.popup.setLngLat(this.getCoordinates()).addTo(this.map);
        if (this.pinned) {
            // Hide when user clicks on empty map area (non-layer click)
            tick().then(() => {
                if (this.pinned) {
                    this.map.on('click', this.hideIfEmptyClickBinded);
                }
            });
        } else if (this.hideOnMouseMove) {
            this.map.on('mousemove', this.maybeHideBinded);
        }
    }

    maybeHide(e: maplibregl.MapMouseEvent) {
        const item = get(this.item);
        if (item === null) {
            this.hide();
            return;
        }
        if (this.hoveringPopup) {
            return;
        }
        if (
            this.map.project(this.getCoordinates()).dist(this.map.project(e.lngLat)) >
            this.hideDistance
        ) {
            this.scheduleHide();
        } else {
            this.clearHideTimeout();
        }
    }

    hideIfEmptyClick(e: maplibregl.MapMouseEvent) {
        if (!(e.originalEvent as any).__mapLayerHandled) {
            this.hide();
        }
    }

    hide() {
        this.clearHideTimeout();
        this.pinned = false;
        this.hoveringPopup = false;
        this.popup.remove();
        this.map.off('mousemove', this.maybeHideBinded);
        this.map.off('click', this.hideIfEmptyClickBinded);
    }

    remove() {
        this.popup.remove();
        unmount(this.component);
    }

    getCoordinates() {
        const item = get(this.item);
        if (item === null) {
            return new maplibregl.LngLat(0, 0);
        }
        return item.item instanceof Waypoint || item.item instanceof TrackPoint
            ? item.item.getCoordinates()
            : new maplibregl.LngLat(item.item.lon, item.item.lat);
    }

    handlePopupMouseEnter() {
        this.hoveringPopup = true;
        this.clearHideTimeout();
    }

    handlePopupMouseLeave() {
        this.hoveringPopup = false;
        if (!this.pinned) {
            this.scheduleHide(0);
        }
    }

    scheduleHide(delay: number = this.hoverHideDelay) {
        this.clearHideTimeout();
        this.hideTimeout = window.setTimeout(() => {
            this.hideTimeout = null;
            this.hide();
        }, delay);
    }

    clearHideTimeout() {
        if (this.hideTimeout !== null) {
            window.clearTimeout(this.hideTimeout);
            this.hideTimeout = null;
        }
    }
}
