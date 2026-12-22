// ==========================================================================
// YT Studio Pro — Research Browser Composition Root
// Composes domain controllers via PopoverRegistry, TabController, and EventBus
// ==========================================================================

import { PopoverRegistry } from '../../core/popoverRegistry.js';
import { appEvents } from '../../core/eventBus.js';
import { switchView } from '../navigation.js';
import { ThemeStudio } from './themes/themeStudio.js';
import { TopSitesController } from './topSitesController.js';
import { AddonsController } from './addonsController.js';
import { FindInPageController } from './findInPage.js';
import { QuickToolsController } from './quickToolsController.js';
import { TabController } from './tabController.js';
import { ExtensionsMenu } from './extensionsMenu.js';
import { createLoadingBar } from './loadingBar.js';
import { DownloadsPanel } from './downloadsPanel.js';
import { ShortcutsHelp, shortcutHint } from './shortcuts.js';
import { HistoryManager } from './historyManager.js';
import { BookmarksManager } from './bookmarksManager.js';
import { OmnibarSuggestions } from './omnibarSuggestions.js';
import { queryBrowserDom } from './chrome/browserDomRefs.js';
import { ZoomController } from './chrome/zoomController.js';
import { bindOmnibarAndToolbar } from './chrome/omnibarToolbar.js';
import { bindBrowserShortcuts } from './chrome/shortcutDispatcher.js';
import { FireTabController } from './features/fireTab/fireTabController.js';
import { initScreenSharePicker } from './features/screenShare/screenSharePicker.js';
import { DockedDevToolsPanel } from './devtools/dockedDevToolsPanel.js';

