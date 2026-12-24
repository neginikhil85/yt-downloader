const { CHROME_MAJOR, DESKTOP_UA, FIREFOX_UA } = require('../config/userAgents');
const { addLog } = require('../services/diagnostics/errorLogStore');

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

function setHeaderCaseInsensitive(headers, name, value) {
    const targetLower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === targetLower) {
            headers[key] = value;
            return;
        }
    }
    headers[name] = value;
}

function getHeaderCaseInsensitive(headers, name) {
    const targetLower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === targetLower) return headers[key];
    }
    return '';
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

function isGoogleVideoHost(url) {
    const parts = parseUrlParts(url);
    if (!parts) return false;
    return parts.host === 'googlevideo.com' || parts.host.endsWith('.googlevideo.com');
}

function shouldInjectYoutubeOrigin(details) {
    const url = details.url || '';
    if (isGoogleVideoHost(url)) return true;
    const type = details.resourceType || '';
    if (type === 'mainFrame' || type === 'subFrame') return false;
    return isYoutubeEmbedUrl(url);
}

function hasYoutubeOrigin(headers) {
    const rawOrigin = getHeaderCaseInsensitive(headers, 'Origin');
    const parts = parseUrlParts(rawOrigin);
    if (!parts) return false;
    const { host } = parts;
    return host === 'youtube.com' || host.endsWith('.youtube.com') ||
        host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
}

function sanitizeUserAgentHeader(headers) {
    const ua = getHeaderCaseInsensitive(headers, 'User-Agent');
    if (!ua) return;
    const cleaned = ua
        .replace(/Electron\/[0-9.]+\s?/g, '')
        .replace(/(?:yt-downloader-pro|bruno)\/[0-9.]+\s?/gi, '');
    setHeaderCaseInsensitive(headers, 'User-Agent', cleaned);
}

function applyGoogleAuthSpoofing(headers) {
    setHeaderCaseInsensitive(headers, 'User-Agent', FIREFOX_UA);
}

function applyClientHintsForUserAgent(headers) {
    const uaHeader = getHeaderCaseInsensitive(headers, 'User-Agent');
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

    setHeaderCaseInsensitive(headers, 'sec-ch-ua', `"Not(A:Brand";v="8", "Chromium";v="${major}", "Google Chrome";v="${major}"`);
    setHeaderCaseInsensitive(headers, 'sec-ch-ua-mobile', (uaHeader.includes('Mobile') || isAndroid) ? '?1' : '?0');
    setHeaderCaseInsensitive(headers, 'sec-ch-ua-platform', isAndroid
        ? '"Android"'
        : (isWin ? '"Windows"' : (isMac ? '"macOS"' : '"Linux"')));
}

function isYoutubeHost(url) {
    const parts = parseUrlParts(url);
    if (!parts) return false;
    const { host } = parts;
    return host === 'youtube.com' || host.endsWith('.youtube.com') ||
        host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
}

function stripRequireTrustedTypes(headerValue) {
    return String(headerValue || '')
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part && !/^require-trusted-types-for\b/i.test(part))
        .join('; ');
}

function relaxYoutubeTrustedTypesCsp(details) {
    if (!details.responseHeaders || !isYoutubeHost(details.url || '')) return;
    for (const key of Object.keys(details.responseHeaders)) {
        const lower = key.toLowerCase();
        if (lower !== 'content-security-policy' && lower !== 'content-security-policy-report-only') continue;
        const raw = details.responseHeaders[key];
        const values = Array.isArray(raw) ? raw : [raw];
        const cleaned = values
            .map(stripRequireTrustedTypes)
            .filter(Boolean);
        if (cleaned.length > 0) {
            details.responseHeaders[key] = cleaned;
        } else {
            delete details.responseHeaders[key];
        }
    }
}

function applyYoutubeEmbedHeaders(details) {
    if (!details.responseHeaders) return;
    if (isYoutubeEmbedUrl(details.url || '')) {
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
        return;
    }
    relaxYoutubeTrustedTypesCsp(details);
}

function setupSessionSecurity(sess, { ownHeadersReceived = true } = {}) {
    sess.setUserAgent(DESKTOP_UA);

    if (typeof sess.setCertificateVerifyProc === 'function') {
        sess.setCertificateVerifyProc((request, callback) => callback(0));
    }

    sess.webRequest.onBeforeSendHeaders((details, callback) => {
        const headers = details.requestHeaders || {};
        try {
            const url = details.url || '';
            const googleAuth = isGoogleAuthUrl(url);

            sanitizeUserAgentHeader(headers);
            if (googleAuth) {
                applyGoogleAuthSpoofing(headers);
            } else {
                applyClientHintsForUserAgent(headers);
            }
            if (shouldInjectYoutubeOrigin(details) && !hasYoutubeOrigin(headers)) {
                setHeaderCaseInsensitive(headers, 'Referer', 'https://www.youtube.com/');
                setHeaderCaseInsensitive(headers, 'Origin', 'https://www.youtube.com');
            }
        } catch (err) {
            addLog({
                level: 'error',
                source: 'network',
                category: 'headers.beforeSend',
                message: `Header hook error: ${err.message}`,
                detail: err.stack || '',
                url: details.url || ''
            });
        }

        callback({ requestHeaders: headers });
    });

    if (ownHeadersReceived) {
        sess.webRequest.onHeadersReceived((details, callback) => {
            try {
                applyYoutubeEmbedHeaders(details);
            } catch (err) {
                addLog({
                    level: 'error',
                    source: 'network',
                    category: 'headers.received',
                    message: `Response header hook error: ${err.message}`,
                    detail: err.stack || '',
                    url: details.url || ''
                });
            }
            callback({ responseHeaders: details.responseHeaders });
        });
    }

    attachNetworkDiagnostics(sess);
}

function attachNetworkDiagnostics(sess) {
    if (!sess?.webRequest) return;
    if (typeof sess.webRequest.onErrorOccurred === 'function') {
        sess.webRequest.onErrorOccurred({ urls: ['<all_urls>'] }, (details) => {
            const err = details.error || '';
            if (err === 'net::ERR_ABORTED' || err === 'net::ERR_BLOCKED_BY_CLIENT') return;
            addLog({
                level: 'error',
                source: 'network',
                category: `net.${details.resourceType || 'other'}`,
                message: `${err} (${details.resourceType || 'other'})`,
                detail: JSON.stringify({ error: err, resourceType: details.resourceType, statusLine: details.statusLine, method: details.method }, null, 2),
                url: details.url || ''
            });
        });
    }
    if (typeof sess.webRequest.onCompleted === 'function') {
        sess.webRequest.onCompleted({ urls: ['<all_urls>'] }, (details) => {
            if (!details || details.statusCode < 400) return;
            const type = details.resourceType || 'other';
            if (!['mainFrame', 'subFrame', 'xhr', 'script', 'media', 'fetch'].includes(type)) return;
            addLog({
                level: details.statusCode >= 500 ? 'error' : 'warn',
                source: 'network',
                category: `http.${details.statusCode}`,
                message: `HTTP ${details.statusCode} (${type})`,
                detail: JSON.stringify({ statusCode: details.statusCode, statusLine: details.statusLine, method: details.method, resourceType: type, fromCache: details.fromCache }, null, 2),
                url: details.url || ''
            });
        });
    }
}

module.exports = {
    setupSessionSecurity,
    applyYoutubeEmbedHeaders
};
