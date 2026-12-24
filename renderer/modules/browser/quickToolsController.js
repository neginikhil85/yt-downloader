// ==========================================================================
// YT Studio Pro — Minimal Page Tools Controller
// Controls built-in Ad & Tracker Shield, page Dark Mode, Video PiP,
// docked DevTools toggle, and cache-bypassing Hard Reload.
// ==========================================================================

import { DARK_READER_CSS } from '../../data/pageStyles.js';
import { USER_AGENTS } from '../../data/userAgents.js';
import { appEvents } from '../../core/eventBus.js';

export class QuickToolsController {
    constructor({
        extPanel,
        btnExtensions,
        extCloseBtn,
        extStatusPill,
        extRowAdblock,
        extRowDarkmode,
        extToggleAdblock,
        extToggleDarkmode,
        extBtnPip,
        extBtnDevtools,
        extBtnHardReload,
        extBtnErrorConsole,
        getActiveTab,
        getAllTabs,
        onBeforeOpen,
        onToggleDevTools
    }) {
        this.extPanel = extPanel;
        this.btnExtensions = btnExtensions;
        this.extCloseBtn = extCloseBtn;
        this.extStatusPill = extStatusPill;
        this.extRowAdblock = extRowAdblock;
        this.extRowDarkmode = extRowDarkmode;
        this.extToggleAdblock = extToggleAdblock;
        this.extToggleDarkmode = extToggleDarkmode;
        this.extBtnPip = extBtnPip;
        this.extBtnDevtools = extBtnDevtools;
        this.extBtnHardReload = extBtnHardReload;
        this.extBtnErrorConsole = extBtnErrorConsole;

        this.getActiveTab = getActiveTab || (() => null);
        this.getAllTabs = getAllTabs || (() => []);
        this.onBeforeOpen = onBeforeOpen || (() => {});
        this.onToggleDevTools = onToggleDevTools || null;

        this.globalAdBlock = true;
        this.globalDarkMode = false;
        this.currentUaKey = 'desktop';

        this.init();
    }

    isOpen() {
        return Boolean(this.extPanel && this.extPanel.classList.contains('open'));
    }

    close() {
        this.extPanel?.classList.remove('open');
    }

    position() {
        if (!this.extPanel || !this.btnExtensions) return;
        const parent = this.extPanel.offsetParent || this.extPanel.parentElement;
        if (!parent) return;
        const btn = this.btnExtensions.getBoundingClientRect();
        const box = parent.getBoundingClientRect();
        this.extPanel.style.top = `${btn.bottom - box.top + 6}px`;
        const idealRight = box.right - btn.right;
        const maxRight = Math.max(8, box.width - (this.extPanel.offsetWidth || 276) - 8);
        this.extPanel.style.right = `${Math.max(8, Math.min(idealRight, maxRight))}px`;
    }

    _syncAdblockUi(enabled) {
        const isEnabled = Boolean(enabled);
        this.globalAdBlock = isEnabled;
        if (this.extToggleAdblock) this.extToggleAdblock.checked = isEnabled;
        this.extRowAdblock?.classList.toggle('is-active', isEnabled);
        if (this.extStatusPill) {
            this.extStatusPill.textContent = isEnabled ? 'Active' : 'Paused';
            this.extStatusPill.classList.toggle('is-paused', !isEnabled);
        }
    }

    _syncDarkModeUi(enabled) {
        const isEnabled = Boolean(enabled);
        this.globalDarkMode = isEnabled;
        if (this.extToggleDarkmode) this.extToggleDarkmode.checked = isEnabled;
        this.extRowDarkmode?.classList.toggle('is-active', isEnabled);
    }

