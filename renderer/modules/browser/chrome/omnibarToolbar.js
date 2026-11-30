export function bindOmnibarAndToolbar({
    dom,
    tabController,
    omnibarSuggestions,
    topSites,
    bookmarksManager,
    shortcutsHelp,
    openExtensionHub
}) {
    const {
        browserPanel,
        btnNewTab,
        toolbar,
        addons,
        home,
        quickTools
    } = dom;
    const {
        urlInput,
        btnGo,
        btnBack,
        btnForward,
        btnReload,
        btnHome,
        btnFullscreen,
        btnPinPage,
        btnCopyUrl,
        btnThemeStudio
    } = toolbar;

    function focusUrlBar() {
        if (!urlInput) return;
        requestAnimationFrame(() => {
            urlInput.focus();
            urlInput.select();
        });
    }

    function openNewTab() {
        tabController.createTab('about:home', true);
        focusUrlBar();
    }

    function createTabFromActiveContext(rawInput) {
        const inheritFire = Boolean(tabController.getActiveTab()?.meta?.isFireEnabled);
        tabController.createTab(
            rawInput,
            true,
            inheritFire ? { meta: { isFireEnabled: true, skipClosedHistory: true } } : {}
        );
    }

    function toggleBrowserFullscreen() {
        if (!browserPanel) return;
        if (!document.fullscreenElement) {
            browserPanel.requestFullscreen?.();
        } else {
            document.exitFullscreen?.();
        }
    }

    function syncPinButtonState(activeTab) {
        if (!btnPinPage || !activeTab) return;
        const isPinned = topSites.pinnedApps.some((a) => a.url === activeTab.url) ||
            (bookmarksManager && bookmarksManager.isBookmarked(activeTab.url));
        btnPinPage.classList.toggle('pinned', isPinned);
        btnPinPage.title = isPinned
            ? 'Remove bookmark / unpin (Ctrl+D / ⌘D)'
            : 'Bookmark this page (Ctrl+D / ⌘D)';
    }

    function toggleBookmarkCurrentTab() {
        const activeTab = tabController?.getActiveTab();
        if (!activeTab || !activeTab.url || activeTab.url.startsWith('about:')) return;
        const wasBookmarked = bookmarksManager ? bookmarksManager.isBookmarked(activeTab.url) : false;

        if (wasBookmarked) {
            bookmarksManager?.removeBookmark(activeTab.url);
            const idx = topSites.pinnedApps.findIndex((a) => a.url === activeTab.url);
            if (idx >= 0) topSites.removePinnedApp(idx);
        } else {
            bookmarksManager?.addBookmark({ title: activeTab.title, url: activeTab.url });
            topSites.addPinnedApp(activeTab.title, activeTab.url);
        }

        syncPinButtonState(activeTab);
    }

    btnNewTab?.addEventListener('click', openNewTab);

    if (urlInput) {
        urlInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                if (omnibarSuggestions && omnibarSuggestions.selectedIndex >= 0) return;
                omnibarSuggestions?.close();
                const openInNewTab = e.altKey || (e.metaKey && e.shiftKey) || (e.ctrlKey && e.shiftKey);
                if (openInNewTab) createTabFromActiveContext(urlInput.value);
                else tabController.navigateActiveTab(urlInput.value);
                urlInput.blur();
            } else if (e.key === 'Escape') {
                if (omnibarSuggestions && omnibarSuggestions.isOpen()) {
                    omnibarSuggestions.close();
                    return;
                }
                tabController.syncUrlInput();
                urlInput.select();
            }
        });

        urlInput.addEventListener('focus', () => urlInput.select());

        let selectAllOnMouseUp = false;
        urlInput.addEventListener('mousedown', () => {
            selectAllOnMouseUp = document.activeElement !== urlInput;
        });
        urlInput.addEventListener('mouseup', (e) => {
            if (selectAllOnMouseUp && urlInput.selectionStart === urlInput.selectionEnd) {
                e.preventDefault();
                urlInput.select();
            }
            selectAllOnMouseUp = false;
        });
    }

    btnGo?.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey) createTabFromActiveContext(urlInput.value);
        else tabController.navigateActiveTab(urlInput.value);
    });

    btnBack?.addEventListener('click', () => {
        const wv = tabController.getActiveTab()?.webviewEl;
        if (wv && wv.canGoBack()) wv.goBack();
    });

    btnForward?.addEventListener('click', () => {
        const wv = tabController.getActiveTab()?.webviewEl;
        if (wv && wv.canGoForward()) wv.goForward();
    });

    btnReload?.addEventListener('click', () => {
        const activeTab = tabController.getActiveTab();
        if (!activeTab?.webviewEl) return;
        if (activeTab.loading && activeTab.webviewEl.stop) activeTab.webviewEl.stop();
        else activeTab.webviewEl.reload?.();
    });

    btnHome?.addEventListener('click', () => tabController.navigateActiveTab('about:home'));
    btnFullscreen?.addEventListener('click', toggleBrowserFullscreen);

    document.addEventListener('fullscreenchange', () => {
        browserPanel?.classList.toggle('in-fullscreen', document.fullscreenElement === browserPanel);
    });

    btnCopyUrl?.addEventListener('click', async () => {
        const activeTab = tabController.getActiveTab();
        const textToCopy = activeTab?.url || urlInput?.value || '';
        if (!textToCopy) return;
        try {
            await navigator.clipboard.writeText(textToCopy);
            const origTitle = btnCopyUrl.title;
            btnCopyUrl.title = '✓ Copied!';
            btnCopyUrl.style.color = '#34d399';
            setTimeout(() => {
                btnCopyUrl.title = origTitle;
                btnCopyUrl.style.color = '';
            }, 1600);
        } catch (e) {
            console.error('Copy failed:', e);
        }
    });

    btnPinPage?.addEventListener('click', toggleBookmarkCurrentTab);
    btnThemeStudio?.addEventListener('click', () => openExtensionHub('addons-view-themes'));
    addons.btnOpenWebstore?.addEventListener('click', () => tabController.createTab('https://chromewebstore.google.com/', true));
    addons.btnHeroWebstore?.addEventListener('click', () => tabController.createTab('https://chromewebstore.google.com/', true));

    home.homeSearchInput?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const openInNewTab = e.altKey || (e.metaKey && e.shiftKey) || (e.ctrlKey && e.shiftKey);
        if (openInNewTab) createTabFromActiveContext(home.homeSearchInput.value);
        else tabController.navigateActiveTab(home.homeSearchInput.value);
    });

    home.homeSearchBtn?.addEventListener('click', (e) => {
        if (!home.homeSearchInput) return;
        if (e.metaKey || e.ctrlKey) createTabFromActiveContext(home.homeSearchInput.value);
        else tabController.navigateActiveTab(home.homeSearchInput.value);
    });

    quickTools.extBtnShortcuts?.addEventListener('click', () => {
        quickTools.extPanel?.classList.remove('open');
        shortcutsHelp.open();
    });

    return {
        focusUrlBar,
        openNewTab,
        toggleBrowserFullscreen,
        toggleBookmarkCurrentTab,
        syncPinButtonState
    };
}
