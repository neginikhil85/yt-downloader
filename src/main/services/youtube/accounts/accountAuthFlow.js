const { BrowserWindow, session } = require('electron');
const { setupSessionSecurity } = require('../../../sessions/sessionSecurityHeaders');
const { clearPartitionData } = require('../../../sessions/sessionCleaner');
const {
    getPartitionCookieStats,
    upsertAccount,
    getRawAccountsList,
    patchAccountMetadata,
    removeAccount,
    getYouTubeCookieStatus
} = require('./accountStore');
const {
    fetchAccountProfileByPartition,
    clearContinuationCache
} = require('../innerTubeClient');

const YOUTUBE_LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2F';
const attemptedEmailBackfillIds = new Set();

const configuredAuthPartitions = new Set();
let activeLoginPromise = null;
let activeLoginWindow = null;
let cachedResearchProfile = null;

function ensureAuthPartitionConfigured(partition) {
    const sess = session.fromPartition(partition);
    if (configuredAuthPartitions.has(partition)) return sess;
    configuredAuthPartitions.add(partition);
    setupSessionSecurity(sess, { ownHeadersReceived: true });
    return sess;
}

function isSettledYouTubeLandingUrl(rawUrl) {
    if (!rawUrl) return false;
    try {
        const parsed = new URL(rawUrl);
        const host = parsed.hostname.toLowerCase();
        if (host !== 'www.youtube.com' && host !== 'youtube.com' && host !== 'm.youtube.com') {
            return false;
        }
        const p = parsed.pathname.toLowerCase();
        return !(
            p.startsWith('/signin') ||
            p.startsWith('/account_advanced') ||
            p.includes('servicelogin') ||
            parsed.searchParams.has('authuser_prompt')
        );
    } catch (_) {
        return false;
    }
}

async function extractProfileFromWindowFallback(win) {
    if (!win || win.isDestroyed()) return null;
    try {
        return await win.webContents.executeJavaScript(`
            (async () => {
                try {
                    const apiKey = window.ytcfg?.get?.('INNERTUBE_API_KEY') || '';
                    const context = window.ytcfg?.get?.('INNERTUBE_CONTEXT') || {
                        client: { clientName: 'WEB', clientVersion: '2.20250201.00.00', hl: 'en', gl: 'US' }
                    };
                    const qs = apiKey ? ('?key=' + encodeURIComponent(apiKey) + '&prettyPrint=false') : '?prettyPrint=false';
                    const [menuRes, listRes] = await Promise.all([
                        fetch('/youtubei/v1/account/account_menu' + qs, {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ context })
                        }),
                        fetch('/youtubei/v1/account/accounts_list' + qs, {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ context })
                        }).catch(() => null)
                    ]);
                    const json = await menuRes.json();
                    const listJson = listRes ? await listRes.json().catch(() => null) : null;
                    const h = json?.actions?.[0]?.openPopupAction?.popup?.multiPageMenuRenderer?.header?.activeAccountHeaderRenderer;
                    const gHeader = listJson?.actions?.[0]?.getMultiPageMenuAction?.menu?.multiPageMenuRenderer?.sections?.[0]?.accountSectionListRenderer?.header?.googleAccountHeaderRenderer;
                    if (!h && !gHeader) return null;
                    const txt = (n) => n?.simpleText || (Array.isArray(n?.runs) ? n.runs.map(r => r.text || '').join('') : '');
                    const thumbs = h?.accountPhoto?.thumbnails || [];
                    return {
                        name: txt(h?.accountName) || txt(gHeader?.name) || 'YouTube Account',
                        handle: txt(h?.channelHandle) || '',
                        email: txt(h?.email) || txt(gHeader?.email) || '',
                        avatarUrl: thumbs[thumbs.length - 1]?.url || ''
                    };
                } catch (_) {
                    return null;
                }
            })();
        `, true);
    } catch (_) {
        return null;
    }
}

async function resolveSignedInAccountProfile(partition, win = null) {
    let profile = await fetchAccountProfileByPartition(partition);
    if ((!profile || !profile.email || (!profile.handle && !profile.avatarUrl)) && win && !win.isDestroyed()) {
        const fallback = await extractProfileFromWindowFallback(win);
        if (fallback) {
            profile = {
                name: fallback.name || profile?.name || 'YouTube Account',
                handle: fallback.handle || profile?.handle || '',
                email: fallback.email || profile?.email || '',
                avatarUrl: fallback.avatarUrl || profile?.avatarUrl || ''
            };
        }
    }
    return profile || { name: 'YouTube Account', handle: '', email: '', avatarUrl: '' };
}

async function backfillMissingAccountEmails() {
    const rawAccounts = getRawAccountsList();
    const missing = rawAccounts.filter((acc) => !acc.email && acc.partition && !attemptedEmailBackfillIds.has(acc.id));
    if (missing.length === 0) return false;

    let anyPatched = false;
    await Promise.allSettled(missing.map(async (acc) => {
        attemptedEmailBackfillIds.add(acc.id);
        const profile = await fetchAccountProfileByPartition(acc.partition);
        if (profile && (profile.email || profile.handle || profile.avatarUrl)) {
            if (patchAccountMetadata(acc.id, profile)) {
                anyPatched = true;
            }
        }
    }));
    return anyPatched;
}

