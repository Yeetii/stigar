<script lang="ts">
    import { Download, Trash2, Route, TrendingUp, Calendar, Star } from '@lucide/svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { config } from '#lib/config.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { parseGPX } from 'gpx';
    import { toast } from 'svelte-sonner';

    function osmTileUrl(lat: number, lng: number, zoom: number): string {
        const n = Math.pow(2, zoom);
        const x = Math.floor(((lng + 180) / 360) * n);
        const y = Math.floor(
            ((1 -
                Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) /
                    Math.PI) /
                2) *
                n
        );
        return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
    }

    let { open = $bindable(false) }: { open?: boolean } = $props();

    type GarminCourseActivityType = {
        typeId: number;
        typeKey: string | null;
    };

    type GarminCourseSummary = {
        courseId: number;
        courseName: string;
        courseDescription: string | null;
        distanceInMeters: number;
        elevationGainInMeters: number;
        updatedDateFormatted: string | null;
        activityType: GarminCourseActivityType | null;
        favorite: boolean;
        startLatitude: number | null;
        startLongitude: number | null;
    };

    type GarminCoursesResponse = {
        courses: GarminCourseSummary[];
    };

    let linkedCourseIds = $derived.by(() => {
        const ids = new Set<number>();
        for (const [, fileState] of $fileStateCollection) {
            const id = fileState.file?._data?.garminCourseId;
            if (id != null) ids.add(id);
        }
        return ids;
    });

    let courses = $state<GarminCourseSummary[]>([]);
    let loading = $state(false);
    let error = $state<string | null>(null);
    let downloading = $state<Set<number>>(new Set());
    let deleting = $state<Set<number>>(new Set());
    let scrollContainer = $state<HTMLElement | null>(null);

    $effect(() => {
        if (open) {
            void fetchCourses();
        } else {
            courses = [];
            error = null;
        }
    });

    async function fetchCourses() {
        loading = true;
        error = null;
        try {
            const response = await fetch(`${config.apiUrl}garmin/courses`, {
                credentials: 'include',
            });
            if (!response.ok) {
                throw new Error(`Failed to fetch courses: ${response.status}`);
            }
            const data = (await response.json()) as GarminCoursesResponse;
            courses = data.courses ?? [];
        } catch (e) {
            error = e instanceof Error ? e.message : 'Failed to load courses';
        } finally {
            loading = false;
        }
    }

    const GARMIN_TYPE_KEY_TO_ROUTE_ACTIVITY: Record<string, string> = {
        trail_running: 'hike',
        running: 'foot',
        hiking: 'hike',
        walking: 'hike',
        gravel_cycling: 'gravel_bike',
        cycling: 'bike',
        mountain_biking: 'mountain_bike',
        road_cycling: 'racing_bike',
        backcountry_skiing: 'hike',
        skiing: 'hike',
        kayaking: 'water',
        canoeing: 'water',
        swimming: 'water',
    };

    async function downloadCourse(course: GarminCourseSummary) {
        downloading = new Set([...downloading, course.courseId]);
        try {
            const response = await fetch(`${config.apiUrl}garmin/courses/${course.courseId}/gpx`, {
                credentials: 'include',
            });
            if (!response.ok) {
                throw new Error(`Failed to download course: ${response.status}`);
            }
            const gpxText = await response.text();
            if (!gpxText.trim()) {
                throw new Error('Empty GPX response from server');
            }

            const parsed = parseGPX(gpxText);
            if (parsed.metadata === undefined) {
                parsed.metadata = {};
            }
            if (!parsed.metadata.name?.trim()) {
                parsed.metadata.name = course.courseName;
            }

            const typeKey = course.activityType?.typeKey ?? null;
            const routeActivity = typeKey
                ? (GARMIN_TYPE_KEY_TO_ROUTE_ACTIVITY[typeKey] ?? undefined)
                : undefined;
            if (routeActivity) {
                parsed._data.routeActivity = routeActivity;
            }
            parsed._data.garminCourseId = course.courseId;

            fileActions.add(parsed);
            toast.success(`"${course.courseName}" downloaded to workspace`);
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            toast.error(`Failed to download "${course.courseName}": ${message}`);
            console.error('Failed to download Garmin course:', e);
        } finally {
            const next = new Set(downloading);
            next.delete(course.courseId);
            downloading = next;
        }
    }

    async function deleteCourse(course: GarminCourseSummary) {
        const savedScroll = scrollContainer?.scrollTop ?? 0;
        deleting = new Set([...deleting, course.courseId]);
        try {
            const response = await fetch(`${config.apiUrl}garmin/courses/${course.courseId}`, {
                method: 'DELETE',
                credentials: 'include',
            });
            if (!response.ok) {
                throw new Error(`Failed to delete course: ${response.status}`);
            }
            const idx = courses.findIndex((c) => c.courseId === course.courseId);
            if (idx !== -1) courses.splice(idx, 1);
            toast.success(`"${course.courseName}" deleted from Garmin`);
        } catch (e) {
            toast.error(`Failed to delete "${course.courseName}"`);
            console.error('Failed to delete Garmin course:', e);
        } finally {
            const next = new Set(deleting);
            next.delete(course.courseId);
            deleting = next;
            // Restore scroll after DOM settles (focus loss on deleted button causes scroll reset)
            requestAnimationFrame(() => {
                if (scrollContainer) scrollContainer.scrollTop = savedScroll;
            });
        }
    }

    function formatDistance(meters: number): string {
        return `${(meters / 1000).toFixed(1)} km`;
    }

    function formatElevation(meters: number): string {
        return `${Math.round(meters)} m`;
    }

    const GARMIN_ACTIVITY_TYPE_NAMES: Record<string, string> = {
        trail_running: 'Trail running',
        running: 'Running',
        hiking: 'Hiking',
        gravel_cycling: 'Gravel cycling',
        cycling: 'Cycling',
        mountain_biking: 'Mountain biking',
        road_cycling: 'Road cycling',
        swimming: 'Swimming',
        skiing: 'Skiing',
        backcountry_skiing: 'Backcountry skiing',
        kayaking: 'Kayaking',
        other: 'Other',
    };

    function formatActivityType(typeKey: string | null | undefined): string {
        if (!typeKey) return '';
        return (
            GARMIN_ACTIVITY_TYPE_NAMES[typeKey] ??
            typeKey
                .split('_')
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join(' ')
        );
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Content class="sm:max-w-2xl max-h-[80vh] flex flex-col">
        <Dialog.Header>
            <Dialog.Title class="flex items-center gap-2">Garmin Courses</Dialog.Title>
            <Dialog.Description>Fetch and manage your Garmin courses.</Dialog.Description>
        </Dialog.Header>

        <div class="flex-1 overflow-y-auto min-h-0" bind:this={scrollContainer}>
            {#if loading}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    Loading courses…
                </div>
            {:else if error}
                <div class="flex flex-col items-center gap-3 py-12 text-destructive">
                    <p>{error}</p>
                    <Button variant="outline" onclick={fetchCourses}>Retry</Button>
                </div>
            {:else if courses.length === 0}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    No courses found on your Garmin account.
                </div>
            {:else}
                <div class="divide-y">
                    {#each courses as course (course.courseId)}
                        <div class="flex items-center gap-3 py-3 px-1">
                            {#if course.startLatitude != null && course.startLongitude != null}
                                <img
                                    class="w-14 h-14 rounded object-cover shrink-0 border border-border"
                                    src={osmTileUrl(
                                        course.startLatitude,
                                        course.startLongitude,
                                        14
                                    )}
                                    alt=""
                                    loading="lazy"
                                />
                            {/if}
                            <div class="flex-1 min-w-0">
                                <div class="flex items-center gap-1.5">
                                    <a
                                        href="https://connect.garmin.com/modern/course/{course.courseId}"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="font-medium truncate hover:underline"
                                        >{course.courseName}</a
                                    >
                                    {#if course.favorite}
                                        <Star
                                            size="12"
                                            class="shrink-0 fill-yellow-400 text-yellow-400"
                                        />
                                    {/if}
                                    {#if linkedCourseIds.has(course.courseId)}
                                        <img
                                            src="/garmin/garmin_logo_icon.svg"
                                            alt="In library"
                                            class="size-4 shrink-0 opacity-70"
                                        />
                                    {/if}
                                </div>
                                {#if course.courseDescription}
                                    <p class="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                                        {course.courseDescription}
                                    </p>
                                {/if}
                                <div
                                    class="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground"
                                >
                                    <span class="flex items-center gap-1">
                                        <Route size="11" />
                                        {formatDistance(course.distanceInMeters)}
                                    </span>
                                    <span class="flex items-center gap-1">
                                        <TrendingUp size="11" />
                                        {formatElevation(course.elevationGainInMeters)}
                                    </span>
                                    {#if course.updatedDateFormatted}
                                        <span class="flex items-center gap-1">
                                            <Calendar size="11" />
                                            {course.updatedDateFormatted}
                                        </span>
                                    {/if}
                                    {#if course.activityType?.typeKey && course.activityType.typeKey !== 'other'}
                                        <span
                                            >{formatActivityType(course.activityType.typeKey)}</span
                                        >
                                    {/if}
                                </div>
                            </div>
                            <div class="flex items-center gap-1 shrink-0">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={downloading.has(course.courseId)}
                                    onclick={() => downloadCourse(course)}
                                >
                                    <Download size="14" />
                                    {downloading.has(course.courseId) ? 'Fetching…' : 'Fetch route'}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    class="text-destructive hover:text-destructive"
                                    disabled={deleting.has(course.courseId)}
                                    onclick={() => deleteCourse(course)}
                                >
                                    <Trash2 size="14" />
                                    {deleting.has(course.courseId) ? 'Deleting…' : 'Delete'}
                                </Button>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
