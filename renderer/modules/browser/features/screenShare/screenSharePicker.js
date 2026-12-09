// Chrome-style "Choose what to share" dialog for getDisplayMedia requests (Meet, Zoom web, Teams web...).
import { AUDIO_TOGGLE_MARKUP, bindAudioToggle } from './screenShareAudioToggle.js';

const MONITOR_ICON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>';

const PICKER_MARKUP = `
    <div class="modal-card ssp-card">
        <div class="ssp-header">
            <span class="ssp-header-icon">${MONITOR_ICON_SVG}</span>
            <div class="ssp-heading">
                <h3 id="ssp-title">Choose what to share</h3>
                <p class="ssp-subtitle"><strong id="ssp-origin"></strong> wants to share the contents of your screen.</p>
            </div>
            <button class="btn-close-modal" id="screen-share-picker-close" type="button" aria-label="Cancel">✕</button>
        </div>
        <div class="ssp-tabs" role="tablist">
            <button class="ssp-tab" type="button" role="tab" data-ssp-tab="screen">Entire screen <span class="ssp-count" data-ssp-count="screen">0</span></button>
            <button class="ssp-tab" type="button" role="tab" data-ssp-tab="window">Window <span class="ssp-count" data-ssp-count="window">0</span></button>
        </div>
        <div class="ssp-grid" id="ssp-grid" role="listbox" aria-label="Shareable sources"></div>
        <div class="ssp-footer">
            ${AUDIO_TOGGLE_MARKUP}
            <button class="btn-secondary" id="screen-share-picker-cancel" type="button">Cancel</button>
            <button class="btn-primary" id="screen-share-picker-share" type="button" disabled>Share</button>
        </div>
    </div>
`;

const ui = {};
let audioToggle = null;
let current = { requestId: null, sources: [], selectedId: null, activeTab: 'screen' };

function formatOrigin(origin) {
    try {
        return new URL(origin).host || origin;
    } catch (_) {
        return origin || 'This site';
    }
}

function buildSourceTile(source) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ssp-source';
    tile.dataset.sourceId = source.id;
    tile.setAttribute('role', 'option');
    tile.title = source.name;

    const thumb = document.createElement('span');
    thumb.className = 'ssp-thumb';
    if (source.thumbnail) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = source.thumbnail;
        thumb.appendChild(img);
    }

    const label = document.createElement('span');
    label.className = 'ssp-source-name';
    if (source.appIcon) {
        const icon = document.createElement('img');
        icon.className = 'ssp-app-icon';
        icon.alt = '';
        icon.src = source.appIcon;
        label.appendChild(icon);
    }
    const text = document.createElement('span');
    text.textContent = source.name;
    label.appendChild(text);

    tile.append(thumb, label);
    tile.addEventListener('click', () => selectSource(source.id));
    tile.addEventListener('dblclick', () => {
        selectSource(source.id);
        finish(true);
    });
    return tile;
}

function selectSource(sourceId) {
    current.selectedId = sourceId;
    ui.grid.querySelectorAll('.ssp-source').forEach((el) => {
        const isSelected = el.dataset.sourceId === sourceId;
        el.classList.toggle('selected', isSelected);
        el.setAttribute('aria-selected', String(isSelected));
    });
    ui.btnShare.disabled = !sourceId;
}

function renderTab(tab) {
    current.activeTab = tab;
    ui.root.querySelectorAll('.ssp-tab').forEach((el) => {
        el.classList.toggle('active', el.dataset.sspTab === tab);
        el.setAttribute('aria-selected', String(el.dataset.sspTab === tab));
    });

    const visible = current.sources.filter((s) => s.type === tab);
    ui.grid.innerHTML = '';
    ui.grid.classList.toggle('is-empty', visible.length === 0);
    if (visible.length === 0) {
        ui.grid.textContent = tab === 'screen' ? 'No screens detected.' : 'No shareable windows are open.';
    } else {
        visible.forEach((source) => ui.grid.appendChild(buildSourceTile(source)));
    }

    const keepSelection = visible.some((s) => s.id === current.selectedId);
    selectSource(keepSelection ? current.selectedId : (tab === 'screen' ? visible[0]?.id || null : null));
}

function finish(shouldShare) {
    if (!current.requestId) return;
    const payload = {
        requestId: current.requestId,
        sourceId: shouldShare ? current.selectedId : null,
        shareAudio: shouldShare && audioToggle.isOn()
    };
    current = { requestId: null, sources: [], selectedId: null, activeTab: 'screen' };
    ui.root.style.display = 'none';
    ui.grid.innerHTML = '';
    window.electronAPI.respondScreenSharePick(payload).catch((err) => console.warn('Screen share response failed:', err));
}

function openPicker({ requestId, origin, audio, sources = [] }) {
    current = { requestId, sources, selectedId: null, activeTab: 'screen' };
    ui.origin.textContent = formatOrigin(origin);
    audioToggle.reset(audio);
    ['screen', 'window'].forEach((type) => {
        const countEl = ui.root.querySelector(`[data-ssp-count="${type}"]`);
        if (countEl) countEl.textContent = String(sources.filter((s) => s.type === type).length);
    });
    ui.root.style.display = 'flex';
    renderTab(sources.some((s) => s.type === 'screen') ? 'screen' : 'window');
    ui.btnShare.focus();
}

function mountPicker() {
    const root = document.createElement('div');
    root.className = 'modal-overlay ssp-overlay';
    root.id = 'screen-share-picker';
    root.style.display = 'none';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'ssp-title');
    root.innerHTML = PICKER_MARKUP;
    document.body.appendChild(root);

    Object.assign(ui, {
        root,
        grid: root.querySelector('#ssp-grid'),
        origin: root.querySelector('#ssp-origin'),
        btnShare: root.querySelector('#screen-share-picker-share')
    });
    audioToggle = bindAudioToggle(root, (isOn) => {
        ui.btnShare.textContent = isOn ? 'Share with audio' : 'Share';
    });

    root.querySelector('#screen-share-picker-cancel').addEventListener('click', () => finish(false));
    root.querySelector('#screen-share-picker-close').addEventListener('click', () => finish(false));
    ui.btnShare.addEventListener('click', () => finish(true));
    root.querySelectorAll('.ssp-tab').forEach((tab) => {
        tab.addEventListener('click', () => renderTab(tab.dataset.sspTab));
    });
    document.addEventListener('keydown', (e) => {
        if (!current.requestId) return;
        if (e.key === 'Escape') finish(false);
        // Focused buttons handle Enter natively (e.g. Enter on Cancel must not share).
        else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !ui.btnShare.disabled) finish(true);
    });
}

export function initScreenSharePicker() {
    if (!window.electronAPI?.onScreenSharePick || ui.root) return;
    mountPicker();
    window.electronAPI.onScreenSharePick((payload) => openPicker(payload || {}));
}
