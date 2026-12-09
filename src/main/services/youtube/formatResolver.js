const { execFile } = require('child_process');
const { YT_DLP_PATH } = require('../../config/paths');
const { getExtractorArgs } = require('../../config/ytDlpConfig');
const { formatProxiedStreamUrl } = require('../../network/localStreamProxy');
const { formatBytes } = require('../p2p/p2pUtils');
const { classifyYtDlpError } = require('../ytdlpErrors');
const { getYtCookieArgs } = require('./accounts/accountStore');
const {
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks
} = require('./audioTrackScorer');

function formatResolutionMeta(h, w = 0) {
    const isLandscape = w > h;
    if (h >= 2160 || (isLandscape && w >= 3500 && h <= 2160)) return { label: '4K (2160p)', quality: '2160p', tierHeight: 2160 };
    if (h >= 1440 || (isLandscape && w >= 2500 && h <= 1440)) return { label: '2K (1440p)', quality: '1440p', tierHeight: 1440 };
    if (h === 1080 || (isLandscape && w >= 1880 && h <= 1080)) return { label: '1080p Full HD', quality: '1080p', tierHeight: 1080 };
    if (h === 720 || (isLandscape && w >= 1240 && h <= 720)) return { label: '720p HD', quality: '720p', tierHeight: 720 };
    if (h === 480 || (isLandscape && w >= 820 && h <= 480)) return { label: '480p SD', quality: '480p', tierHeight: 480 };
    if (h === 360 || (isLandscape && w >= 600 && h <= 360)) return { label: '360p', quality: '360p', tierHeight: 360 };
    if (h === 240 || (isLandscape && w >= 400 && h <= 240)) return { label: '240p', quality: '240p', tierHeight: 240 };
    if (h <= 160 && isLandscape) return { label: '144p', quality: '144p', tierHeight: 144 };
    return { label: `${h}p`, quality: `${h}p`, tierHeight: h };
}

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
                const videoFormats = formats.filter((f) => f.vcodec && f.vcodec !== 'none' && f.protocol && f.protocol.startsWith('http') && f.height >= 120);
                const heights = [...new Set(videoFormats.map((f) => f.height).filter(Boolean))].sort((a, b) => b - a);

                const bestAudio = pickBestAudioFormat(formats, videoLang);
                const audioSize = bestAudio ? (bestAudio.filesize || bestAudio.filesize_approx) : null;
                const audioStreamUrl = bestAudio?.url ? formatProxiedStreamUrl(bestAudio.url) : null;
                const audioTracks = extractAudioTracks(formats, videoLang, bestAudio);

                const seenQualities = new Set();
                const resolutions = [];

                for (const h of heights) {
                    const matching = videoFormats.filter((f) => f.height === h);
                    const f = matching.find((vf) => vf.filesize || vf.filesize_approx) || matching[0];
                    const { label, quality, tierHeight } = formatResolutionMeta(h, f?.width || 0);
                    if (seenQualities.has(quality)) continue;
                    seenQualities.add(quality);

                    const sizeBytes = f ? (f.filesize || f.filesize_approx) : null;
                    const sizeStr = sizeBytes ? formatBytes(sizeBytes) : '';

                    const muxedAtHeight = pickBestMuxedFormat(formats, h, videoLang);
                    const videoOnlyMatching = matching.filter((vf) => !vf.acodec || vf.acodec === 'none');
                    const adaptiveFmt = (videoOnlyMatching.find((vf) => vf.url && (vf.ext === 'webm' || vf.ext === 'mp4')) || videoOnlyMatching[0]) || null;
                    const videoFmt = adaptiveFmt || matching.find((vf) => vf.url && (vf.ext === 'webm' || vf.ext === 'mp4')) || matching[0];

                    resolutions.push({
                        height: tierHeight || h,
                        rawHeight: h,
                        quality,
                        label,
                        sizeBytes,
                        sizeStr,
                        fps: f?.fps,
                        streamUrl: muxedAtHeight?.url ? formatProxiedStreamUrl(muxedAtHeight.url) : (videoFmt?.url ? formatProxiedStreamUrl(videoFmt.url) : null),
                        adaptiveStreamUrl: adaptiveFmt?.url ? formatProxiedStreamUrl(adaptiveFmt.url) : null,
                        audioUrl: muxedAtHeight ? null : audioStreamUrl
                    });
                }

                resolutions.push({
                    height: 0,
                    quality: 'MP3',
                    label: 'Audio MP3',
                    sizeBytes: audioSize,
                    sizeStr: audioSize ? formatBytes(audioSize) : '',
                    streamUrl: null,
                    audioUrl: audioStreamUrl
                });

                const defaultVideoRes = resolutions.find((r) => r.height === 1080 && r.streamUrl)
                    || resolutions.find((r) => r.height > 0 && r.height <= 1080 && r.streamUrl)
                    || resolutions.find((r) => r.height > 0 && r.streamUrl);

                resolve({
                    success: true,
                    title: json.title,
                    thumbnail: json.thumbnail,
                    duration: json.duration,
                    resolutions,
                    audioTracks,
                    streamUrl: defaultVideoRes ? defaultVideoRes.streamUrl : null,
                    audioUrl: defaultVideoRes ? defaultVideoRes.audioUrl : audioStreamUrl
                });
            } catch (parseErr) {
                resolve({ success: false, error: parseErr.message, resolutions: [] });
            }
        });
    });
}

async function getStreamUrl(url, quality = 'auto') {
    const cookieArgs = await getYtCookieArgs();
    return new Promise((resolve) => {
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
                    resolve({ success: true, streamUrl: formatProxiedStreamUrl(lines[0]), audioUrl: null, quality });
                });
                return;
            }
            const lines = stdout.trim().split('\n').filter(Boolean);
            resolve({
                success: true,
                streamUrl: formatProxiedStreamUrl(lines[0]),
                audioUrl: lines.length > 1 ? formatProxiedStreamUrl(lines[1]) : null,
                quality
            });
        });
    });
}

module.exports = {
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks,
    getVideoFormats,
    getStreamUrl
};