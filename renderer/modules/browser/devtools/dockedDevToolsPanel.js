// ==========================================================================
// YT Studio Pro — Docked Chrome-Style DevTools Panel (Per-Tab)
// Hosts Electron DevTools inside a resizable right/bottom split pane
// matching the active browser Studio theme, with one-click Detach & Close.
// ==========================================================================

const STORAGE_MODE_KEY = 'bruno:devtools-dock-mode';
const STORAGE_WIDTH_KEY = 'bruno:devtools-width';
const STORAGE_HEIGHT_KEY = 'bruno:devtools-height';

const DEFAULT_WIDTH = 440;
const DEFAULT_HEIGHT = 300;
const MIN_WIDTH = 280;
const MIN_HEIGHT = 180;

const ICONS = {
    terminal: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>`,
    dockRight: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="14" y1="4" x2="14" y2="20"></line></svg>`,
    dockBottom: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="3" y1="14" x2="21" y2="14"></line></svg>`,
    detach: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`,
    close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`
};

function readStoredNumber(key, fallback, min) {
    try {
        const val = parseInt(localStorage.getItem(key) || '', 10);
        return Number.isFinite(val) && val >= min ? val : fallback;
    } catch (_) {
        return fallback;
    }
}

function readStoredMode() {
    try {
        return localStorage.getItem(STORAGE_MODE_KEY) === 'bottom' ? 'bottom' : 'right';
    } catch (_) {
        return 'right';
    }
}

function savePreference(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (_) {}
}

export class DockedDevToolsPanel {
    constructor({ splitContainer, getActiveTab }) {
        this.splitContainer = splitContainer;
        this.getActiveTab = getActiveTab || (() => null);

        this.mode = readStoredMode();
        this.width = readStoredNumber(STORAGE_WIDTH_KEY, DEFAULT_WIDTH, MIN_WIDTH);
        this.height = readStoredNumber(STORAGE_HEIGHT_KEY, DEFAULT_HEIGHT, MIN_HEIGHT);
        this.sessions = new Map(); // tabId -> { tabId, targetId, devToolsWv, attached }
        this.activeTabId = null;

        if (!this.splitContainer) return;
        this._buildDom();
        this._bindHeaderActions();
        this._bindResizer();
        this._applyDockLayout();
    }

    _buildDom() {
        this.resizerEl = document.createElement('div');
        this.resizerEl.className = 'browser-devtools-resizer';
        this.resizerEl.setAttribute('aria-label', 'Resize DevTools panel');

        this.panelEl = document.createElement('aside');
        this.panelEl.className = 'browser-devtools-dock';
        this.panelEl.innerHTML = `
            <div class="browser-devtools-header">
                <div class="browser-devtools-title-wrap">
                    <span class="browser-devtools-icon">${ICONS.terminal}</span>
                    <span class="browser-devtools-title">DevTools</span>
                    <span class="browser-devtools-target-badge" id="browser-devtools-target-badge"></span>
                </div>
                <div class="browser-devtools-actions">
                    <button type="button" class="browser-devtools-btn" data-action="dock-right" title="Dock to right">${ICONS.dockRight}</button>
                    <button type="button" class="browser-devtools-btn" data-action="dock-bottom" title="Dock to bottom">${ICONS.dockBottom}</button>
                    <button type="button" class="browser-devtools-btn" data-action="detach" title="Open in separate window">${ICONS.detach}</button>
                    <button type="button" class="browser-devtools-btn browser-devtools-close" data-action="close" title="Close DevTools">${ICONS.close}</button>
                </div>
            </div>
            <div class="browser-devtools-body"></div>
        `;

        this.bodyEl = this.panelEl.querySelector('.browser-devtools-body');
        this.targetBadgeEl = this.panelEl.querySelector('#browser-devtools-target-badge');
        this.btnDockRight = this.panelEl.querySelector('[data-action="dock-right"]');
        this.btnDockBottom = this.panelEl.querySelector('[data-action="dock-bottom"]');
        this.btnDetach = this.panelEl.querySelector('[data-action="detach"]');
        this.btnClose = this.panelEl.querySelector('[data-action="close"]');

        this.splitContainer.appendChild(this.resizerEl);
        this.splitContainer.appendChild(this.panelEl);
    }

    _bindHeaderActions() {
        this.btnDockRight?.addEventListener('click', () => this.setMode('right'));
        this.btnDockBottom?.addEventListener('click', () => this.setMode('bottom'));
        this.btnDetach?.addEventListener('click', () => this.detachActive());
        this.btnClose?.addEventListener('click', () => this.closeForTab(this.activeTabId));
    }

    _bindResizer() {
        if (!this.resizerEl) return;
        let dragging = false;

        const onPointerMove = (e) => {
            if (!dragging || !this.splitContainer) return;
            const rect = this.splitContainer.getBoundingClientRect();
            if (this.mode === 'right') {
                const maxW = Math.max(MIN_WIDTH, Math.floor(rect.width * 0.78));
                this.width = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(rect.right - e.clientX)));
                this.panelEl.style.width = `${this.width}px`;
            } else {
                const maxH = Math.max(MIN_HEIGHT, Math.floor(rect.height * 0.78));
                this.height = Math.max(MIN_HEIGHT, Math.min(maxH, Math.round(rect.bottom - e.clientY)));
                this.panelEl.style.height = `${this.height}px`;
            }
        };

        const onPointerUp = () => {
            if (!dragging) return;
            dragging = false;
            this.splitContainer.classList.remove('devtools-resizing');
            this.resizerEl.classList.remove('dragging');
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            savePreference(this.mode === 'right' ? STORAGE_WIDTH_KEY : STORAGE_HEIGHT_KEY, this.mode === 'right' ? this.width : this.height);
        };

        this.resizerEl.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            dragging = true;
            this.splitContainer.classList.add('devtools-resizing');
            this.resizerEl.classList.add('dragging');
            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', onPointerUp);
        });
    }

    _applyDockLayout() {
        if (!this.splitContainer || !this.panelEl) return;
        const isBottom = this.mode === 'bottom';
        this.splitContainer.classList.toggle('dock-bottom', isBottom);
        this.btnDockRight?.classList.toggle('active', !isBottom);
        this.btnDockBottom?.classList.toggle('active', isBottom);

        if (isBottom) {
            this.panelEl.style.width = '100%';
            this.panelEl.style.height = `${this.height}px`;
        } else {
            this.panelEl.style.height = '100%';
            this.panelEl.style.width = `${this.width}px`;
        }
    }

    setMode(nextMode) {
        this.mode = nextMode === 'bottom' ? 'bottom' : 'right';
        savePreference(STORAGE_MODE_KEY, this.mode);
        this._applyDockLayout();
    }

    _canDock() {
        return Boolean(
            this.splitContainer &&
            window.electronAPI?.attachDevTools &&
            window.electronAPI?.closeDevTools
        );
    }

    _updateHeaderBadge(tab) {
        if (!this.targetBadgeEl) return;
        const label = tab?.title || tab?.url || '';
        this.targetBadgeEl.textContent = label;
        this.targetBadgeEl.title = tab?.url || label;
    }

    _createDevToolsWebview(tabId) {
        const wv = document.createElement('webview');
        wv.className = 'browser-devtools-webview';
        wv.setAttribute('partition', 'bruno-devtools');
        wv.setAttribute('data-devtools-for', tabId);
        wv.src = 'about:blank';
        this.bodyEl.appendChild(wv);
        return wv;
    }

    _attachSession(session) {
        const runAttach = async () => {
            if (!this.sessions.has(session.tabId) || session.attached) return;
            try {
                const devToolsId = session.devToolsWv.getWebContentsId();
                const res = await window.electronAPI.attachDevTools(session.targetId, devToolsId);
                if (res?.success) session.attached = true;
            } catch (err) {
                console.warn('[DevToolsDock] Attach notice:', err.message || err);
            }
        };

        session.devToolsWv.addEventListener('dom-ready', runAttach, { once: true });
    }

    toggleForTab(tab) {
        if (!tab?.webviewEl) return;

        if (!this._canDock()) {
            if (tab.webviewEl.isDevToolsOpened?.()) tab.webviewEl.closeDevTools?.();
            else tab.webviewEl.openDevTools?.();
            return;
        }

        if (this.sessions.has(tab.id)) {
            this.closeForTab(tab.id);
            return;
        }

        this.openForTab(tab);
    }

    openForTab(tab) {
        if (!tab?.webviewEl || !this._canDock()) return;
        if (typeof tab.webviewEl.getWebContentsId !== 'function') {
            tab.webviewEl.openDevTools?.();
            return;
        }

        let targetId = null;
        try { targetId = tab.webviewEl.getWebContentsId(); } catch (_) {}
        if (!targetId) {
            tab.webviewEl.openDevTools?.();
            return;
        }

        const devToolsWv = this._createDevToolsWebview(tab.id);
        const session = { tabId: tab.id, targetId, devToolsWv, attached: false };
        this.sessions.set(tab.id, session);
        this._attachSession(session);
        this.syncActiveTab(tab);
    }

    syncActiveTab(activeTab) {
        this.activeTabId = activeTab?.id || null;
        if (!this.splitContainer) return;

        // If the tab's underlying webview was replaced (e.g. Fire Tab partition switch), close stale DevTools
        const existing = this.activeTabId ? this.sessions.get(this.activeTabId) : null;
        if (existing && activeTab?.webviewEl && typeof activeTab.webviewEl.getWebContentsId === 'function') {
            try {
                if (activeTab.webviewEl.getWebContentsId() !== existing.targetId) {
                    this.closeForTab(this.activeTabId);
                    return;
                }
            } catch (_) {}
        }

        const hasOpen = Boolean(this.activeTabId && this.sessions.has(this.activeTabId));
        this.splitContainer.classList.toggle('devtools-open', hasOpen);

        for (const [tabId, session] of this.sessions.entries()) {
            session.devToolsWv.classList.toggle('active', tabId === this.activeTabId);
        }

        if (hasOpen) {
            this._applyDockLayout();
            this._updateHeaderBadge(activeTab);
        }
    }

    closeForTab(tabId) {
        const session = this.sessions.get(tabId);
        if (!session) return;
        this.sessions.delete(tabId);
        window.electronAPI?.closeDevTools?.(session.targetId).catch(() => {});
        session.devToolsWv.remove();
        if (this.activeTabId === tabId) this.syncActiveTab(this.getActiveTab());
    }

    async detachActive() {
        const session = this.sessions.get(this.activeTabId);
        if (!session) return;
        const { targetId, tabId } = session;
        this.sessions.delete(tabId);

        await window.electronAPI?.closeDevTools?.(targetId).catch(() => {});
        session.devToolsWv.remove();
        this.syncActiveTab(this.getActiveTab());

        setTimeout(() => {
            window.electronAPI?.detachDevTools?.(targetId).catch(() => {});
        }, 60);
    }
}
