import fs from 'fs';
import { languages } from '../languages';

const canonicalSiteUrl = 'https://stigar.erikmagnusson.com';

function localizeManifest(manifestTemplateData: any, language: string) {
    const localizedManifestFile = `static/${language}.manifest.webmanifest`;
    const localizedStringsFile = `src/locales/${language}.json`;
    const localizedStrings = JSON.parse(fs.readFileSync(localizedStringsFile, 'utf8'));
    const localizedAppPath = `${language === 'en' ? '' : `/${language}`}/app`;

    manifestTemplateData.description = localizedStrings.metadata.description;
    manifestTemplateData.lang = language;
    manifestTemplateData.start_url = localizedAppPath;
    manifestTemplateData.scope = localizedAppPath;
    manifestTemplateData.id = `${canonicalSiteUrl}${localizedAppPath}`;

    fs.writeFileSync(localizedManifestFile, JSON.stringify(manifestTemplateData, null, 2));
}

const manifestTemplateFile = 'static/en.manifest.webmanifest';
const manifestTemplateData = JSON.parse(fs.readFileSync(manifestTemplateFile, 'utf8'));
for (const language of Object.keys(languages)) {
    if (language === 'en') continue;
    localizeManifest(manifestTemplateData, language);
}
