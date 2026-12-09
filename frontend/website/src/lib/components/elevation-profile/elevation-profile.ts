import { i18n } from '#lib/i18n.svelte.js';
import { settings } from '#lib/logic/settings.js';
import { hasTruthySnowmobileValue } from '#lib/snowmobile.js';
import {
    getCadenceWithUnits,
    getConvertedDistance,
    getConvertedElevation,
    getConvertedTemperature,
    getConvertedVelocity,
    getDistanceUnits,
    getDistanceWithUnits,
    getElevationWithUnits,
    getHeartRateWithUnits,
    getPowerWithUnits,
    getTemperatureWithUnits,
    getVelocityWithUnits,
} from '#lib/units.js';
import type Chart from 'chart.js/auto';
import type {
    ChartEvent,
    ChartOptions,
    ScriptableLineSegmentContext,
    TooltipItem,
} from 'chart.js/auto';
import { get, type Readable, type Writable } from 'svelte/store';
import type { Coordinates, GPXGlobalStatistics, GPXStatisticsGroup } from 'gpx';
import { mode } from 'mode-watcher';
import { getSlopeColor, getSurfaceCategoryColor } from '#lib/assets/colors.js';
import { highwaysData } from '#lib/components/map/highways-overlay/highways-overlay.js';
import { visitedPathIds } from '#lib/stores/visited-paths.js';
import { buildPathGrid, nearestPathMatch } from '#lib/logic/path-grid.js';
import { findClosestHoveredElevationPoint } from '#lib/components/elevation-profile/hover-highlight.js';

const { distanceUnits, velocityUnits, temperatureUnits } = settings;

const CHART_FONT_FAMILY =
    'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"'; // Tailwind CSS font

/** Chart.js is only needed once an elevation profile is actually constructed. */
function loadChartDependencies() {
    return Promise.all([import('chart.js/auto'), import('chartjs-plugin-zoom')]).then(
        ([chartModule, zoomModule]) => {
            chartModule.default.defaults.font.family = CHART_FONT_FAMILY;
            return { ChartClass: chartModule.default, zoomPlugin: zoomModule.default };
        }
    );
}

interface ElevationProfilePoint {
    x: number;
    y: number;
    time?: Date;
    slope: {
        at: number;
        segment: number;
        length: number;
    };
    extensions: Record<string, any>;
    coordinates: Coordinates;
    index: number;
}

function applyHighwayPropertiesToPoint(
    pointExtensions: Record<string, any>,
    featureProperties: Record<string, unknown> | undefined
) {
    if (!featureProperties) {
        return;
    }

    if (pointExtensions.surface == null && typeof featureProperties.surface === 'string') {
        pointExtensions.surface = featureProperties.surface;
    }
    if (pointExtensions.highway == null && typeof featureProperties.highway === 'string') {
        pointExtensions.highway = featureProperties.highway;
    }
    if (pointExtensions.sac_scale == null && typeof featureProperties.sac_scale === 'string') {
        pointExtensions.sac_scale = featureProperties.sac_scale;
    }
    if (pointExtensions.mtb_scale == null && typeof featureProperties.mtb_scale === 'string') {
        pointExtensions.mtb_scale = featureProperties.mtb_scale;
    }
    if (pointExtensions.snowmobile == null && typeof featureProperties.snowmobile === 'string') {
        pointExtensions.snowmobile = featureProperties.snowmobile;
    }

    if (hasTruthySnowmobileValue(pointExtensions.snowmobile)) {
        pointExtensions.highway = 'snowmobile';
        pointExtensions.surface = 'snow';
    }
}

export class ElevationProfile {
    private _chartClass: (typeof import('chart.js/auto'))['default'] | null = null;
    private _chart: Chart | null = null;
    private _canvas: HTMLCanvasElement;
    private _overlay: HTMLCanvasElement;
    private _dragging = false;
    private _panning = false;
    private _syncingHoveredPointTooltip = false;

    private _gpxStatistics: Readable<GPXStatisticsGroup>;
    private _slicedGPXStatistics: Writable<[GPXGlobalStatistics, number, number] | undefined>;
    private _hoveredPoint: Writable<Coordinates | null>;
    private _additionalDatasets: Readable<string[]>;
    private _elevationFill: Readable<'slope' | 'surface' | 'highway' | 'unexplored' | undefined>;
    private _highlightedLegendKey: Readable<string | null>;

