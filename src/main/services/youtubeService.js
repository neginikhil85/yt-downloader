const https = require('https');
const { execFile } = require('child_process');
const { YT_DLP_PATH } = require('../config/paths');
const { getExtractorArgs } = require('../config/ytDlpConfig');
const { getYtCookieArgs } = require('./youtubeCookies');
const { classifyYtDlpError } = require('./ytdlpErrors');

// In-memory cache for search/playlist pagination continuation tokens: key -> token
const continuationTokenCache = new Map();

function extractPlaylistId(input) {
    if (!input || typeof input !== 'string') return null;
    try {
        const parsed = new URL(input.trim());
        const host = parsed.hostname.toLowerCase();
        if (!host.includes('youtube.com') && !host.includes('youtu.be')) return null;
        const listId = parsed.searchParams.get('list');
        if (!listId) return null;
        // Treat explicit /playlist URLs or list-only URLs as playlist browse targets
        if (parsed.pathname.includes('/playlist') || !parsed.searchParams.get('v')) {
            return listId;
        }
    } catch (_) {}
    return null;
}

function getContinuationToken(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.continuationItemRenderer) {
        return node.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || null;
    }
    if (node.continuationItemViewModel) {
        return node.continuationItemViewModel.continuationCommand?.innertubeCommand?.continuationCommand?.token ||
            node.continuationItemViewModel.continuationCommand?.continuationCommand?.token ||
            null;
    }
    return null;
}

function hasMembersOnlyBadge(badges = []) {
    return (badges || []).some((b) => {
        const vm = b?.badgeViewModel;
        const mr = b?.metadataBadgeRenderer;
        const style = vm?.badgeStyle || mr?.style || '';
        const text = vm?.badgeText || mr?.label || '';
        return style === 'BADGE_MEMBERS_ONLY' || style === 'BADGE_STYLE_TYPE_MEMBERS_ONLY' || /members\s*only/i.test(text);
    });
}

function parseVideoRenderer(v, index = 0) {
    if (!v || !v.videoId) return null;
    const title = v.title?.runs?.map(r => r.text).join('') || v.title?.simpleText || 'YouTube Video';
    const uploader = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || 'YouTube Creator';
    const views = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || v.videoInfo?.runs?.map(r => r.text).join('') || 'N/A';
    const durationStr = v.lengthText?.simpleText || 'LIVE';
    const thumb = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
    const isMembersOnly = hasMembersOnlyBadge(v.badges);
    return {
        type: 'video',
        id: v.videoId,
        index,
        title,
        uploader,
        durationStr,
        views,
        isMembersOnly,
        thumbnail: thumb,
        url: `https://www.youtube.com/watch?v=${v.videoId}`
    };
}

function parsePlaylistRenderer(p, index = 0) {
    if (!p || !p.playlistId) return null;
    const title = p.title?.simpleText || p.title?.runs?.map(r => r.text).join('') || 'YouTube Playlist';
    const uploader = p.shortBylineText?.runs?.[0]?.text || p.longBylineText?.runs?.[0]?.text || 'YouTube Creator';
    const videoCount = p.videoCountText?.runs?.map(r => r.text).join('') || (p.videoCount ? `${p.videoCount} videos` : 'Playlist');
    const thumb = p.thumbnails?.[0]?.thumbnails?.slice(-1)[0]?.url ||
        p.thumbnailRenderer?.playlistVideoThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
        '';
    return {
        type: 'playlist',
        id: p.playlistId,
        index,
        title,
        uploader,
        durationStr: videoCount,
        videoCountText: videoCount,
        views: 'Playlist',
        thumbnail: thumb,
        url: `https://www.youtube.com/playlist?list=${p.playlistId}`
    };
}

