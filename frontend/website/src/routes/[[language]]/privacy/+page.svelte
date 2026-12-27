<script lang="ts">
    import { LEGAL_CONTACT_EMAIL } from '#lib/legal.js';
</script>

<svelte:head>
    <meta
        name="description"
        content="How stigar collects, uses, and deletes your data, including Strava data."
    />
</svelte:head>

<div class="w-full px-12 py-16 flex justify-center">
    <article class="w-full max-w-3xl prose prose-sm sm:prose-base">
        <h1 class="font-bold">Privacy policy</h1>
        <p class="text-muted-foreground">Last updated: 20 November 2026</p>

        <h2 class="font-semibold">Who is responsible</h2>
        <p>
            stigar is operated by stigar (Erik Magnusson). For questions about your data or to
            exercise your rights, contact
            <a href="mailto:{LEGAL_CONTACT_EMAIL}">{LEGAL_CONTACT_EMAIL}</a>.
        </p>

        <h2 class="font-semibold">What we collect and why</h2>
        <ul>
            <li>
                <strong>Account and session.</strong> When you connect with Strava we store your Strava
                user identifier, profile name, OAuth tokens, and a session cookie so you can stay signed
                in and we can refresh your access. Purpose: authentication and the features that depend
                on it. Legal basis: performance of a contract and your consent given through Strava's
                authorization screen.
            </li>
            <li>
                <strong>Strava activity data.</strong> With your permission we read your activities to
                calculate which peaks, paths, and protected areas you have visited, plus sync status.
                Purpose: the insight features you asked for. Legal basis: your consent, which you can
                withdraw by disconnecting Strava or deleting your account.
            </li>
            <li>
                <strong>Local files and settings.</strong> GPX files, library folders, waypoints, patches,
                and settings are stored in your browser's IndexedDB. They stay there unless you are signed
                in and cloud sync is enabled, in which case routes and settings are uploaded to our backend
                so they are available on another device. Purpose: editing and cross-device continuity.
                Legal basis: performance of a contract.
            </li>
            <li>
                <strong>Technical data.</strong> Ordinary server logs and sync metadata, including the
                IP address recorded for the last successful sync, are processed to keep the service secure
                and to show which device synced last. Legal basis: legitimate interest in security and
                abuse prevention.
            </li>
        </ul>

        <h2 class="font-semibold">Data we do not sell</h2>
        <p>
            We do not sell your data and do not use it for advertising. We do not feed Strava data
            into machine-learning models or AI applications.
        </p>

        <h2 class="font-semibold">Who processes data for us</h2>
        <p>
            Hosting and the API backend are operated for us on Azure and on a self-hosted server
            using PostgreSQL, Redis, and Hangfire. Map tiles, terrain, routing, and geocoding are
            provided by MapTiler, OpenStreetMap contributors, GraphHopper, Nominatim, and Overpass
            mirrors. A current list of subprocessors is available on request at
            <a href="mailto:{LEGAL_CONTACT_EMAIL}">{LEGAL_CONTACT_EMAIL}</a>.
        </p>

        <h2 class="font-semibold">Strava is an independent controller</h2>
        <p>
            Strava is a separate controller of the data it holds. Its own privacy policy applies to
            its processing. This policy only describes what stigar does. We may monitor and collect
            usage data about how this application accesses the Strava API for support, security,
            compliance, and platform-improvement purposes, as contemplated by Strava's API
            Agreement.
        </p>

        <h2 class="font-semibold">Retention and deletion</h2>
        <p>
            Account data is kept while your account is active. Local files and settings remain in
            your browser until you remove them or sign out. When you request deletion, disconnect
            Strava, or revoke access, we permanently delete your account and the associated activity
            data, sync items, sessions, and settings; the same process runs when you use the
            deletion button in the account menu. You will receive a confirmation when deletion has
            completed. Deletion is completed without undue delay and no later than 30 days after a
            request.
        </p>

        <h2 class="font-semibold">Your rights</h2>
        <p>
            You may request access to your data, correction, deletion, restriction of processing,
            portability, or object to processing based on legitimate interest. You can also withdraw
            consent at any time by disconnecting Strava or deleting your account. Send requests to
            <a href="mailto:{LEGAL_CONTACT_EMAIL}">{LEGAL_CONTACT_EMAIL}</a>. You may also complain
            to your local data protection authority.
        </p>

        <h2 class="font-semibold">Children</h2>
        <p>
            stigar is not directed at children under 13, and we do not knowingly collect data from
            them.
        </p>

        <h2 class="font-semibold">Changes</h2>
        <p>
            We may update this policy as the service changes. The date at the top shows when it was
            last revised.
        </p>
    </article>
</div>