async function getEnrichedYouTubeAuthStatus() {
    await backfillMissingAccountEmails().catch(() => {});
    const base = await getYouTubeCookieStatus();
    if (base.isResearchSignedIn && !cachedResearchProfile) {
        cachedResearchProfile = await fetchAccountProfileByPartition('persist:main').catch(() => null);
    } else if (!base.isResearchSignedIn) {
        cachedResearchProfile = null;
    }
    return { ...base, researchProfile: cachedResearchProfile };
}

function attachLoginPopupHandler(loginWin, partition) {
    const popupOptions = {
        width: 480,
        height: 640,
        autoHideMenuBar: true,
        parent: loginWin,
        webPreferences: {
            partition,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    };
    loginWin.webContents.setWindowOpenHandler(({ url }) => {
        if (!url || url === 'about:blank' || url.startsWith('javascript:') || /google\.com|youtube\.com/i.test(url)) {
            return { action: 'allow', overrideBrowserWindowOptions: popupOptions };
        }
        loginWin.loadURL(url).catch(() => {});
        return { action: 'deny' };
    });
}

async function persistAuthenticatedPartition({ accountId, partition, win, onAuthUpdated }) {
    const profile = await resolveSignedInAccountProfile(partition, win);
    const { account, replacedPartition } = upsertAccount({ id: accountId, partition, ...profile });
    if (replacedPartition && replacedPartition !== partition) {
        configuredAuthPartitions.delete(replacedPartition);
        await clearPartitionData(replacedPartition).catch(() => {});
    }
    clearContinuationCache();
    const status = await getEnrichedYouTubeAuthStatus();
    if (typeof onAuthUpdated === 'function') onAuthUpdated(status);
    return { account, status };
}

function openAccountLoginWindow(getMainWindow, onAuthUpdated = null) {
    if (activeLoginPromise && activeLoginWindow && !activeLoginWindow.isDestroyed()) {
        activeLoginWindow.focus();
        return activeLoginPromise;
    }

    activeLoginPromise = new Promise((resolve) => {
        const accountId = `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const partition = `persist:yt-account-${accountId}`;
        const sess = ensureAuthPartitionConfigured(partition);
        const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;

        const loginWin = new BrowserWindow({
            width: 500,
            height: 680,
            minWidth: 400,
            minHeight: 520,
            title: 'Sign in to YouTube',
            parent: mainWin && !mainWin.isDestroyed() ? mainWin : undefined,
            autoHideMenuBar: true,
            backgroundColor: '#0f0f0f',
            webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true }
        });

        activeLoginWindow = loginWin;
        attachLoginPopupHandler(loginWin, partition);

        let finalized = false;
        let checkTimer = null;

        const scheduleLoginCheck = (delayMs = 550) => {
            if (finalized) return;
            if (checkTimer) clearTimeout(checkTimer);
            checkTimer = setTimeout(async () => {
                if (finalized || loginWin.isDestroyed()) return;
                if (!isSettledYouTubeLandingUrl(loginWin.webContents.getURL())) return;
                const stats = await getPartitionCookieStats(partition);
                if (!stats.isSignedIn || finalized) return;
                finalized = true;
                const { account, status } = await persistAuthenticatedPartition({ accountId, partition, win: loginWin, onAuthUpdated });
                if (!loginWin.isDestroyed()) loginWin.close();
                resolve({ success: true, account, status });
            }, delayMs);
        };

        const onCookieChanged = (_event, cookie) => {
            if (!finalized && cookie?.domain && (cookie.domain.includes('youtube.com') || cookie.domain.includes('google.com'))) {
                scheduleLoginCheck(650);
            }
        };

        sess.cookies.on('changed', onCookieChanged);
        loginWin.webContents.on('did-navigate', () => scheduleLoginCheck(500));
        loginWin.webContents.on('did-finish-load', () => scheduleLoginCheck(450));

        loginWin.on('closed', async () => {
            sess.cookies.removeListener('changed', onCookieChanged);
            if (checkTimer) clearTimeout(checkTimer);
            activeLoginWindow = null;
            activeLoginPromise = null;
            if (finalized) return;
            finalized = true;

            const stats = await getPartitionCookieStats(partition);
            if (stats.isSignedIn) {
                const { account, status } = await persistAuthenticatedPartition({ accountId, partition, win: null, onAuthUpdated });
                resolve({ success: true, account, status });
                return;
            }

            configuredAuthPartitions.delete(partition);
            await clearPartitionData(partition).catch(() => {});
            resolve({ success: false, cancelled: true, status: await getEnrichedYouTubeAuthStatus() });
        });

        loginWin.loadURL(YOUTUBE_LOGIN_URL).catch((err) => {
            console.warn('[YouTubeAuth] Failed loading login URL:', err.message);
        });
    });

    return activeLoginPromise;
}

async function logoutYouTubeAccount(accountId, onAuthUpdated = null) {
    const cleanup = async (partition) => {
        configuredAuthPartitions.delete(partition);
        await clearPartitionData(partition);
    };
    await removeAccount(accountId, cleanup);
    clearContinuationCache();
    const status = await getEnrichedYouTubeAuthStatus();
    if (typeof onAuthUpdated === 'function') onAuthUpdated(status);
    return { success: true, status };
}

module.exports = {
    openAccountLoginWindow,
    logoutYouTubeAccount,
    getEnrichedYouTubeAuthStatus
};