function parseLockupViewModel(l, index = 0, fallbackUploader = '') {
    if (!l || !l.contentId) return null;
    const contentType = l.contentType || '';
    const meta = l.metadata?.lockupMetadataViewModel;
    const title = meta?.title?.content || 'YouTube';
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];

    if (contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
        const firstRowParts = rows[0]?.metadataParts?.map(p => p.text?.content).filter(Boolean) || [];
        const uploader = firstRowParts.find(t => t.toLowerCase() !== 'playlist') || fallbackUploader || 'YouTube Creator';
        const thumbVm = l.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel ||
            l.contentImage?.thumbnailViewModel;
        const thumb = thumbVm?.image?.sources?.slice(-1)[0]?.url || '';
        let videoCountText = 'Playlist';
        for (const overlay of (thumbVm?.overlays || [])) {
            const badges = overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges ||
                overlay?.thumbnailBottomOverlayViewModel?.badges || [];
            const txt = badges[0]?.thumbnailBadgeViewModel?.text;
            if (txt) { videoCountText = txt; break; }
        }
        return {
            type: 'playlist',
            id: l.contentId,
            index,
            title,
            uploader,
            durationStr: videoCountText,
            videoCountText,
            views: 'Playlist',
            thumbnail: thumb,
            url: `https://www.youtube.com/playlist?list=${l.contentId}`
        };
    }

    if (contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' || (!contentType && /^[a-zA-Z0-9_-]{11}$/.test(l.contentId))) {
        const thumbVm = l.contentImage?.thumbnailViewModel;
        const thumb = thumbVm?.image?.sources?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${l.contentId}/hqdefault.jpg`;
        let durationStr = 'LIVE';
        for (const overlay of (thumbVm?.overlays || [])) {
            const badges = overlay?.thumbnailBottomOverlayViewModel?.badges ||
                overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
            const txt = badges[0]?.thumbnailBadgeViewModel?.text;
            if (txt) { durationStr = txt; break; }
        }
        const row0 = rows[0]?.metadataParts?.map(p => p.text?.content).filter(Boolean) || [];
        const row1 = rows[1]?.metadataParts?.map(p => p.text?.content).filter(Boolean) || [];
        const isMembersOnly = rows.some((r) => hasMembersOnlyBadge(r?.badges));
        const avatarA11y = meta?.image?.decoratedAvatarViewModel?.a11yLabel || '';
        const avatarUploader = avatarA11y.replace(/^Go to channel\s+/i, '').trim();
        const resolvedFallbackUploader = fallbackUploader || avatarUploader || 'YouTube Creator';

        // In playlist lockups row0 often contains only views ("9.1M views") or upload age ("4 years ago")
        const isMetaPart = (t) => /views?|watching/i.test(t) || /^(?:streamed\s+)?\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago$/i.test(t.trim());
        const looksLikeMetaOnly = row0.length > 0 && row0.every(isMetaPart) && row1.length === 0;
        const uploader = looksLikeMetaOnly ? resolvedFallbackUploader : (row0[0] || resolvedFallbackUploader);
        const views = looksLikeMetaOnly
            ? row0.join(' • ')
            : (row1[0] || row0[1] || (isMembersOnly ? 'Members only' : 'N/A'));

        return {
            type: 'video',
            id: l.contentId,
            index,
            title,
            uploader,
            durationStr,
            views,
            isMembersOnly,
            thumbnail: thumb,
            url: `https://www.youtube.com/watch?v=${l.contentId}`
        };
    }

    return null;
}

function parseInnerTubeItemsList(items, startIndex = 1, fallbackUploader = '') {
    const results = [];
    let nextContinuationToken = null;
    let currIdx = startIndex;

    for (const item of items) {
        if (!item || typeof item !== 'object') continue;

        const cont = getContinuationToken(item);
        if (cont) {
            nextContinuationToken = cont;
            continue;
        }

        if (item.videoRenderer || item.playlistVideoRenderer) {
            const parsed = parseVideoRenderer(item.videoRenderer || item.playlistVideoRenderer, currIdx++);
            if (parsed) results.push(parsed);
        } else if (item.playlistRenderer) {
            const parsed = parsePlaylistRenderer(item.playlistRenderer, currIdx++);
            if (parsed) results.push(parsed);
        } else if (item.lockupViewModel) {
            const parsed = parseLockupViewModel(item.lockupViewModel, currIdx++, fallbackUploader);
            if (parsed) results.push(parsed);
        } else if (item.playlistVideoListRenderer?.contents) {
            const sub = parseInnerTubeItemsList(item.playlistVideoListRenderer.contents, currIdx, fallbackUploader);
            results.push(...sub.results);
            currIdx += sub.results.length;
            if (sub.nextContinuationToken) nextContinuationToken = sub.nextContinuationToken;
        } else if (item.shelfRenderer?.content) {
            const shelfItems = item.shelfRenderer.content.verticalListRenderer?.items ||
                item.shelfRenderer.content.horizontalListRenderer?.items || [];
            const sub = parseInnerTubeItemsList(shelfItems, currIdx, fallbackUploader);
            results.push(...sub.results);
            currIdx += sub.results.length;
            if (sub.nextContinuationToken) nextContinuationToken = sub.nextContinuationToken;
        }
    }

    return { results, nextContinuationToken };
}