    constructor(
        gpxStatistics: Readable<GPXStatisticsGroup>,
        slicedGPXStatistics: Writable<[GPXGlobalStatistics, number, number] | undefined>,
        hoveredPoint: Writable<Coordinates | null>,
        additionalDatasets: Readable<string[]>,
        elevationFill: Readable<'slope' | 'surface' | 'highway' | 'unexplored' | undefined>,
        canvas: HTMLCanvasElement,
        overlay: HTMLCanvasElement,
        highlightedLegendKey: Readable<string | null>
    ) {
        this._gpxStatistics = gpxStatistics;
        this._slicedGPXStatistics = slicedGPXStatistics;
        this._hoveredPoint = hoveredPoint;
        this._additionalDatasets = additionalDatasets;
        this._elevationFill = elevationFill;
        this._highlightedLegendKey = highlightedLegendKey;
        this._canvas = canvas;
        this._overlay = overlay;

        loadChartDependencies().then(({ ChartClass, zoomPlugin }) => {
            ChartClass.register(zoomPlugin);
            this._chartClass = ChartClass;
            this.initialize();

            this._gpxStatistics.subscribe(() => {
                this.updateData();
            });
            this._slicedGPXStatistics.subscribe(() => {
                this.updateOverlay();
            });
            this._hoveredPoint.subscribe(() => {
                this.updateOverlay();
                this.syncHoveredPointTooltip();
            });
            distanceUnits.subscribe(() => {
                this.updateData();
            });
            velocityUnits.subscribe(() => {
                this.updateData();
            });
            temperatureUnits.subscribe(() => {
                this.updateData();
            });
            this._additionalDatasets.subscribe(() => {
                this.updateDataVisibility();
            });
            this._elevationFill.subscribe(() => {
                this.updateFill();
            });
            this._highlightedLegendKey.subscribe(() => {
                this.updateOverlay();
            });
            highwaysData.subscribe(() => {
                if (get(this._elevationFill) === 'unexplored') this.updateData();
            });
            visitedPathIds.subscribe(() => {
                if (get(this._elevationFill) === 'unexplored') this.updateData();
            });
        });
    }

