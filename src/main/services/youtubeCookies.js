const fs = require('fs');
const path = require('path');

let electronApp = null;
let electronSession = null;
try {
    ({ app: electronApp, session: electronSession } = require('electron'));
} catch (_) {
    // Running outside Electron (e.g. direct Node verification)
}

const ALLOWED_COOKIE_SOURCES = new Set([
    'none',
    'research-browser',
    'chrome',
    'brave',
    'edge',
    'firefox',
    'safari',
    'chromium'
]);

const YOUTUBE_COOKIE_DOMAINS = [
    '.youtube.com',
    'youtube.com',
    '.google.com',
    'google.com',
    '.youtu.be',
    'youtu.be'
];

const AUTH_COOKIE_NAMES = new Set([
    'SID',
    'HSID',
    'SSID',
    'APISID',
    'SAPISID',
    '__Secure-1PSID',
    '__Secure-3PSID',
    'LOGIN_INFO'
]);

let cachedSource = null;

function getUserDataDir() {
    if (electronApp && typeof electronApp.getPath === 'function') {
        try {
            return electronApp.getPath('userData');
        } catch (_) {}
    }
    return null;
}

function getConfigPath() {
    const dir = getUserDataDir();
    return dir ? path.join(dir, 'yt-cookie-settings.json') : null;
}

function getExportedCookieFilePath() {
    const dir = getUserDataDir();
    return dir ? path.join(dir, 'yt-research-cookies.txt') : null;
}

function loadPersistedSource() {
    if (cachedSource !== null) return cachedSource;
    const cfgPath = getConfigPath();
    if (cfgPath && fs.existsSync(cfgPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            if (ALLOWED_COOKIE_SOURCES.has(parsed?.cookieSource)) {
                cachedSource = parsed.cookieSource;
                return cachedSource;
            }
        } catch (_) {}
    }
    cachedSource = 'none';
    return cachedSource;
}

function getCookieSource() {
    return loadPersistedSource();
}

function setCookieSource(source) {
    const normalized = ALLOWED_COOKIE_SOURCES.has(source) ? source : 'none';
    cachedSource = normalized;
    const cfgPath = getConfigPath();
    if (cfgPath) {
        try {
            fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
            fs.writeFileSync(cfgPath, JSON.stringify({ cookieSource: normalized }, null, 2));
        } catch (err) {
            console.warn('[YouTubeCookies] Failed to persist cookie source:', err.message);
        }
    }
    return normalized;
}

function isMatchingYouTubeDomain(domain) {
    if (!domain) return false;
    const d = domain.toLowerCase();
    return YOUTUBE_COOKIE_DOMAINS.some((target) => d === target || d.endsWith(target.startsWith('.') ? target : `.${target}`));
}

function formatNetscapeCookieLine(c) {
    const domain = c.domain || '';
    const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
    const cookiePath = c.path || '/';
    const secure = c.secure ? 'TRUE' : 'FALSE';
    const expires = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    const name = String(c.name || '').replace(/[\r\n\t]/g, '');
    const value = String(c.value || '').replace(/[\r\n\t]/g, '');
    return `${domain}\t${includeSubdomains}\t${cookiePath}\t${secure}\t${expires}\t${name}\t${value}`;
}

async function getResearchBrowserCookieStats() {
    if (!electronSession || typeof electronSession.fromPartition !== 'function') {
        return { cookies: [], isSignedIn: false };
    }
    try {
        const sess = electronSession.fromPartition('persist:main');
        const allCookies = await sess.cookies.get({});
        const ytCookies = allCookies.filter((c) => isMatchingYouTubeDomain(c.domain));
        const isSignedIn = ytCookies.some((c) => AUTH_COOKIE_NAMES.has(c.name));
        return { cookies: ytCookies, isSignedIn };
    } catch (_) {
        return { cookies: [], isSignedIn: false };
    }
}

async function exportResearchBrowserCookies() {
    const filePath = getExportedCookieFilePath();
    if (!filePath) return null;

    const { cookies, isSignedIn } = await getResearchBrowserCookieStats();
    if (!cookies.length) return null;

    const header = '# Netscape HTTP Cookie File\n# Exported from YT Studio Pro Research Browser\n\n';
    const body = cookies.map(formatNetscapeCookieLine).join('\n');
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, `${header}${body}\n`, { mode: 0o600 });
        return { filePath, cookieCount: cookies.length, isSignedIn };
    } catch (err) {
        console.warn('[YouTubeCookies] Failed exporting Research Browser cookies:', err.message);
        return null;
    }
}

/**
 * Returns additional CLI flags to pass YouTube cookies to yt-dlp when explicitly configured.
 */
async function getYtCookieArgs() {
    const source = getCookieSource();
    if (!source || source === 'none') return [];

    if (source === 'research-browser') {
        const exported = await exportResearchBrowserCookies();
        if (exported?.filePath) {
            return ['--cookies', exported.filePath];
        }
        return [];
    }

    return ['--cookies-from-browser', source];
}

async function getYouTubeCookieStatus() {
    const source = getCookieSource();
    const { cookies, isSignedIn } = await getResearchBrowserCookieStats();
    return {
        source,
        researchCookieCount: cookies.length,
        isResearchSignedIn: isSignedIn
    };
}

module.exports = {
    ALLOWED_COOKIE_SOURCES,
    getCookieSource,
    setCookieSource,
    getYtCookieArgs,
    getYouTubeCookieStatus
};