function parseInnerTubeSections(sections, startIndex = 1, fallbackUploader = '') {
    const results = [];
    let nextContinuationToken = null;
    let currIdx = startIndex;

    for (const section of sections) {
        const sectionCont = getContinuationToken(section);
        if (sectionCont) {
            nextContinuationToken = sectionCont;
            continue;
        }

        const items = section.itemSectionRenderer?.contents || [];
        const parsed = parseInnerTubeItemsList(items, currIdx, fallbackUploader);
        results.push(...parsed.results);
        currIdx += parsed.results.length;
        if (parsed.nextContinuationToken) {
            nextContinuationToken = parsed.nextContinuationToken;
        }
    }
    return { results, nextContinuationToken };
}

function postInnerTube(apiPath, payload, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const postData = JSON.stringify(payload);
        const req = https.request({
            hostname: 'www.youtube.com',
            path: apiPath,
            method: 'POST',
            rejectUnauthorized: false,
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData),
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
                'Referer': 'https://www.youtube.com/'
            }
        }, (res) => {
            let rawData = '';
            res.on('data', chunk => rawData += chunk);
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

async function searchInnerTube(query, page = 1, pageSize = 20) {
    const isNextPage = page > 1;
    const cachedToken = isNextPage ? continuationTokenCache.get(query) : null;
    const client = {
        clientName: 'WEB',
        clientVersion: '2.20240101.00.00',
        hl: 'en',
        gl: 'US'
    };

    const payload = isNextPage && cachedToken
        ? { context: { client }, continuation: cachedToken }
        : { context: { client }, query };

    const json = await postInnerTube('/youtubei/v1/search', payload);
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
        continuationTokenCache.set(query, nextToken);
    }

    return {
        success: true,
        results,
        hasMore: !!nextToken || results.length >= 10,
        page
    };
}

async function browseInnerTubePlaylist(playlistId, page = 1, pageSize = 20) {
    const cacheKey = `playlist:${playlistId}`;
    const isNextPage = page > 1;
    const cachedToken = isNextPage ? continuationTokenCache.get(cacheKey) : null;
    const client = {
        clientName: 'WEB',
        clientVersion: '2.20240101.00.00',
        hl: 'en',
        gl: 'US'
    };

    const payload = isNextPage && cachedToken
        ? { context: { client }, continuation: cachedToken }
        : { context: { client }, browseId: `VL${playlistId}` };

    const json = await postInnerTube('/youtubei/v1/browse', payload, 10000);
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
        hasMore: !!nextToken,
        page,
        isPlaylistView: true,
        playlistId,
        playlistTitle
    };
}

/**
 * Searches YouTube for queries (including playlists) or browses a playlist URL
 */