    initialize() {
        let options: ChartOptions<'line'> = {
            animation: false,
            parsing: false,
            maintainAspectRatio: false,
            scales: {
                x: {
                    type: 'linear',
                    border: { display: false },
                    grid: { display: false },
                    ticks: {
                        callback: function (value: number | string) {
                            return `${(value as number).toFixed(1).replace(/\.0+$/, '')} ${getDistanceUnits()}`;
                        },
                        align: 'inner',
                        maxRotation: 0,
                        padding: 0,
                    },
                },
                y: {
                    type: 'linear',
                    ticks: {
                        callback: function (value: number | string) {
                            return getElevationWithUnits(value as number, false);
                        },
                        padding: 0,
                    },
                },
            },
            datasets: {
                line: {
                    pointRadius: 0,
                    tension: 0.4,
                    borderWidth: 2,
                    cubicInterpolationMode: 'monotone',
                },
            },
            interaction: {
                mode: 'nearest',
                axis: 'x',
                intersect: false,
            },
            plugins: {
                legend: {
                    display: false,
                },
                decimation: {
                    enabled: true,
                },
                tooltip: {
                    enabled: () => !this._dragging && !this._panning,
                    backgroundColor: 'rgba(15, 15, 15, 0.82)',
                    bodyColor: 'rgba(255, 255, 255, 0.88)',
                    borderWidth: 0,
                    cornerRadius: 7,
                    caretSize: 4,
                    caretPadding: 6,
                    multiKeyBackground: 'rgba(255,255,255,0.15)',
                    bodyFont: {
                        size: this._canvas.clientWidth < 500 ? 9 : 12,
                    },
                    padding: this._canvas.clientWidth < 500 ? 4 : 6,
                    bodySpacing: this._canvas.clientWidth < 500 ? 1 : 3,
                    boxWidth: this._canvas.clientWidth < 500 ? 7 : 9,
                    boxHeight: this._canvas.clientWidth < 500 ? 7 : 9,
                    boxPadding: 2,
                    callbacks: {
                        title: () => {
                            return '';
                        },
                        label: (context: TooltipItem<'line'>) => {
                            let point = context.raw as ElevationProfilePoint;
                            if (context.datasetIndex === 0) {
                                if (!this._syncingHoveredPointTooltip) {
                                    if (this._dragging) {
                                        this.setHoveredPoint(null);
                                    } else {
                                        this.setHoveredPoint(point.coordinates);
                                    }
                                }
                                return `${i18n._('quantities.elevation')}: ${getElevationWithUnits(point.y, false)}`;
                            } else if (context.datasetIndex === 1) {
                                return `${get(velocityUnits) === 'speed' ? i18n._('quantities.speed') : i18n._('quantities.pace')}: ${getVelocityWithUnits(point.y, false)}`;
                            } else if (context.datasetIndex === 2) {
                                return `${i18n._('quantities.heartrate')}: ${getHeartRateWithUnits(point.y)}`;
                            } else if (context.datasetIndex === 3) {
                                return `${i18n._('quantities.cadence')}: ${getCadenceWithUnits(point.y)}`;
                            } else if (context.datasetIndex === 4) {
                                return `${i18n._('quantities.temperature')}: ${getTemperatureWithUnits(point.y, false)}`;
                            } else if (context.datasetIndex === 5) {
                                return `${i18n._('quantities.power')}: ${getPowerWithUnits(point.y)}`;
                            }
                        },
                        afterBody: (contexts: TooltipItem<'line'>[]) => {
                            let context = contexts.filter((context) => context.datasetIndex === 0);
                            if (context.length === 0) return;
                            let point = context[0].raw as ElevationProfilePoint;
                            let slope = {
                                at: point.slope.at.toFixed(1),
                                segment: point.slope.segment.toFixed(1),
                                length: getDistanceWithUnits(point.slope.length),
                            };
                            let surface = point.extensions.surface
                                ? point.extensions.surface
                                : 'unknown';
                            let highway = point.extensions.highway
                                ? point.extensions.highway
                                : 'unknown';
                            let sacScale = point.extensions.sac_scale;
                            let mtbScale = point.extensions.mtb_scale;

                            let labels = [
                                `    ${i18n._('quantities.distance')}: ${getDistanceWithUnits(point.x, false)}`,
                                `    ${i18n._('quantities.slope')}: ${slope.at} %${get(this._elevationFill) === 'slope' ? ` (${slope.length} @${slope.segment} %)` : ''}`,
                            ];

                            if (
                                get(this._elevationFill) === 'surface' ||
                                get(this._elevationFill) === 'highway'
                            ) {
                                labels.push(
                                    `    ${i18n._('quantities.surface')}: ${i18n._(`toolbar.routing.surface.${surface}`)}`
                                );
                                labels.push(
                                    `    ${i18n._('quantities.highway')}: ${i18n._(`toolbar.routing.highway.${highway}`)}${
                                        sacScale
                                            ? ` (${i18n._(`toolbar.routing.sac_scale.${sacScale}`)})`
                                            : ''
                                    }`
                                );
                                if (mtbScale) {
                                    labels.push(
                                        `    ${i18n._('toolbar.routing.mtb_scale')}: ${mtbScale}`
                                    );
                                }
                            }

                            if (point.time) {
                                labels.push(
                                    `    ${i18n._('quantities.time')}: ${i18n.df.format(point.time)}`
                                );
                            }

                            return labels;
                        },
                    },
                },
                zoom: {
                    pan: {
                        enabled: true,
                        mode: 'x',
                        modifierKey: 'shift',
                        onPanStart: () => {
                            this._panning = true;
                            this._slicedGPXStatistics.set(undefined);
                            return true;
                        },
                        onPanComplete: () => {
                            this._panning = false;
                        },
                    },
                    zoom: {
                        wheel: {
                            enabled: true,
                        },
                        mode: 'x',
                        onZoomStart: ({ event }: { event: any }) => {
                            if (!this._chart) {
                                return false;
                            }
                            const maxZoom = this._chart.getInitialScaleBounds()?.x?.max ?? 0;
                            if (
                                event.deltaY < 0 &&
                                Math.abs(maxZoom / this._chart.getZoomLevel()) < 0.01
                            ) {
                                // Disable wheel pan if zoomed in to the max, and zooming in
                                return false;
                            }

                            this._slicedGPXStatistics.set(undefined);
                        },
                    },
                    limits: {
                        x: {
                            min: 'original',
                            max: 'original',
                            minRange: 1,
                        },
                    },
                },
            },
            onResize: (chart, size) => {
                const small = size.width < 500;
                const tiny = size.width < 200;
                const tooltip = chart.options.plugins!.tooltip!;
                tooltip.bodyFont = { size: small ? 9 : 12 };
                tooltip.padding = small ? 4 : 6;
                tooltip.bodySpacing = small ? 1 : 3;
                tooltip.boxWidth = small ? 7 : 9;
                tooltip.boxHeight = small ? 7 : 9;
                chart.options.scales!.x!.ticks!.display = !tiny;
                chart.options.scales!.y!.ticks!.display = !tiny;
                this.updateOverlay();
            },
        };

        let datasets: string[] = ['speed', 'hr', 'cad', 'atemp', 'power'];
        datasets.forEach((id) => {
            options.scales![`y${id}`] = {
                type: 'linear',
                position: 'right',
                grid: {
                    display: false,
                },
                reverse: id === 'speed' && get(velocityUnits) === 'pace',
                display: false,
            };
        });

        this._chart = new this._chartClass!(this._canvas, {
            type: 'line',
            data: {
                datasets: [],
            },
            options,
            plugins: [
                {
                    id: 'toggleMarker',
                    events: ['mouseout'],
                    afterEvent: (chart: Chart, args: { event: ChartEvent }) => {
                        if (args.event.type === 'mouseout') {
                            this.setHoveredPoint(null);
                        }
                    },
                },
            ],
        });

        let startIndex = 0;
        let endIndex = 0;
        const getIndex = (evt: PointerEvent) => {
            if (!this._chart) {
                return undefined;
            }
            const points = this._chart.getElementsAtEventForMode(
                evt,
                'x',
                {
                    intersect: false,
                },
                true
            );

            if (points.length === 0) {
                const rect = this._canvas.getBoundingClientRect();
                if (evt.x - rect.left <= this._chart.chartArea.left) {
                    return 0;
                } else if (evt.x - rect.left >= this._chart.chartArea.right) {
                    return this._chart.data.datasets[0].data.length - 1;
                } else {
                    return undefined;
                }
            }

            const point = points.find((point) => (point.element as any).raw);
            if (point) {
                return (point.element as any).raw.index;
            } else {
                return points[0].index;
            }
        };

        let dragStarted = false;
        const onMouseDown = (evt: PointerEvent) => {
            if (evt.shiftKey) {
                // Panning interaction
                return;
            }
            dragStarted = true;
            this._canvas.style.cursor = 'col-resize';
            startIndex = getIndex(evt);
        };
        const onMouseMove = (evt: PointerEvent) => {
            if (dragStarted) {
                this._dragging = true;
                endIndex = getIndex(evt);
                if (endIndex !== undefined) {
                    if (startIndex === undefined) {
                        startIndex = endIndex;
                    } else if (startIndex !== endIndex) {
                        this._slicedGPXStatistics.set([
                            get(this._gpxStatistics).sliced(
                                Math.min(startIndex, endIndex),
                                Math.max(startIndex, endIndex)
                            ),
                            Math.min(startIndex, endIndex),
                            Math.max(startIndex, endIndex),
                        ]);
                    }
                }
            }
        };
        const onMouseUp = (evt: PointerEvent) => {
            dragStarted = false;
            this._dragging = false;
            this._canvas.style.cursor = '';
            endIndex = getIndex(evt);
            if (startIndex === endIndex) {
                this._slicedGPXStatistics.set(undefined);
            }
        };
        this._canvas.addEventListener('pointerdown', onMouseDown);
        this._canvas.addEventListener('pointermove', onMouseMove);
        this._canvas.addEventListener('pointerup', onMouseUp);
    }

