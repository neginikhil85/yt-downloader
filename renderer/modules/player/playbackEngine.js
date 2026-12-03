import { byId } from '../../core/domUtils.js';
import { buildChannelAvatarMeta } from '../utils.js';
import { state } from '../state.js';
import { switchView } from '../navigation.js';
import { hidePlayerError, showPlayerError } from './watch/playerErrorOverlay.js';
import { updateWatchSidebar, getNextQueueItem } from './watch/watchSidebar.js';
import { syncWatchActionPills, setWatchDownloadResolutions } from './watch/downloadPopover.js';
import { updateWatchDetailsAndStrip, refreshVideoMetadataChips } from './watch/watchDetailsAndStrip.js';
import {
    nextStreamSeq,
    isCurrentStreamSeq,
    resetMediaElements,
    loadLocalMediaFile
} from './watch/playbackHelpers.js';

export { loadLocalMediaFile };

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

        const nextQueued = state.currentVideoData ? getNextQueueItem(state.currentVideoData) : null;
        if (nextQueued) {
            if (nextQueued.fullPath) loadLocalMediaFile(nextQueued);
            else if (!nextQueued.isMembersOnly) loadYoutubeStream(nextQueued, state.onResolutionsLoadedCb);
        }
    });

    btnPlayPause?.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePlayPause(false);
    });

    return { togglePlayPause };
}

function updatePlayerChannelInfo(video) {
    const playerTitle = byId('player-title');
    const playerChannel = byId('player-channel');
    const avatarEl = byId('player-channel-avatar');
    const channelStatus = document.querySelector('#view-player .channel-status');

    if (playerTitle) playerTitle.textContent = video.title;
    if (playerChannel) playerChannel.textContent = video.uploader || 'YouTube Video';
    if (avatarEl) {
        const avatar = buildChannelAvatarMeta(video.uploader);
        avatarEl.textContent = avatar.initial;
        avatarEl.style.background = avatar.bg;
    }
    if (channelStatus) {
        channelStatus.textContent = video.isMembersOnly ? 'Members-only video' : 'Ready for playback & download';
    }
}

export async function loadYoutubeStream(video, onResolutionsLoaded) {
    const requestSeq = nextStreamSeq();
    state.currentVideoData = video;
    state.onResolutionsLoadedCb = onResolutionsLoaded;
    state.cachedResolutions = [];
    state.cachedAudioTracks = [];
    state.selectedAudioTrack = null;
    state.currentQuality = 'auto';

    switchView('player', { navHighlight: video?.watchContext ? 'explore' : undefined });
    hidePlayerError();
    syncWatchActionPills(video, false);
    setWatchDownloadResolutions([]);
    updateWatchSidebar({
        video,
        watchContext: video?.watchContext,
        isLocal: false,
        onSelectVideo: (nextItem) => loadYoutubeStream(nextItem, onResolutionsLoaded)
    });
    updateWatchDetailsAndStrip({
        video,
        watchContext: video?.watchContext,
        isLocal: false,
        onSelectVideo: (nextItem) => loadYoutubeStream(nextItem, onResolutionsLoaded)
    });

    const iframeEl = byId('cinema-iframe');
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    const playerControls = byId('player-controls');
    const playerLoader = byId('player-loader');

    updatePlayerChannelInfo(video);
    resetMediaElements({ iframeEl, videoEl, audioEl, playerControls });

    if (playerLoader) {
        playerLoader.style.display = 'flex';
        const loaderSpan = playerLoader.querySelector('span');
        if (loaderSpan) loaderSpan.textContent = 'Connecting YouTube Stream...';
    }

    const retryStream = () => loadYoutubeStream(video, onResolutionsLoaded);

    const startPlaying = (streamUrl, audioUrl) => {
        if (!isCurrentStreamSeq(requestSeq) || !streamUrl || !videoEl) return;
        hidePlayerError();
        if (playerLoader) playerLoader.style.display = 'none';
        videoEl.style.display = 'block';
        if (playerControls) playerControls.style.display = 'flex';

        const hideLoader = () => { if (playerLoader) playerLoader.style.display = 'none'; };
        videoEl.onerror = (e) => {
            if (!videoEl.getAttribute('src') || !isCurrentStreamSeq(requestSeq)) return;
            console.warn('Native video playback notice:', e);
            hideLoader();
            showPlayerError({
                title: 'Playback Error',
                detail: 'The media stream could not be decoded or expired. Try retrying or opening the video in Research Browser.',
                code: 'GENERIC',
                video,
                onRetry: retryStream
            });
        };
        videoEl.onloadeddata = () => {
            hideLoader();
            refreshVideoMetadataChips(videoEl);
        };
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

    const TERMINAL_CODES = new Set([
        'MEMBERS_ONLY',
        'AGE_RESTRICTED',
        'BOT_CHECK',
        'PRIVATE_VIDEO',
        'GEO_BLOCKED',
        'UNAVAILABLE'
    ]);

    let formatsErr = null;
    try {
        const formatsRes = await window.electronAPI.getVideoFormats(video.url);
        if (!isCurrentStreamSeq(requestSeq)) return;
        if (formatsRes?.success) {
            if (formatsRes.resolutions?.length > 0 || formatsRes.audioTracks?.length > 0) {
                onResolutionsLoaded?.(formatsRes.resolutions || [], formatsRes.audioTracks || []);
            }
            if (formatsRes.streamUrl) {
                startPlaying(formatsRes.streamUrl, formatsRes.audioUrl);
                return;
            }
        } else if (formatsRes?.error) {
            formatsErr = formatsRes;
            if (TERMINAL_CODES.has(formatsRes.errorCode)) {
                showPlayerError({
                    title: formatsRes.error,
                    detail: formatsRes.errorDetail,
                    code: formatsRes.errorCode,
                    video,
                    onRetry: retryStream
                });
                return;
            }
        }
    } catch (err) {
        console.warn('Fast-path format notice:', err);
    }

    if (!isCurrentStreamSeq(requestSeq)) return;

    try {
        const streamRes = await window.electronAPI.getStreamUrl(video.url);
        if (!isCurrentStreamSeq(requestSeq)) return;
        if (streamRes?.success && streamRes.streamUrl) {
            startPlaying(streamRes.streamUrl, streamRes.audioUrl);
        } else {
            showPlayerError({
                title: streamRes?.error || formatsErr?.error || 'Stream Unavailable',
                detail: streamRes?.errorDetail || formatsErr?.errorDetail || 'Unable to extract a playable video stream.',
                code: streamRes?.errorCode || formatsErr?.errorCode || 'GENERIC',
                video,
                onRetry: retryStream
            });
        }
    } catch (err) {
        if (!isCurrentStreamSeq(requestSeq)) return;
        showPlayerError({
            title: formatsErr?.error || 'Stream Unavailable',
            detail: formatsErr?.errorDetail || err?.message || 'Unable to extract a playable video stream.',
            code: formatsErr?.errorCode || 'GENERIC',
            video,
            onRetry: retryStream
        });
        console.error('Stream resolution notice:', err);
    }
}

export function stopPlayback() {
    nextStreamSeq();
    hidePlayerError();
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
