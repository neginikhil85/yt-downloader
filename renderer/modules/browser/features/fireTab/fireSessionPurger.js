import { appEvents } from '../../../../core/eventBus.js';

export function createFirePartitionName(tabId) {
    // No "persist:" prefix -> strictly in-memory ephemeral Chromium session
    return `fire-${tabId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function prepareFirePartition(partition) {
    if (!partition || partition === 'persist:main') return;
    try {
        await window.electronAPI?.browserSessions?.ensurePartition(partition);
    } catch (err) {
        console.warn('[FireTab] Partition setup notice:', err);
    }
}

export async function clearEphemeralPartition(partition) {
    if (!partition || partition === 'persist:main') return;
    try {
        await window.electronAPI?.browserSessions?.clearPartition(partition);
    } catch (err) {
        console.warn('[FireTab] Partition clear notice:', err);
    }
}

export async function purgeFireTabTraces(tab, protectedOrigins = new Set()) {
    if (!tab) return;

    const urls = Array.from(tab.visitedUrls || []);
    appEvents.emit('history:purge-tab', { tabId: tab.id, urls });

    const tasks = [];

    if (tab.partition && tab.partition !== 'persist:main') {
        tasks.push(clearEphemeralPartition(tab.partition));
    }

    const preFireOrigins = Array.from(tab.meta?.preFireOrigins || []).filter(
        (origin) => !protectedOrigins.has(origin)
    );
    if (preFireOrigins.length > 0 && window.electronAPI?.browserSessions?.clearOrigins) {
        tasks.push(
            window.electronAPI.browserSessions.clearOrigins('persist:main', preFireOrigins).catch(() => {})
        );
    }

    await Promise.allSettled(tasks);
    tab.visitedUrls?.clear();
    tab.visitedOrigins?.clear();
}
