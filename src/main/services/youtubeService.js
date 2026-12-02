const https = require('https');
const { execFile } = require('child_process');
const { YT_DLP_PATH } = require('../config/paths');
const { getExtractorArgs } = require('../config/ytDlpConfig');

// In-memory cache for search pagination continuation tokens: query -> token
const continuationTokenCache = new Map();

function parseVideoRenderer(v, index = 0) {
    if (!v || !v.videoId) return null;
    const title = v.title?.runs?.map(r => r.text).join('') || v.title?.simpleText || 'YouTube Video';
    const uploader = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || 'YouTube Creator';
    const views = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || 'N/A';
    const durationStr = v.lengthText?.simpleText || 'LIVE';
    const thumb = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
    return {
        id: v.videoId,
        index,
        title,
        uploader,
        durationStr,
        views,
        thumbnail: thumb,
        url: `https://www.youtube.com/watch?v=${v.videoId}`
    };
}

function parseInnerTubeSections(sections, startIndex = 1) {
    const results = [];
    let nextContinuationToken = null;
    let currIdx = startIndex;

    for (const section of sections) {
        if (section.continuationItemRenderer) {
            nextContinuationToken = section.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || null;
            continue;
        }

        const items = section.itemSectionRenderer?.contents || [];
        for (const item of items) {
            if (item.videoRenderer) {
                const parsed = parseVideoRenderer(item.videoRenderer, currIdx++);
                if (parsed) results.push(parsed);
            } else if (item.shelfRenderer?.content?.verticalListRenderer?.items) {
                for (const subItem of item.shelfRenderer.content.verticalListRenderer.items) {
                    if (subItem.videoRenderer) {
                        const parsed = parseVideoRenderer(subItem.videoRenderer, currIdx++);
                        if (parsed) results.push(parsed);
                    }
                }
            } else if (item.continuationItemRenderer) {
                nextContinuationToken = item.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || null;
            }
        }
    }
    return { results, nextContinuationToken };
}

function searchInnerTube(query, page = 1, pageSize = 20) {
    return new Promise((resolve, reject) => {
        const isNextPage = page > 1;
        const cachedToken = isNextPage ? continuationTokenCache.get(query) : null;

        const payload = isNextPage && cachedToken
            ? {
                context: {
                    client: {
                        clientName: 'WEB',
                        clientVersion: '2.20240101.00.00',
                        hl: 'en',
                        gl: 'US'
                    }
                },
                continuation: cachedToken
            }
            : {
                context: {
                    client: {
                        clientName: 'WEB',
                        clientVersion: '2.20240101.00.00',
                        hl: 'en',
                        gl: 'US'
                    }
                },
                query: query
            };

        const postData = JSON.stringify(payload);

        const req = https.request({
            hostname: 'www.youtube.com',
            path: '/youtubei/v1/search',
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
                    const json = JSON.parse(rawData);
                    let sections = [];
                    let results = [];
                    let nextToken = null;

                    if (isNextPage && cachedToken) {
                        const continuationItems = json.onResponseReceivedCommands?.[0]?.appendContinuationItemsAction?.continuationItems || [];
                        const parsed = parseInnerTubeSections(continuationItems, (page - 1) * pageSize + 1);
                        results = parsed.results;
                        nextToken = parsed.nextContinuationToken;
                    } else {
                        sections = json.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
                        const parsed = parseInnerTubeSections(sections, 1);
                        results = parsed.results;
                        nextToken = parsed.nextContinuationToken;
                    }

                    if (nextToken) {
                        continuationTokenCache.set(query, nextToken);
                    }

                    resolve({
                        success: true,
                        results,
                        hasMore: !!nextToken || results.length >= 10,
                        page
                    });
                } catch (parseErr) {
                    reject(parseErr);
                }
            });
        });

        req.on('error', reject);
        req.setTimeout(8000, () => {
            req.destroy(new Error('InnerTube search timeout'));
        });
        req.write(postData);
        req.end();
    });
}

/**
 * Searches YouTube for queries with fast InnerTube API and yt-dlp fallback
 */
async function searchYouTube(query, page = 1, pageSize = 20) {
    if (!query || !query.trim()) return { success: true, results: [], hasMore: false, page };

    const trimmed = query.trim();

    try {
        const innerTubeRes = await searchInnerTube(trimmed, page, pageSize);
        if (innerTubeRes && innerTubeRes.success && innerTubeRes.results && innerTubeRes.results.length > 0) {
            return innerTubeRes;
        }
    } catch (innerTubeErr) {
        console.warn('InnerTube search fallback triggered:', innerTubeErr.message);
    }

    // Fallback to yt-dlp if direct InnerTube fails
    return new Promise((resolve) => {
        const isVideoId = /^[a-zA-Z0-9_-]{11}$/.test(trimmed);
        let searchArg = trimmed;
        let paginationArgs = [];

        if (!trimmed.startsWith('http') && !isVideoId) {
            const startIndex = (page - 1) * pageSize + 1;
            const endIndex = page * pageSize;
            searchArg = `ytsearch200:${trimmed}`;
            paginationArgs = ['--playlist-start', String(startIndex), '--playlist-end', String(endIndex)];
        }

        const args = [
            ...getExtractorArgs(),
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
                return resolve({ success: false, error: error.message, results: [], hasMore: false, page });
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
function getVideoFormats(url) {
    return new Promise((resolve) => {
        const args = [
            ...getExtractorArgs(),
            '--no-playlist',
            '-J',
            '--no-warnings',
            url
        ];

        execFile(YT_DLP_PATH, args, { maxBuffer: 15 * 1024 * 1024 }, (err, stdout) => {
            if (err) {
                return resolve({
                    success: false,
                    error: err.message,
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
function getStreamUrl(url, quality = 'auto') {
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
            '--no-playlist',
            '--no-warnings',
            '-g',
            '-f', formatFilter,
            url
        ];
        execFile(YT_DLP_PATH, args, (error, stdout) => {
            if (error) {
                const fallbackArgs = [...getExtractorArgs(), '-g', '-f', 'best', url];
                execFile(YT_DLP_PATH, fallbackArgs, (err2, stdout2) => {
                    if (err2) return resolve({ success: false, error: err2.message });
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
