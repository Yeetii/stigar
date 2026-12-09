import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { enhancedImages } from '@sveltejs/enhanced-img';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// SvelteKit sets the client chunkFileNames in its own config hook, so this
// plugin runs afterwards to put locale dictionaries in their own directory.
const localeChunkDirectory = {
    name: 'locale-chunk-directory',
    config: {
        order: 'post',
        handler(config: any) {
            const output = config.environments?.client?.build?.rolldownOptions?.output;
            if (!output) return;
            const original = output.chunkFileNames;
            output.chunkFileNames = (chunk: any) => {
                const isLocale =
                    chunk.facadeModuleId?.includes('/src/locales/') === true ||
                    chunk.moduleIds?.some((id: string) => id.includes('/src/locales/')) === true;
                if (isLocale) return '_app/immutable/locales/[name].[hash].js';
                return typeof original === 'function'
                    ? original(chunk)
                    : (original ?? '_app/immutable/chunks/[hash].js');
            };
        },
    },
};

export default defineConfig({
    server: {
        proxy: {
            '/api': {
                target: 'https://m920s.tail59cad8.ts.net',
                changeOrigin: true,
            },
        },
    },
    ssr: { noExternal: ['gpx'] },
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    // Isolate the largest vendor (MapLibre) in a stable chunk so
                    // app changes do not invalidate it for returning visitors.
                    // Only one group is safe here: adding a second vendor group
                    // under Rolldown duplicated ~1 MB of shared modules across
                    // chunks. Automatic splitting handles everything else,
                    // including the on-demand `chartjs-plugin-zoom` import.
                    groups: [
                        {
                            name: (moduleId: string) =>
                                moduleId.includes('node_modules') &&
                                (moduleId.includes('/maplibre-gl/') ||
                                    moduleId.includes('/@maplibre/'))
                                    ? 'maplibre'
                                    : null,
                        },
                    ],
                },
            },
        },
    },
    plugins: [
        localeChunkDirectory,
        enhancedImages(),
        tailwindcss(),
        sveltekit({
            extensions: ['.svelte'],
            preprocess: [vitePreprocess({ script: true })],
            adapter: adapter({
                pages: 'build',
                assets: 'build',
                precompress: false,
                strict: true,
            }),

            paths: {
                base: process.argv.includes('dev') ? '' : process.env.BASE_PATH,
                relative: false,
            },
            prerender: { crawl: true },
        }),
    ],
});
