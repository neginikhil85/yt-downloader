import { byId } from '../../core/domUtils.js';
import { state } from '../state.js';
import { switchView } from '../navigation.js';

export function bindPlaybackSync({ videoEl, audioEl, onPlayStateChanged }) {
    const iconPlay = byId('icon-play');
    const iconPause = byId('icon-pause');
    const btnPlayPause = byId('btn-play-pause');
    const centerRipple = byId('center-action-ripple');
    const ripplePlay = centerRipple?.querySelector('.ripple-icon-play');
    const ripplePause = centerRipple?.querySelector('.ripple-icon-pause');

    function triggerCenterRipple(isPlaying) {
        if (!centerRipple) return;
        if (ripplePlay) ripplePlay.style.display = isPlaying ? 'block' : 'none';
        if (ripplePause) ripplePause.style.display = isPlaying ? 'none' : 'block';
        centerRipple.classList.add('active');
        setTimeout(() => centerRipple.classList.remove('active'), 320);
    }

    function togglePlayPause(showRipple = true) {
        if (videoEl.paused) {
            videoEl.play().catch((err) => console.warn('Play notice:', err.message || err));
            if (audioEl?.src && audioEl.paused) audioEl.play().catch(() => {});
            if (showRipple) triggerCenterRipple(true);
        } else {
            videoEl.pause();
            if (audioEl?.src && !audioEl.paused) audioEl.pause();
            if (showRipple) triggerCenterRipple(false);
        }
    }

    videoEl.addEventListener('play', () => {
        if (iconPlay) iconPlay.style.display = 'none';
        if (iconPause) iconPause.style.display = 'block';
        if (btnPlayPause) btnPlayPause.title = 'Pause (k / space)';
        if (audioEl?.src && audioEl.paused) audioEl.play().catch(() => {});
        onPlayStateChanged?.(true);
    });

    videoEl.addEventListener('pause', () => {
        if (iconPlay) iconPlay.style.display = 'block';
        if (iconPause) iconPause.style.display = 'none';
        if (btnPlayPause) btnPlayPause.title = 'Play (k / space)';
        if (audioEl?.src && !audioEl.paused) audioEl.pause();
        onPlayStateChanged?.(false);
    });

    videoEl.addEventListener('seeking', () => {
        if (audioEl?.src) audioEl.currentTime = videoEl.currentTime;
    });
    videoEl.addEventListener('seeked', () => {
        if (audioEl?.src) audioEl.currentTime = videoEl.currentTime;
    });
    videoEl.addEventListener('ratechange', () => {
        if (audioEl?.src) audioEl.playbackRate = videoEl.playbackRate;
    });
    videoEl.addEventListener('volumechange', () => {
        if (audioEl?.src) {
            audioEl.volume = videoEl.volume;
            audioEl.muted = videoEl.muted;
        }
    });
    videoEl.addEventListener('ended', () => {
        if (iconPlay) iconPlay.style.display = 'block';
        if (iconPause) iconPause.style.display = 'none';
        if (audioEl?.src) audioEl.pause();
        onPlayStateChanged?.(false);
    });

    btnPlayPause?.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePlayPause(false);
    });

    return { togglePlayPause };
}

