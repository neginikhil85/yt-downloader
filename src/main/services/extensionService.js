const { session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const CURATED_ADDONS = require('../config/curatedAddons');
const {
    extractZipFromCrx,
    extractZipBuffer,
    downloadCrx,
    parseExtensionId
} = require('./extensions/crxArchive');
const {
    readExtensionManifest,
    resolveI18nString,
    resolveExtensionUrls,
    resolveExtensionIconDataUrl
} = require('./extensions/manifestReader');
const { COMPAT_VERSION, patchExtensionCompatibility } = require('./extensions/chromeCompatShim');
const {
    ensurePaths,
    getExtensionsDir,
    loadMetadata,
    saveMetadata,
    upsertRecord,
    removeRecord
} = require('./extensions/extensionStore');

let isInitialized = false;

function getBrowserSession() {
    return session.fromPartition('persist:main');
}

function enrichInstalledExtension(ext, loadedExtensions, onMetadataMutated) {
    let runtimeId = ext.runtimeId || ext.id;
    let name = ext.name;
    let description = ext.description;

    if (ext.path) {
        const normalizedPath = path.normalize(ext.path).toLowerCase();
        const matched = loadedExtensions.find((le) =>
            (le.path && path.normalize(le.path).toLowerCase() === normalizedPath) ||
            le.id === ext.runtimeId ||
            le.id === ext.id
        );
        if (matched && matched.id) {
            runtimeId = matched.id;
            if (ext.runtimeId !== matched.id) {
                ext.runtimeId = matched.id;
                onMetadataMutated();
            }
        }
    }

    if (!ext.path || !fs.existsSync(ext.path)) {
        return { ...ext, runtimeId, name, description, iconDataUrl: null, popupUrl: null, optionsUrl: null };
    }

    const manifest = readExtensionManifest(ext.path);
    if (!manifest) {
        return { ...ext, runtimeId, name, description, iconDataUrl: null, popupUrl: null, optionsUrl: null };
    }

    const defaultLocale = manifest.default_locale || 'en';
    if (name && name.includes('__MSG_')) {
        const resolvedName = resolveI18nString(name, ext.path, defaultLocale);
        if (resolvedName !== name) { name = resolvedName; ext.name = resolvedName; onMetadataMutated(); }
    }
    if (description && description.includes('__MSG_')) {
        const resolvedDesc = resolveI18nString(description, ext.path, defaultLocale);
        if (resolvedDesc !== description) { description = resolvedDesc; ext.description = resolvedDesc; onMetadataMutated(); }
    }

    const { popupUrl, optionsUrl } = resolveExtensionUrls(manifest, runtimeId);
    const iconDataUrl = resolveExtensionIconDataUrl(ext.path, manifest);
    return { ...ext, runtimeId, name, description, iconDataUrl, popupUrl, optionsUrl };
}
async function initExtensionService() {
    if (isInitialized) return;
    isInitialized = true;

    ensurePaths();
    const installed = loadMetadata();
    const targetSession = getBrowserSession();

    for (const item of installed) {
        if (!item.enabled || !item.path || !fs.existsSync(item.path)) continue;
        try {
            if (!item.isUnpacked && item.compatVersion !== COMPAT_VERSION) {
                try {
                    console.log(`[ExtensionService] Repairing legacy install: ${item.name}`);
                    await installExtensionFromWebStore(item.id);
                    continue;
                } catch (repairErr) {
                    console.warn(`[ExtensionService] Repair failed for ${item.name}:`, repairErr.message);
                }
            }

            patchExtensionCompatibility(item.path);
            const loaded = await targetSession.loadExtension(item.path, { allowFileAccess: true });
            if (loaded && loaded.id) item.runtimeId = loaded.id;
            console.log(`[ExtensionService] Loaded extension: ${item.name} (${item.id} -> runtime: ${loaded?.id})`);
        } catch (err) {
            console.warn(`[ExtensionService] Failed to load extension ${item.name}:`, err.message);
        }
    }

    saveMetadata(installed);
}

function getInstalledExtensions() {
    const installed = loadMetadata();
    let metadataChanged = false;
    let loadedExtensions = [];

    try {
        loadedExtensions = getBrowserSession().getAllExtensions() || [];
    } catch (e) {
        console.warn('[ExtensionService] Could not query session extensions:', e);
    }

    const result = installed.map((ext) =>
        enrichInstalledExtension(ext, loadedExtensions, () => { metadataChanged = true; })
    );

    if (metadataChanged) saveMetadata(installed);
    return result;
}

function getCuratedAddons() {
    const installed = loadMetadata();
    return CURATED_ADDONS.map((curated) => {
        const match = installed.find((ext) => ext.id === curated.id);
        return {
            ...curated,
            isInstalled: !!match,
            isEnabled: match ? match.enabled : false,
            version: match ? match.version : null,
            installedPath: match ? match.path : null
        };
    });
}

async function installExtensionFromWebStore(idOrUrl) {
    const extensionsDir = ensurePaths();
    const extId = parseExtensionId(idOrUrl);
    if (!extId) {
        throw new Error('Invalid Chrome Web Store URL or Extension ID. Expected 32-character ID.');
    }

    const crxUrl = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=133.0.0.0&acceptformat=crx2,crx3&x=id%3D${extId}%26uc`;
    console.log(`[ExtensionService] Downloading CRX for [${extId}]...`);

    const crxBuffer = await downloadCrx(crxUrl);
    if (!crxBuffer || crxBuffer.length < 50) {
        throw new Error('Downloaded extension buffer was empty or invalid.');
    }

    const zipBuffer = extractZipFromCrx(crxBuffer);
    const targetDir = path.join(extensionsDir, extId);

    if (fs.existsSync(targetDir)) {
        try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch (e) {}
    }

    extractZipBuffer(zipBuffer, targetDir);

    const manifest = readExtensionManifest(targetDir);
    if (!manifest) {
        try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch (e) {}
        throw new Error('Extension unpacked successfully, but manifest.json was missing or invalid.');
    }

    patchExtensionCompatibility(targetDir);

    let runtimeId = extId;
    try {
        const loaded = await getBrowserSession().loadExtension(targetDir, { allowFileAccess: true });
        if (loaded && loaded.id) runtimeId = loaded.id;
    } catch (loadErr) {
        try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch (e) {}
        throw new Error(`Chrome could not load this extension: ${loadErr.message}`);
    }

    const curatedMeta = CURATED_ADDONS.find((c) => c.id === extId);
    const defaultLoc = manifest.default_locale || 'en';
    const rawName = curatedMeta ? curatedMeta.name : (manifest.name || extId);
    const rawDesc = curatedMeta ? curatedMeta.description : (manifest.description || 'Custom extension');

    const extRecord = {
        id: extId,
        runtimeId,
        name: resolveI18nString(rawName, targetDir, defaultLoc),
        description: resolveI18nString(rawDesc, targetDir, defaultLoc),
        version: manifest.version || '1.0.0',
        path: targetDir,
        enabled: true,
        isUnpacked: false,
        compatVersion: COMPAT_VERSION,
        category: curatedMeta ? curatedMeta.category : 'Custom Addon',
        installedAt: new Date().toISOString()
    };

    upsertRecord(extRecord);
    return { success: true, extension: extRecord };
}

async function installUnpackedExtension(targetFolderPath) {
    ensurePaths();
    if (!targetFolderPath || !fs.existsSync(targetFolderPath)) {
        throw new Error('Selected directory does not exist.');
    }

    const manifest = readExtensionManifest(targetFolderPath);
    if (!manifest) {
        throw new Error('The selected folder does not contain a valid manifest.json file.');
    }

    patchExtensionCompatibility(targetFolderPath);

    let loadedExt = null;
    try {
        loadedExt = await getBrowserSession().loadExtension(targetFolderPath, { allowFileAccess: true });
    } catch (loadErr) {
        throw new Error(`Failed to load unpacked extension: ${loadErr.message}`);
    }

    const defaultLoc = manifest.default_locale || 'en';
    const extId = loadedExt?.id || `unpacked_${Date.now()}`;
    const extRecord = {
        id: extId,
        runtimeId: loadedExt?.id || extId,
        name: resolveI18nString(manifest.name || path.basename(targetFolderPath), targetFolderPath, defaultLoc),
        description: resolveI18nString(manifest.description || 'Locally loaded unpacked extension', targetFolderPath, defaultLoc),
        version: manifest.version || '1.0.0',
        path: targetFolderPath,
        enabled: true,
        isUnpacked: true,
        compatVersion: COMPAT_VERSION,
        category: 'Unpacked / Local',
        installedAt: new Date().toISOString()
    };

    upsertRecord(extRecord);
    return { success: true, extension: extRecord };
}

async function toggleExtension(extId, enabled) {
    const installed = loadMetadata();
    const item = installed.find((e) => e.id === extId || e.runtimeId === extId);
    if (!item) throw new Error('Extension not found.');

    const targetSession = getBrowserSession();
    if (enabled) {
        if (item.path && fs.existsSync(item.path)) {
            try {
                const loaded = await targetSession.loadExtension(item.path, { allowFileAccess: true });
                if (loaded && loaded.id) item.runtimeId = loaded.id;
            } catch (err) {
                console.warn('[ExtensionService] Enable error:', err.message);
            }
        }
        item.enabled = true;
    } else {
        const removeId = item.runtimeId || extId;
        try {
            targetSession.removeExtension(removeId);
        } catch (err) {
            try { targetSession.removeExtension(extId); } catch (e) {}
        }
        item.enabled = false;
    }

    saveMetadata(installed);
    return { success: true, extension: item };
}

function removeExtension(extId) {
    const installed = loadMetadata();
    const item = installed.find((e) => e.id === extId || e.runtimeId === extId);
    if (!item) return { success: true };

    const targetSession = getBrowserSession();
    try {
        targetSession.removeExtension(item.runtimeId || extId);
    } catch (e) {
        try { targetSession.removeExtension(extId); } catch (e2) {}
    }

    if (!item.isUnpacked && item.path && fs.existsSync(item.path)) {
        try { fs.rmSync(item.path, { recursive: true, force: true }); } catch (e) {}
    }

    removeRecord(extId);
    return { success: true, id: extId };
}

function openExtensionFolder(extId) {
    const installed = loadMetadata();
    const item = installed.find((e) => e.id === extId);
    if (item && item.path && fs.existsSync(item.path)) {
        shell.showItemInFolder(item.path);
        return { success: true };
    }
    const extensionsDir = getExtensionsDir();
    if (extensionsDir && fs.existsSync(extensionsDir)) {
        shell.openPath(extensionsDir);
        return { success: true };
    }
    return { success: false, error: 'Path not found' };
}

module.exports = {
    initExtensionService,
    getInstalledExtensions,
    getCuratedAddons,
    patchExtensionCompatibility,
    installExtensionFromWebStore,
    installUnpackedExtension,
    toggleExtension,
    removeExtension,
    openExtensionFolder
};
