import { DEFAULT_DESKTOP_UA } from '../../../data/userAgents.js';
import { ListenerGroup } from '../../../core/domUtils.js';
import { isHomeUrl, isAddonsUrl } from '../urlUtils.js';
import { trackTabVisit } from './tabModel.js';
import {
    injectLinkHandler,
    injectWebstoreHelper,
    handleWebstoreInstallSignal
} from './webviewScripts.js';

function resolveInitialUserAgent(url, quickTools) {
    const isGoogleAuth = url.includes('accounts.google.com') ||
        url.includes('accounts.youtube.com') ||
        url.includes('oauth2.googleapis.com');
    const isStore = url.includes('chromewebstore.google.com') || url.includes('chrome.google.com');
    if (isGoogleAuth || isStore) return DEFAULT_DESKTOP_UA;
    return quickTools ? quickTools.getUserAgent() : DEFAULT_DESKTOP_UA;
}

export function createWebviewElement({ tabData, initialUrl, container, quickTools }) {
    const webview = document.createElement('webview');
    webview.id = `webview-${tabData.id}`;
    webview.setAttribute('partition', tabData.partition || 'persist:main');
    webview.setAttribute('allowpopups', 'true');
    webview.setAttribute('useragent', resolveInitialUserAgent(initialUrl, quickTools));
    webview.className = 'browser-webview';

    const internal = isHomeUrl(initialUrl) || isAddonsUrl(initialUrl);
    webview.src = internal ? 'about:blank' : initialUrl;

    container.appendChild(webview);
    tabData.webviewEl = webview;
    return webview;
}