    updateData() {
        if (!this._chart) {
            return;
        }
        const data = get(this._gpxStatistics);
        const units = {
            distance: get(distanceUnits),
            velocity: get(velocityUnits),
            temperature: get(temperatureUnits),
        };

        const datasets: Array<Array<any>> = [[], [], [], [], [], []];
        data.forEachTrackPoint((trkpt, distance, speed, slope, index) => {
            datasets[0].push({
                x: getConvertedDistance(distance, units.distance),
                y: trkpt.ele ? getConvertedElevation(trkpt.ele, units.distance) : 0,
                time: trkpt.time,
                slope: slope,
                extensions: { ...trkpt.getExtensions() },
                coordinates: trkpt.getCoordinates(),
                index: index,
            });
            if (data.global.time.total > 0) {
                datasets[1].push({
                    x: getConvertedDistance(distance, units.distance),
                    y: getConvertedVelocity(speed, units.velocity, units.distance),
                    index: index,
                });
            }
            if (data.global.hr.count > 0) {
                datasets[2].push({
                    x: getConvertedDistance(distance, units.distance),
                    y: trkpt.getHeartRate(),
                    index: index,
                });
            }
            if (data.global.cad.count > 0) {
                datasets[3].push({
                    x: getConvertedDistance(distance, units.distance),
                    y: trkpt.getCadence(),
                    index: index,
                });
            }
            if (data.global.atemp.count > 0) {
                datasets[4].push({
                    x: getConvertedDistance(distance, units.distance),
                    y: getConvertedTemperature(trkpt.getTemperature(), units.temperature),
                    index: index,
                });
            }
            if (data.global.power.count > 0) {
                datasets[5].push({
                    x: getConvertedDistance(distance, units.distance),
                    y: trkpt.getPower(),
                    index: index,
                });
            }
        });

        this._chart.data.datasets[0] = {
            label: i18n._('quantities.elevation'),
            data: datasets[0],
            normalized: true,
            fill: 'start',
            order: 1,
            segment: {},
        };
        this._chart.data.datasets[1] = {
            data: datasets[1],
            normalized: true,
            yAxisID: 'yspeed',
        };
        this._chart.data.datasets[2] = {
            data: datasets[2],
            normalized: true,
            yAxisID: 'yhr',
        };
        this._chart.data.datasets[3] = {
            data: datasets[3],
            normalized: true,
            yAxisID: 'ycad',
        };
        this._chart.data.datasets[4] = {
            data: datasets[4],
            normalized: true,
            yAxisID: 'yatemp',
        };
        this._chart.data.datasets[5] = {
            data: datasets[5],
            normalized: true,
            yAxisID: 'ypower',
        };

        // Stamp unexplored flag per point
        const paths = get(highwaysData);
        const visited = get(visitedPathIds);
        if (paths.features.length > 0) {
            const grid = buildPathGrid(paths.features);
            for (const pt of datasets[0]) {
                const match = nearestPathMatch(pt.coordinates.lon, pt.coordinates.lat, grid);
                applyHighwayPropertiesToPoint(
                    pt.extensions,
                    match.feature?.properties as Record<string, unknown> | undefined
                );

                if (visited.size > 0) {
                    pt.extensions.unexplored = !match.id || !visited.has(match.id);
                } else {
                    pt.extensions.unexplored = undefined;
                }
            }
        } else {
            for (const pt of datasets[0]) {
                pt.extensions.unexplored = undefined;
            }
        }

        this._chart.options.scales!.x!['min'] = 0;
        this._chart.options.scales!.x!['max'] = getConvertedDistance(
            data.global.distance.total,
            units.distance
        );
        this._chart.options.scales!.yspeed!.reverse = units.velocity === 'pace';

        this.setVisibility();
        this.setFill();

        this._chart.update();
        this.syncHoveredPointTooltip();
    }