async function searchYouTube(query, page = 1, pageSize = 20) {
    if (!query || !query.trim()) return { success: true, results: [], hasMore: false, page };

    const trimmed = query.trim();
    const playlistId = extractPlaylistId(trimmed);

    if (playlistId) {
        try {
            const plRes = await browseInnerTubePlaylist(playlistId, page, pageSize);
            if (plRes && plRes.success && plRes.results && plRes.results.length > 0) {
                return plRes;
            }
        } catch (plErr) {
            console.warn('InnerTube playlist browse fallback triggered:', plErr.message);
        }
    } else {
        try {
            const innerTubeRes = await searchInnerTube(trimmed, page, pageSize);
            if (innerTubeRes && innerTubeRes.success && innerTubeRes.results && innerTubeRes.results.length > 0) {
                return innerTubeRes;
            }
        } catch (innerTubeErr) {
            console.warn('InnerTube search fallback triggered:', innerTubeErr.message);
        }
    }

    // Fallback to yt-dlp if direct InnerTube fails
    const cookieArgs = await getYtCookieArgs();
    return new Promise((resolve) => {
        const isVideoId = /^[a-zA-Z0-9_-]{11}$/.test(trimmed);
        let searchArg = trimmed;
        let paginationArgs = [];

        if (playlistId) {
            const startIndex = (page - 1) * pageSize + 1;
            const endIndex = page * pageSize;
            paginationArgs = ['--playlist-start', String(startIndex), '--playlist-end', String(endIndex)];
        } else if (!trimmed.startsWith('http') && !isVideoId) {
            const startIndex = (page - 1) * pageSize + 1;
            const endIndex = page * pageSize;
            searchArg = `ytsearch200:${trimmed}`;
            paginationArgs = ['--playlist-start', String(startIndex), '--playlist-end', String(endIndex)];
        }

        const args = [
            ...getExtractorArgs(),
            ...cookieArgs,
            '--dump-single-json',
            '--flat-playlist',
            '--skip-download',
            '--no-warnings',
            ...paginationArgs,
            searchArg
        ];

        execFile(YT_DLP_PATH, args, { maxBuffer: 1024 * 1024 * 30 }, (error, stdout, stderr) => {
            if (error) {
                console.error('Search fallback error:', stderr || error.message);
                const classified = classifyYtDlpError(stderr || error.message);
                return resolve({
                    success: false,
                    error: classified.title,
                    errorDetail: classified.detail,
                    errorCode: classified.code,
                    results: [],
                    hasMore: false,
                    page
                });
            }

            try {
                const data = JSON.parse(stdout);
                const rawEntries = data.entries || (Array.isArray(data) ? data : [data]);
                const results = rawEntries.filter(Boolean).map((e, idx) => {
                    const videoId = e.id;
                    const durationSec = e.duration || 0;
                    const durStr = durationSec
                        ? `${Math.floor(durationSec / 60)}:${String(Math.floor(durationSec % 60)).padStart(2, '0')}`
                        : 'LIVE';

                    let viewsStr = 'N/A';
                    if (e.view_count) {
                        const v = e.view_count;
                        viewsStr = v >= 1e6 ? `${(v / 1e6).toFixed(1)}M views` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K views` : `${v} views`;
                    }

                    const thumb = e.thumbnail || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
                    const videoUrl = e.url && e.url.startsWith('http') ? e.url : `https://www.youtube.com/watch?v=${videoId}`;

                    return {
                        id: videoId,
                        index: (page - 1) * pageSize + idx + 1,
                        title: e.title || 'YouTube Video',
                        uploader: e.uploader || e.channel || 'YouTube Creator',
                        duration: durationSec,
                        durationStr: durStr,
                        views: viewsStr,
                        isMembersOnly: e.availability === 'subscriber_only',
                        thumbnail: thumb,
                        url: videoUrl
                    };
                });

                resolve({
                    success: true,
                    results,
                    hasMore: results.length >= pageSize,
                    page
                });
            } catch (parseErr) {
                console.error('Parse error:', parseErr);
                resolve({ success: false, error: 'Failed to parse YouTube results', results: [], hasMore: false, page });
            }
        });
    });
}

const { formatProxiedStreamUrl } = require('../network/localStreamProxy');
const { formatBytes } = require('./p2p/p2pUtils');

function normalizeBaseLanguage(lang) {
    if (!lang || typeof lang !== 'string') return '';
    return lang.trim().toLowerCase().split(/[-_]/)[0];
}

function isDirectHttpFormat(f) {
    if (!f || !f.url) return false;
    if (!f.protocol) return true;
    return f.protocol === 'http' || f.protocol === 'https';
}

function isDubbedTrack(f) {
    const note = String(f?.format_note || '').toLowerCase();
    if (/\bdubbed\b/.test(note)) return true;
    return typeof f?.language_preference === 'number' && f.language_preference < 0;
}

function scoreAudioTrack(f, videoLang) {
    let score = 0;
    const note = String(f.format_note || '').toLowerCase();
    const videoBase = normalizeBaseLanguage(videoLang);
    const trackBase = normalizeBaseLanguage(f.language);

    if (/\boriginal\b/.test(note)) score += 1000;
    if (/\bdefault\b/.test(note)) score += 400;
    if (videoBase && trackBase && videoBase === trackBase) score += 600;
    if (typeof f.language_preference === 'number') score += f.language_preference * 50;
    if (isDubbedTrack(f)) score -= 2000;

    if (f.ext === 'webm' || f.ext === 'm4a') score += 30;
    if (f.filesize || f.filesize_approx) score += 10;
    score += Math.min(Number(f.abr || f.tbr || 0), 512) / 10;

    return score;
}

/**
 * Selects the best original-language audio-only stream from yt-dlp formats JSON,
 * avoiding auto-dubbed foreign audio tracks on multi-language YouTube videos.
 */
function pickBestAudioFormat(formats = [], videoLang = '') {
    const audioOnly = formats.filter(
        (f) => f && f.url && f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')
    );
    if (audioOnly.length === 0) return null;

    const directCandidates = audioOnly.filter(isDirectHttpFormat);
    const pool = directCandidates.length > 0
        ? directCandidates
        : audioOnly.filter((f) => !f.protocol || f.protocol.startsWith('http'));
    const candidates = pool.length > 0 ? pool : audioOnly;

    let best = candidates[0];
    let bestScore = scoreAudioTrack(best, videoLang);
    for (let i = 1; i < candidates.length; i++) {
        const s = scoreAudioTrack(candidates[i], videoLang);
        if (s > bestScore) {
            best = candidates[i];
            bestScore = s;
        }
    }
    return best;
}

/**
 * Selects a progressive muxed format at `height` only if it is direct HTTP and
 * not a dubbed foreign-language track (otherwise callers fall back to adaptive video + original audio).
 */
function pickBestMuxedFormat(formats = [], height, videoLang = '') {
    const videoBase = normalizeBaseLanguage(videoLang);
    const muxed = formats.filter((mf) => {
        if (
            !mf ||
            mf.height !== height ||
            !mf.vcodec ||
            mf.vcodec === 'none' ||
            !mf.acodec ||
            mf.acodec === 'none' ||
            !isDirectHttpFormat(mf) ||
            isDubbedTrack(mf)
        ) {
            return false;
        }
        const trackBase = normalizeBaseLanguage(mf.language);
        const note = String(mf.format_note || '');
        const explicitlyOriginal = /\boriginal\b/i.test(note) || (typeof mf.language_preference === 'number' && mf.language_preference > 0);
        if (videoBase && trackBase && trackBase !== videoBase && !explicitlyOriginal) {
            return false;
        }
        return true;
    });
    if (muxed.length === 0) return null;

    let best = muxed[0];
    let bestScore = scoreAudioTrack(best, videoLang);
    for (let i = 1; i < muxed.length; i++) {
        const s = scoreAudioTrack(muxed[i], videoLang);
        if (s > bestScore) {
            best = muxed[i];
            bestScore = s;
        }
    }
    return best;
}

const langDisplayNames = typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'language' })
    : null;

