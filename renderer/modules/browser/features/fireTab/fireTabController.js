import { appEvents } from '../../../../core/eventBus.js';
import { isAddonsUrl } from '../../urlUtils.js';
import { fireBurnOverlay } from './fireBurnOverlay.js';
import {
    createFirePartitionName,
    prepareFirePartition,
    clearEphemeralPartition,
    purgeFireTabTraces
} from './fireSessionPurger.js';

const TAB_FLAME_SVG = `
<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path>
</svg>`;

const FILLED_FLAME_SVG = `
<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <path d="M12 2c.5 2.7 2.1 5.1 4.2 6.8 2.1 1.7 3.3 3.8 3.3 6.2a7.5 7.5 0 1 1-15 0c0-1.4.48-2.75 1.25-3.75.35.95 1.15 1.75 2.25 1.75A2.5 2.5 0 0 0 10.5 10.5c0-1.1-.42-1.82-.92-2.82C8.55 5.62 9.4 3.72 12 2z"></path>
</svg>`;

export class FireTabController {
    constructor({ tabController, dom, focusUrlBar }) {
        this.tabController = tabController;
        this.dom = dom;
        this.focusUrlBar = focusUrlBar || (() => {});
        this._bulkBurning = false;
        this._pendingPostBurnReveal = false;
        this._omnibarTagEl = null;

        this._init();
    }

    _init() {
        this._mountOmnibarEngineTag();
        this._bindHeaderFireButton();

        this.tabController.registerTabAction((tabData) => this._createTabFireIndicator(tabData));

        this.tabController.registerLifecycleHook('beforeCreate', (ctx) => {
            if (!ctx.meta?.isFireEnabled) return;
            ctx.meta.skipClosedHistory = true;
            ctx.partition = createFirePartitionName(ctx.id);
            prepareFirePartition(ctx.partition);
        });

        this.tabController.registerLifecycleHook('created', (tabData) => {
            this._syncTabVisualState(tabData);
            this._syncMainProcessState();
        });

        this.tabController.registerLifecycleHook('beforeClose', async (tabData) => {
            if (!tabData.meta?.isFireEnabled || this._bulkBurning) return true;
            try { tabData.webviewEl?.setAudioMuted?.(true); } catch {}
            await Promise.all([
                fireBurnOverlay.play({ waitForPeak: true }),
                purgeFireTabTraces(tabData, this._getOpenNormalOrigins(tabData.id))
            ]);
            this._pendingPostBurnReveal = true;
            return true;
        });

        this.tabController.registerLifecycleHook('afterClose', () => {
            this._syncMainProcessState();
            this._syncActiveChromeIndicators(this.tabController.getActiveTab());
            if (this._pendingPostBurnReveal) {
                this._pendingPostBurnReveal = false;
                this._triggerPostBurnNewTabReveal();
            }
        });

        appEvents.on('browser:tab-changed', (activeTab) => {
            this._syncActiveChromeIndicators(activeTab);
        });

        if (window.electronAPI?.browserSessions?.onAppClosingFireCleanup) {
            window.electronAPI.browserSessions.onAppClosingFireCleanup(() =>
                this._handleAppClosingBurnAll()
            );
        }
    }

    openNewFireTab(initialUrl = 'about:home') {
        const tab = this.tabController.createTab(initialUrl, true, {
            meta: { isFireEnabled: true, skipClosedHistory: true }
        });
        this.focusUrlBar();
        return tab;
    }

