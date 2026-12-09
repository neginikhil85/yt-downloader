const fs = require('fs');
const path = require('path');
const {
    AUTH_COOKIE_NAMES,
    getUserDataDir,
    getCookieExportPath,
    getPartitionCookieStats,
    exportPartitionCookies,
    buildInnerTubeAuthHeaders
} = require('./partitionCookies');

const EXTERNAL_BROWSER_SOURCES = new Set([
    'chrome',
    'brave',
    'edge',
    'firefox',
    'safari',
    'chromium'
]);

const ALLOWED_COOKIE_SOURCES = new Set([
    'none',
    'research-browser',
    ...EXTERNAL_BROWSER_SOURCES
]);

let cachedState = null;

function getAccountsConfigPath() {
    const dir = getUserDataDir();
    return dir ? path.join(dir, 'yt-accounts.json') : null;
}

function getLegacyConfigPath() {
    const dir = getUserDataDir();
    return dir ? path.join(dir, 'yt-cookie-settings.json') : null;
}

function normalizeState(state) {
    const accounts = Array.isArray(state.accounts)
        ? state.accounts.filter((a) => a && typeof a.id === 'string' && typeof a.partition === 'string')
        : [];
    let activeSource = state.activeSource || 'none';
    if (activeSource.startsWith('account:')) {
        const id = activeSource.slice('account:'.length);
        if (!accounts.some((a) => a.id === id)) {
            activeSource = accounts[0] ? `account:${accounts[0].id}` : 'none';
        }
    } else if (!ALLOWED_COOKIE_SOURCES.has(activeSource)) {
        activeSource = 'none';
    }
    return {
        activeSource,
        useAccountForFeed: Boolean(state.useAccountForFeed),
        accounts
    };
}

function loadState() {
    if (cachedState) return cachedState;

    const initial = {
        activeSource: 'none',
        useAccountForFeed: false,
        accounts: []
    };

    const cfgPath = getAccountsConfigPath();
    if (cfgPath && fs.existsSync(cfgPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            initial.accounts = Array.isArray(parsed?.accounts) ? parsed.accounts : [];
            initial.useAccountForFeed = Boolean(parsed?.useAccountForFeed);
            if (typeof parsed?.activeSource === 'string') {
                initial.activeSource = parsed.activeSource;
            }
        } catch (_) {}
    } else {
        const legacyPath = getLegacyConfigPath();
        if (legacyPath && fs.existsSync(legacyPath)) {
            try {
                const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
                if (ALLOWED_COOKIE_SOURCES.has(legacy?.cookieSource)) {
                    initial.activeSource = legacy.cookieSource;
                }
            } catch (_) {}
        }
    }

    cachedState = normalizeState(initial);
    return cachedState;
}

function persistState() {
    const state = loadState();
    const cfgPath = getAccountsConfigPath();
    if (!cfgPath) return state;
    try {
        fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
        fs.writeFileSync(cfgPath, JSON.stringify(state, null, 2), { mode: 0o600 });
    } catch (err) {
        console.warn('[YouTubeAccounts] Failed to persist state:', err.message);
    }
    return state;
}

function getCookieSource() {
    return loadState().activeSource;
}

function setCookieSource(source) {
    const state = loadState();
    state.activeSource = source || 'none';
    cachedState = normalizeState(state);
    persistState();
    return cachedState.activeSource;
}

function setUseAccountForFeed(enabled) {
    const state = loadState();
    state.useAccountForFeed = Boolean(enabled);
    cachedState = normalizeState(state);
    persistState();
    return cachedState.useAccountForFeed;
}

function findActiveAccount() {
    const state = loadState();
    if (!state.activeSource.startsWith('account:')) return null;
    const id = state.activeSource.slice('account:'.length);
    return state.accounts.find((a) => a.id === id) || null;
}

function resolveActivePartition() {
    const state = loadState();
    if (state.activeSource === 'research-browser') return 'persist:main';
    const acc = findActiveAccount();
    return acc ? acc.partition : null;
}

function getActivePartitionForInnerTube({ forceAuth = false } = {}) {
    const state = loadState();
    if (!forceAuth && !state.useAccountForFeed) return null;
    return resolveActivePartition();
}

