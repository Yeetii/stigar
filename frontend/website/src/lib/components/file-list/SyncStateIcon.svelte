<script lang="ts">
    import * as Tooltip from '#lib/components/ui/tooltip/index.js';
    import type { SyncDisplayState } from '#lib/logic/sync-status.js';
    import { CloudAlert, CloudCheck, CloudOff } from '@lucide/svelte';

    let {
        state,
        label,
        size = 12,
        side = 'top',
        showTooltip = true,
        class: className = '',
    }: {
        state: SyncDisplayState;
        label: string;
        size?: number;
        side?: 'top' | 'right' | 'bottom' | 'left';
        showTooltip?: boolean;
        class?: string;
    } = $props();

    const iconConfig = $derived.by(() => {
        if (state === 'synced') {
            return {
                Icon: CloudCheck,
                className: 'text-emerald-600',
            };
        }

        if (state === 'pending') {
            return {
                Icon: CloudAlert,
                className: 'text-amber-500',
            };
        }

        return {
            Icon: CloudOff,
            className: 'text-muted-foreground',
        };
    });
</script>

{#if showTooltip}
    <Tooltip.Provider>
        <Tooltip.Root>
            <Tooltip.Trigger>
                <span
                    class="inline-flex items-center justify-center shrink-0 {iconConfig.className} {className}"
                    aria-label={label}
                >
                    <iconConfig.Icon {size} />
                </span>
            </Tooltip.Trigger>
            <Tooltip.Content {side}>
                <span>{label}</span>
            </Tooltip.Content>
        </Tooltip.Root>
    </Tooltip.Provider>
{:else}
    <span
        class="inline-flex items-center justify-center shrink-0 {iconConfig.className} {className}"
        aria-label={label}
    >
        <iconConfig.Icon {size} />
    </span>
{/if}
