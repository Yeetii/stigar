import { base } from '$app/paths';
import { languages } from '$lib/languages';
import { getURLForLanguage } from '$lib/utils';

export async function handle({ event, resolve }) {
    const language = event.params.language ?? 'en';
    const strings = await import(`./locales/${language}.json`);

    const path = event.url.pathname;
    const origin = event.url.origin;
    const isLocalizedRoute = event.route.id?.includes('[[language]]') ?? false;
    const page = event.route.id?.replace('/[[language]]', '').split('/')[1] ?? 'home';

    let title = strings.metadata[`${page}_title`];
    const description = strings.metadata[`description`];

    const htmlTag = `<html lang="${language}" translate="no">`;

    let headTag = `<head>
    <title>Adventure Hunters — ${title}</title>
    <script type="application/ld+json">
    {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "Adventure Hunters",
        "url": "${origin}"
    }
    </script>
    <meta name="description" content="${description}" />
    <meta property="og:title" content="Adventure Hunters — ${title}" />
    <meta property="og:description" content="${description}" />
    <meta name="twitter:title" content="Adventure Hunters — ${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta property="og:image" content="${origin}${base}/og_logo.png" />
    <meta property="og:url" content="${origin}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Adventure Hunters" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${origin}${base}/og_logo.png" />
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
