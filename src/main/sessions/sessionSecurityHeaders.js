const { CHROME_MAJOR, DESKTOP_UA, FIREFOX_UA } = require('../config/userAgents');

// NOTE: Never `delete` keys from `details.requestHeaders` inside `onBeforeSendHeaders`
// on Electron 34.5.8: `electron_api_web_request.cc` swaps `removed_headers` and
// `set_headers` when invoking `ContinueToSendHeaders`, so any removed header fails
// `request_.headers.GetHeader()` and triggers `NOTREACHED()` (SIGTRAP) on redirects.

function parseUrlParts(url) {
    try {
        const parsed = new URL(url);
        return { host: parsed.hostname.toLowerCase(), pathname: parsed.pathname || '' };
    } catch {
        return null;
    }
}

function isGoogleAuthUrl(url) {
    return url.includes('accounts.google.com') ||
        url.includes('accounts.youtube.com') ||
        url.includes('oauth2.googleapis.com');
}

function isYoutubeEmbedUrl(url) {
    const parts = parseUrlParts(url);
    if (!parts) return false;
    const { host, pathname } = parts;
    if (host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')) {
        return true;
    }
    return (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') &&
        pathname.startsWith('/embed/');
}

function isYoutubeMediaUrl(url) {
    const parts = parseUrlParts(url);
    if (!parts) return false;
    const { host } = parts;
    if (host === 'googlevideo.com' || host.endsWith('.googlevideo.com')) {
        return true;
    }
    return isYoutubeEmbedUrl(url);
}

function hasYoutubeOrigin(headers) {
    const rawOrigin = headers['Origin'] || headers['origin'] || '';
    const parts = parseUrlParts(rawOrigin);
    if (!parts) return false;
    const { host } = parts;
    return host === 'youtube.com' || host.endsWith('.youtube.com') ||
        host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
}

function sanitizeUserAgentHeader(headers) {
    if (!headers['User-Agent']) return;
    headers['User-Agent'] = headers['User-Agent']
        .replace(/Electron\/[0-9.]+\s?/g, '')
        .replace(/(?:yt-downloader-pro|bruno)\/[0-9.]+\s?/gi, '');
}

function applyGoogleAuthSpoofing(headers) {
    headers['User-Agent'] = FIREFOX_UA;
}

function applyClientHintsForUserAgent(headers) {
    const uaHeader = headers['User-Agent'] || '';
    const isNonChromeUa = uaHeader.includes('Firefox/') ||
        (uaHeader.includes('Safari/') && !uaHeader.includes('Chrome/'));

    if (isNonChromeUa) {
        return;
    }

    const isWin = uaHeader.includes('Windows');
    const isAndroid = uaHeader.includes('Android');
    const isMac = !isWin && !isAndroid && (uaHeader.includes('Macintosh') || process.platform === 'darwin');
    const chromeMatch = uaHeader.match(/Chrome\/([0-9]+)/);
    const major = chromeMatch ? chromeMatch[1] : CHROME_MAJOR;

    headers['sec-ch-ua'] = `"Not(A:Brand";v="8", "Chromium";v="${major}", "Google Chrome";v="${major}"`;
    headers['sec-ch-ua-mobile'] = (uaHeader.includes('Mobile') || isAndroid) ? '?1' : '?0';
    headers['sec-ch-ua-platform'] = isAndroid
        ? '"Android"'
        : (isWin ? '"Windows"' : (isMac ? '"macOS"' : '"Linux"'));
}

function applyYoutubeEmbedHeaders(details) {
    if (!isYoutubeEmbedUrl(details.url || '')) return;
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
        if (googleAuth) {
            applyGoogleAuthSpoofing(headers);
        } else {
            applyClientHintsForUserAgent(headers);
        }
        if (isYoutubeMediaUrl(url) && !hasYoutubeOrigin(headers)) {
            headers['Referer'] = 'https://www.youtube.com/';
            headers['Origin'] = 'https://www.youtube.com';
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
