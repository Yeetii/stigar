import Dexie from 'dexie';
import { enableMapSet, enablePatches, type Patch } from 'immer';

enableMapSet();
enablePatches();

export class Database extends Dexie {
    fileids!: Dexie.Table<string, string>;
    files!: Dexie.Table<any, string>;
    patches!: Dexie.Table<{ patch: Patch[]; inversePatch: Patch[]; index: number }, number>;
    settings!: Dexie.Table<any, string>;
    overpasstiles!: Dexie.Table<
        { query: string; x: number; y: number; time: number },
        [string, number, number]
    >;
    overpassdata!: Dexie.Table<
        { query: string; id: number; poi: GeoJSON.Feature },
        [string, number]
    >;
    peakstiles!: Dexie.Table<{ x: number; y: number; time: number }, [number, number]>;
    peaksdata!: Dexie.Table<{ id: string; x: number; y: number; feature: GeoJSON.Feature }, string>;
    adminboundariestiles!: Dexie.Table<
        { level: number; x: number; y: number; time: number; data: GeoJSON.FeatureCollection },
        [number, number, number]
    >;
    highwaytiles!: Dexie.Table<
        {
            z: number;
            x: number;
            y: number;
            time: number;
            payload: ArrayBuffer;
            isComplete?: boolean;
        },
        [number, number, number]
    >;
    visitedtiles!: Dexie.Table<
        {
            x: number;
            y: number;
            time: number;
            data: Array<{ osmId: string; timesVisited: number }>;
        },
        [number, number]
    >;
    refinedracecourses!: Dexie.Table<
        { featureId: string; distance?: string; updatedAt: number; gpx: string },
        string
    >;

    constructor() {
        super('Database', {
            cache: 'immutable',
        });
        this.version(1).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
        });
        this.version(2).stores({
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
        });
        this.version(3).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
        });
        this.version(4).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
            pathstiles: '[x+y]',
        });
        this.version(5)
            .stores({
                fileids: ',&fileid',
                files: '',
                patches: ',patch',
                settings: '',
                overpasstiles: '[query+x+y],[x+y]',
                overpassdata: '[query+id]',
                peakstiles: '[x+y]',
                peaksdata: 'id,[x+y]',
                adminboundariestiles: '[level+x+y]',
                pathstiles: '[x+y]',
            })
            .upgrade((transaction) => transaction.table('pathstiles').clear());
        this.version(6)
            .stores({
                fileids: ',&fileid',
                files: '',
                patches: ',patch',
                settings: '',
                overpasstiles: '[query+x+y],[x+y]',
                overpassdata: '[query+id]',
                peakstiles: '[x+y]',
                peaksdata: 'id,[x+y]',
                adminboundariestiles: '[level+x+y]',
                pathstiles: '[x+y]',
                highwaytiles: '[x+y]',
            })
            .upgrade(async (transaction) => {
                await transaction.table('pathstiles').clear();
                await transaction.table('highwaytiles').clear();
            });
        this.version(7).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
            pathstiles: '[x+y]',
            highwaytiles: '[x+y]',
            refinedracecourses: '&featureId',
        });
        // v8 deletes highwaytiles so that v9 can recreate it with the new [z+x+y]
        // primary key. Dexie cannot change a primary key in place, so the store must
        // be dropped first. Omitting a table from the parsed schema (by passing null)
        // causes Dexie to delete it without triggering the "Not yet support for
        // changing primary key" error.
        this.version(8).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
            pathstiles: '[x+y]',
            highwaytiles: null,
            refinedracecourses: '&featureId',
        });
        this.version(9).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
            pathstiles: '[x+y]',
            highwaytiles: '[z+x+y]',
            refinedracecourses: '&featureId',
        });
        this.version(10).stores({
            fileids: ',&fileid',
            files: '',
            patches: ',patch',
            settings: '',
            overpasstiles: '[query+x+y],[x+y]',
            overpassdata: '[query+id]',
            peakstiles: '[x+y]',
            peaksdata: 'id,[x+y]',
            adminboundariestiles: '[level+x+y]',
            pathstiles: '[x+y]',
            highwaytiles: '[z+x+y]',
            refinedracecourses: '&featureId',
            visitedtiles: '[x+y]',
        });
    }
}

export const db = new Database();
