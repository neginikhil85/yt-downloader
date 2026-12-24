// ==========================================================================
// YT Studio Pro — In-App Error & Crash Console Panel
// Shows live main-process, renderer, webview, adblock, network & crash logs,
// plus the tail of `crash.log`, with filtering, search, copy & clear.
// ==========================================================================

import { appEvents } from '../../core/eventBus.js';

const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'crash', label: 'Crashes' },
    { id: 'error', label: 'Errors' },
    { id: 'warn', label: 'Warnings' },
    { id: 'webview', label: 'Browser' },
    { id: 'main', label: 'Main' }
];

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatTime(iso) {
    try {
        return new Date(iso).toLocaleTimeString([], { hour12: false });
    } catch {
        return '';
    }
}

export class ErrorConsolePanel {
    constructor() {
        this.entries = [];
        this.crashLogPath = '';
        this.crashLogTail = '';
        this.activeTab = 'live';
        this.activeFilter = 'all';
        this.searchQuery = '';
        this.isVisible = false;
        this.badgeEl = document.getElementById('ext-error-console-badge');

        this._buildDom();
        this._bindEvents();
        this._refreshFromMain();
    }

    _buildDom() {
        this.overlayEl = document.createElement('div');
        this.overlayEl.className = 'error-console-overlay';
        this.overlayEl.id = 'app-error-console-overlay';
        this.overlayEl.innerHTML = `
            <div class="error-console-sheet" role="dialog" aria-label="App Error Console">
                <div class="error-console-header">
                    <div class="error-console-title-group">
                        <span class="error-console-title">Error &amp; Crash Console</span>
                        <div class="error-console-tabs">
                            <button type="button" class="error-console-tab active" data-tab="live">Live Logs</button>
                            <button type="button" class="error-console-tab" data-tab="crashfile">crash.log</button>
                        </div>
                    </div>
                    <div class="error-console-actions">
                        <button type="button" class="error-console-btn" data-action="copy">Copy</button>
                        <button type="button" class="error-console-btn" data-action="open-file">Open File</button>
                        <button type="button" class="error-console-btn" data-action="refresh">Refresh</button>
                        <button type="button" class="error-console-btn" data-action="clear">Clear</button>
                        <button type="button" class="error-console-btn close" data-action="close" aria-label="Close">×</button>
                    </div>
                </div>
                <div class="error-console-toolbar" id="error-console-toolbar">
                    <div class="error-console-filters">
                        ${FILTERS.map((f) => `<button type="button" class="error-filter-pill${f.id === 'all' ? ' active' : ''}" data-filter="${f.id}">${f.label}</button>`).join('')}
                    </div>
                    <input type="search" class="error-console-search" id="error-console-search" placeholder="Filter by message, URL, or source…">
                </div>
                <div class="error-console-body" id="error-console-body"></div>
                <div class="error-console-status">
                    <span id="error-console-count">0 entries</span>
                    <span id="error-console-path"></span>
                </div>
            </div>
        `;

        document.body.appendChild(this.overlayEl);
        this.bodyEl = this.overlayEl.querySelector('#error-console-body');
        this.toolbarEl = this.overlayEl.querySelector('#error-console-toolbar');
        this.searchEl = this.overlayEl.querySelector('#error-console-search');
        this.countEl = this.overlayEl.querySelector('#error-console-count');
        this.pathEl = this.overlayEl.querySelector('#error-console-path');
    }