    updateDataVisibility() {
        if (!this._chart) {
            return;
        }
        this.setVisibility();
        this._chart.update();
    }

    setVisibility() {
        if (!this._chart) {
            return;
        }

        const additionalDatasets = get(this._additionalDatasets);
        let includeSpeed = additionalDatasets.includes('speed');
        let includeHeartRate = additionalDatasets.includes('hr');
        let includeCadence = additionalDatasets.includes('cad');
        let includeTemperature = additionalDatasets.includes('atemp');
        let includePower = additionalDatasets.includes('power');
        if (this._chart.data.datasets.length == 6) {
            this._chart.data.datasets[1].hidden = !includeSpeed;
            this._chart.data.datasets[2].hidden = !includeHeartRate;
            this._chart.data.datasets[3].hidden = !includeCadence;
            this._chart.data.datasets[4].hidden = !includeTemperature;
            this._chart.data.datasets[5].hidden = !includePower;
        }
    }

    updateFill() {
        if (!this._chart) {
            return;
        }
        this.setFill();
        this._chart.update();
        this.syncHoveredPointTooltip();
    }

    setFill() {
        if (!this._chart) {
            return;
        }
        const elevationFill = get(this._elevationFill);
        const dataset = this._chart.data.datasets[0];
        let segment: any = {};
        if (elevationFill === 'slope') {
            segment = {
                backgroundColor: this.slopeFillCallback,
            };
        } else if (elevationFill === 'surface' || elevationFill === 'highway') {
            segment = {
                backgroundColor: this.surfaceFillCallback,
            };
        } else if (elevationFill === 'unexplored') {
            segment = {
                backgroundColor: this.unexploredFillCallback,
            };
        } else {
            segment = {};
        }
        Object.assign(dataset, { segment });
    }

