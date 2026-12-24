import { resolveShortcut } from '../shortcuts.js';
import { toggleSidebar } from '../../navigation.js';
import { appEvents } from '../../../core/eventBus.js';

export function bindBrowserShortcuts({
    browserPanel,
    tabController,
    fireTabController,
    popoverRegistry,
    shortcutsHelp,
    findInPage,
    findBarEl,
    zoomController,
    quickTools,
    historyManager,
    bookmarksManager,
    downloadsPanel,
    actions
}) {
    const isBrowserVisible = () => Boolean(browserPanel && browserPanel.classList.contains('active'));

    function closeTopmostOverlay() {
        if (shortcutsHelp.isOpen()) { shortcutsHelp.close(); return true; }
        for (const id of ['downloads', 'history', 'bookmarks', 'extensions', 'quickTools', 'suggestions']) {
            const p = popoverRegistry.get(id);
            if (p && typeof p.isOpen === 'function' && p.isOpen()) {
                p.close();
                return true;
            }
        }
        if (findBarEl && findBarEl.style.display !== 'none') {
            findInPage.close();
            return true;
        }
        return false;
    }

    function runShortcut(id, key) {
        const activeTab = tabController.getActiveTab();
        const wv = activeTab && activeTab.url !== 'about:home' && activeTab.url !== 'about:addons'
            ? activeTab.webviewEl
            : null;

        switch (id) {
            case 'newFireTab': fireTabController?.openNewFireTab(); break;
            case 'toggleFireTab':
                if (tabController.activeTabId) fireTabController?.toggleFireMode(tabController.activeTabId);
                break;
            case 'newTab': actions.openNewTab(); break;
            case 'closeTab': if (tabController.activeTabId) tabController.closeTab(tabController.activeTabId); break;
            case 'reopenTab': tabController.reopenClosedTab(); break;
            case 'nextTab': tabController.selectRelativeTab(1); break;
            case 'prevTab': tabController.selectRelativeTab(-1); break;
            case 'goToTab': {
                const target = tabController.getAllTabs()[parseInt(key, 10) - 1];
                if (target) tabController.switchTab(target.id);
                break;
            }
            case 'lastTab': {
                const tabs = tabController.getAllTabs();
                if (tabs.length) tabController.switchTab(tabs[tabs.length - 1].id);
                break;
            }
            case 'focusAddress': actions.focusUrlBar(); break;
            case 'toggleSidebar': toggleSidebar(); break;
            case 'back': if (wv && wv.canGoBack()) wv.goBack(); break;
            case 'forward': if (wv && wv.canGoForward()) wv.goForward(); break;
            case 'reload': if (wv) wv.reload(); break;
            case 'hardReload': if (wv) wv.reloadIgnoringCache(); break;
            case 'stop':
                if (closeTopmostOverlay()) break;
                if (activeTab && activeTab.loading && wv) { wv.stop(); break; }
                return false;
            case 'home': tabController.navigateActiveTab('about:home'); break;
            case 'find': findInPage.open(); break;
            case 'findNext':
            case 'findPrev':
                if (!findBarEl || findBarEl.style.display === 'none') findInPage.open();
                else findInPage.execute(id === 'findNext', true);
                break;
            case 'zoomIn': zoomController.zoom(1); break;
            case 'zoomOut': zoomController.zoom(-1); break;
            case 'zoomReset': zoomController.zoom(0); break;
            case 'bookmark': actions.toggleBookmarkCurrentTab(); break;
            case 'history': historyManager?.toggle(); break;
            case 'bookmarks': bookmarksManager?.toggle(); break;
            case 'print': if (wv && wv.print) wv.print().catch(() => {}); break;
            case 'devtools': if (wv) quickTools.openDevTools(); break;
            case 'fullscreen': actions.toggleBrowserFullscreen(); break;
            case 'downloads': downloadsPanel?.toggle(); break;
            case 'errorConsole': appEvents.emit('diagnostics:open-console'); break;
            case 'shortcutsHelp': shortcutsHelp.toggle(); break;
            default: return false;
        }
        return true;
    }

    document.addEventListener('keydown', (e) => {
        if (!isBrowserVisible()) return;
        const id = resolveShortcut(e);
        if (id && runShortcut(id, e.key)) e.preventDefault();
    });

    if (window.electronAPI?.onBrowserShortcut) {
        window.electronAPI.onBrowserShortcut(({ id, key }) => {
            if (isBrowserVisible()) runShortcut(id, key);
        });
    }

    return { runShortcut, closeTopmostOverlay };
}