    _bindEvents() {
        this.overlayEl.addEventListener('click', (e) => {
            if (e.target === this.overlayEl) this.close();
        });

        this.overlayEl.querySelectorAll('.error-console-tab').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.activeTab = btn.dataset.tab || 'live';
                this.overlayEl.querySelectorAll('.error-console-tab').forEach((t) => t.classList.toggle('active', t === btn));
                this.toolbarEl.style.display = this.activeTab === 'live' ? 'flex' : 'none';
                this._render();
            });
        });

        this.overlayEl.querySelectorAll('.error-filter-pill').forEach((pill) => {
            pill.addEventListener('click', () => {
                this.activeFilter = pill.dataset.filter || 'all';
                this.overlayEl.querySelectorAll('.error-filter-pill').forEach((p) => p.classList.toggle('active', p === pill));
                this._render();
            });
        });

        this.searchEl?.addEventListener('input', (e) => {
            this.searchQuery = String(e.target.value || '').trim().toLowerCase();
            this._render();
        });

        this.overlayEl.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close());
        this.overlayEl.querySelector('[data-action="refresh"]')?.addEventListener('click', () => this._refreshFromMain());
        this.overlayEl.querySelector('[data-action="copy"]')?.addEventListener('click', () => this._copyVisible());
        this.overlayEl.querySelector('[data-action="open-file"]')?.addEventListener('click', () => {
            window.electronAPI?.diagnosticsOpenCrashLog?.();
        });
        this.overlayEl.querySelector('[data-action="clear"]')?.addEventListener('click', async () => {
            await window.electronAPI?.diagnosticsClearLogs?.();
            this.entries = [];
            this._syncBadge();
            this._render();
        });

        window.electronAPI?.onDiagnosticsLogEntry?.((entry) => {
            if (!entry) return;
            this.entries.push(entry);
            if (this.entries.length > 500) this.entries.splice(0, this.entries.length - 500);
            this._syncBadge();
            if (this.isVisible && this.activeTab === 'live') this._render();
        });

        appEvents.on('diagnostics:open-console', () => this.open());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isVisible) this.close();
        });
    }

    async _refreshFromMain() {
        try {
            const data = await window.electronAPI?.diagnosticsGetLogs?.();
            if (!data) return;
            this.entries = Array.isArray(data.entries) ? data.entries : [];
            this.crashLogPath = data.crashLogPath || '';
            this.crashLogTail = data.crashLogTail || '';
            if (this.pathEl) this.pathEl.textContent = this.crashLogPath;
            this._syncBadge();
            if (this.isVisible) this._render();
        } catch (_) {}
    }

    _syncBadge() {
        if (!this.badgeEl) return;
        const count = this.entries.filter((e) => e.level === 'error' || e.level === 'crash').length;
        this.badgeEl.hidden = count === 0;
        this.badgeEl.textContent = count > 99 ? '99+' : String(count);
    }

    _getFilteredEntries() {
        const filter = this.activeFilter;
        const q = this.searchQuery;
        return this.entries.filter((e) => {
            if (filter === 'crash' && e.level !== 'crash') return false;
            if (filter === 'error' && e.level !== 'error' && e.level !== 'crash') return false;
            if (filter === 'warn' && e.level !== 'warn') return false;
            if (filter === 'webview' && e.source !== 'webview') return false;
            if (filter === 'main' && !['main', 'adblock', 'network', 'crash'].includes(e.source)) return false;
            if (q) {
                const hay = `${e.message} ${e.detail} ${e.source} ${e.category} ${e.url}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    _render() {
        if (!this.bodyEl) return;
        if (this.activeTab === 'crashfile') {
            this.bodyEl.innerHTML = this.crashLogTail
                ? `<pre class="error-crash-pre">${escapeHtml(this.crashLogTail)}</pre>`
                : `<div class="error-console-empty">No crash.log entries recorded yet.</div>`;
            if (this.countEl) this.countEl.textContent = this.crashLogTail ? 'Showing latest 64 KB of crash.log' : 'crash.log empty';
            return;
        }

        const list = this._getFilteredEntries().slice().reverse();
        if (this.countEl) this.countEl.textContent = `${list.length} of ${this.entries.length} entries`;

        if (list.length === 0) {
            this.bodyEl.innerHTML = `<div class="error-console-empty">No matching errors, warnings, or crashes recorded.</div>`;
            return;
        }

        this.bodyEl.innerHTML = list.map((e) => {
            const detailText = [
                e.url ? `URL: ${e.url}` : '',
                e.category ? `Category: ${e.category}` : '',
                e.detail || ''
            ].filter(Boolean).join('\n');

            return `
                <div class="error-log-row level-${escapeHtml(e.level)}" data-log-id="${e.id}">
                    <div class="error-log-summary">
                        <span class="error-log-time">${escapeHtml(formatTime(e.timestamp))}</span>
                        <span class="error-log-badge level-${escapeHtml(e.level)}">${escapeHtml(e.level)}</span>
                        <span class="error-log-source">${escapeHtml(e.source)}</span>
                        <span class="error-log-msg">${escapeHtml(e.message)}</span>
                    </div>
                    <pre class="error-log-detail">${escapeHtml(detailText || 'No additional detail')}</pre>
                </div>
            `;
        }).join('');

        this.bodyEl.querySelectorAll('.error-log-summary').forEach((summary) => {
            summary.addEventListener('click', () => {
                summary.parentElement?.classList.toggle('expanded');
            });
        });
    }

    async _copyVisible() {
        const text = this.activeTab === 'crashfile'
            ? this.crashLogTail
            : this._getFilteredEntries().map((e) => `[${e.timestamp}] [${e.level.toUpperCase()}] [${e.source}/${e.category}] ${e.message}${e.url ? `\n  URL: ${e.url}` : ''}${e.detail ? `\n  ${e.detail}` : ''}`).join('\n\n');
        try {
            await navigator.clipboard.writeText(text || '');
        } catch (_) {}
    }

    isOpen() {
        return this.isVisible;
    }

    open() {
        this.isVisible = true;
        this.overlayEl.classList.add('open');
        this._refreshFromMain();
    }

    close() {
        this.isVisible = false;
        this.overlayEl.classList.remove('open');
    }

    toggle() {
        if (this.isVisible) this.close();
        else this.open();
    }
}

let singleton = null;

export function initErrorConsole() {
    if (!singleton) singleton = new ErrorConsolePanel();
    return singleton;
}
