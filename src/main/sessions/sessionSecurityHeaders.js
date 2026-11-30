const { CHROME_MAJOR, DESKTOP_UA, FIREFOX_UA } = require('../config/userAgents');

const CLIENT_HINT_HEADERS = [
    'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-ch-ua-model',
    'Sec-Ch-Ua', 'Sec-Ch-Ua-Mobile', 'Sec-Ch-Ua-Platform', 'Sec-Ch-Ua-Model'
];

function isGoogleAuthUrl(url) {
    return url.includes('accounts.google.com') ||
        url.includes('accounts.youtube.com') ||
        url.includes('oauth2.googleapis.com');
}

function isWebStoreUrl(url) {
    return url.includes('chromewebstore.google.com') || url.includes('chrome.google.com');
}

function isYoutubeMediaUrl(url) {
    return url.includes('youtube.com') ||
        url.includes('youtube-nocookie.com') ||
        url.includes('googlevideo.com');
}

function sanitizeUserAgentHeader(headers) {
    if (!headers['User-Agent']) return;
    headers['User-Agent'] = headers['User-Agent']
        .replace(/Electron\/[0-9.]+\s?/g, '')
        .replace(/(?:yt-downloader-pro|bruno)\/[0-9.]+\s?/gi, '');
}

function applyGoogleAuthSpoofing(headers) {
    headers['User-Agent'] = FIREFOX_UA;
    for (const key of CLIENT_HINT_HEADERS) {
        delete headers[key];
    }
}

function applyWebStoreClientHints(headers) {
    const uaHeader = headers['User-Agent'] || '';
    const isWin = uaHeader.includes('Windows');
    const isMac = uaHeader.includes('Macintosh') || (process.platform === 'darwin' && !isWin);
    headers['sec-ch-ua'] = `"Not(A:Brand";v="8", "Chromium";v="${CHROME_MAJOR}", "Google Chrome";v="${CHROME_MAJOR}"`;
    headers['sec-ch-ua-mobile'] = uaHeader.includes('Mobile') ? '?1' : '?0';
    headers['sec-ch-ua-platform'] = isWin ? '"Windows"' : (isMac ? '"macOS"' : '"Linux"');
}

function applyYoutubeEmbedHeaders(details) {
    const url = details.url || '';
    if (!url.includes('youtube.com') && !url.includes('youtube-nocookie.com')) return;
    if (!details.responseHeaders) return;
    for (const key of Object.keys(details.responseHeaders)) {
        const lower = key.toLowerCase();
        if (
            lower === 'x-frame-options' ||
            lower === 'content-security-policy' ||
            lower === 'content-security-policy-report-only'
        ) {
            delete details.responseHeaders[key];
        }
    }
}

function setupSessionSecurity(sess, { ownHeadersReceived = true } = {}) {
    sess.setUserAgent(DESKTOP_UA);

    if (typeof sess.setCertificateVerifyProc === 'function') {
        sess.setCertificateVerifyProc((request, callback) => callback(0));
    }

    sess.webRequest.onBeforeSendHeaders((details, callback) => {
        const url = details.url || '';
        const headers = details.requestHeaders;
        const googleAuth = isGoogleAuthUrl(url);

        sanitizeUserAgentHeader(headers);
        if (googleAuth) applyGoogleAuthSpoofing(headers);
        if (isYoutubeMediaUrl(url)) {
            headers['Referer'] = 'https://www.youtube.com/';
            headers['Origin'] = 'https://www.youtube.com';
        }
        if (isWebStoreUrl(url) && !googleAuth) {
            applyWebStoreClientHints(headers);
        }

        callback({ requestHeaders: headers });
    });

    if (ownHeadersReceived) {
        sess.webRequest.onHeadersReceived((details, callback) => {
            applyYoutubeEmbedHeaders(details);
            callback({ responseHeaders: details.responseHeaders });
        });
    }
}

module.exports = {
    setupSessionSecurity,
    applyYoutubeEmbedHeaders
};
