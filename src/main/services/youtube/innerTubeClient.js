const https = require('https');
const {
    parseInnerTubeItemsList,
    parseInnerTubeSections
} = require('./innerTubeParser');
const {
    getActivePartitionForInnerTube,
    buildInnerTubeAuthHeaders
} = require('./accounts/accountStore');

const WEB_CLIENT_VERSION = '2.20250201.00.00';

const DEFAULT_WEB_CLIENT = {
    clientName: 'WEB',
    clientVersion: WEB_CLIENT_VERSION,
    hl: 'en',
    gl: 'US'
};

const continuationTokenCache = new Map();

function clearContinuationCache() {
    continuationTokenCache.clear();
}

function postInnerTube(apiPath, payload, { timeoutMs = 8000, authHeaders = null } = {}) {
    return new Promise((resolve, reject) => {
        const postData = JSON.stringify(payload);
        const headers = {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData),
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
            'Referer': 'https://www.youtube.com/',
            'X-Youtube-Client-Name': '1',
            'X-Youtube-Client-Version': WEB_CLIENT_VERSION,
            ...(authHeaders || {})
        };

        const req = https.request({
            hostname: 'www.youtube.com',
            path: apiPath,
            method: 'POST',
            rejectUnauthorized: false,
            headers
        }, (res) => {
            let rawData = '';
            res.on('data', (chunk) => { rawData += chunk; });
            res.on('end', () => {
                try {
                    resolve(JSON.parse(rawData));
                } catch (parseErr) {
                    reject(parseErr);
                }
            });
        });

        req.on('error', reject);
        req.setTimeout(timeoutMs, () => {
            req.destroy(new Error(`InnerTube ${apiPath} timeout`));
        });
        req.write(postData);
        req.end();
    });
}

function extractRunsText(node) {
    if (!node) return '';
    if (typeof node.simpleText === 'string') return node.simpleText.trim();
    if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('').trim();
    return '';
}

function parseAccountsListResponse(listJson) {
    const sections = listJson?.actions?.[0]?.getMultiPageMenuAction?.menu?.multiPageMenuRenderer?.sections || [];
    let email = '';
    let name = '';
    let handle = '';
    let avatarUrl = '';

    for (const entry of sections) {
        const sec = entry?.accountSectionListRenderer;
        if (!sec) continue;
        const gHeader = sec.header?.googleAccountHeaderRenderer;
        if (!email && gHeader) {
            email = extractRunsText(gHeader.email);
            if (!name) name = extractRunsText(gHeader.name);
        }
        for (const content of (sec.contents || [])) {
            const items = content?.accountItemSectionRenderer?.contents || [];
            for (const row of items) {
                const item = row?.accountItem;
                if (!item || !item.isSelected) continue;
                if (!name) name = extractRunsText(item.accountName);
                if (!handle) handle = extractRunsText(item.channelHandle);
                const thumbs = item.accountPhoto?.thumbnails || [];
                if (!avatarUrl && thumbs.length > 0) avatarUrl = thumbs[thumbs.length - 1]?.url || '';
            }
        }
    }
    return { name, handle, email, avatarUrl };
}

async function fetchAccountProfileByPartition(partition) {
    const authHeaders = await buildInnerTubeAuthHeaders(partition);
    if (!authHeaders) return null;

    const reqPayload = {
        context: { client: { ...DEFAULT_WEB_CLIENT } },
        deviceTheme: 'DEVICE_THEME_SUPPORTED',
        userInterfaceTheme: 'USER_INTERFACE_THEME_DARK'
    };

    try {
        const [menuSettled, listSettled] = await Promise.allSettled([
            postInnerTube('/youtubei/v1/account/account_menu', reqPayload, { timeoutMs: 8000, authHeaders }),
            postInnerTube('/youtubei/v1/account/accounts_list', { context: { client: { ...DEFAULT_WEB_CLIENT } } }, { timeoutMs: 8000, authHeaders })
        ]);

        const menuJson = menuSettled.status === 'fulfilled' ? menuSettled.value : null;
        const listJson = listSettled.status === 'fulfilled' ? listSettled.value : null;

        const header = menuJson?.actions?.[0]?.openPopupAction?.popup?.multiPageMenuRenderer?.header?.activeAccountHeaderRenderer;
        const fromList = listJson ? parseAccountsListResponse(listJson) : { name: '', handle: '', email: '', avatarUrl: '' };

        if (!header && !fromList.name && !fromList.email) return null;

        const thumbs = header?.accountPhoto?.thumbnails || [];
        const name = extractRunsText(header?.accountName) || fromList.name || 'YouTube Account';
        const handle = extractRunsText(header?.channelHandle) || fromList.handle || '';
        const email = extractRunsText(header?.email) || fromList.email || '';
        const avatarUrl = thumbs[thumbs.length - 1]?.url || fromList.avatarUrl || '';

        return { name, handle, email, avatarUrl };
    } catch (err) {
        console.warn('[InnerTube] Account profile fetch notice:', err.message);
        return null;
    }
}

