import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { enhancedImages } from '@sveltejs/enhanced-img';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    server: {
        proxy: {
            '/api': {
                target: 'https://geo-api.erikmagnusson.com',
                changeOrigin: true,
            },
        },
    },
    ssr: { noExternal: ['gpx'] },
    plugins: [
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
