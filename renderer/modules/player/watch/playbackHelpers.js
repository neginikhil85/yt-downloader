import { byId } from '../../../core/domUtils.js';
import { state } from '../../state.js';
import { switchView } from '../../navigation.js';
import { hidePlayerError } from './playerErrorOverlay.js';
import { updateWatchSidebar } from './watchSidebar.js';

let activeStreamSeq = 0;

export function nextStreamSeq() {
    return ++activeStreamSeq;
}

export function isCurrentStreamSeq(seq) {
    return seq === activeStreamSeq;
}

export function resetMediaElements({ iframeEl, videoEl, audioEl, playerControls }) {
    if (iframeEl) {
        iframeEl.src = '';
        iframeEl.style.display = 'none';
    }
    if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.style.display = 'none';
    }
    if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute('src');
    }
    if (playerControls) playerControls.style.display = 'none';

    const tabBtnAudio = byId('tab-btn-audio');
    const audioList = byId('yt-audio-list');
    if (tabBtnAudio) tabBtnAudio.textContent = 'Audio';
    if (audioList) {
        audioList.innerHTML = '<button class="yt-menu-opt active" data-audio-key="default">Default Audio</button>';
    }
}

export function toggleLocalActionBar(localFile) {
    const dlPresets = byId('player-dl-presets');
    const localActions = byId('player-local-actions');
    const btnFinder = byId('btn-player-reveal-finder');

    if (localFile) {
        if (dlPresets) dlPresets.style.display = 'none';
        if (localActions) localActions.style.display = 'flex';
        if (btnFinder) {
            btnFinder.textContent = navigator.userAgent.includes('Mac') ? 'Reveal in Finder' : 'Show in Folder';
            btnFinder.onclick = () => window.electronAPI.openInFinder(localFile.fullPath);
        }
    } else {
        if (dlPresets) dlPresets.style.display = 'flex';
        if (localActions) localActions.style.display = 'none';
    }
}

export function loadLocalMediaFile(file) {
    nextStreamSeq();
    state.currentVideoData = file;
    state.cachedResolutions = [];
    state.cachedAudioTracks = [];
    state.selectedAudioTrack = null;
    state.currentQuality = 'auto';

    const sourceView = file?.watchContext?.sourceView || 'library';
    switchView('player', { navHighlight: sourceView });
    hidePlayerError();
    toggleLocalActionBar(file);
    updateWatchSidebar({
        video: file,
        watchContext: file?.watchContext,
        isLocal: true,
        onSelectVideo: (nextFile) => loadLocalMediaFile(nextFile)
    });

    const iframeEl = byId('cinema-iframe');
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    const playerControls = byId('player-controls');
    const playerTitle = byId('player-title');
    const playerChannel = byId('player-channel');
    const avatarEl = byId('player-channel-avatar');
    const channelStatus = document.querySelector('#view-player .channel-status');

    if (playerTitle) playerTitle.textContent = file.title || file.name || 'Local Video';
    if (playerChannel) playerChannel.textContent = file.size || 'Local Media File';
    if (channelStatus) {
        channelStatus.textContent = file.date ? `${file.ext || 'Media'} • ${file.date}` : 'Saved media file';
    }
    if (avatarEl) {
        avatarEl.textContent = '▶';
        avatarEl.style.background = 'rgba(255, 255, 255, 0.08)';
    }

    resetMediaElements({ iframeEl, videoEl, audioEl, playerControls });

    if (videoEl) {
        videoEl.onerror = null;
        videoEl.style.display = 'block';
        if (playerControls) playerControls.style.display = 'flex';
        videoEl.src = `media://${file.fullPath}`;
        videoEl.play().catch((err) => console.error('Local video play notice:', err));
    }
}
