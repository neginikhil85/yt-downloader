// ==========================================================================
// YouTube Quickfix Scriptlet (uBlock Origin quick-fixes.txt port)
//
// Why this is needed alongside `assets/adblock-engine.bin`:
// Ghostery's compiled asset snapshot has the 2024 `trusted-json-edit-xhr-request`
// rules (Scripts 9-12) which only hook XMLHttpRequest. YouTube now sends
// `/youtubei/v1/player` via `fetch()` (`JSON.stringify`), so we patch
// `JSON.stringify` and guard GVS backoff recovery safely across SPA transitions.
// ==========================================================================

const UBO_YOUTUBE_QUICKFIX_2026 = `
(function () {
    if (window.__uboYtQuickFix2026) return;
    window.__uboYtQuickFix2026 = true;

    // uBlock Origin quick-fixes.txt lines 32-37: trusted-edit-inbound-object on JSON.stringify
    const origStringify = JSON.stringify;
    JSON.stringify = new Proxy(origStringify, {
        apply(target, thisArg, args) {
            try {
                const obj = args && args[0];
                if (obj && typeof obj === 'object' && obj.attestationRequest && obj.context && obj.context.client) {
                    const ua = String(obj.context.client.userAgent || '');
                    if (ua.includes('channel') && obj.context.client.clientName === 'WEB') {
                        obj.context.client.clientScreen = 'CHANNEL';
                    }
                    if (ua.includes('lactmilli')) {
                        obj.params = '8AUB';
                    }
                    if (ua.includes('yahi')) {
                        obj.params = 'YAHI';
                    }
                    if (ua.includes('instream') && obj.playbackContext && obj.playbackContext.contentPlaybackContext) {
                        obj.playbackContext.contentPlaybackContext.adPlaybackContext = { adType: 'AD_TYPE_INSTREAM' };
                    }
                    if (/channel|lactmilli|instream/.test(ua) && obj.playbackContext && obj.playbackContext.contentPlaybackContext) {
                        obj.playbackContext.contentPlaybackContext.lactMilliseconds = String(Date.now());
                    }
                    if (/adunit|channel|lactmilli|instream|inline|yahi|eafg/.test(ua) && obj.playbackContext && obj.playbackContext.contentPlaybackContext) {
                        const ref = String(obj.playbackContext.contentPlaybackContext.referer || '');
                        obj.playbackContext.contentPlaybackContext.referer = ref.replace(/(?:#reloadxhr)?$/, '#reloadxhr');
                    }
                }
            } catch (_) {}
            return Reflect.apply(target, thisArg, args);
        }
    });

    // Skip TV layout and non-viewer origins
    if (location.href.startsWith('https://www.youtube.com/tv#/')) return;
    const host = location.hostname.toLowerCase();
    if (host === 'studio.youtube.com' || host === 'upload.youtube.com' || host === 'accounts.youtube.com') return;

    const TOKENS = ['channel', 'lactmilli', 'inline', 'yahi'];
    const STALL_GRACE_MS = 2500;

    let reloadTriggered = false;
    let remainingTokens = TOKENS;
    let baseUa = null;
    let lastVideoId = null;
    let stallTimer = null;
    let checkQueued = false;

    const getUrlVideoId = () => {
        try {
            const url = new URL(window.location.href);
            if (url.pathname.startsWith('/watch')) return url.searchParams.get('v') || '';
            if (url.pathname.startsWith('/embed/')) return url.pathname.split('/')[2] || '';
        } catch (_) {}
        return '';
    };

    const isWatchOrEmbed = () => {
        const href = window.location.href;
        return href.includes('/watch?') || href.includes('/embed/');
    };

    const getBaseUa = () => {
        if (!baseUa) {
            const cur = window.ytcfg?.data_?.INNERTUBE_CONTEXT?.client?.userAgent;
            if (cur && typeof cur === 'string') baseUa = cur;
        }
        return baseUa;
    };

    const applyUaToken = (token) => {
        const orig = getBaseUa();
        if (!orig || !window.ytcfg?.data_?.INNERTUBE_CONTEXT?.client) return;
        if (token) {
            const m = orig.match?.(/Mozilla\\/5\\.0 \\([^)]+/)?.[0];
            window.ytcfg.data_.INNERTUBE_CONTEXT.client.userAgent = m ? orig.replace?.(m, m + '; ' + token) : orig;
        } else {
            window.ytcfg.data_.INNERTUBE_CONTEXT.client.userAgent = orig;
        }
    };

    const clearStallTimer = () => {
        if (stallTimer !== null) {
            clearTimeout(stallTimer);
            stallTimer = null;
        }
    };

    const resetForNavigation = (nextVideoId) => {
        clearStallTimer();
        reloadTriggered = false;
        remainingTokens = TOKENS;
        lastVideoId = nextVideoId || null;
        applyUaToken('');
    };

    const getPlayerState = () => {
        const player = document.getElementById('movie_player');
        return {
            player,
            response: player?.getPlayerResponse?.(),
            stats: player?.getStatsForNerds?.(),
            progress: player?.getProgressState?.(),
            buffer: player?.getPlayerStateObject?.()?.isBuffering
        };
    };

    const isStalledByGvs = (buffer, stats, list) =>
        Boolean(buffer && stats?.buffer_health_seconds === '0.00 s' && stats?.resolution === '0x0' && list.length > 0);

    const scheduleCheck = () => {
        if (checkQueued) return;
        checkQueued = true;
        setTimeout(() => {
            checkQueued = false;
            try { checkAndRecover(); } catch (_) {}
        }, 120);
    };

    const markStalled = () => {
        if (!isWatchOrEmbed()) return;
        const { player, response, stats, buffer } = getPlayerState();
        const urlVideoId = getUrlVideoId();
        const videoId = response?.videoDetails?.videoId;
        if (!player || !videoId || (urlVideoId && videoId !== urlVideoId)) return;
        if (!isStalledByGvs(buffer, stats, remainingTokens)) return;
        if (stallTimer !== null) return;

        // Wait for transient SPA buffering to finish before intervening so clicking
        // a video never triggers a premature loadVideoById() into a black screen.
        stallTimer = setTimeout(() => {
            stallTimer = null;
            try {
                const latest = getPlayerState();
                const latestUrlId = getUrlVideoId();
                const latestId = latest.response?.videoDetails?.videoId;
                if (!latest.player || !latestId || (latestUrlId && latestId !== latestUrlId)) return;
                if (!isStalledByGvs(latest.buffer, latest.stats, remainingTokens)) return;
                if (latest.response?.playbackTracking?.videostatsPlaybackUrl?.baseUrl?.includes?.('reloadxhr')) {
                    remainingTokens = remainingTokens.slice(1);
                }
                reloadTriggered = true;
                checkAndRecover();
            } catch (_) {}
        }, STALL_GRACE_MS);
    };

    const checkAndRecover = () => {
        if (
            window.ytInitialData?.topbar?.desktopTopbarRenderer?.logo?.topbarLogoRenderer?.iconImage?.iconType === 'YOUTUBE_PREMIUM_LOGO' ||
            document.getElementById('masthead')?.attributes?.['logo-type']?.value === 'YOUTUBE_PREMIUM_LOGO'
        ) {
            return;
        }

        if (!isWatchOrEmbed()) {
            if (lastVideoId !== null || reloadTriggered || remainingTokens !== TOKENS) {
                resetForNavigation(null);
            }
            return;
        }

        const urlVideoId = getUrlVideoId();
        if (urlVideoId && urlVideoId !== lastVideoId) {
            resetForNavigation(urlVideoId);
            return;
        }

        const { player, response, stats, progress, buffer } = getPlayerState();
        if (!player) return;

        const videoId = response?.videoDetails?.videoId;
        // Ignore stale playerResponse from the previous video during SPA transitions
        if (!videoId || (urlVideoId && videoId !== urlVideoId)) return;

        if (!isStalledByGvs(buffer, stats, remainingTokens)) {
            clearStallTimer();
        }

        const hasRemaining = Boolean(
            (progress && progress.duration > 0 && (progress.loaded < progress.duration || progress.duration - progress.current > 1)) ||
            response?.videoDetails?.isLive
        );
        if (!hasRemaining || !stats) return;

        if (!stats.debug_info?.startsWith?.('SSAP, AD')) {
            const params = new URLSearchParams(window.location.search);
            const startSeconds = response?.playerConfig?.playbackStartConfig?.startSeconds || parseInt(params.get('t'), 10) || 0;
            const errorScreen = response?.playabilityStatus?.errorScreen;
            const errorText = origStringify(
                errorScreen?.playerErrorMessageRenderer?.subreason?.runs ||
                errorScreen?.playerInterstitialRenderer?.content?.interstitialViewModel?.description?.commandRuns
            );

            if (
                response?.playabilityStatus?.status === 'UNPLAYABLE' &&
                !errorScreen?.playerErrorMessageRenderer?.playerCaptchaViewModel &&
                errorText?.includes?.('WEB_PAGE_TYPE_UNKNOWN') &&
                errorText?.includes?.('https://support.google.com/youtube/answer/3037019')
            ) {
                remainingTokens = remainingTokens.slice(1);
                applyUaToken(remainingTokens.length > 0 ? remainingTokens[0] : '');
                reloadTriggered = false;
                player.loadVideoById(videoId, startSeconds);
            } else if (remainingTokens.length === 0) {
                reloadTriggered = false;
                applyUaToken('');
            } else if (isStalledByGvs(buffer, stats, remainingTokens) && reloadTriggered) {
                applyUaToken(remainingTokens[0]);
                reloadTriggered = false;
                player.loadVideoById(videoId, startSeconds);
            }
            return;
        }

        if (progress && progress.duration > 0) {
            player.seekTo?.(progress.duration);
        }
    };

    const startObserver = () => {
        scheduleCheck();
        new MutationObserver(scheduleCheck).observe(document.documentElement || document, { childList: true, subtree: true });
    };

    document.addEventListener('yt-navigate-start', () => resetForNavigation(null));
    document.addEventListener('yt-navigate-finish', () => {
        resetForNavigation(getUrlVideoId());
        scheduleCheck();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    } else {
        startObserver();
    }

    window.Map.prototype.has = new Proxy(window.Map.prototype.has, {
        apply(target, thisArg, args) {
            if (args?.[0] === 'onSnackbarMessage' && !reloadTriggered) {
                markStalled();
            }
            return Reflect.apply(target, thisArg, args);
        }
    });

    window.Array.prototype.push = new Proxy(window.Array.prototype.push, {
        apply(target, thisArg, args) {
            const item = args?.[0];
            if (
                item &&
                typeof item === 'object' &&
                item.constructor?.name === 'Uint8Array' &&
                item.buffer?.byteLength === item.length &&
                (item.length === 105 || item.length === 104)
            ) {
                markStalled();
            }
            return Reflect.apply(target, thisArg, args);
        }
    });

    window.Promise.prototype.then = new Proxy(window.Promise.prototype.then, {
        apply(target, thisArg, args) {
            const fn = args?.[0];
            if (typeof fn === 'function' && fn.toString().includes('onAbnormalityDetected')) {
                args[0] = function () {};
            }
            return Reflect.apply(target, thisArg, args);
        }
    });
})();
`;

module.exports = { UBO_YOUTUBE_QUICKFIX_2026 };
