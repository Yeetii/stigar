<script lang="ts">
    import { getURLForLanguage } from '#lib/utils.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { LEGAL_CONTACT_EMAIL, PRIVACY_PATH } from '#lib/legal.js';
</script>

<svelte:head>
    <meta
        name="description"
        content="Terms of service for stigar, including third-party service disclaimers."
    />
</svelte:head>

<div class="w-full px-12 py-16 flex justify-center">
    <article class="w-full max-w-3xl prose prose-sm sm:prose-base">
        <h1 class="font-bold">Terms of service</h1>
        <p class="text-muted-foreground">Last updated: 20 November 2026</p>

        <h2 class="font-semibold">The service</h2>
        <p>
            stigar is a browser-based workspace for route planning, peak discovery, and GPX editing.
            Map rendering and editing happen in your browser; if you sign in, routes and settings
            can also be synced to our backend and Strava activities can be used to calculate
            insights.
        </p>

        <h2 class="font-semibold">Your account</h2>
        <p>
            You are responsible for the activity you perform through your account and for keeping
            your Strava account secure. You may disconnect Strava or delete your account at any time
            from the account menu. Deletion removes your account and the data associated with it, as
            described in the
            <a href={getURLForLanguage(i18n.lang, PRIVACY_PATH)}>privacy policy</a>.
        </p>

        <h2 class="font-semibold">Third-party services</h2>
        <p>
            Strava, MapTiler, OpenStreetMap, GraphHopper, and other providers are independent
            services with their own terms. stigar is not affiliated with, endorsed by, or sponsored
            by Strava. Connecting an account gives stigar only the permissions you grant on the
            provider's own authorization screen, and those permissions never give you rights to
            another person's data through stigar.
        </p>

        <h2 class="font-semibold">Acceptable use</h2>
        <p>
            Do not use the service to interfere with its operation, to access data you are not
            entitled to, or to violate the terms of the third-party services you connect. We may
            suspend access where required to protect the service or other users.
        </p>

        <h2 class="font-semibold">Third-party disclaimers and liability</h2>
        <p>
            Third-party service providers make no warranties, including implied warranties of
            merchantability, fitness for a particular purpose, and non-infringement, with respect to
            their services or data. To the fullest extent permitted by law, those providers are
            excluded from liability for consequential, special, punitive, and indirect damages
            arising from your use of stigar.
        </p>
        <p>
            The service is provided as is. We are responsible for supporting stigar itself; Strava
            is responsible for its own service.
        </p>

        <h2 class="font-semibold">Contact</h2>
        <p>
            Questions about these terms can be sent to
            <a href="mailto:{LEGAL_CONTACT_EMAIL}">{LEGAL_CONTACT_EMAIL}</a>.
        </p>
    </article>
</div>