function formatAudioTrackLabel(f, videoLang = '', isDefault = false) {
    const rawLang = f?.language || (isDefault ? videoLang : '');
    const base = normalizeBaseLanguage(rawLang);
    let name = '';
    if (base && langDisplayNames) {
        try {
            name = langDisplayNames.of(rawLang) || langDisplayNames.of(base) || '';
        } catch (_) {}
    }
    if (!name) {
        name = rawLang ? rawLang.toUpperCase() : 'Original';
    }
    const note = String(f?.format_note || '');
    const isOrig = /\boriginal\b/i.test(note) ||
        (typeof f?.language_preference === 'number' && f.language_preference > 0) ||
        (base && base === normalizeBaseLanguage(videoLang) && !isDubbedTrack(f)) ||
        isDefault;
    return isOrig && name !== 'Original' ? `${name} (Original)` : name;
}

/**
 * Extracts one best audio stream per available language track so the player UI
 * can let the user switch dubbed/original audio languages seamlessly.
 */
function extractAudioTracks(formats = [], videoLang = '', bestAudio = null) {
    const audioOnly = formats.filter(
        (f) => f && f.url && f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')
    );
    if (audioOnly.length === 0) return [];

    const directCandidates = audioOnly.filter(isDirectHttpFormat);
    const pool = directCandidates.length > 0
        ? directCandidates
        : audioOnly.filter((f) => !f.protocol || f.protocol.startsWith('http'));
    const candidates = pool.length > 0 ? pool : audioOnly;

    const byLang = new Map();
    for (const f of candidates) {
        const key = normalizeBaseLanguage(f.language) || 'default';
        const existing = byLang.get(key);
        if (!existing || scoreAudioTrack(f, videoLang) > scoreAudioTrack(existing, videoLang)) {
            byLang.set(key, f);
        }
    }

    const defaultKey = bestAudio ? (normalizeBaseLanguage(bestAudio.language) || 'default') : null;
    const tracks = Array.from(byLang.entries()).map(([key, f]) => {
        const isDefault = defaultKey ? key === defaultKey : f === bestAudio;
        return {
            key,
            language: f.language || videoLang || '',
            label: formatAudioTrackLabel(f, videoLang, isDefault),
            isDefault,
            isDubbed: isDubbedTrack(f),
            abr: f.abr || f.tbr || 0,
            audioUrl: formatProxiedStreamUrl(f.url)
        };
    });

    tracks.sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.label.localeCompare(b.label);
    });

    return tracks;
}

