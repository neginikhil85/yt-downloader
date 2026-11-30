// ==========================================================================
// YT Studio Pro — Multi-Tab Lifecycle Coordinator
// Delegates view rendering to TabBarView, guest hosting to webviewHost,
// and extensibility (e.g. future Fire Tab) to TabLifecyclePipeline.
// ==========================================================================

import { isHomeUrl, isAddonsUrl, parseUrl, getSearchEngineConfig } from './urlUtils.js';
import { createTabModel, trackTabVisit } from './tabs/tabModel.js';
import { TabLifecyclePipeline } from './tabs/tabLifecycleHooks.js';
import { TabBarView } from './tabs/tabBarView.js';
import { createWebviewElement, bindWebviewEvents } from './tabs/webviewHost.js';

export class TabController {
    constructor({
        tabsContainer,
        webviewsContainer,
        homeDashboard,
        addonsDashboard,
        urlInput,
        btnBack,
        btnForward,
        quickTools,
        findInPage,
        onTabChanged,
        onOpenAddonsDashboard,
        onLoadingChanged,
        onPageVisited
    }) {
        this.tabsContainer = tabsContainer;
        this.webviewsContainer = webviewsContainer;
        this.homeDashboard = homeDashboard;
        this.addonsDashboard = addonsDashboard;
        this.urlInput = urlInput;
        this.btnBack = btnBack;
        this.btnForward = btnForward;
        this.quickTools = quickTools;
        this.findInPage = findInPage;
        this.onTabChanged = onTabChanged || (() => {});
        this.onOpenAddonsDashboard = onOpenAddonsDashboard || (() => {});
        this.onLoadingChanged = onLoadingChanged || (() => {});
        this.onPageVisited = onPageVisited || (() => {});

        this.tabs = [];
        this.closedTabs = [];
        this.activeTabId = null;
        this.tabIdCounter = 1;

        this.lifecycle = new TabLifecyclePipeline();
        this.tabBarView = new TabBarView({
            container: this.tabsContainer,
            onSelectTab: (id) => this.switchTab(id),
            onCloseTab: (id) => this.closeTab(id),
            onToggleAudio: (id) => this.toggleTabAudio(id)
        });

        if (window.electronAPI?.onBrowserOpenTab) {
            window.electronAPI.onBrowserOpenTab((payload) => {
                if (!payload?.url) return;
                const active = this.getActiveTab();
                const inheritFire = Boolean(active?.meta?.isFireEnabled);
                this.createTab(
                    payload.url,
                    payload.activate !== false,
                    inheritFire ? { meta: { isFireEnabled: true } } : {}
                );
            });
        }
    }

    registerLifecycleHook(stage, fn) {
        return this.lifecycle.register(stage, fn);
    }

    registerTabAction(providerFn) {
        this.tabBarView.registerTabAction(providerFn);
    }

    _searchEngineForTab(tabOrMeta) {
        const isFire = Boolean(tabOrMeta?.meta ? tabOrMeta.meta.isFireEnabled : tabOrMeta?.isFireEnabled);
        return isFire ? 'duckduckgo' : 'google';
    }

    _mountGuestWebview(tabData, initialUrl) {
        createWebviewElement({
            tabData,
            initialUrl,
            container: this.webviewsContainer,
            quickTools: this.quickTools
        });

        bindWebviewEvents(tabData, {
            isActiveTab: (id) => id === this.activeTabId,
            tabBarView: this.tabBarView,
            quickTools: this.quickTools,
            findInPage: this.findInPage,
            urlInput: this.urlInput,
            onLoadingChanged: (loading, opts) => this.onLoadingChanged(loading, opts),
            onControlsUpdated: () => this.updateControlsState(),
            onSyncUrlInput: (force) => this.syncUrlInput(force),
            onPageVisited: (visit) => {
                if (!tabData.meta?.isFireEnabled) this.onPageVisited(visit);
            },
            onCreateTab: (url, shouldActivate) => this.createTab(
                url,
                shouldActivate,
                tabData.meta?.isFireEnabled ? { meta: { isFireEnabled: true } } : {}
            )
        });
    }