function resetMediaElements({ iframeEl, videoEl, audioEl, playerControls }) {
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

export async function loadYoutubeStream(video, onResolutionsLoaded) {
    state.currentVideoData = video;
    state.cachedResolutions = [];
    state.cachedAudioTracks = [];
    state.selectedAudioTrack = null;
    state.currentQuality = 'auto';
    switchView('player');

    const iframeEl = byId('cinema-iframe');
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    const playerControls = byId('player-controls');
    const playerTitle = byId('player-title');
    const playerChannel = byId('player-channel');
    const playerLoader = byId('player-loader');

    if (playerTitle) playerTitle.textContent = video.title;
    if (playerChannel) playerChannel.textContent = video.uploader || 'YouTube Video';

    resetMediaElements({ iframeEl, videoEl, audioEl, playerControls });

    if (playerLoader) {
        playerLoader.style.display = 'flex';
        const loaderSpan = playerLoader.querySelector('span');
        if (loaderSpan) loaderSpan.textContent = 'Connecting YouTube Stream...';
    }

    const startPlaying = (streamUrl, audioUrl) => {
        if (!streamUrl || !videoEl) return;
        if (playerLoader) playerLoader.style.display = 'none';
        videoEl.style.display = 'block';
        if (playerControls) playerControls.style.display = 'flex';

        const hideLoader = () => { if (playerLoader) playerLoader.style.display = 'none'; };
        videoEl.onerror = (e) => { console.warn('Native video playback notice:', e); hideLoader(); };
        videoEl.onloadeddata = hideLoader;
        videoEl.onplaying = hideLoader;
        videoEl.oncanplay = hideLoader;

        videoEl.src = streamUrl;
        if (audioUrl && audioEl) {
            audioEl.src = audioUrl;
            audioEl.volume = videoEl.volume;
            audioEl.muted = videoEl.muted;
            audioEl.playbackRate = videoEl.playbackRate;
        } else if (audioEl) {
            audioEl.pause();
            audioEl.removeAttribute('src');
        }

        videoEl.play().catch((err) => console.warn('Autoplay notice:', err.message || err));
        if (audioUrl && audioEl?.src) audioEl.play().catch(() => {});
    };

    try {
        const formatsRes = await window.electronAPI.getVideoFormats(video.url);
        if (formatsRes?.success) {
            if (formatsRes.resolutions?.length > 0 || formatsRes.audioTracks?.length > 0) {
                onResolutionsLoaded?.(formatsRes.resolutions || [], formatsRes.audioTracks || []);
            }
            if (formatsRes.streamUrl) {
                startPlaying(formatsRes.streamUrl, formatsRes.audioUrl);
                return;
            }
        }
    } catch (err) {
        console.warn('Fast-path format notice:', err);
    }

    try {
        const streamRes = await window.electronAPI.getStreamUrl(video.url);
        if (streamRes?.success && streamRes.streamUrl) {
            startPlaying(streamRes.streamUrl, streamRes.audioUrl);
        } else if (playerLoader) {
            playerLoader.style.display = 'none';
        }
    } catch (err) {
        if (playerLoader) playerLoader.style.display = 'none';
        console.error('Stream resolution notice:', err);
    }
}

export function loadLocalMediaFile(file) {
    state.cachedResolutions = [];
    state.cachedAudioTracks = [];
    state.selectedAudioTrack = null;
    state.currentQuality = 'auto';
    switchView('player');

    const iframeEl = byId('cinema-iframe');
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    const playerControls = byId('player-controls');
    const playerTitle = byId('player-title');
    const playerChannel = byId('player-channel');

    if (playerTitle) playerTitle.textContent = file.name || 'Local Video';
    if (playerChannel) playerChannel.textContent = file.size || 'Local Media File';

    resetMediaElements({ iframeEl, videoEl, audioEl, playerControls });

    if (videoEl) {
        videoEl.style.display = 'block';
        if (playerControls) playerControls.style.display = 'flex';
        videoEl.src = `media://${file.fullPath}`;
        videoEl.play().catch((err) => console.error('Local video play notice:', err));
    }
}

export function stopPlayback() {
    const iframeEl = byId('cinema-iframe');
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
    }
    if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute('src');
    }
    if (iframeEl) {
        iframeEl.src = '';
        iframeEl.style.display = 'none';
    }
}

export function seekMediaBy(deltaSeconds) {
    const videoEl = byId('cinema-video');
    if (!videoEl || !videoEl.duration) return;
    videoEl.currentTime = Math.max(0, Math.min(videoEl.duration, videoEl.currentTime + deltaSeconds));
}
