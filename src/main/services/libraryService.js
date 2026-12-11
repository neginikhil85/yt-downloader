const path = require('path');
const fs = require('fs');
const { app, dialog, shell } = require('electron');

/**
 * Gets default save directory
 */
function getDefaultSavePath() {
    const defaultPath = path.join(app.getPath('downloads'), 'YT_Downloads');
    if (!fs.existsSync(defaultPath)) {
        fs.mkdirSync(defaultPath, { recursive: true });
    }
    return defaultPath;
}

/**
 * Opens native folder selection dialog
 */
async function selectFolder(browserWindow, defaultPath) {
    const options = { properties: ['openDirectory', 'createDirectory'] };
    if (typeof defaultPath === 'string' && defaultPath && fs.existsSync(defaultPath)) {
        options.defaultPath = defaultPath;
    }
    const result = await dialog.showOpenDialog(browserWindow, options);
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
}

/**
 * Reveals a file or folder in macOS Finder
 */
function openInFinder(targetPath) {
    if (fs.existsSync(targetPath)) {
        if (fs.lstatSync(targetPath).isDirectory()) {
            shell.openPath(targetPath);
        } else {
            shell.showItemInFolder(targetPath);
        }
        return true;
    }
    return false;
}

/**
 * Directly opens / launches a file in its default system application
 */
function openFile(targetPath) {
    if (fs.existsSync(targetPath)) {
        shell.openPath(targetPath);
        return true;
    }
    return false;
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Scans directory for local media files (naturally sorted by name ascending)
 */
function getLibraryFiles(dirPath) {
    const targetDir = dirPath || getDefaultSavePath();
    if (!fs.existsSync(targetDir)) return [];

    const files = fs.readdirSync(targetDir);
    return files
        .filter((f) => /\.(mp4|mkv|webm|mp3|m4a)$/i.test(f))
        .map((f) => {
            const fullPath = path.join(targetDir, f);
            const stats = fs.statSync(fullPath);
            if (!stats.isFile()) return null;
            const sizeMb = (stats.size / (1024 * 1024)).toFixed(1);
            return {
                name: f,
                fullPath,
                size: `${sizeMb} MB`,
                sizeBytes: stats.size,
                date: stats.mtime.toLocaleDateString(),
                mtimeMs: stats.mtimeMs,
                ext: path.extname(f).slice(1).toUpperCase()
            };
        })
        .filter(Boolean)
        .sort((a, b) => NATURAL_COLLATOR.compare(a.name, b.name));
}

/**
 * Opens native file selection dialog to select one or more files for direct P2P sharing
 */
async function selectFileToSend(browserWindow) {
    const result = await dialog.showOpenDialog(browserWindow, {
        title: 'Select File(s) to Send',
        buttonLabel: 'Select',
        properties: ['openFile', 'multiSelections']
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths;
    }
    return null;
}

module.exports = {
    getDefaultSavePath,
    selectFolder,
    selectFileToSend,
    openInFinder,
    openFile,
    getLibraryFiles
};