    async toggleFireMode(tabId) {
        const tab = this.tabController.getAllTabs().find((t) => t.id === tabId);
        if (!tab || isAddonsUrl(tab.url)) return;

        const enabling = !tab.meta?.isFireEnabled;
        tab.meta = tab.meta || {};
        tab.meta.isFireEnabled = enabling;
        tab.meta.skipClosedHistory = enabling;

        if (enabling) {
            tab.meta.preFireOrigins = new Set(tab.visitedOrigins || []);
            appEvents.emit('history:purge-tab', {
                tabId: tab.id,
                urls: Array.from(tab.visitedUrls || [])
            });
            const firePartition = createFirePartitionName(tab.id);
            await prepareFirePartition(firePartition);
            if (tab.url === 'about:home' && tab.title === 'New Tab') {
                tab.title = 'Fire Tab';
                this.tabController.tabBarView.setTitle(tab, 'Fire Tab');
            }
            this.tabController.replaceTabWebview(tab.id, { partition: firePartition });
            this._pulseFireButton();
        } else {
            const prevPartition = tab.partition;
            if (tab.url === 'about:home' && tab.title === 'Fire Tab') {
                tab.title = 'New Tab';
                this.tabController.tabBarView.setTitle(tab, 'New Tab');
            }
            this.tabController.replaceTabWebview(tab.id, { partition: 'persist:main' });
            await clearEphemeralPartition(prevPartition);
        }

        this._syncTabVisualState(tab);
        this._syncActiveChromeIndicators(this.tabController.getActiveTab());
        this._syncMainProcessState();
    }

    _bindHeaderFireButton() {
        const btn = this.dom.btnFireTab;
        if (!btn) return;
        btn.addEventListener('click', (e) => {
            const openSeparate = e.metaKey || e.ctrlKey || e.shiftKey;
            const activeTab = this.tabController.getActiveTab();
            if (openSeparate || !activeTab || isAddonsUrl(activeTab.url)) {
                this.openNewFireTab();
                return;
            }
            this.toggleFireMode(activeTab.id);
        });
    }

    _createTabFireIndicator(tabData) {
        const badge = document.createElement('span');
        badge.className = 'tab-fire-indicator';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML = FILLED_FLAME_SVG;
        tabData._fireIndicatorEl = badge;
        badge.style.display = tabData.meta?.isFireEnabled ? 'inline-flex' : 'none';
        return badge;
    }

    _pulseFireButton() {
        const btn = this.dom.btnFireTab;
        if (!btn) return;
        btn.classList.remove('igniting');
        void btn.offsetWidth;
        btn.classList.add('igniting');
    }

    _triggerPostBurnNewTabReveal() {
        setTimeout(() => {
            const activeTab = this.tabController.getActiveTab();
            const targets = [
                this.tabController.homeDashboard,
                this.tabController.webviewsContainer
            ].filter(Boolean);

            for (const el of targets) {
                el.classList.remove('fire-post-burn-reveal');
                void el.offsetWidth;
                el.classList.add('fire-post-burn-reveal');
                el.addEventListener('animationend', () => el.classList.remove('fire-post-burn-reveal'), { once: true });
            }

            if (activeTab?.tabEl) {
                activeTab.tabEl.classList.remove('fire-post-burn-tab-reveal');
                void activeTab.tabEl.offsetWidth;
                activeTab.tabEl.classList.add('fire-post-burn-tab-reveal');
                activeTab.tabEl.addEventListener(
                    'animationend',
                    () => activeTab.tabEl?.classList.remove('fire-post-burn-tab-reveal'),
                    { once: true }
                );
            }
        }, 420);
    }

    _syncTabVisualState(tab) {
        const isFire = Boolean(tab?.meta?.isFireEnabled);
        tab.tabEl?.classList.toggle('fire-tab-active', isFire);
        if (tab._fireIndicatorEl) {
            tab._fireIndicatorEl.style.display = isFire && !isAddonsUrl(tab.url) ? 'inline-flex' : 'none';
        }
    }

    _mountOmnibarEngineTag() {
        const addressBar = this.dom.toolbar.urlInput?.closest('.browser-address-bar');
        if (addressBar && !this._omnibarTagEl) {
            const tag = document.createElement('span');
            tag.className = 'browser-fire-engine-tag';
            tag.title = 'Private session • Searches via DuckDuckGo • Auto-burns on close';
            tag.textContent = 'DuckDuckGo';
            addressBar.insertBefore(tag, this.dom.toolbar.urlInput);
            this._omnibarTagEl = tag;
        }
    }

