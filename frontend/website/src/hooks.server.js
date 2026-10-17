import { asset } from '$app/paths';
import { languages } from '#lib/languages.js';
import { getURLForLanguage } from '#lib/utils.js';

export async function handle({ event, resolve }) {
    const requestedLanguage = event.params.language ?? 'en';
    const language = Object.hasOwn(languages, requestedLanguage) ? requestedLanguage : 'en';
    const strings = await import(`./locales/${language}.json`);

    const path = event.url.pathname;
    const origin = event.url.origin;
    const routeId = event.route?.id;
    const isLocalizedRoute = routeId?.includes('[[language]]') ?? false;
    const page = routeId?.replace('/[[language]]', '').split('/')[1] ?? 'home';

    let title = strings.metadata[`${page}_title`];
    const description = strings.metadata[`description`];

    const htmlTag = `<html lang="${language}" translate="no">`;

    let headTag = `<head>
    <title>stigar — ${title}</title>
    <script type="application/ld+json">
    {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "stigar",
        "url": "${origin}"
    }
    </script>
    <meta name="description" content="${description}" />
    <meta property="og:title" content="stigar — ${title}" />
    <meta property="og:description" content="${description}" />
    <meta name="twitter:title" content="stigar — ${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta property="og:image" content="${origin}${asset('icon.svg')}" />
    <meta property="og:url" content="${origin}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="stigar" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${origin}${asset('icon.svg')}" />
    <meta name="twitter:url" content="${origin}/" />
    <link rel="alternate" hreflang="x-default" href="${origin}${isLocalizedRoute ? getURLForLanguage('en', path) : path}" />
    <link rel="manifest" href="/${language}.manifest.webmanifest" />`;

    if (isLocalizedRoute && page !== '404') {
        for (let lang of Object.keys(languages)) {
            headTag += `   <link rel="alternate" hreflang="${lang}" href="${origin}${getURLForLanguage(lang, path)}" />
`;
        }
    }

    const response = await resolve(event, {
        transformPageChunk: ({ html }) =>
            html.replace('<html>', htmlTag).replace('<head>', headTag),
    });

    return response;
}
