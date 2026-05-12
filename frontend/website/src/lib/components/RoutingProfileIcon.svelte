<script lang="ts">
    import { base } from '$app/paths';
    import { Bike, Route, TrainFront, Waves } from '@lucide/svelte';

    let {
        profile,
        size = 16,
        class: className = '',
    }: {
        profile: string | undefined;
        size?: number;
        class?: string;
    } = $props();

    const customProfileIconPaths: Record<string, string> = {
        foot: '/routing-profile-icons/run.svg',
        hike: '/routing-profile-icons/trail-run.svg',
        racing_bike: '/routing-profile-icons/road-bike.svg',
        gravel_bike: '/routing-profile-icons/gravel-bike.svg',
        mountain_bike: '/routing-profile-icons/mountain-bike.svg',
        motorbike: '/routing-profile-icons/motorbike.svg',
    };

    let customSvgPath = $derived(profile ? customProfileIconPaths[profile] : undefined);
    let sizePx = $derived(`${size}px`);

    function getFallbackProfileIcon(profile: string | undefined) {
        if (!profile) {
            return Route;
        }

        if (profile.includes('bike')) {
            return Bike;
        }

        if (profile.includes('water')) {
            return Waves;
        }

        if (profile.includes('railway')) {
            return TrainFront;
        }

        return Route;
    }

    let FallbackIcon = $derived(getFallbackProfileIcon(profile));
</script>

{#if customSvgPath}
    <span
        aria-hidden="true"
        class={`inline-block shrink-0 ${className}`.trim()}
        style={`width:${sizePx};height:${sizePx};background-color:currentColor;-webkit-mask:url('${base}${customSvgPath}') center / contain no-repeat;mask:url('${base}${customSvgPath}') center / contain no-repeat;`}
    ></span>
{:else}
    <FallbackIcon {size} class={className} />
{/if}
