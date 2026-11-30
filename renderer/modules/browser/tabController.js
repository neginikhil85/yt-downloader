// ==========================================================================
// YT Studio Pro — Multi-Tab Lifecycle Coordinator
// Delegates view rendering to TabBarView, guest hosting to webviewHost,
// and extensibility (e.g. future Fire Tab) to TabLifecyclePipeline.
// ==========================================================================

import { isHomeUrl, isAddonsUrl, parseUrl } from './urlUtils.js';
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
                if (payload?.url) this.createTab(payload.url, payload.activate !== false);
            });
        }
    }

    registerLifecycleHook(stage, fn) {
        return this.lifecycle.register(stage, fn);
    }

    registerTabAction(providerFn) {
        this.tabBarView.registerTabAction(providerFn);
    }

    createTab(initialUrl = 'about:home', activate = true, options = {}) {
        const tabId = `tab-${this.tabIdCounter++}`;
        let finalUrl = parseUrl(initialUrl);
        if (isAddonsUrl(initialUrl)) finalUrl = 'about:addons';

        const isHome = isHomeUrl(finalUrl);
        const isAddons = isAddonsUrl(finalUrl);

        let defaultTitle = 'New Tab';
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

        createWebviewElement({
            tabData,
            initialUrl: finalUrl,
            container: this.webviewsContainer,
            quickTools: this.quickTools
        });

        this.tabBarView.mountTab(tabData);
        this.tabs.push(tabData);

        bindWebviewEvents(tabData, {
            isActiveTab: (id) => id === this.activeTabId,
            tabBarView: this.tabBarView,
            quickTools: this.quickTools,
            findInPage: this.findInPage,
            urlInput: this.urlInput,
            onLoadingChanged: (loading, opts) => this.onLoadingChanged(loading, opts),
            onControlsUpdated: () => this.updateControlsState(),
            onSyncUrlInput: (force) => this.syncUrlInput(force),
            onPageVisited: (visit) => this.onPageVisited(visit),
            onCreateTab: (url, shouldActivate) => this.createTab(url, shouldActivate)
        });

        this.lifecycle.runSync('created', tabData);
        if (activate) this.switchTab(tabId);
        return tabData;
    }

    toggleTabAudio(tabId) {
        const tab = this.tabs.find((t) => t.id === tabId);
        if (!tab?.webviewEl?.setAudioMuted) return;
        tab.isAudioMuted = !tab.isAudioMuted;
        tab.webviewEl.setAudioMuted(tab.isAudioMuted);
        this.tabBarView.syncAudioMuteIcon(tab);
    }

    _syncInternalViewsForUrl(url) {
        if (isAddonsUrl(url)) {
            if (this.homeDashboard) this.homeDashboard.style.display = 'none';
            if (this.addonsDashboard) this.addonsDashboard.style.display = 'flex';
            if (this.urlInput) {
                this.urlInput.value = 'about:addons';
                this.urlInput.placeholder = 'Search Google or enter address...';
            }
            this.onOpenAddonsDashboard();
            return;
        }
        if (isHomeUrl(url)) {
            if (this.homeDashboard) this.homeDashboard.style.display = 'flex';
            if (this.addonsDashboard) this.addonsDashboard.style.display = 'none';
            if (this.urlInput) {
                this.urlInput.value = '';
                this.urlInput.placeholder = 'Search Google or enter address...';
            }
            return;
        }
        if (this.homeDashboard) this.homeDashboard.style.display = 'none';
        if (this.addonsDashboard) this.addonsDashboard.style.display = 'none';
        if (this.urlInput) this.urlInput.value = url;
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

        this._syncInternalViewsForUrl(activeTab.url);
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

        if (isAddonsUrl(activeTab.url)) {
            this.urlInput.value = 'about:addons';
        } else if (isHomeUrl(activeTab.url)) {
            this.urlInput.value = '';
            this.urlInput.placeholder = 'Search Google or enter address...';
        } else {
            this.urlInput.value = activeTab.url;
        }
    }

    navigateActiveTab(inputUrl) {
        const activeTab = this.getActiveTab();
        if (!activeTab) return;

        const target = parseUrl(inputUrl);
        activeTab.url = target;

        if (isAddonsUrl(target)) {
            activeTab.url = 'about:addons';
            activeTab.title = 'Add-ons & Themes';
            this._syncInternalViewsForUrl('about:addons');
            this.tabBarView.setTitle(activeTab, activeTab.title);
            this.tabBarView.refreshFavicon(activeTab);
            if (activeTab.webviewEl && activeTab.webviewEl.src !== 'about:blank') {
                activeTab.webviewEl.src = 'about:blank';
            }
        } else if (isHomeUrl(target)) {
            activeTab.url = 'about:home';
            activeTab.title = 'New Tab';
            this._syncInternalViewsForUrl('about:home');
            this.tabBarView.setTitle(activeTab, activeTab.title);
            this.tabBarView.refreshFavicon(activeTab);
            if (activeTab.webviewEl && activeTab.webviewEl.src !== 'about:blank') {
                activeTab.webviewEl.src = 'about:blank';
            }
        } else {
            this._syncInternalViewsForUrl(target);
            trackTabVisit(activeTab, target);
            if (activeTab.webviewEl) activeTab.webviewEl.src = target;
            this.onPageVisited({ url: target, title: activeTab.title || target, tabId: activeTab.id });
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