    createTab(initialUrl = 'about:home', activate = true, options = {}) {
        const tabId = `tab-${this.tabIdCounter++}`;
        const searchEngine = this._searchEngineForTab(options.meta);
        let finalUrl = parseUrl(initialUrl, { searchEngine });
        if (isAddonsUrl(initialUrl)) finalUrl = 'about:addons';

        const isHome = isHomeUrl(finalUrl);
        const isAddons = isAddonsUrl(finalUrl);

        let defaultTitle = options.meta?.isFireEnabled ? 'Fire Tab' : 'New Tab';
        if (isAddons) defaultTitle = 'Add-ons & Themes';
        else if (!isHome) defaultTitle = 'Loading...';

        const createContext = {
            id: tabId,
            url: isAddons ? 'about:addons' : (isHome ? 'about:home' : finalUrl),
            title: defaultTitle,
            loading: !isHome && !isAddons,
            partition: options.partition || 'persist:main',
            meta: options.meta || {}
        };

        this.lifecycle.runSync('beforeCreate', createContext);
        const tabData = createTabModel(createContext);

        this._mountGuestWebview(tabData, finalUrl);
        this.tabBarView.mountTab(tabData);
        this.tabs.push(tabData);

        this.lifecycle.runSync('created', tabData);
        if (activate) this.switchTab(tabId);
        return tabData;
    }

    replaceTabWebview(tabId, { partition }) {
        const tab = this.tabs.find((t) => t.id === tabId);
        if (!tab) return null;

        tab.disposeWebview?.();
        tab.webviewEl?.remove();
        tab.partition = partition || 'persist:main';

        const internal = isHomeUrl(tab.url) || isAddonsUrl(tab.url);
        tab.loading = !internal;
        this.tabBarView.setLoading(tab, tab.loading);

        this._mountGuestWebview(tab, tab.url);

        if (this.activeTabId === tab.id) {
            tab.webviewEl?.classList.add('active');
            this._syncInternalViewsForUrl(tab.url, tab);
            this.updateControlsState();
            this.onLoadingChanged(tab.loading, { instant: true });
            this.onTabChanged(tab);
        }
        return tab;
    }

    toggleTabAudio(tabId) {
        const tab = this.tabs.find((t) => t.id === tabId);
        if (!tab?.webviewEl?.setAudioMuted) return;
        tab.isAudioMuted = !tab.isAudioMuted;
        tab.webviewEl.setAudioMuted(tab.isAudioMuted);
        this.tabBarView.syncAudioMuteIcon(tab);
    }

    _syncInternalViewsForUrl(url, tab = this.getActiveTab()) {
        const placeholder = getSearchEngineConfig(this._searchEngineForTab(tab)).placeholder;
        if (isAddonsUrl(url)) {
            if (this.homeDashboard) this.homeDashboard.style.display = 'none';
            if (this.addonsDashboard) this.addonsDashboard.style.display = 'flex';
            if (this.urlInput) {
                this.urlInput.value = 'about:addons';
                this.urlInput.placeholder = placeholder;
            }
            this.onOpenAddonsDashboard();
            return;
        }
        if (isHomeUrl(url)) {
            if (this.homeDashboard) this.homeDashboard.style.display = 'flex';
            if (this.addonsDashboard) this.addonsDashboard.style.display = 'none';
            if (this.urlInput) {
                this.urlInput.value = '';
                this.urlInput.placeholder = placeholder;
            }
            return;
        }
        if (this.homeDashboard) this.homeDashboard.style.display = 'none';
        if (this.addonsDashboard) this.addonsDashboard.style.display = 'none';
        if (this.urlInput) {
            this.urlInput.value = url;
            this.urlInput.placeholder = placeholder;
        }
    }

    switchTab(tabId) {
        if (!tabId) return;
        this.activeTabId = tabId;

        for (const t of this.tabs) {
            const isActive = t.id === tabId;
            t.tabEl?.classList.toggle('active', isActive);
            t.webviewEl?.classList.toggle('active', isActive);
        }

        const activeTab = this.tabs.find((t) => t.id === tabId);
        if (!activeTab) return;

        this._syncInternalViewsForUrl(activeTab.url, activeTab);
        this.updateControlsState();
        this.onLoadingChanged(!!activeTab.loading, { instant: true });
        this.tabBarView.scrollIntoView(activeTab);
        this.onTabChanged(activeTab);
    }

    reopenClosedTab() {
        const last = this.closedTabs.pop();
        if (last) this.createTab(last.url, true);
        return !!last;
    }

    selectRelativeTab(delta) {
        if (this.tabs.length < 2) return;
        const index = this.tabs.findIndex((t) => t.id === this.activeTabId);
        const next = (index + delta + this.tabs.length) % this.tabs.length;
        this.switchTab(this.tabs[next].id);
    }

