import { escapeHtml } from './utils.js';
import { appEvents } from '../core/eventBus.js';
import { state } from './state.js';

const FOLDER_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
const PLAY_ICON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';
const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const SORT_STORAGE_KEY = 'bruno.librarySortOrder';
const VALID_SORT_ORDERS = new Set(['name-asc', 'name-desc', 'date-desc', 'date-asc', 'size-desc', 'size-asc']);

let listenersBound = false;
// System folder picked via "Open Folder"; null means the app's download save path.
let pickedLibraryDir = null;
let cachedLibraryFiles = [];
let cachedLibraryDir = '';

function getActiveLibraryDir() {
    return pickedLibraryDir || state.userSettings?.savePath || '';
}

function getSavedSortOrder() {
    try {
        const stored = localStorage.getItem(SORT_STORAGE_KEY);
        if (stored && VALID_SORT_ORDERS.has(stored)) return stored;
    } catch (e) {}
    return 'name-asc';
}

function saveSortOrder(order) {
    if (!VALID_SORT_ORDERS.has(order)) return;
    try {
        localStorage.setItem(SORT_STORAGE_KEY, order);
    } catch (e) {}
}

function sortLibraryFiles(files, sortOrder) {
    const list = [...(files || [])];
    list.sort((a, b) => {
        if (sortOrder === 'name-desc') {
            return NATURAL_COLLATOR.compare(b.name || '', a.name || '');
        }
        if (sortOrder === 'date-desc') {
            const diff = (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0);
            return diff !== 0 ? diff : NATURAL_COLLATOR.compare(a.name || '', b.name || '');
        }
        if (sortOrder === 'date-asc') {
            const diff = (Number(a.mtimeMs) || 0) - (Number(b.mtimeMs) || 0);
            return diff !== 0 ? diff : NATURAL_COLLATOR.compare(a.name || '', b.name || '');
        }
        if (sortOrder === 'size-desc') {
            const diff = (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0);
            return diff !== 0 ? diff : NATURAL_COLLATOR.compare(a.name || '', b.name || '');
        }
        if (sortOrder === 'size-asc') {
            const diff = (Number(a.sizeBytes) || 0) - (Number(b.sizeBytes) || 0);
            return diff !== 0 ? diff : NATURAL_COLLATOR.compare(a.name || '', b.name || '');
        }
        return NATURAL_COLLATOR.compare(a.name || '', b.name || '');
    });
    return list;
}

async function pickLibraryFolder() {
    const selected = await window.electronAPI.selectFolder(state.userSettings?.savePath || '');
    if (!selected) return;
    pickedLibraryDir = selected;
    await loadLibraryFiles();
}

function renderLibraryGrid(rawFiles, savePath) {
    const libraryGrid = document.getElementById('library-grid');
    const libraryCountText = document.getElementById('library-count-text');
    const totalStatPill = document.getElementById('library-total-size');
    if (!libraryGrid) return;

    libraryGrid.innerHTML = '';

    if (!rawFiles || rawFiles.length === 0) {
        if (libraryCountText) libraryCountText.textContent = `No saved media files in ${savePath || 'your folder'}`;
        if (totalStatPill) totalStatPill.textContent = '0 files';
        libraryGrid.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1;">
                <svg class="empty-svg" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                <h3>Your Library is Empty</h3>
                <p>Downloaded videos from Explore Feed or Direct Download will appear here ready for offline playback.</p>
            </div>`;
        return;
    }

    const sortOrder = getSavedSortOrder();
    const files = sortLibraryFiles(rawFiles, sortOrder);

    if (libraryCountText) libraryCountText.textContent = `${files.length} saved media file${files.length === 1 ? '' : 's'} • ${savePath}`;
    if (totalStatPill) totalStatPill.textContent = `${files.length} video${files.length === 1 ? '' : 's'} offline`;

    const localPlaylistItems = files.map((item) => ({
        ...item,
        id: item.fullPath,
        title: item.name,
        uploader: `${item.size || ''} ${item.ext || ''}`.trim() || 'Saved File'
    }));

    const finderTitle = navigator.userAgent.includes('Mac') ? 'Reveal in Finder' : 'Show in Folder';

    files.forEach((f) => {
        const card = document.createElement('div');
        card.className = 'library-media-card';
        const safeName = escapeHtml(f.name);
        const safeExt = escapeHtml(String(f.ext || 'VIDEO').toUpperCase());
        const safeSize = escapeHtml(f.size || '');
        const safeDate = escapeHtml(f.date || '');

        card.innerHTML = `
            <div class="library-thumb-tile" title="Click to play">
                <div class="library-thumb-play">${PLAY_ICON_SVG}</div>
                <span class="library-ext-badge">${safeExt}</span>
                ${safeSize ? `<span class="duration-badge">${safeSize}</span>` : ''}
            </div>
            <div class="library-card-row">
                <div class="library-card-meta-col">
                    <h3 class="card-title" title="${safeName}">${safeName}</h3>
                    <div class="yt-card-subline">${safeDate}${safeSize ? ` • ${safeSize}` : ''}</div>
                </div>
                <button class="yt-card-action-btn btn-finder-action" type="button" title="${finderTitle}" aria-label="${finderTitle}">
                    ${FOLDER_ICON_SVG}
                </button>
            </div>
        `;

        const triggerPlay = () => {
            appEvents.emit('player:play-local', {
                ...f,
                id: f.fullPath,
                title: f.name,
                watchContext: {
                    sourceView: 'library',
                    playlistTitle: 'Saved Library Videos',
                    playlistChannel: `${files.length} saved file${files.length === 1 ? '' : 's'}`,
                    playlistItems: localPlaylistItems
                }
            });
        };

        card.querySelector('.library-thumb-tile')?.addEventListener('click', triggerPlay);
        card.querySelector('.library-card-meta-col')?.addEventListener('click', triggerPlay);
        card.querySelector('.btn-finder-action')?.addEventListener('click', (e) => {
            e.stopPropagation();
            window.electronAPI.openInFinder(f.fullPath);
        });

        libraryGrid.appendChild(card);
    });
}

export function initLibraryManager() {
    appEvents.on('view:changed', ({ to }) => {
        if (to === 'library') loadLibraryFiles();
    });

    if (!listenersBound) {
        listenersBound = true;
        const btnOpenFolder = document.getElementById('btn-library-open-folder');
        btnOpenFolder?.addEventListener('click', () => {
            pickLibraryFolder().catch((err) => console.error('Library folder pick failed:', err));
        });

        const sortSelect = document.getElementById('library-sort-select');
        if (sortSelect) {
            sortSelect.value = getSavedSortOrder();
            sortSelect.addEventListener('change', () => {
                saveSortOrder(sortSelect.value);
                renderLibraryGrid(cachedLibraryFiles, cachedLibraryDir);
            });
        }
    }
}

export async function loadLibraryFiles() {
    const savePath = getActiveLibraryDir();
    const files = await window.electronAPI.getLibraryFiles(savePath);
    cachedLibraryFiles = files || [];
    cachedLibraryDir = savePath;

    const sortSelect = document.getElementById('library-sort-select');
    if (sortSelect) sortSelect.value = getSavedSortOrder();

    renderLibraryGrid(cachedLibraryFiles, savePath);
}
