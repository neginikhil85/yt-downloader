import { state, saveSettings, subscribeSettings } from '../state.js';

function renderSaveLocation(settings) {
    const chip = document.getElementById('downloads-location-chip');
    const pathEl = document.getElementById('downloads-location-path');
    if (!chip || !pathEl) return;
    const savePath = settings?.savePath || '';
    pathEl.textContent = savePath || 'No folder selected';
    chip.title = savePath ? `Downloads are saved to: ${savePath}` : '';
}

function openSaveFolder() {
    const savePath = state.userSettings?.savePath;
    if (savePath) window.electronAPI.openInFinder(savePath);
}

export async function changeSaveLocation() {
    const currentPath = state.userSettings?.savePath || '';
    const selected = await window.electronAPI.selectFolder(currentPath);
    if (selected && selected !== currentPath) saveSettings({ savePath: selected });
    return state.userSettings?.savePath || '';
}

export function initDownloadLocationControls() {
    document.getElementById('btn-downloads-open-folder')?.addEventListener('click', openSaveFolder);
    document.getElementById('btn-downloads-change-location')?.addEventListener('click', () => {
        changeSaveLocation().catch((err) => console.error('Change download location failed:', err));
    });

    subscribeSettings(renderSaveLocation);
    renderSaveLocation(state.userSettings);
}
