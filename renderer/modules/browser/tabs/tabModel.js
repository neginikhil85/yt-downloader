export function createTabModel({
    id,
    url = 'about:home',
    title = 'New Tab',
    loading = false,
    partition = 'persist:main',
    meta = {}
}) {
    const model = {
        id,
        url,
        title,
        loading: !!loading,
        partition,
        canGoBack: false,
        canGoForward: false,
        isAudioMuted: false,
        visitedUrls: new Set(),
        visitedOrigins: new Set(),
        meta: {
            skipClosedHistory: false,
            ...meta
        },
        webviewEl: null,
        tabEl: null,
        disposeWebview: null
    };

    trackTabVisit(model, url);
    return model;
}

export function trackTabVisit(tab, url) {
    if (!tab || !url || typeof url !== 'string') return;
    if (url.startsWith('about:') || url.startsWith('chrome:') || url.startsWith('javascript:')) return;
    tab.visitedUrls.add(url);
    try {
        const parsed = new URL(url);
        if (/^https?:$/i.test(parsed.protocol)) {
            tab.visitedOrigins.add(parsed.origin);
        }
    } catch {
        // Ignore malformed URLs
    }
}
