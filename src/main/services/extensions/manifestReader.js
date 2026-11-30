const fs = require('fs');
const path = require('path');

function readExtensionManifest(extDir) {
    const manifestPath = path.join(extDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return null;
    try {
        return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (e) {
        return null;
    }
}

function buildLocaleCandidates(localesDir, defaultLocale = 'en') {
    const candidates = [];
    if (defaultLocale) {
        candidates.push(defaultLocale);
        if (defaultLocale.includes('-')) candidates.push(defaultLocale.replace('-', '_'));
        if (defaultLocale.includes('_')) candidates.push(defaultLocale.split('_')[0]);
    }
    candidates.push('en', 'en_US', 'en_GB');
    try {
        for (const loc of fs.readdirSync(localesDir)) {
            if (!candidates.includes(loc)) candidates.push(loc);
        }
    } catch (e) {}
    return candidates;
}

function getI18nMessage(extDir, key, defaultLocale = 'en') {
    if (!extDir || !fs.existsSync(extDir) || !key) return null;
    const localesDir = path.join(extDir, '_locales');
    if (!fs.existsSync(localesDir)) return null;

    const lowerKey = key.toLowerCase();
    for (const locale of buildLocaleCandidates(localesDir, defaultLocale)) {
        const msgFile = path.join(localesDir, locale, 'messages.json');
        if (!fs.existsSync(msgFile)) continue;
        try {
            const parsed = JSON.parse(fs.readFileSync(msgFile, 'utf8'));
            for (const [k, val] of Object.entries(parsed)) {
                if (k.toLowerCase() === lowerKey && val && typeof val.message === 'string') {
                    return val.message;
                }
            }
        } catch (e) {}
    }
    return null;
}

function resolveI18nString(text, extDir, defaultLocale = 'en') {
    if (!text || typeof text !== 'string' || !text.includes('__MSG_')) return text;
    return text.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (match, msgKey) =>
        getI18nMessage(extDir, msgKey, defaultLocale) || match
    );
}

function resolveExtensionUrls(manifest, runtimeId) {
    const action = manifest.action || manifest.browser_action || manifest.page_action;
    const popupUrl = (action && action.default_popup)
        ? `chrome-extension://${runtimeId}/${action.default_popup}`
        : null;
    const options = (manifest.options_ui && manifest.options_ui.page) || manifest.options_page;
    const optionsUrl = options ? `chrome-extension://${runtimeId}/${options}` : null;
    return { popupUrl, optionsUrl };
}

function resolveExtensionIconDataUrl(extPath, manifest) {
    if (!manifest || !manifest.icons) return null;
    const sizes = Object.keys(manifest.icons).map(Number).sort((a, b) => b - a);
    for (const size of sizes) {
        const iconFile = manifest.icons[String(size)];
        const resolvedIcon = path.join(extPath, iconFile);
        if (!fs.existsSync(resolvedIcon)) continue;
        try {
            const buf = fs.readFileSync(resolvedIcon);
            const ext = path.extname(iconFile).toLowerCase();
            const mime = ext === '.svg' ? 'image/svg+xml' : (ext === '.webp' ? 'image/webp' : 'image/png');
            return `data:${mime};base64,${buf.toString('base64')}`;
        } catch (e) {
            return null;
        }
    }
    return null;
}

module.exports = {
    readExtensionManifest,
    resolveI18nString,
    resolveExtensionUrls,
    resolveExtensionIconDataUrl
};
