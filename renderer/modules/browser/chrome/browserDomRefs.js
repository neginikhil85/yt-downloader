import { byId, qsa } from '../../../core/domUtils.js';

export function queryBrowserDom() {
    return {
        browserPanel: byId('view-browser'),
        tabsContainer: byId('browser-tabs-scroll'),
        btnNewTab: byId('browser-btn-new-tab'),
        btnFireTab: byId('browser-btn-fire-tab'),
        webviewsContainer: byId('browser-webview-container'),
        homeDashboard: byId('browser-home-dashboard'),
        addonsDashboard: byId('browser-addons-dashboard'),
        homeAppsGrid: byId('home-apps-grid'),
        pinnedBar: byId('browser-pinned-bar'),
        loadingBarEl: byId('browser-loading-bar'),

        toolbar: {
            urlInput: byId('browser-url-input'),
            btnGo: byId('browser-btn-go'),
            btnBack: byId('browser-btn-back'),
            btnForward: byId('browser-btn-forward'),
            btnReload: byId('browser-btn-reload'),
            btnHome: byId('browser-btn-home'),
            btnFullscreen: byId('browser-btn-fullscreen'),
            btnPinPage: byId('browser-btn-pin-page'),
            btnCopyUrl: byId('browser-btn-copy-url'),
            btnThemeStudio: byId('browser-btn-theme-studio'),
            btnExtHub: byId('browser-btn-ext-hub'),
            btnExtensions: byId('browser-btn-extensions'),
            btnDownloads: byId('browser-btn-downloads'),
            btnHistory: byId('browser-btn-history'),
            btnBookmarks: byId('browser-btn-bookmarks'),
            activeCountBadge: byId('ext-active-count-badge'),
            urlSuggestionsContainer: byId('browser-url-suggestions')
        },

        history: {
            panel: byId('browser-history-panel'),
            searchInput: byId('history-search-input'),
            listWrap: byId('history-list-wrap'),
            btnClear: byId('history-btn-clear'),
            btnClose: byId('history-btn-close')
        },

        bookmarks: {
            panel: byId('browser-bookmarks-panel'),
            searchInput: byId('bookmarks-search-input'),
            listWrap: byId('bookmarks-list-wrap'),
            btnAddCurrent: byId('bookmarks-btn-add-current'),
            btnClose: byId('bookmarks-btn-close')
        },

        downloads: {
            panel: byId('browser-downloads-panel')
        },

        extensionsMenu: {
            pinnedIconsContainer: byId('browser-pinned-ext-icons'),
            extMenuPanel: byId('browser-extensions-menu-panel'),
            extMenuList: byId('ext-menu-list'),
            extMenuCloseBtn: byId('ext-menu-close-btn'),
            extMenuManageBtn: byId('ext-menu-manage-btn'),
            actionPopover: byId('browser-ext-action-popover'),
            actionPopoverIcon: byId('ext-action-popover-icon'),
            actionPopoverTitle: byId('ext-action-popover-title'),
            actionPopoverOptions: byId('ext-action-popover-options'),
            actionPopoverClose: byId('ext-action-popover-close'),
            actionPopoverOpenTab: byId('ext-action-popover-open-tab'),
            actionPopoverBody: byId('ext-action-popover-body')
        },

        quickTools: {
            extPanel: byId('browser-extensions-panel'),
            extCloseBtn: byId('ext-close-btn'),
            extToggleAdblock: byId('ext-toggle-adblock'),
            extToggleDarkmode: byId('ext-toggle-darkmode'),
            extBtnReader: byId('ext-btn-reader'),
            extBtnPip: byId('ext-btn-pip'),
            extUaSelect: byId('ext-ua-select'),
            extBtnDevtools: byId('ext-btn-devtools'),
            extBtnInjectJs: byId('ext-btn-inject-js'),
            extBtnClearCache: byId('ext-btn-clear-cache'),
            extBtnHardReload: byId('ext-btn-hard-reload'),
            extBtnShortcuts: byId('ext-btn-shortcuts'),
            scriptModal: byId('script-inject-modal'),
            btnCloseScriptModal: byId('btn-close-script-modal'),
            btnScriptCancel: byId('btn-script-cancel'),
            btnScriptRun: byId('btn-script-run'),
            scriptTextarea: byId('script-inject-textarea')
        },

        addons: {
            btnOpenWebstore: byId('btn-open-chromewebstore'),
            btnHeroWebstore: byId('btn-hero-chromewebstore'),
            addonsNavBtns: qsa('.addons-nav-btn'),
            addonsTabContents: qsa('.addons-tab-content'),
            extCuratedGrid: byId('ext-curated-grid'),
            extInstalledList: byId('ext-installed-list'),
            extThemesGrid: byId('ext-themes-grid'),
            extInstalledPill: byId('ext-installed-count-pill'),
            extMarketSearch: byId('ext-market-search'),
            extCatPills: qsa('.addons-cat-pill'),
            extSideloadInput: byId('ext-sideload-input'),
            extSideloadBtn: byId('ext-sideload-btn'),
            extSideloadStatus: byId('ext-sideload-status'),
            extBtnSideloadFolder: byId('ext-btn-sideload-folder'),
            extBtnQuickUnpack: byId('ext-btn-quick-unpack'),
            themeCatPills: qsa('.theme-cat-pill')
        },

        findBar: {
            findBar: byId('browser-find-bar'),
            findInput: byId('browser-find-input'),
            findCount: byId('browser-find-count'),
            findPrev: byId('browser-find-prev'),
            findNext: byId('browser-find-next'),
            findClose: byId('browser-find-close')
        },

        pinModal: {
            pinAppModal: byId('pin-app-modal'),
            pinModalTitle: byId('pin-modal-title'),
            btnClosePinModal: byId('btn-close-pin-modal'),
            btnPinCancel: byId('btn-pin-cancel'),
            btnPinSave: byId('btn-pin-save'),
            pinNameInput: byId('pin-name-input'),
            pinUrlInput: byId('pin-url-input')
        },

        home: {
            homeSearchInput: byId('home-search-input'),
            homeSearchBtn: byId('home-search-btn'),
            homeBtnAddPin: byId('home-btn-add-pin')
        },

        shortcutsOverlay: byId('browser-shortcuts-overlay')
    };
}