    _syncActiveChromeIndicators(activeTab) {
        if (activeTab) this._syncTabVisualState(activeTab);
        const isFire = Boolean(activeTab?.meta?.isFireEnabled);
        const addressBar = this.dom.toolbar.urlInput?.closest('.browser-address-bar');
        addressBar?.classList.toggle('fire-mode-active', isFire);
        this.dom.homeDashboard?.classList.toggle('fire-mode-active', isFire);

        const headerBtn = this.dom.btnFireTab;
        if (headerBtn) {
            headerBtn.classList.toggle('active', isFire);
            const iconWrap = headerBtn.querySelector('.fire-tab-btn-icon');
            if (iconWrap) iconWrap.outerHTML = isFire
                ? FILLED_FLAME_SVG.replace('<svg ', '<svg class="fire-tab-btn-icon" aria-hidden="true" ')
                : TAB_FLAME_SVG.replace('<svg ', '<svg class="fire-tab-btn-icon" aria-hidden="true" ');
            headerBtn.title = isFire
                ? 'Fire Mode ON (DuckDuckGo) — Click to turn off (⌘⇧F) • ⌘/Ctrl+Click for New Fire Tab'
                : 'Enable Fire Mode on current tab (⌘⇧F) • ⌘/Ctrl+Click for New Fire Tab';
        }

        const homeInput = this.dom.home?.homeSearchInput;
        if (homeInput) {
            homeInput.placeholder = isFire
                ? 'Search DuckDuckGo privately or type a URL...'
                : 'Search the web or type a URL...';
        }
    }

    _getOpenNormalOrigins(excludeTabId = null) {
        const origins = new Set();
        for (const t of this.tabController.getAllTabs()) {
            if (t.id === excludeTabId || t.meta?.isFireEnabled) continue;
            for (const o of t.visitedOrigins || []) origins.add(o);
        }
        return origins;
    }

    _syncMainProcessState() {
        const fireTabs = this.tabController.getAllTabs().filter((t) => t.meta?.isFireEnabled);
        const partitions = fireTabs
            .map((t) => t.partition)
            .filter((p) => p && p !== 'persist:main');
        window.electronAPI?.browserSessions?.syncFireState({
            count: fireTabs.length,
            partitions
        }).catch(() => {});
    }

    async _handleAppClosingBurnAll() {
        if (this._bulkBurning) return;
        this._bulkBurning = true;

        try {
            const fireTabs = this.tabController.getAllTabs().filter((t) => t.meta?.isFireEnabled);
            if (fireTabs.length > 0) {
                for (const t of fireTabs) {
                    try { t.webviewEl?.setAudioMuted?.(true); } catch {}
                }
                const protectedOrigins = this._getOpenNormalOrigins();
                const title = fireTabs.length > 1
                    ? `Burning ${fireTabs.length} Fire Tabs`
                    : 'Burning Fire Tab';

                await Promise.all([
                    fireBurnOverlay.play({
                        title,
                        subtitle: 'Erasing session data, cookies, cache & history before exit...',
                        durationMs: 1150
                    }),
                    ...fireTabs.map((t) => purgeFireTabTraces(t, protectedOrigins))
                ]);

                for (const t of fireTabs) {
                    t.disposeWebview?.();
                    t.tabEl?.remove();
                    t.webviewEl?.remove();
                }
            }
        } catch (err) {
            console.warn('[FireTab] Shutdown burn notice:', err);
        } finally {
            await window.electronAPI?.browserSessions?.syncFireState({ count: 0, partitions: [] }).catch(() => {});
            await window.electronAPI?.browserSessions?.notifyAppCloseReady().catch(() => {});
        }
    }
}
