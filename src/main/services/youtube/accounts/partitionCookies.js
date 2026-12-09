const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let electronApp = null;
let electronSession = null;
try {
    ({ app: electronApp, session: electronSession } = require('electron'));
} catch (_) {
    // Running outside Electron (e.g. direct Node CLI verification)
}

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
    '__Secure-1PAPISID',
    '__Secure-3PAPISID',
    'LOGIN_INFO'
]);

function getUserDataDir() {
    if (electronApp && typeof electronApp.getPath === 'function') {
        try {
            return electronApp.getPath('userData');
        } catch (_) {}
    }
    return null;
}

function getCookieExportPath(tag = 'research') {
    const dir = getUserDataDir();
    const safeTag = String(tag).replace(/[^a-zA-Z0-9_-]/g, '_');
    return dir ? path.join(dir, `yt-cookies-${safeTag}.txt`) : null;
}

function isMatchingYouTubeDomain(domain) {
    if (!domain) return false;
    const d = domain.toLowerCase();
    return YOUTUBE_COOKIE_DOMAINS.some((target) => (
        d === target || d.endsWith(target.startsWith('.') ? target : `.${target}`)
    ));
}

function isYoutubeHostCookie(domain) {
    if (!domain) return false;
    const d = domain.toLowerCase();
    return d === 'youtube.com' || d === '.youtube.com' || d.endsWith('.youtube.com');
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

async function getPartitionCookieStats(partition = 'persist:main') {
    if (!electronSession || typeof electronSession.fromPartition !== 'function') {
        return { cookies: [], isSignedIn: false };
    }
    try {
        const sess = electronSession.fromPartition(partition);
        const allCookies = await sess.cookies.get({});
        const ytCookies = allCookies.filter((c) => isMatchingYouTubeDomain(c.domain));
        const hasSid = ytCookies.some((c) => (
            c.name === 'SID' || c.name === '__Secure-1PSID' || c.name === '__Secure-3PSID' || c.name === 'LOGIN_INFO'
        ));
        const hasSapisid = ytCookies.some((c) => (
            c.name === 'SAPISID' || c.name === '__Secure-1PAPISID' || c.name === '__Secure-3PAPISID'
        ));
        return { cookies: ytCookies, isSignedIn: hasSid && hasSapisid };
    } catch (_) {
        return { cookies: [], isSignedIn: false };
    }
}

async function exportPartitionCookies(partition, tag) {
    const filePath = getCookieExportPath(tag);
    if (!filePath) return null;

    const { cookies, isSignedIn } = await getPartitionCookieStats(partition);
    if (!cookies.length) return null;

    const header = '# Netscape HTTP Cookie File\n# Exported from YT Studio Pro\n\n';
    const body = cookies.map(formatNetscapeCookieLine).join('\n');
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, `${header}${body}\n`, { mode: 0o600 });
        return { filePath, cookieCount: cookies.length, isSignedIn };
    } catch (err) {
        console.warn('[YouTubeAccounts] Cookie export failed:', err.message);
        return null;
    }
}

function computeSapisidHash(sapisid, timestamp, origin = 'https://www.youtube.com') {
    const digest = crypto.createHash('sha1').update(`${timestamp} ${sapisid} ${origin}`).digest('hex');
    return `${timestamp}_${digest}`;
}

async function buildInnerTubeAuthHeaders(partition) {
    if (!partition) return null;
    const { cookies, isSignedIn } = await getPartitionCookieStats(partition);
    if (!isSignedIn || !cookies.length) return null;

    const ytCookies = cookies.filter((c) => isYoutubeHostCookie(c.domain));
    if (!ytCookies.length) return null;

    const byName = new Map();
    for (const c of ytCookies) {
        if (c.name && c.value) byName.set(c.name, c.value);
    }

    const sapisid = byName.get('SAPISID') || byName.get('__Secure-3PAPISID') || byName.get('__Secure-1PAPISID');
    if (!sapisid) return null;

    const ts = Math.floor(Date.now() / 1000);
    const authParts = [`SAPISIDHASH ${computeSapisidHash(sapisid, ts)}`];
    if (byName.get('__Secure-1PAPISID')) {
        authParts.push(`SAPISID1PHASH ${computeSapisidHash(byName.get('__Secure-1PAPISID'), ts)}`);
    }
    if (byName.get('__Secure-3PAPISID')) {
        authParts.push(`SAPISID3PHASH ${computeSapisidHash(byName.get('__Secure-3PAPISID'), ts)}`);
    }

    const cookieHeader = Array.from(byName.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

    return {
        Cookie: cookieHeader,
        Authorization: authParts.join(' '),
        Origin: 'https://www.youtube.com',
        'X-Origin': 'https://www.youtube.com',
        'X-Goog-AuthUser': '0'
    };
}

module.exports = {
    AUTH_COOKIE_NAMES,
    getUserDataDir,
    getCookieExportPath,
    getPartitionCookieStats,
    exportPartitionCookies,
    buildInnerTubeAuthHeaders
};