    async closeTab(tabId) {
        const index = this.tabs.findIndex((t) => t.id === tabId);
        if (index === -1) return;

        const targetTab = this.tabs[index];
        if (targetTab._closing) return;
        targetTab._closing = true;

        const proceed = await this.lifecycle.runAsync('beforeClose', targetTab);
        if (proceed === false) {
            targetTab._closing = false;
            return;
        }

        const currentIdx = this.tabs.findIndex((t) => t.id === tabId);
        if (currentIdx === -1) return;
        const [removedTab] = this.tabs.splice(currentIdx, 1);

        if (
            !removedTab.meta?.skipClosedHistory &&
            removedTab.url &&
            !isHomeUrl(removedTab.url) &&
            !isAddonsUrl(removedTab.url)
        ) {
            this.closedTabs.push({ url: removedTab.url, title: removedTab.title, index: currentIdx });
            if (this.closedTabs.length > 25) this.closedTabs.shift();
        }

        removedTab.disposeWebview?.();
        removedTab.tabEl?.remove();
        removedTab.webviewEl?.remove();

        await this.lifecycle.runAsync('afterClose', removedTab);

        if (this.tabs.length === 0) {
            this.createTab('about:home', true);
            return;
        }

        if (this.activeTabId === tabId) {
            const nextTab = this.tabs[Math.min(currentIdx, this.tabs.length - 1)];
            if (nextTab) this.switchTab(nextTab.id);
        }
    }

    syncUrlInput(force = true) {
        if (!this.urlInput) return;
        if (!force && document.activeElement === this.urlInput) return;
        const activeTab = this.getActiveTab();
        if (!activeTab) return;

        const placeholder = getSearchEngineConfig(this._searchEngineForTab(activeTab)).placeholder;
        this.urlInput.placeholder = placeholder;

        if (isAddonsUrl(activeTab.url)) {
            this.urlInput.value = 'about:addons';
        } else if (isHomeUrl(activeTab.url)) {
            this.urlInput.value = '';
        } else {
            this.urlInput.value = activeTab.url;
        }
    }

    navigateActiveTab(inputUrl) {
        const activeTab = this.getActiveTab();
        if (!activeTab) return;

        const searchEngine = this._searchEngineForTab(activeTab);
        const target = parseUrl(inputUrl, { searchEngine });
        activeTab.url = target;

        if (isAddonsUrl(target)) {
            activeTab.url = 'about:addons';
            activeTab.title = 'Add-ons & Themes';
            this._syncInternalViewsForUrl('about:addons', activeTab);
            this.tabBarView.setTitle(activeTab, activeTab.title);
            this.tabBarView.refreshFavicon(activeTab);
            if (activeTab.webviewEl && activeTab.webviewEl.src !== 'about:blank') {
                activeTab.webviewEl.src = 'about:blank';
            }
        } else if (isHomeUrl(target)) {
            activeTab.url = 'about:home';
            activeTab.title = activeTab.meta?.isFireEnabled ? 'Fire Tab' : 'New Tab';
            this._syncInternalViewsForUrl('about:home', activeTab);
            this.tabBarView.setTitle(activeTab, activeTab.title);
            this.tabBarView.refreshFavicon(activeTab);
            if (activeTab.webviewEl && activeTab.webviewEl.src !== 'about:blank') {
                activeTab.webviewEl.src = 'about:blank';
            }
        } else {
            this._syncInternalViewsForUrl(target, activeTab);
            trackTabVisit(activeTab, target);
            if (activeTab.webviewEl) activeTab.webviewEl.src = target;
            if (!activeTab.meta?.isFireEnabled) {
                this.onPageVisited({ url: target, title: activeTab.title || target, tabId: activeTab.id });
            }
        }

        this.updateControlsState();
        this.onTabChanged(activeTab);
    }

    updateControlsState() {
        const activeTab = this.getActiveTab();
        if (!activeTab?.webviewEl) return;

        try {
            if (this.btnBack) this.btnBack.disabled = !activeTab.webviewEl.canGoBack();
            if (this.btnForward) this.btnForward.disabled = !activeTab.webviewEl.canGoForward();
        } catch {
            if (this.btnBack) this.btnBack.disabled = true;
            if (this.btnForward) this.btnForward.disabled = true;
        }
    }

    getActiveTab() {
        return this.tabs.find((t) => t.id === this.activeTabId) || null;
    }

    getAllTabs() {
        return this.tabs;
    }
}