    updateOverlay() {
        if (!this._chart) {
            return;
        }

        this._overlay.width = this._canvas.width / window.devicePixelRatio;
        this._overlay.height = this._canvas.height / window.devicePixelRatio;
        this._overlay.style.width = `${this._overlay.width}px`;
        this._overlay.style.height = `${this._overlay.height}px`;

        const overlayContext = this._overlay.getContext('2d');
        if (!overlayContext) {
            return;
        }

        overlayContext.clearRect(0, 0, this._overlay.width, this._overlay.height);

        const slicedGPXStatistics = get(this._slicedGPXStatistics);
        if (slicedGPXStatistics) {
            let startIndex = slicedGPXStatistics[1];
            let endIndex = slicedGPXStatistics[2];

            // Draw selection rectangle
            overlayContext.save();
            overlayContext.fillStyle = mode.current === 'dark' ? 'white' : 'black';
            overlayContext.globalAlpha = mode.current === 'dark' ? 0.2 : 0.1;

            const gpxStatistics = get(this._gpxStatistics);
            let startPixel = this._chart.scales.x.getPixelForValue(
                getConvertedDistance(gpxStatistics.getTrackPoint(startIndex)?.distance.total ?? 0)
            );
            let endPixel = this._chart.scales.x.getPixelForValue(
                getConvertedDistance(gpxStatistics.getTrackPoint(endIndex)?.distance.total ?? 0)
            );

            overlayContext.fillRect(
                startPixel,
                this._chart.chartArea.top,
                endPixel - startPixel,
                this._chart.chartArea.height
            );
            overlayContext.restore();
        }

        this.drawHighlightedLegendSegments(overlayContext);

        const hoveredProfilePoint = findClosestHoveredElevationPoint(
            (
                (this._chart.data.datasets[0]?.data as ElevationProfilePoint[] | undefined) ?? []
            ).filter((point) => point?.coordinates != null),
            get(this._hoveredPoint)
        );
        if (!hoveredProfilePoint) {
            return;
        }

        const hoverX = this._chart.scales.x.getPixelForValue(hoveredProfilePoint.x);
        const hoverY = this._chart.scales.y.getPixelForValue(hoveredProfilePoint.y);

        overlayContext.save();
        overlayContext.strokeStyle = '#00b8db';
        overlayContext.fillStyle = '#00b8db';
        overlayContext.lineWidth = 1.5;
        overlayContext.setLineDash([4, 4]);
        overlayContext.beginPath();
        overlayContext.moveTo(hoverX, this._chart.chartArea.top);
        overlayContext.lineTo(hoverX, this._chart.chartArea.bottom);
        overlayContext.stroke();
        overlayContext.setLineDash([]);
        overlayContext.beginPath();
        overlayContext.arc(hoverX, hoverY, 4, 0, Math.PI * 2);
        overlayContext.fill();
        overlayContext.restore();
    }

    private drawHighlightedLegendSegments(overlayContext: CanvasRenderingContext2D) {
        if (!this._chart) {
            return;
        }

        const highlightedLegendKey = get(this._highlightedLegendKey);
        if (!highlightedLegendKey) {
            return;
        }

        const points =
            (this._chart.data.datasets[0]?.data as ElevationProfilePoint[] | undefined) ?? [];
        if (points.length < 2) {
            return;
        }

        overlayContext.save();
        overlayContext.strokeStyle = '#00b8db';
        overlayContext.lineWidth = 4;
        overlayContext.globalAlpha = 0.85;
        overlayContext.lineCap = 'round';

        for (let i = 0; i < points.length - 1; i++) {
            const point = points[i];
            const nextPoint = points[i + 1];
            if (
                !this.matchesLegendItem(point, highlightedLegendKey) ||
                !Number.isFinite(point.x) ||
                !Number.isFinite(point.y) ||
                !Number.isFinite(nextPoint.x) ||
                !Number.isFinite(nextPoint.y)
            ) {
                continue;
            }

            const x1 = this._chart.scales.x.getPixelForValue(point.x);
            const y1 = this._chart.scales.y.getPixelForValue(point.y);
            const x2 = this._chart.scales.x.getPixelForValue(nextPoint.x);
            const y2 = this._chart.scales.y.getPixelForValue(nextPoint.y);
            overlayContext.beginPath();
            overlayContext.moveTo(x1, y1);
            overlayContext.lineTo(x2, y2);
            overlayContext.stroke();
        }

        overlayContext.restore();
    }

