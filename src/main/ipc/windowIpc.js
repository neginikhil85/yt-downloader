const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function isHexColor(value) {
    return typeof value === 'string' && HEX_COLOR_RE.test(value);
}

function applyTitleBarTheme(win, { color, symbolColor, backgroundColor } = {}) {
    if (!win || win.isDestroyed()) return { success: false };

    if (isHexColor(backgroundColor)) win.setBackgroundColor(backgroundColor);

    const supportsOverlay = process.platform !== 'darwin' && typeof win.setTitleBarOverlay === 'function';
    if (supportsOverlay && isHexColor(color) && isHexColor(symbolColor)) {
        win.setTitleBarOverlay({ color, symbolColor });
    }
    return { success: true };
}

function registerWindowIpc(getMainWindow) {
    ipcMain.handle(IPC.window.SET_TITLE_BAR_THEME, (event, theme) => applyTitleBarTheme(getMainWindow(), theme));
}

module.exports = { registerWindowIpc };
