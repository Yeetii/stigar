<script lang="ts">
    import { onMount } from 'svelte';
    import Chart from 'chart.js/auto';
    import type { HistorySeries } from '#lib/logic/admin-history.js';

    let {
        labels,
        series,
        height = 220,
    }: { labels: string[]; series: HistorySeries[]; height?: number } = $props();

    const colors = [
        '#0ea5e9',
        '#8b5cf6',
        '#10b981',
        '#f59e0b',
        '#ef4444',
        '#06b6d4',
        '#ec4899',
        '#84cc16',
    ];

    let canvas: HTMLCanvasElement;
    let chart: Chart<'line'> | null = null;

    function formatLabel(value: string) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
    }

    function render() {
        if (!chart) {
            return;
        }

        chart.data.labels = labels.map(formatLabel);
        chart.data.datasets = series.map((item, index) => {
            const color = colors[index % colors.length];
            return {
                label: item.name,
                data: item.values,
                borderColor: color,
                backgroundColor: `${color}66`,
                borderWidth: 1,
                pointRadius: 0,
                tension: 0.25,
                spanGaps: true,
                fill: true,
            };
        });
        chart.update('none');
    }

    onMount(() => {
        chart = new Chart(canvas, {
            type: 'line',
            data: { labels: [], datasets: [] },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    // Stacking both axes turns the line series into a band plot whose
                    // total height is the sum of all series at each point in time.
                    x: {
                        stacked: true,
                        ticks: {
                            maxTicksLimit: 8,
                            autoSkip: true,
                            callback: (value) => {
                                const date = new Date(String(value));
                                return Number.isNaN(date.getTime())
                                    ? String(value)
                                    : date.toLocaleDateString();
                            },
                        },
                    },
                    y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
                },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12 } },
                },
            },
        });
        render();

        return () => {
            chart?.destroy();
            chart = null;
        };
    });

    $effect(() => {
        render();
    });
</script>

<div class="w-full" style:height={`${height}px`}>
    <canvas bind:this={canvas}></canvas>
</div>