    private matchesLegendItem(point: ElevationProfilePoint, legendKey: string): boolean {
        if (legendKey.startsWith('surface-')) {
            const value = point.extensions.surface ? String(point.extensions.surface) : 'unknown';
            return `surface-${this.toLegendKeyValue(value)}` === legendKey;
        }
        if (legendKey.startsWith('highway-')) {
            const value = point.extensions.highway ? String(point.extensions.highway) : 'unknown';
            return `highway-${this.toLegendKeyValue(value)}` === legendKey;
        }
        return false;
    }

    private toLegendKeyValue(value: string): string {
        return value.replace(/[^a-zA-Z0-9]/g, '-');
    }

    setHoveredPoint(point: Coordinates | null) {
        const currentPoint = get(this._hoveredPoint);
        if (
            currentPoint === point ||
            (currentPoint != null &&
                point != null &&
                currentPoint.lat === point.lat &&
                currentPoint.lon === point.lon)
        ) {
            return;
        }
        this._hoveredPoint.set(point);
    }

    syncHoveredPointTooltip() {
        if (!this._chart) {
            return;
        }

        this._syncingHoveredPointTooltip = true;
        try {
            const tooltip = this._chart.tooltip;
            const hoveredProfilePoint = findClosestHoveredElevationPoint(
                (
                    (this._chart.data.datasets[0]?.data as ElevationProfilePoint[] | undefined) ??
                    []
                ).filter((point) => point?.coordinates != null),
                this._dragging || this._panning ? null : get(this._hoveredPoint)
            );

            if (!hoveredProfilePoint) {
                this._chart.setActiveElements([]);
                tooltip?.setActiveElements([], { x: 0, y: 0 });
                this._chart.update('none');
                return;
            }

            const datasetData =
                (this._chart.data.datasets[0]?.data as ElevationProfilePoint[] | undefined) ?? [];
            const activeElements = [
                {
                    datasetIndex: 0,
                    index: (hoveredProfilePoint as ElevationProfilePoint).index,
                },
            ];
            // Guard against a stale index that is out of bounds after a data replace
            if ((hoveredProfilePoint as ElevationProfilePoint).index >= datasetData.length) {
                this._chart.setActiveElements([]);
                tooltip?.setActiveElements([], { x: 0, y: 0 });
                this._chart.update('none');
                return;
            }
            const position = {
                x: this._chart.scales.x.getPixelForValue(hoveredProfilePoint.x),
                y: this._chart.scales.y.getPixelForValue(hoveredProfilePoint.y),
            };

            this._chart.setActiveElements(activeElements);
            tooltip?.setActiveElements(activeElements, position);
            this._chart.update('none');
        } finally {
            this._syncingHoveredPointTooltip = false;
        }
    }

    slopeFillCallback(context: ScriptableLineSegmentContext & { p0: { raw: any } }) {
        const point = context.p0.raw as ElevationProfilePoint;
        return getSlopeColor(point.slope.segment);
    }

    surfaceFillCallback(context: ScriptableLineSegmentContext & { p0: { raw: any } }) {
        const point = context.p0.raw as ElevationProfilePoint;
        return getSurfaceCategoryColor(point.extensions.surface, point.extensions.highway);
    }

    unexploredFillCallback(context: ScriptableLineSegmentContext & { p0: { raw: any } }) {
        const point = context.p0.raw as ElevationProfilePoint;
        if (point.extensions.unexplored === undefined) return 'rgba(128,128,128,0.3)';
        return point.extensions.unexplored ? '#c2410c' : '#0d9488';
    }

    destroy() {
        if (this._chart) {
            this._chart.destroy();
            this._chart = null;
        }
    }
}
