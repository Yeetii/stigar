<script lang="ts">
    import { onMount } from 'svelte';
    import Chart from 'chart.js/auto';

    type PerfChartSeries = {
        name: string;
        values: (number | null)[];
    };

    let {
        labels,
        series,
        height = 220,
        yTitle = '',
    }: { labels: string[]; series: PerfChartSeries[]; height?: number; yTitle?: string } = $props();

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
        if (Number.isNaN(date.getTime())) return value;
        return date.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
    }

    function render() {
        if (!chart) return;

        chart.data.labels = labels.map(formatLabel);
        chart.data.datasets = series.map((item, index) => {
            const color = colors[index % colors.length];
            return {
                label: item.name,
                data: item.values,
                borderColor: color,
                backgroundColor: `${color}22`,
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.2,
                spanGaps: false,
                fill: false,
            };
        });
        if (chart.options.scales?.y) {
            chart.options.scales.y.title = { display: Boolean(yTitle), text: yTitle };
        }
        chart.update('none');
    }

    onMount(() => {
        chart = new Chart(canvas, {
            type: 'line',
            data: { labels: [], datasets: [] },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        ticks: {
                            maxTicksLimit: 10,
                            autoSkip: true,
                        },
                    },
                    y: {
                        beginAtZero: true,
                    },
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
        labels;
        series;
        yTitle;
        render();
    });
</script>

<div class="w-full" style:height={`${height}px`}>
    <canvas bind:this={canvas}></canvas>
</div>
