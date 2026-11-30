const { app } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const { clearPartitionData } = require('./sessionCleaner');

let activeFirePartitions = new Set();
let activeFireTabCount = 0;
let isFireCloseInProgress = false;
let isFireCloseCompleted = false;
let isAppQuitting = false;
let pendingCloseResolver = null;

function syncFireTabState({ count = 0, partitions = [] } = {}) {
    activeFireTabCount = Math.max(0, Number(count) || 0);
    activeFirePartitions = new Set(
        (partitions || []).filter((p) => typeof p === 'string' && p && p !== 'persist:main')
    );
    if (activeFireTabCount === 0) {
        isFireCloseCompleted = false;
    }
    return { success: true, count: activeFireTabCount };
}

function notifyFireCloseComplete() {
    if (pendingCloseResolver) {
        const resolve = pendingCloseResolver;
        pendingCloseResolver = null;
        resolve();
    }
}

async function purgeTrackedPartitionsFallback() {
    const partitions = Array.from(activeFirePartitions);
    activeFirePartitions.clear();
    activeFireTabCount = 0;
    await Promise.allSettled(partitions.map((p) => clearPartitionData(p)));
}

function awaitRendererBurnSequence(win, timeoutMs = 2600) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            pendingCloseResolver = null;
            resolve();
        };
        pendingCloseResolver = finish;
        setTimeout(finish, timeoutMs);

        try {
            if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
                if (win.isMinimized()) win.restore();
                win.show();
                win.webContents.send(IPC.browser.FIRE_APP_CLOSING_EVENT);
            } else {
                finish();
            }
        } catch {
            finish();
        }
    });
}

function attachWindowFireCloseGuard(win) {
    isFireCloseCompleted = false;
    isFireCloseInProgress = false;

    win.on('close', async (event) => {
        if (isFireCloseCompleted || activeFireTabCount <= 0) return;

        event.preventDefault();
        if (isFireCloseInProgress) return;
        isFireCloseInProgress = true;

        await awaitRendererBurnSequence(win);
        await purgeTrackedPartitionsFallback();

        isFireCloseCompleted = true;
        isFireCloseInProgress = false;

        if (isAppQuitting) {
            app.quit();
        } else if (!win.isDestroyed()) {
            win.close();
        }
    });
}

function markAppQuitting() {
    isAppQuitting = true;
}

module.exports = {
    syncFireTabState,
    notifyFireCloseComplete,
    attachWindowFireCloseGuard,
    markAppQuitting
};