export function bindWebviewEvents(tabData, callbacks) {
    const {
        isActiveTab,
        tabBarView,
        quickTools,
        findInPage,
        urlInput,
        onLoadingChanged,
        onControlsUpdated,
        onSyncUrlInput,
        onPageVisited,
        onCreateTab
    } = callbacks;

    const wv = tabData.webviewEl;
    const listeners = new ListenerGroup();
    const isInternalPage = () => isHomeUrl(tabData.url) || isAddonsUrl(tabData.url);

    listeners.listen(wv, 'did-start-loading', () => {
        if (isInternalPage()) return;
        tabData.loading = true;
        tabBarView.setLoading(tabData, true);
        if (isActiveTab(tabData.id)) {
            onControlsUpdated();
            onLoadingChanged(true);
        }
    });

    const reportGuestEvent = (payload) => {
        window.electronAPI?.diagnosticsReport?.({
            source: 'webview',
            url: payload.url || tabData.url || '',
            ...payload
        })?.catch?.(() => {});
    };

    listeners.listen(wv, 'did-fail-load', (e) => {
        if (e && e.errorCode === -3) return;
        tabData.loading = false;
        tabBarView.setLoading(tabData, false);
        if (isActiveTab(tabData.id)) onLoadingChanged(false);
        reportGuestEvent({
            level: 'error',
            category: 'webview.did-fail-load',
            message: `Page load failed (${e?.errorCode ?? '?'}: ${e?.errorDescription || 'Unknown error'})`,
            detail: JSON.stringify({
                errorCode: e?.errorCode,
                errorDescription: e?.errorDescription,
                validatedURL: e?.validatedURL,
                isMainFrame: e?.isMainFrame
            }, null, 2),
            url: e?.validatedURL || tabData.url || ''
        });
    });

    listeners.listen(wv, 'render-process-gone', (e) => {
        const details = e?.details || {};
        reportGuestEvent({
            level: 'crash',
            category: 'webview.render-process-gone',
            message: `Browser tab process gone: ${details.reason || 'unknown'} (exit ${details.exitCode ?? '?'})`,
            detail: JSON.stringify(details, null, 2)
        });
    });

    listeners.listen(wv, 'crashed', () => {
        reportGuestEvent({
            level: 'crash',
            category: 'webview.crashed',
            message: 'Browser tab renderer crashed'
        });
    });

    listeners.listen(wv, 'unresponsive', () => {
        reportGuestEvent({
            level: 'warn',
            category: 'webview.unresponsive',
            message: 'Browser tab became unresponsive'
        });
    });

    listeners.listen(wv, 'dom-ready', () => {
        injectLinkHandler(wv);
    });

    listeners.listen(wv, 'did-stop-loading', () => {
        tabData.loading = false;
        tabBarView.setLoading(tabData, false);
        if (isActiveTab(tabData.id)) onLoadingChanged(false);

        const currentUrl = wv.getURL();
        if (currentUrl && currentUrl !== 'about:blank') {
            tabData.url = currentUrl;
            trackTabVisit(tabData, currentUrl);
            if (!isHomeUrl(currentUrl) && !isAddonsUrl(currentUrl)) {
                onPageVisited({ url: currentUrl, title: tabData.title, tabId: tabData.id });
            }
        }
        if (isActiveTab(tabData.id)) {
            onSyncUrlInput(false);
            onControlsUpdated();
        }
        if (quickTools) quickTools.applyInjections(wv);
        injectLinkHandler(wv);
        injectWebstoreHelper(wv, currentUrl);
    });

    listeners.listen(wv, 'did-navigate-in-page', (e) => {
        if (!e.url) return;
        tabData.url = e.url;
        trackTabVisit(tabData, e.url);
        if (isActiveTab(tabData.id) && urlInput && document.activeElement !== urlInput) {
            urlInput.value = e.url;
        }
        injectLinkHandler(wv);
        injectWebstoreHelper(wv, e.url);
        if (e.url !== 'about:blank' && !isHomeUrl(e.url) && !isAddonsUrl(e.url)) {
            onPageVisited({ url: e.url, title: tabData.title, tabId: tabData.id });
        }
    });

    listeners.listen(wv, 'console-message', async (e) => {
        const msg = e.message || '';
        if (msg.startsWith('[YT_BROWSER_OPEN_LINK]:')) {
            try {
                const payload = JSON.parse(msg.replace('[YT_BROWSER_OPEN_LINK]:', '').trim());
                if (payload?.url) onCreateTab(payload.url, payload.activate !== false);
            } catch (err) {
                console.warn('[WebviewHost] Open link error:', err);
            }
            return;
        }
        if (msg.startsWith('[YT_BROWSER_INSTALL_EXTENSION]:')) {
            const extId = msg.replace('[YT_BROWSER_INSTALL_EXTENSION]:', '').trim();
            await handleWebstoreInstallSignal(wv, extId);
            return;
        }
        if (e.level === 3 || (e.level === 2 && /adblock|preload|youtube|scriptlet|cors|csp|typeerror|referenceerror|media|chunk|blocked/i.test(msg))) {
            reportGuestEvent({
                level: e.level === 3 ? 'error' : 'warn',
                category: 'webview.console',
                message: msg,
                detail: e.sourceId ? `${e.sourceId}:${e.line}` : '',
                url: e.sourceId || tabData.url || ''
            });
        }
    });

    listeners.listen(wv, 'page-title-updated', (e) => {
        tabData.title = e.title || 'Untitled';
        tabBarView.setTitle(tabData, tabData.title);
        if (tabData.url && tabData.url !== 'about:blank' && !isHomeUrl(tabData.url) && !isAddonsUrl(tabData.url)) {
            onPageVisited({ url: tabData.url, title: tabData.title, tabId: tabData.id });
        }
    });

    listeners.listen(wv, 'page-favicon-updated', () => tabBarView.refreshFavicon(tabData));
    listeners.listen(wv, 'media-started-playing', () => tabBarView.setAudioPlaying(tabData, true));
    listeners.listen(wv, 'media-paused', () => tabBarView.setAudioPlaying(tabData, false));

    listeners.listen(wv, 'new-window', (e) => {
        e.preventDefault();
        if (e.url) onCreateTab(e.url, e.disposition !== 'background-tab');
    });

    listeners.listen(wv, 'found-in-page', (e) => {
        if (findInPage && e.result) findInPage.handleFoundInPageResult(e.result);
    });

    tabData.disposeWebview = () => listeners.dispose();
    return () => listeners.dispose();
}
