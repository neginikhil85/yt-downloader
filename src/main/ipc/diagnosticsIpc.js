const { ipcMain, shell } = require('electron');
const fs = require('fs');
const IPC = require('../../shared/ipcChannels.json');
const {
    addLog,
    getLogs,
    clearLogs,
    subscribeLogs,
    readCrashLogTail
} = require('../services/diagnostics/errorLogStore');
const { getCrashLogPath } = require('../services/crashReporter');

let unsubscribeStream = null;

function registerDiagnosticsIpc(getMainWindow) {
    if (unsubscribeStream) {
        unsubscribeStream();
        unsubscribeStream = null;
    }

    unsubscribeStream = subscribeLogs((entry) => {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed() && win.webContents) {
            win.webContents.send(IPC.diagnostics.LOG_ENTRY_EVENT, entry);
        }
    });

    ipcMain.handle(IPC.diagnostics.GET_LOGS, () => {
        const crashLogPath = getCrashLogPath();
        return {
            entries: getLogs(),
            crashLogPath: crashLogPath || '',
            crashLogTail: readCrashLogTail(crashLogPath)
        };
    });

    ipcMain.handle(IPC.diagnostics.CLEAR_LOGS, () => {
        clearLogs();
        return { success: true };
    });

    ipcMain.handle(IPC.diagnostics.REPORT, (event, payload = {}) => {
        if (!payload || typeof payload !== 'object') return { success: false };
        addLog({
            level: payload.level || 'error',
            source: payload.source || 'renderer',
            category: payload.category || 'runtime',
            message: payload.message || '',
            detail: payload.detail || '',
            url: payload.url || ''
        });
        return { success: true };
    });

    ipcMain.handle(IPC.diagnostics.OPEN_CRASH_LOG, () => {
        const crashLogPath = getCrashLogPath();
        if (crashLogPath && fs.existsSync(crashLogPath)) {
            shell.showItemInFolder(crashLogPath);
            return { success: true, path: crashLogPath };
        }
        return { success: false, error: 'Crash log file not created yet.' };
    });
}

module.exports = { registerDiagnosticsIpc };
