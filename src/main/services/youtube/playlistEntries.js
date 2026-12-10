const { execFile } = require('child_process');
const { YT_DLP_PATH } = require('../../config/paths');
const { getExtractorArgs } = require('../../config/ytDlpConfig');
const { getYtCookieArgs } = require('../youtubeCookies');
const { classifyYtDlpError } = require('../ytdlpErrors');

function toPlaylistEntry(entry, idx) {
    if (!entry || !entry.id) return null;
    return {
        index: entry.playlist_index || idx + 1,
        videoId: entry.id,
        title: entry.title || `Video ${idx + 1}`,
        url: `https://www.youtube.com/watch?v=${entry.id}`
    };
}

function parsePlaylistJson(stdout) {
    const data = JSON.parse(stdout);
    const rawEntries = Array.isArray(data.entries) ? data.entries : [];
    return {
        success: true,
        title: data.title || '',
        entries: rawEntries.map(toPlaylistEntry).filter(Boolean)
    };
}

/**
 * Lists every video of a playlist (flat, no download) so the renderer can
 * queue and control each item individually.
 */
async function listPlaylistEntries(url) {
    const cookieArgs = await getYtCookieArgs();
    const args = [
        ...getExtractorArgs(),
        ...cookieArgs,
        '--flat-playlist',
        '--dump-single-json',
        '--skip-download',
        '--no-warnings',
        url
    ];

    return new Promise((resolve) => {
        execFile(YT_DLP_PATH, args, { maxBuffer: 1024 * 1024 * 50, windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                const classified = classifyYtDlpError(stderr || error.message);
                return resolve({ success: false, error: classified.userMessage, entries: [] });
            }
            try {
                resolve(parsePlaylistJson(stdout));
            } catch (parseErr) {
                resolve({ success: false, error: 'Failed to parse playlist', entries: [] });
            }
        });
    });
}

module.exports = { listPlaylistEntries };