    init() {
        if (this.btnExtensions && this.extPanel) {
            this.btnExtensions.addEventListener('click', (e) => {
                e.stopPropagation();
                const willOpen = !this.isOpen();
                if (willOpen) {
                    this.onBeforeOpen();
                    this.syncAdblockToggle();
                    this.extPanel.classList.add('open');
                    this.position();
                } else {
                    this.close();
                }
            });
        }

        window.addEventListener('resize', () => {
            if (this.isOpen()) this.position();
        });

        this.extCloseBtn?.addEventListener('click', () => this.close());

        document.addEventListener('click', (e) => {
            if (!this.isOpen()) return;
            if (!this.extPanel.contains(e.target) && (!this.btnExtensions || !this.btnExtensions.contains(e.target))) {
                this.close();
            }
        });

        if (this.extToggleAdblock) {
            this.extToggleAdblock.addEventListener('change', (e) => this.toggleAdBlock(e.target.checked));
            this.syncAdblockToggle();
        }
        this.extToggleDarkmode?.addEventListener('change', (e) => this.toggleDarkMode(e.target.checked));
        this.extBtnPip?.addEventListener('click', () => this.triggerVideoPip());
        this.extBtnDevtools?.addEventListener('click', () => this.openDevTools());
        this.extBtnHardReload?.addEventListener('click', () => this.clearCache());
        this.extBtnErrorConsole?.addEventListener('click', () => {
            this.close();
            appEvents.emit('diagnostics:open-console');
        });
    }

    async syncAdblockToggle() {
        if (!window.electronAPI?.adblockGetState) return;
        try {
            const state = await window.electronAPI.adblockGetState();
            if (state && typeof state.enabled === 'boolean') {
                this._syncAdblockUi(state.enabled);
            }
        } catch (_) {}
    }

    applyInjections(wv) {
        if (!wv || !this.globalDarkMode) return;
        wv.insertCSS(DARK_READER_CSS).catch(() => {});
    }

    getUserAgent() {
        return USER_AGENTS[this.currentUaKey] || USER_AGENTS.desktop;
    }

    async toggleAdBlock(enable) {
        const next = Boolean(enable);
        if (this.extToggleAdblock) this.extToggleAdblock.disabled = true;
        this._syncAdblockUi(next);

        try {
            if (window.electronAPI?.adblockSetEnabled) {
                const res = await window.electronAPI.adblockSetEnabled(next);
                if (res && typeof res.enabled === 'boolean') {
                    this._syncAdblockUi(res.enabled);
                }
            }
        } catch (err) {
            console.warn('[QuickTools] Adblock toggle failed:', err);
        } finally {
            if (this.extToggleAdblock) this.extToggleAdblock.disabled = false;
        }

        // Bypass cache so newly allowed/blocked requests and cosmetics take effect immediately
        this.getAllTabs().forEach((t) => {
            if (!t.webviewEl || t.url === 'about:home' || t.url === 'about:addons') return;
            if (typeof t.webviewEl.reloadIgnoringCache === 'function') {
                t.webviewEl.reloadIgnoringCache();
            } else if (typeof t.webviewEl.reload === 'function') {
                t.webviewEl.reload();
            }
        });
    }

    toggleDarkMode(enable) {
        this._syncDarkModeUi(enable);
        this.getAllTabs().forEach((t) => {
            if (!t.webviewEl || t.url === 'about:home' || t.url === 'about:addons') return;
            if (this.globalDarkMode) {
                t.webviewEl.insertCSS(DARK_READER_CSS).catch(() => {});
            } else if (typeof t.webviewEl.reload === 'function') {
                t.webviewEl.reload();
            }
        });
    }

    triggerVideoPip() {
        const activeTab = this.getActiveTab();
        if (activeTab?.webviewEl) {
            const pipCode = `
                (function() {
                    const v = document.querySelector('video');
                    if (v) {
                        if (document.pictureInPictureElement) document.exitPictureInPicture();
                        else if (v.requestPictureInPicture) v.requestPictureInPicture();
                    } else {
                        alert('No active video found on this page.');
                    }
                })();
            `;
            activeTab.webviewEl.executeJavaScript(pipCode).catch(() => {});
        }
        this.close();
    }

    openDevTools() {
        const activeTab = this.getActiveTab();
        if (activeTab?.webviewEl) {
            if (typeof this.onToggleDevTools === 'function') {
                this.onToggleDevTools(activeTab);
            } else if (activeTab.webviewEl.isDevToolsOpened?.()) {
                activeTab.webviewEl.closeDevTools();
            } else if (activeTab.webviewEl.openDevTools) {
                activeTab.webviewEl.openDevTools();
            }
        }
        this.close();
    }

    clearCache() {
        const activeTab = this.getActiveTab();
        if (activeTab?.webviewEl?.reloadIgnoringCache) {
            activeTab.webviewEl.reloadIgnoringCache();
        }
        this.close();
    }
}