/**
 * Dynamically queries YouTube for all supported video resolutions and audio formats with exact file sizes
 */
async function getVideoFormats(url) {
    const cookieArgs = await getYtCookieArgs();
    return new Promise((resolve) => {
        const args = [
            ...getExtractorArgs(),
            ...cookieArgs,
            '--no-playlist',
            '-J',
            '--no-warnings',
            url
        ];

        execFile(YT_DLP_PATH, args, { maxBuffer: 15 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                const classified = classifyYtDlpError(stderr || err.message);
                return resolve({
                    success: false,
                    error: classified.title,
                    errorDetail: classified.detail,
                    errorCode: classified.code,
                    resolutions: [
                        { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
                        { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
                        { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
                        { height: 360, quality: '360p', label: '360p', sizeStr: '' },
                        { height: 0, quality: 'MP3', label: 'Audio MP3', sizeStr: '' }
                    ]
                });
            }

            try {
                const json = JSON.parse(stdout);
                const formats = json.formats || [];
                const videoLang = json.language || '';
                const videoFormats = formats.filter(f => f.vcodec && f.vcodec !== 'none' && f.protocol && f.protocol.startsWith('http') && f.height >= 144);
                const heights = [...new Set(videoFormats.map(f => f.height).filter(Boolean))].sort((a, b) => b - a);

                const bestAudio = pickBestAudioFormat(formats, videoLang);
                const audioSize = bestAudio ? (bestAudio.filesize || bestAudio.filesize_approx) : null;
                const audioStreamUrl = bestAudio?.url ? formatProxiedStreamUrl(bestAudio.url) : null;
                const audioTracks = extractAudioTracks(formats, videoLang, bestAudio);

                const resolutions = heights.map(h => {
                    let label = `${h}p`;
                    let quality = `${h}p`;
                    if (h >= 2160) { label = '4K (2160p)'; quality = '2160p'; }
                    else if (h >= 1440) { label = '2K (1440p)'; quality = '1440p'; }
                    else if (h === 1080) { label = '1080p Full HD'; quality = '1080p'; }
                    else if (h === 720) { label = '720p HD'; quality = '720p'; }
                    else if (h === 480) { label = '480p SD'; quality = '480p'; }
                    else if (h === 360) { label = '360p'; quality = '360p'; }
                    else if (h === 240) { label = '240p'; quality = '240p'; }
                    else if (h === 144) { label = '144p'; quality = '144p'; }

                    const matching = videoFormats.filter(f => f.height === h);
                    const f = matching.find(vf => vf.filesize || vf.filesize_approx) || matching[0];
                    const sizeBytes = f ? (f.filesize || f.filesize_approx) : null;
                    const sizeStr = sizeBytes ? formatBytes(sizeBytes) : '';

                    // Check for single progressive muxed MP4 format at this height (original language only)
                    const muxedAtHeight = pickBestMuxedFormat(formats, h, videoLang);
                    const videoOnlyMatching = matching.filter(vf => !vf.acodec || vf.acodec === 'none');
                    const adaptiveFmt = (videoOnlyMatching.find(vf => vf.url && (vf.ext === 'webm' || vf.ext === 'mp4')) || videoOnlyMatching[0]) || null;
                    const videoFmt = adaptiveFmt || matching.find(vf => vf.url && (vf.ext === 'webm' || vf.ext === 'mp4')) || matching[0];

                    return {
                        height: h,
                        quality,
                        label,
                        sizeBytes,
                        sizeStr,
                        fps: f?.fps,
                        streamUrl: muxedAtHeight?.url ? formatProxiedStreamUrl(muxedAtHeight.url) : (videoFmt?.url ? formatProxiedStreamUrl(videoFmt.url) : null),
                        adaptiveStreamUrl: adaptiveFmt?.url ? formatProxiedStreamUrl(adaptiveFmt.url) : null,
                        audioUrl: muxedAtHeight ? null : audioStreamUrl
                    };
                });

                // Add Audio MP3 option
                resolutions.push({
                    height: 0,
                    quality: 'MP3',
                    label: 'Audio MP3',
                    sizeBytes: audioSize,
                    sizeStr: audioSize ? formatBytes(audioSize) : '',
                    streamUrl: null,
                    audioUrl: audioStreamUrl
                });

                // Default playback to Best Quality (1080p Full HD if available, or highest resolution <= 1080p, or highest resolution overall)
                const defaultVideoRes = resolutions.find(r => r.height === 1080 && r.streamUrl)
                    || resolutions.find(r => r.height > 0 && r.height <= 1080 && r.streamUrl)
                    || resolutions.find(r => r.height > 0 && r.streamUrl);

                const initialStreamUrl = defaultVideoRes ? defaultVideoRes.streamUrl : null;
                const initialAudioUrl = defaultVideoRes ? defaultVideoRes.audioUrl : audioStreamUrl;

                resolve({
                    success: true,
                    title: json.title,
                    thumbnail: json.thumbnail,
                    duration: json.duration,
                    resolutions,
                    audioTracks,
                    streamUrl: initialStreamUrl,
                    audioUrl: initialAudioUrl
                });
            } catch (parseErr) {
                resolve({ success: false, error: parseErr.message, resolutions: [] });
            }
        });
    });
}

/**
 * Resolves direct media stream URL for HTML5 player with dynamic resolution selection
 */
async function getStreamUrl(url, quality = 'auto') {
    const cookieArgs = await getYtCookieArgs();
    return new Promise((resolve) => {
        // DASH adaptive (bestvideo+bestaudio) for 1080p+ support; WebM (VP9) preferred, MP4 fallback, then muxed fallback
        let formatFilter = 'bestvideo[ext=webm]+bestaudio[ext=webm]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/22/18/best';
        const heightMatch = String(quality).match(/(\d+)/);
        if (heightMatch) {
            const h = parseInt(heightMatch[1], 10);
            formatFilter = `bestvideo[height<=${h}][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${h}]+bestaudio/best[height<=${h}][ext=mp4]/best[height<=${h}]/22/18/best`;
        }

        const args = [
            ...getExtractorArgs(),
            ...cookieArgs,
            '--no-playlist',
            '--no-warnings',
            '-g',
            '-f', formatFilter,
            url
        ];
        execFile(YT_DLP_PATH, args, (error, stdout, stderr) => {
            if (error) {
                const fallbackArgs = [...getExtractorArgs(), ...cookieArgs, '-g', '-f', 'best', url];
                execFile(YT_DLP_PATH, fallbackArgs, (err2, stdout2, stderr2) => {
                    if (err2) {
                        const classified = classifyYtDlpError(stderr2 || stderr || err2.message || error.message);
                        return resolve({
                            success: false,
                            error: classified.title,
                            errorDetail: classified.detail,
                            errorCode: classified.code
                        });
                    }
                    const lines = stdout2.trim().split('\n').filter(Boolean);
                    const streamUrl = lines[0];
                    resolve({ success: true, streamUrl: formatProxiedStreamUrl(streamUrl), audioUrl: null, quality });
                });
                return;
            }
            const lines = stdout.trim().split('\n').filter(Boolean);
            const streamUrl = lines[0];
            const audioUrl = lines.length > 1 ? lines[1] : null;
            resolve({
                success: true,
                streamUrl: formatProxiedStreamUrl(streamUrl),
                audioUrl: audioUrl ? formatProxiedStreamUrl(audioUrl) : null,
                quality
            });
        });
    });
}

module.exports = {
    searchYouTube,
    getStreamUrl,
    getVideoFormats,
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks
};