export function initBrowserManager() {
    initScreenSharePicker();

    const dom = queryBrowserDom();
    if (!dom.tabsContainer || !dom.webviewsContainer) return null;

    const loadingBar = createLoadingBar(dom.loadingBarEl);
    const popoverRegistry = new PopoverRegistry();

    const themeStudio = new ThemeStudio({
        browserPanel: dom.browserPanel,
        extThemesGrid: dom.addons.extThemesGrid,
        themeCatPills: dom.addons.themeCatPills
    });

    let tabController = null;
    let extensionsMenu = null;
    let toolbarActions = null;

    const topSites = new TopSitesController({
        pinnedBar: dom.pinnedBar,
        homeAppsGrid: dom.homeAppsGrid,
        ...dom.pinModal,
        homeBtnAddPin: dom.home.homeBtnAddPin,
        onNavigate: (url) => tabController?.navigateActiveTab(url),
        onCreateTab: (url, activate) => tabController?.createTab(url, activate)
    });

    const historyManager = popoverRegistry.register('history', new HistoryManager({
        ...dom.history,
        btnToggle: dom.toolbar.btnHistory,
        onNavigate: (url) => tabController?.navigateActiveTab(url),
        onCreateTab: (url, activate) => tabController?.createTab(url, activate),
        getRecentlyClosed: () => tabController ? tabController.closedTabs : [],
        onBeforeOpen: () => popoverRegistry.closeAll('history')
    }));

    const bookmarksManager = popoverRegistry.register('bookmarks', new BookmarksManager({
        ...dom.bookmarks,
        btnToggle: dom.toolbar.btnBookmarks,
        btnPinPage: null,
        onNavigate: (url) => tabController?.navigateActiveTab(url),
        onCreateTab: (url, activate) => tabController?.createTab(url, activate),
        getActivePageInfo: () => {
            const active = tabController?.getActiveTab();
            return { title: active?.title || '', url: active?.url || '' };
        },
        onBookmarksUpdated: () => {
            const active = tabController?.getActiveTab();
            if (active?.url) bookmarksManager.syncStarButton(active.url);
        },
        onBeforeOpen: () => popoverRegistry.closeAll('bookmarks')
    }));

    const omnibarSuggestions = popoverRegistry.register('suggestions', new OmnibarSuggestions({
        input: dom.toolbar.urlInput,
        container: dom.toolbar.urlSuggestionsContainer,
        historyManager,
        bookmarksManager,
        getSearchEngine: () => (tabController?.getActiveTab()?.meta?.isFireEnabled ? 'duckduckgo' : 'google'),
        onNavigate: (url) => tabController?.navigateActiveTab(url),
        onCreateTab: (url, activate) => {
            const inheritFire = Boolean(tabController?.getActiveTab()?.meta?.isFireEnabled);
            tabController?.createTab(
                url,
                activate,
                inheritFire ? { meta: { isFireEnabled: true, skipClosedHistory: true } } : {}
            );
        },
        onBeforeOpen: () => popoverRegistry.closeAll('suggestions')
    }));

    const addonsController = new AddonsController({
        ...dom.addons,
        activeCountBadge: dom.toolbar.activeCountBadge,
        onOpenTab: (url, activate) => tabController?.createTab(url, activate),
        onExtensionInstalled: () => extensionsMenu?.loadAndRender(),
        onExtensionsUpdated: () => extensionsMenu?.loadAndRender()
    });

    const findInPage = new FindInPageController({
        ...dom.findBar,
        getActiveWebview: () => tabController?.getActiveTab()?.webviewEl || null
    });

    const dockedDevTools = new DockedDevToolsPanel({
        splitContainer: document.getElementById('browser-content-split'),
        getActiveTab: () => tabController?.getActiveTab() || null
    });

    const quickTools = popoverRegistry.register('quickTools', new QuickToolsController({
        ...dom.quickTools,
        btnExtensions: dom.toolbar.btnExtensions,
        getActiveTab: () => tabController?.getActiveTab() || null,
        getAllTabs: () => tabController?.getAllTabs() || [],
        onBeforeOpen: () => popoverRegistry.closeAll('quickTools'),
        onToggleDevTools: (tab) => dockedDevTools.toggleForTab(tab)
    }));

    const downloadsPanel = popoverRegistry.register('downloads', new DownloadsPanel({
        button: dom.toolbar.btnDownloads,
        panel: dom.downloads.panel,
        onBeforeOpen: () => popoverRegistry.closeAll('downloads')
    }));

    tabController = new TabController({
        tabsContainer: dom.tabsContainer,
        webviewsContainer: dom.webviewsContainer,
        homeDashboard: dom.homeDashboard,
        addonsDashboard: dom.addonsDashboard,
        urlInput: dom.toolbar.urlInput,
        btnBack: dom.toolbar.btnBack,
        btnForward: dom.toolbar.btnForward,
        quickTools,
        findInPage,
        onTabChanged: (activeTab) => {
            toolbarActions?.syncPinButtonState(activeTab);
            dockedDevTools.syncActiveTab(activeTab);
            appEvents.emit('browser:tab-changed', activeTab);
        },
        onPageVisited: (visit) => {
            historyManager.recordVisit(visit);
            appEvents.emit('browser:page-visited', visit);
        },
        onLoadingChanged: (isLoading, { instant = false } = {}) => {
            if (dom.toolbar.btnReload) {
                dom.toolbar.btnReload.classList.toggle('loading', isLoading);
                dom.toolbar.btnReload.title = isLoading
                    ? 'Stop loading this page (Esc)'
                    : `Reload page (${shortcutHint('reload')})`;
            }
            if (isLoading) loadingBar.start();
            else if (instant) loadingBar.reset();
            else loadingBar.done();
        },
        onOpenAddonsDashboard: () => {
            addonsController.loadInstalled();
            addonsController.renderCurated();
            themeStudio.render();
            extensionsMenu?.loadAndRender();
        }
    });

    function openExtensionHub(targetTab = 'addons-view-store') {
        const existingTab = tabController.getAllTabs().find((t) => t.url === 'about:addons');
        if (existingTab) tabController.switchTab(existingTab.id);
        else tabController.createTab('about:addons', true);

        addonsController.switchTab(targetTab);
        addonsController.loadInstalled();
        themeStudio.render();
        extensionsMenu?.loadAndRender();
    }

    extensionsMenu = popoverRegistry.register('extensions', new ExtensionsMenu({
        ...dom.extensionsMenu,
        btnExtHub: dom.toolbar.btnExtHub,
        activeCountBadge: dom.toolbar.activeCountBadge,
        onOpenExtensionHub: (tab) => openExtensionHub(tab),
        onCreateTab: (url, activate) => tabController?.createTab(url, activate),
        getActiveTab: () => tabController?.getActiveTab() || null,
        onBeforeOpen: () => popoverRegistry.closeAll('extensions')
    }));

    if (window.electronAPI?.onExtensionsChanged) {
        window.electronAPI.onExtensionsChanged(async () => {
            await addonsController.loadInstalled();
            await extensionsMenu.loadAndRender();
        });
    }

    const shortcutsHelp = new ShortcutsHelp(dom.shortcutsOverlay);
    const zoomController = new ZoomController({
        browserPanel: dom.browserPanel,
        getActiveTab: () => tabController.getActiveTab()
    });

    toolbarActions = bindOmnibarAndToolbar({
        dom,
        tabController,
        omnibarSuggestions,
        topSites,
        bookmarksManager,
        shortcutsHelp,
        openExtensionHub
    });

    dom.toolbar.btnDownloads?.addEventListener('click', () => {
        if (historyManager.isOpen()) historyManager.close();
        if (bookmarksManager.isOpen()) bookmarksManager.close();
    });

    const fireTabController = new FireTabController({
        tabController,
        dom,
        focusUrlBar: () => toolbarActions?.focusUrlBar()
    });

    bindBrowserShortcuts({
        browserPanel: dom.browserPanel,
        tabController,
        fireTabController,
        popoverRegistry,
        shortcutsHelp,
        findInPage,
        findBarEl: dom.findBar.findBar,
        zoomController,
        quickTools,
        historyManager,
        bookmarksManager,
        downloadsPanel,
        actions: toolbarActions
    });

    // Keep docked DevTools state clean when a tab closes
    tabController.registerLifecycleHook('afterClose', (closedTab) => {
        if (closedTab?.id) dockedDevTools.closeForTab(closedTab.id);
    });

    // EventBus listener for Fire Tab history purge
    appEvents.on('history:purge-tab', ({ tabId, urls }) => {
        if (tabId) historyManager.deleteByTabId(tabId);
        if (urls?.length) historyManager.deleteByUrls(urls);
    });

    // EventBus listener to open external/members-only URLs inside Research Browser
    appEvents.on('browser:open-url', ({ url }) => {
        if (!url) return;
        switchView('browser');
        tabController.createTab(url, true);
    });

    tabController.createTab('about:home', true);
    return { tabController, fireTabController, historyManager, bookmarksManager, popoverRegistry };
}