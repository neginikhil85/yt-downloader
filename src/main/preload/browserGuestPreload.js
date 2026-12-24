// ==========================================================================
// Research Browser <webview> guest preload entry
//
// Why `webFrame.executeJavaScript` + `sendSync` is required here:
// 1) Ghostery's default preload calls `ipcRenderer.invoke()` (async). By the
//    time the IPC round-trip finishes, YouTube's inline bootstrap has already
//    cached unpatched `window.fetch`, `XMLHttpRequest`, and `JSON.parse`, so
//    all uBlock/Ghostery ad-pruning scriptlets miss mid-roll / player JSON.
// 2) Plain `(0, eval)(code)` inside the preload is blocked by YouTube's
//    Content-Security-Policy (`require-trusted-types-for 'script'`, no
//    `'unsafe-eval'`), silently throwing EvalError on every scriptlet.
//
// `ipcRenderer.sendSync` fetches the scriptlets synchronously before the page's
// first `<script>` tag, and `webFrame.executeJavaScript` runs them through
// Blink's C++ WebLocalFrame::ExecuteScript, which bypasses page CSP / Trusted
// Types while executing immediately in the main world.
// ==========================================================================

const { ipcRenderer, webFrame } = require('electron');
const { CAPTCHA_FRAME_KEYWORDS } = require('../config/adblockBypass');
const { FIREFOX_UA } = require('../config/userAgents');

let adblockBypassed = false;

function isGoogleAuthHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return host === 'accounts.google.com' ||
        host === 'accounts.youtube.com' ||
        host === 'oauth2.googleapis.com';
}

function buildGoogleAuthFirefoxShim() {
    if (!isGoogleAuthHost(location.hostname)) return '';
    return `
        (function () {
            try {
                Object.defineProperty(Navigator.prototype, 'userAgent', {
                    configurable: true,
                    get: () => ${JSON.stringify(FIREFOX_UA)}
                });
                Object.defineProperty(Navigator.prototype, 'vendor', {
                    configurable: true,
                    get: () => ''
                });
                Object.defineProperty(Navigator.prototype, 'userAgentData', {
                    configurable: true,
                    get: () => undefined
                });
            } catch (_) {}
        })();
    `;
}

function buildChromeUserAgentDataShim() {
    const ua = String(navigator.userAgent || '');
    if (!ua.includes('Chrome/') || isGoogleAuthHost(location.hostname)) {
        return '';
    }
    const match = ua.match(/Chrome\/([0-9]+(?:\.[0-9]+)*)/);
    const fullVersion = match ? match[1] : '132.0.0.0';
    const major = fullVersion.split('.')[0];
    const isAndroid = ua.includes('Android');
    const isWin = ua.includes('Windows');
    const platform = isAndroid ? 'Android' : (isWin ? 'Windows' : (ua.includes('Macintosh') ? 'macOS' : 'Linux'));
    const mobile = isAndroid || ua.includes('Mobile');

    return `
        (function () {
            try {
                const brands = [
                    { brand: 'Not(A:Brand', version: '8' },
                    { brand: 'Chromium', version: ${JSON.stringify(major)} },
                    { brand: 'Google Chrome', version: ${JSON.stringify(major)} }
                ];
                const fullList = [
                    { brand: 'Not(A:Brand', version: '8.0.0.0' },
                    { brand: 'Chromium', version: ${JSON.stringify(fullVersion)} },
                    { brand: 'Google Chrome', version: ${JSON.stringify(fullVersion)} }
                ];
                const uaData = {
                    brands,
                    mobile: ${mobile},
                    platform: ${JSON.stringify(platform)},
                    toJSON() { return { brands: this.brands, mobile: this.mobile, platform: this.platform }; },
                    getHighEntropyValues(hints) {
                        const out = { brands, mobile: ${mobile}, platform: ${JSON.stringify(platform)} };
                        if (Array.isArray(hints)) {
                            if (hints.includes('fullVersionList')) out.fullVersionList = fullList;
                            if (hints.includes('uaFullVersion')) out.uaFullVersion = ${JSON.stringify(fullVersion)};
                            if (hints.includes('architecture')) out.architecture = ${isAndroid ? "'arm'" : "'x86'"};
                            if (hints.includes('bitness')) out.bitness = '64';
                            if (hints.includes('model')) out.model = '';
                            if (hints.includes('platformVersion')) out.platformVersion = ${isWin ? "'15.0.0'" : "'14.5.0'"};
                        }
                        return Promise.resolve(out);
                    }
                };
                Object.defineProperty(Navigator.prototype, 'userAgentData', {
                    configurable: true,
                    get: () => uaData
                });
            } catch (_) {}
        })();
    `;
}

try {
    if (
        typeof window !== 'undefined' &&
        location.href &&
        !location.href.startsWith('devtools://') &&
        location.href !== 'about:blank'
    ) {
        const uaShim = isGoogleAuthHost(location.hostname)
            ? buildGoogleAuthFirefoxShim()
            : buildChromeUserAgentDataShim();
        if (uaShim && webFrame && typeof webFrame.executeJavaScript === 'function') {
            webFrame.executeJavaScript(uaShim, true);
        }

        if (window === window.top) {
            const payload = ipcRenderer.sendSync('adblock:get-sync-cosmetics', location.href);
            adblockBypassed = Boolean(payload && payload.disabled);
            if (!adblockBypassed && payload && Array.isArray(payload.scripts) && payload.scripts.length > 0) {
                const combined = payload.scripts
                    .map((s, idx) => `try {\n${s}\n} catch (err) { console.warn('[AdblockPreload] scriptlet#${idx}:', err && err.message ? err.message : err); }`)
                    .join('\n;\n');

                if (webFrame && typeof webFrame.executeJavaScript === 'function') {
                    webFrame.executeJavaScript(combined, true);
                }
            }
        }
    }
} catch (err) {
    console.warn('[AdblockPreload] Init error:', err && err.message ? err.message : err);
}

// Keep Ghostery's DOMMonitor active for dynamic CSS / element hiding on non-bypassed sites
const currentHrefLower = String(location.href || '').toLowerCase();
const isCaptchaFrame = CAPTCHA_FRAME_KEYWORDS.some((kw) => currentHrefLower.includes(kw));
if (!adblockBypassed && !isCaptchaFrame) {
    try {
        require('@ghostery/adblocker-electron-preload');
    } catch (_) {}
}

require('./webstoreCompat.js');
