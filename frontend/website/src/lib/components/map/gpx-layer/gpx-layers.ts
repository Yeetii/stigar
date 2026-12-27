import { fileStateCollection } from '#lib/logic/file-state.js';
import { writable } from 'svelte/store';
import { GPXLayer } from './gpx-layer';

export class GPXLayerCollection {
    private _layers: Map<string, GPXLayer>;
    private _unsubscribe: (() => void) | null = null;

    constructor() {
        this._layers = new Map<string, GPXLayer>();
    }

    init() {
        if (this._unsubscribe) {
            return;
        }
        this._unsubscribe = fileStateCollection.subscribe((files) => {
            const nextFileIds = new Set(files.keys());

            this._layers.forEach((layer, fileId) => {
                if (!nextFileIds.has(fileId)) {
                    layer.remove();
                    this._layers.delete(fileId);
                }
            });

            files.forEach((fileState, fileId) => {
                if (!this._layers.has(fileId)) {
                    this._layers.set(fileId, new GPXLayer(fileId, fileState));
                }
            });
        });
    }

    getLayer(fileId: string): GPXLayer | undefined {
        return this._layers.get(fileId);
    }
}

export const gpxLayers = new GPXLayerCollection();
export const gpxColors = writable(new Map<string, string>());
