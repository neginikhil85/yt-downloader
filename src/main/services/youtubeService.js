const { execFile } = require('child_process');
const { YT_DLP_PATH } = require('../config/paths');
const { getExtractorArgs } = require('../config/ytDlpConfig');
const { getYtCookieArgs } = require('./youtubeCookies');
const { classifyYtDlpError } = require('./ytdlpErrors');
const { extractPlaylistId, extractVideoId } = require('./youtube/innerTubeParser');
const { searchInnerTube, browseInnerTubePlaylist } = require('./youtube/innerTubeClient');
const {
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks,
    getVideoFormats,
    getStreamUrl
} = require('./youtube/formatResolver');

/**
 * Searches YouTube for queries (including playlists) or browses a playlist/video URL
 */
async function searchYouTube(query, page = 1, pageSize = 20) {
    if (!query || !query.trim()) return { success: true, results: [], hasMore: false, page };

    const trimmed = query.trim();
    const playlistId = extractPlaylistId(trimmed);
    const directVideoId = !playlistId ? extractVideoId(trimmed) : null;

    if (playlistId) {
        try {
            const plRes = await browseInnerTubePlaylist(playlistId, page, pageSize);
            if (plRes && plRes.success && plRes.results && plRes.results.length > 0) {
                return plRes;
            }
        } catch (plErr) {
            console.warn('InnerTube playlist browse fallback triggered:', plErr.message);
        }
    } else if (!directVideoId) {
        try {
            const innerTubeRes = await searchInnerTube(trimmed, page, pageSize);
            if (innerTubeRes && innerTubeRes.success && innerTubeRes.results && innerTubeRes.results.length > 0) {
                return innerTubeRes;
            }
        } catch (innerTubeErr) {
            console.warn('InnerTube search fallback triggered:', innerTubeErr.message);
        }
    } else if (page > 1) {
        return { success: true, results: [], hasMore: false, page };
    }

    // Direct video URL resolution (supports Members-Only / Unlisted with cookies) or yt-dlp search fallback
    const cookieArgs = await getYtCookieArgs();
    return new Promise((resolve) => {
        let searchArg = directVideoId ? `https://www.youtube.com/watch?v=${directVideoId}` : trimmed;
        let paginationArgs = [];

        if (playlistId) {
            const startIndex = (page - 1) * pageSize + 1;
            const endIndex = page * pageSize;
            paginationArgs = ['--playlist-start', String(startIndex), '--playlist-end', String(endIndex)];
        } else if (!directVideoId && !trimmed.startsWith('http')) {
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
            '--ignore-no-formats-error',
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
                    const videoId = e.id || directVideoId;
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
                    const candidateUrl = e.webpage_url || e.original_url || e.url || '';
                    const isYoutubePageUrl = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(candidateUrl);
                    const videoUrl = isYoutubePageUrl
                        ? candidateUrl
                        : `https://www.youtube.com/watch?v=${videoId}`;

                    return {
                        type: 'video',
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

module.exports = {
    searchYouTube,
    getStreamUrl,
    getVideoFormats,
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks
};
