import { escapeHtml } from '../../utils.js';

const ICONS = {
    pause: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>',
    resume: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>',
    cancel: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    retry: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>',
    play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>',
    folder: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    chevron: '<svg class="dl-pl-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"></polyline></svg>'
};

const ITEM_ACTIONS_BY_STATUS = {
    downloading: [['pause', 'Pause'], ['cancel', 'Cancel']],
    queued: [['cancel', 'Skip']],
    paused: [['resume', 'Resume'], ['cancel', 'Cancel']],
    completed: [['play', 'Play'], ['folder', 'Show in folder']],
    cancelled: [['retry', 'Retry']],
    error: [['retry', 'Retry']]
};

const PROGRESS_STATUSES = new Set(['downloading', 'paused']);

const panelId = (dl) => `pl-panel-${dl.id}`;
const listId = (dl) => `pl-list-${dl.id}`;
const rowId = (dl, item) => `pl-row-${dl.id}-${item.key}`;

function describeItem(item) {
    const pct = Math.round(item.percent || 0);
    switch (item.status) {
        case 'downloading':
            if (item.speed === 'Connecting...') return 'Starting...';
            return [`${pct}%`, item.totalSize, item.speed, item.eta && `${item.eta} left`].filter(Boolean).join(' · ');
        case 'queued': return 'Queued';
        case 'paused': return `Paused at ${pct}%`;
        case 'completed': return item.totalSize ? `Downloaded · ${item.totalSize}` : 'Downloaded';
        case 'cancelled': return 'Cancelled';
        case 'error': return item.error || 'Failed';
        default: return '';
    }
}

function buildActionButtons(item) {
    const actions = ITEM_ACTIONS_BY_STATUS[item.status] || [];
    return actions.map(([action, label]) => `
        <button type="button" class="dl-pl-btn dl-pl-btn-${action}" data-pl-action="${action}" title="${label}" aria-label="${label}">${ICONS[action]}</button>
    `).join('');
}

function buildRowInner(item) {
    const marker = item.status === 'completed' ? ICONS.check : item.position;
    const bar = PROGRESS_STATUSES.has(item.status)
        ? `<div class="dl-pl-bar"><div class="dl-pl-bar-fill" style="width: ${item.percent || 0}%;"></div></div>`
        : '';
    return `
        <span class="dl-pl-index">${marker}</span>
        <div class="dl-pl-main">
            <div class="dl-pl-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
            <div class="dl-pl-meta" title="${escapeHtml(item.errorDetail || '')}">${escapeHtml(describeItem(item))}</div>
            ${bar}
        </div>
        <div class="dl-pl-actions">${buildActionButtons(item)}</div>
    `;
}

function buildRow(dl, item) {
    return `<div class="dl-pl-row is-${item.status}" id="${rowId(dl, item)}" data-key="${item.key}" data-status="${item.status}">${buildRowInner(item)}</div>`;
}

function keepRowVisible(list, row) {
    if (list.hidden) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop || bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = Math.max(0, top - 6);
    }
}

function scrollToActiveRow(dl) {
    const list = document.getElementById(listId(dl));
    const row = list?.querySelector('.dl-pl-row.is-downloading');
    if (list && row) keepRowVisible(list, row);
}

function bindPanelEvents(dl, panel, onItemAction) {
    const toggle = panel.querySelector('.dl-pl-toggle');
    const list = panel.querySelector('.dl-pl-list');

    toggle.addEventListener('click', () => {
        list.hidden = !list.hidden;
        toggle.setAttribute('aria-expanded', String(!list.hidden));
        panel.classList.toggle('open', !list.hidden);
        scrollToActiveRow(dl);
    });

    list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pl-action]');
        const row = btn?.closest('.dl-pl-row');
        if (btn && row) onItemAction(btn.dataset.plAction, row.dataset.key);
    });
}

export function mountPlaylistPanel(dl, onItemAction) {
    const card = document.getElementById(`card-${dl.id}`);
    if (!card || document.getElementById(panelId(dl))) return;

    const panel = document.createElement('div');
    panel.className = 'dl-pl-panel';
    panel.id = panelId(dl);
    panel.innerHTML = `
        <button type="button" class="dl-pl-toggle" aria-expanded="false">
            ${ICONS.chevron}
            <span class="dl-pl-toggle-label">Videos</span>
            <span class="dl-pl-toggle-count" id="pl-count-${dl.id}">Fetching...</span>
        </button>
        <div class="dl-pl-list" id="${listId(dl)}" hidden>
            <div class="dl-pl-empty">Fetching playlist videos...</div>
        </div>
    `;
    card.appendChild(panel);
    bindPanelEvents(dl, panel, onItemAction);
}

export function unmountPlaylistPanel(dl) {
    document.getElementById(panelId(dl))?.remove();
}

export function renderPlaylistItems(dl) {
    const list = document.getElementById(listId(dl));
    if (!list) return;
    list.innerHTML = dl.items.length
        ? dl.items.map((item) => buildRow(dl, item)).join('')
        : '<div class="dl-pl-empty">No videos found in this playlist.</div>';
}

export function updatePlaylistItemRow(dl, item) {
    const row = document.getElementById(rowId(dl, item));
    if (!row) return;

    if (row.dataset.status !== item.status) {
        row.className = `dl-pl-row is-${item.status}`;
        row.dataset.status = item.status;
        row.innerHTML = buildRowInner(item);
        if (item.status === 'downloading') keepRowVisible(row.parentElement, row);
        return;
    }

    const meta = row.querySelector('.dl-pl-meta');
    const fill = row.querySelector('.dl-pl-bar-fill');
    if (meta) meta.textContent = describeItem(item);
    if (fill) fill.style.width = `${item.percent || 0}%`;
}

export function updatePlaylistToggleCount(dl, summary) {
    const countEl = document.getElementById(`pl-count-${dl.id}`);
    if (!countEl) return;
    if (!dl.itemsLoaded) {
        countEl.textContent = 'Fetching...';
        return;
    }
    const parts = [`${summary.completed}/${summary.total} done`];
    if (summary.failed > 0) parts.push(`${summary.failed} failed`);
    countEl.textContent = parts.join(' · ');
}