function upsertAccount(profile) {
    const state = loadState();
    const now = Date.now();
    let replacedPartition = null;

    const matchIdx = state.accounts.findIndex((existing) => (
        existing.id === profile.id ||
        (profile.email && existing.email && existing.email.toLowerCase() === profile.email.toLowerCase()) ||
        (profile.handle && existing.handle && existing.handle.toLowerCase() === profile.handle.toLowerCase())
    ));

    let finalAccount;
    if (matchIdx >= 0) {
        const prev = state.accounts[matchIdx];
        if (prev.partition && prev.partition !== profile.partition) {
            replacedPartition = prev.partition;
        }
        finalAccount = {
            ...prev,
            ...profile,
            id: prev.id,
            partition: profile.partition || prev.partition,
            lastUsedAt: now
        };
        state.accounts[matchIdx] = finalAccount;
    } else {
        finalAccount = {
            id: profile.id,
            partition: profile.partition,
            name: profile.name || 'YouTube Account',
            handle: profile.handle || '',
            email: profile.email || '',
            avatarUrl: profile.avatarUrl || '',
            addedAt: now,
            lastUsedAt: now
        };
        state.accounts.unshift(finalAccount);
    }

    state.activeSource = `account:${finalAccount.id}`;
    cachedState = normalizeState(state);
    persistState();
    return { account: finalAccount, replacedPartition };
}

function getRawAccountsList() {
    return loadState().accounts.slice();
}

function patchAccountMetadata(accountId, updates = {}) {
    const state = loadState();
    const idx = state.accounts.findIndex((a) => a.id === accountId);
    if (idx < 0) return false;
    const prev = state.accounts[idx];
    const next = {
        ...prev,
        name: updates.name || prev.name,
        handle: updates.handle || prev.handle || '',
        email: updates.email || prev.email || '',
        avatarUrl: updates.avatarUrl || prev.avatarUrl || ''
    };
    if (
        next.name === prev.name &&
        next.handle === prev.handle &&
        next.email === prev.email &&
        next.avatarUrl === prev.avatarUrl
    ) {
        return false;
    }
    state.accounts[idx] = next;
    cachedState = normalizeState(state);
    persistState();
    return true;
}

async function removeAccount(accountId, cleanupPartitionFn = null) {
    const state = loadState();
    const target = state.accounts.find((a) => a.id === accountId);
    if (!target) return getYouTubeCookieStatus();

    state.accounts = state.accounts.filter((a) => a.id !== accountId);
    if (state.activeSource === `account:${accountId}`) {
        state.activeSource = state.accounts[0] ? `account:${state.accounts[0].id}` : 'none';
    }
    cachedState = normalizeState(state);
    persistState();

    const exportedPath = getCookieExportPath(accountId);
    if (exportedPath && fs.existsSync(exportedPath)) {
        try { fs.unlinkSync(exportedPath); } catch (_) {}
    }
    if (target.partition && typeof cleanupPartitionFn === 'function') {
        try { await cleanupPartitionFn(target.partition); } catch (_) {}
    }

    return getYouTubeCookieStatus();
}

async function getYtCookieArgs() {
    const state = loadState();
    const source = state.activeSource;
    if (!source || source === 'none') return [];

    if (source.startsWith('account:')) {
        const acc = findActiveAccount();
        if (!acc) return [];
        const exported = await exportPartitionCookies(acc.partition, acc.id);
        return exported?.filePath ? ['--cookies', exported.filePath] : [];
    }

    if (source === 'research-browser') {
        const exported = await exportPartitionCookies('persist:main', 'research');
        return exported?.filePath ? ['--cookies', exported.filePath] : [];
    }

    if (EXTERNAL_BROWSER_SOURCES.has(source)) {
        return ['--cookies-from-browser', source];
    }

    return [];
}

async function getYouTubeCookieStatus() {
    const state = loadState();
    const research = await getPartitionCookieStats('persist:main');
    const activeAccount = findActiveAccount();

    return {
        source: state.activeSource,
        activeSource: state.activeSource,
        useAccountForFeed: Boolean(state.useAccountForFeed),
        accounts: state.accounts.map((acc) => ({
            id: acc.id,
            name: acc.name,
            handle: acc.handle || '',
            email: acc.email || '',
            avatarUrl: acc.avatarUrl || '',
            lastUsedAt: acc.lastUsedAt || acc.addedAt || 0
        })),
        activeAccount: activeAccount ? {
            id: activeAccount.id,
            name: activeAccount.name,
            handle: activeAccount.handle || '',
            email: activeAccount.email || '',
            avatarUrl: activeAccount.avatarUrl || ''
        } : null,
        researchCookieCount: research.cookies.length,
        isResearchSignedIn: research.isSignedIn
    };
}

module.exports = {
    ALLOWED_COOKIE_SOURCES,
    EXTERNAL_BROWSER_SOURCES,
    AUTH_COOKIE_NAMES,
    getCookieSource,
    setCookieSource,
    setUseAccountForFeed,
    findActiveAccount,
    resolveActivePartition,
    getActivePartitionForInnerTube,
    getPartitionCookieStats,
    buildInnerTubeAuthHeaders,
    upsertAccount,
    getRawAccountsList,
    patchAccountMetadata,
    removeAccount,
    getYtCookieArgs,
    getYouTubeCookieStatus
};