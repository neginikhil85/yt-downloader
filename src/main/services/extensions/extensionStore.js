const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

let extensionsDir = null;
let metadataFile = null;
let installedExtensions = [];

function ensurePaths() {
    if (!extensionsDir) {
        try {
            const userData = (app && typeof app.isReady === 'function' && app.isReady())
                ? app.getPath('userData')
                : path.join(os.homedir(), '.yt_downloader');
            extensionsDir = path.join(userData, 'extensions');
            if (!fs.existsSync(extensionsDir)) {
                fs.mkdirSync(extensionsDir, { recursive: true });
            }
            metadataFile = path.join(extensionsDir, 'extensions.json');
        } catch (e) {
            console.error('[ExtensionStore] Path init error:', e);
        }
    }
    return extensionsDir;
}

function getExtensionsDir() {
    return ensurePaths();
}

function loadMetadata() {
    ensurePaths();
    if (metadataFile && fs.existsSync(metadataFile)) {
        try {
            installedExtensions = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
        } catch (e) {
            console.warn('[ExtensionStore] Metadata read error, starting fresh:', e.message);
            installedExtensions = [];
        }
    } else {
        installedExtensions = [];
    }
    return installedExtensions;
}

function saveMetadata(list = installedExtensions) {
    ensurePaths();
    installedExtensions = list;
    if (metadataFile) {
        try {
            fs.writeFileSync(metadataFile, JSON.stringify(installedExtensions, null, 2), 'utf8');
        } catch (e) {
            console.error('[ExtensionStore] Failed to save metadata:', e);
        }
    }
}

function upsertRecord(record) {
    const filtered = installedExtensions.filter((e) => e.id !== record.id);
    filtered.unshift(record);
    saveMetadata(filtered);
}

function removeRecord(extId) {
    const filtered = installedExtensions.filter((e) => e.id !== extId && e.runtimeId !== extId);
    saveMetadata(filtered);
}

module.exports = {
    ensurePaths,
    getExtensionsDir,
    loadMetadata,
    saveMetadata,
    upsertRecord,
    removeRecord
};
