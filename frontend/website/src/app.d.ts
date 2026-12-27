import type maplibregl from 'maplibre-gl';

// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
    interface Window {
        _map?: maplibregl.Map;
    }

    namespace App {
        // interface Error {}
        // interface Locals {}
        // interface PageData {}
        // interface PageState {}
        // interface Platform {}
    }
}

export {};