async function browseInnerTubeHome(page = 1, pageSize = 20, authHeaders = null, scopeKey = 'guest') {
    const cacheKey = `${scopeKey}:home`;
    const isNextPage = page > 1;
    const cachedToken = isNextPage ? continuationTokenCache.get(cacheKey) : null;
    if (isNextPage && !cachedToken) {
        return { success: true, results: [], hasMore: false, page };
    }

    const payload = isNextPage && cachedToken
        ? { context: { client: { ...DEFAULT_WEB_CLIENT } }, continuation: cachedToken }
        : { context: { client: { ...DEFAULT_WEB_CLIENT } }, browseId: 'FEwhat_to_watch' };

    const json = await postInnerTube('/youtubei/v1/browse', payload, { timeoutMs: 9000, authHeaders });
    let items = [];
    if (isNextPage && cachedToken) {
        items = json.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems ||
            json.onResponseReceivedCommands?.[0]?.appendContinuationItemsAction?.continuationItems ||
            [];
    } else {
        const tabContent = json.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content;
        items = tabContent?.richGridRenderer?.contents ||
            tabContent?.sectionListRenderer?.contents ||
            [];
    }

    const parsed = items[0]?.itemSectionRenderer
        ? parseInnerTubeSections(items, (page - 1) * pageSize + 1)
        : parseInnerTubeItemsList(items, (page - 1) * pageSize + 1);

    if (parsed.nextContinuationToken) {
        continuationTokenCache.set(cacheKey, parsed.nextContinuationToken);
    }

    return {
        success: true,
        results: parsed.results,
        hasMore: Boolean(parsed.nextContinuationToken),
        page,
        isPersonalizedHome: true
    };
}

async function searchInnerTube(query, page = 1, pageSize = 20) {
    const partition = getActivePartitionForInnerTube({ forceAuth: false });
    const authHeaders = partition ? await buildInnerTubeAuthHeaders(partition) : null;
    const scopeKey = authHeaders ? partition : 'guest';

    const normalizedQuery = query.trim().toLowerCase();
    if (authHeaders && (normalizedQuery === 'trending' || normalizedQuery === 'for-you')) {
        try {
            const homeRes = await browseInnerTubeHome(page, pageSize, authHeaders, scopeKey);
            if (homeRes.results.length > 0) {
                return homeRes;
            }
        } catch (err) {
            console.warn('[InnerTube] Personalized home fallback to search:', err.message);
        }
    }

    const cacheKey = `${scopeKey}:search:${query}`;
    const isNextPage = page > 1;
    const cachedToken = isNextPage ? continuationTokenCache.get(cacheKey) : null;

    const payload = isNextPage && cachedToken
        ? { context: { client: { ...DEFAULT_WEB_CLIENT } }, continuation: cachedToken }
        : { context: { client: { ...DEFAULT_WEB_CLIENT } }, query };

    const json = await postInnerTube('/youtubei/v1/search', payload, { timeoutMs: 8000, authHeaders });
    let results = [];
    let nextToken = null;

    if (isNextPage && cachedToken) {
        const continuationItems = json.onResponseReceivedCommands?.[0]?.appendContinuationItemsAction?.continuationItems || [];
        const parsed = parseInnerTubeSections(continuationItems, (page - 1) * pageSize + 1);
        results = parsed.results;
        nextToken = parsed.nextContinuationToken;
    } else {
        const sections = json.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
        const parsed = parseInnerTubeSections(sections, 1);
        results = parsed.results;
        nextToken = parsed.nextContinuationToken;
    }

    if (nextToken) {
        continuationTokenCache.set(cacheKey, nextToken);
    }

    return {
        success: true,
        results,
        hasMore: Boolean(nextToken) || results.length >= 10,
        page
    };
}

async function browseInnerTubePlaylist(playlistId, page = 1, pageSize = 20) {
    const partition = getActivePartitionForInnerTube({ forceAuth: true });
    const authHeaders = partition ? await buildInnerTubeAuthHeaders(partition) : null;
    const scopeKey = authHeaders ? partition : 'guest';
    const cacheKey = `${scopeKey}:playlist:${playlistId}`;

    const isNextPage = page > 1;
    const cachedToken = isNextPage ? continuationTokenCache.get(cacheKey) : null;
    const browseId = playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;

    const payload = isNextPage && cachedToken
        ? { context: { client: { ...DEFAULT_WEB_CLIENT } }, continuation: cachedToken }
        : { context: { client: { ...DEFAULT_WEB_CLIENT } }, browseId };

    const json = await postInnerTube('/youtubei/v1/browse', payload, { timeoutMs: 10000, authHeaders });
    const header = json.header?.playlistHeaderRenderer || {};
    const pageHeader = json.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
    const playlistTitle = header.title?.simpleText ||
        json.metadata?.playlistMetadataRenderer?.title ||
        pageHeader?.title?.dynamicTextViewModel?.text?.content ||
        'YouTube Playlist';
    const ownerFallback = header.ownerText?.runs?.[0]?.text ||
        pageHeader?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content ||
        '';

    let results = [];
    let nextToken = null;

    if (isNextPage && cachedToken) {
        const contItems = json.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems ||
            json.onResponseReceivedCommands?.[0]?.appendContinuationItemsAction?.continuationItems ||
            [];
        const parsed = parseInnerTubeItemsList(contItems, (page - 1) * pageSize + 1, ownerFallback);
        results = parsed.results;
        nextToken = parsed.nextContinuationToken;
    } else {
        const sections = json.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
        const parsed = parseInnerTubeSections(sections, 1, ownerFallback);
        results = parsed.results;
        nextToken = parsed.nextContinuationToken;
    }

    if (nextToken) {
        continuationTokenCache.set(cacheKey, nextToken);
    }

    return {
        success: true,
        results,
        hasMore: Boolean(nextToken),
        page,
        isPlaylistView: true,
        playlistId,
        playlistTitle
    };
}

module.exports = {
    postInnerTube,
    fetchAccountProfileByPartition,
    searchInnerTube,
    browseInnerTubePlaylist,
    clearContinuationCache
};