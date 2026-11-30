// ==========================================================================
// YT Studio Pro — Cinema Video Player Coordinator
// Composes playbackEngine, timelineScrubber, volumeAndSettings,
// viewportModes, and keyboardShortcuts with EventBus decoupling.
// ==========================================================================

import { byId } from '../core/domUtils.js';
import { appEvents } from '../core/eventBus.js';
import {
    bindPlaybackSync,
    loadYoutubeStream,
    loadLocalMediaFile,
    stopPlayback,
    seekMediaBy
} from './player/playbackEngine.js';
import { bindTimelineScrubber } from './player/timelineScrubber.js';
import { bindVolumeAndSettings, renderDynamicResolutions } from './player/volumeAndSettings.js';
import { bindViewportModes } from './player/viewportModes.js';
import { bindPlayerKeyboardShortcuts } from './player/keyboardShortcuts.js';

export function initVideoPlayer() {
    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    const screenWrapper = byId('video-screen-wrapper');
    if (!videoEl) return;

    let viewport = null;

    const { togglePlayPause } = bindPlaybackSync({
        videoEl,
        audioEl,
        onPlayStateChanged: (isPlaying) => {
            if (isPlaying) viewport?.resetControlsTimeout();
            else viewport?.showControls();
        }
    });

    const timeline = bindTimelineScrubber({
        videoEl,
        screenWrapper,
        togglePlayPause
    });

    const settings = bindVolumeAndSettings({ videoEl });

    viewport = bindViewportModes({
        videoEl,
        screenWrapper,
        isScrubbing: timeline.isScrubbing,
        isSettingsMenuOpen: settings.isSettingsMenuOpen
    });

    bindPlayerKeyboardShortcuts({
        videoEl,
        togglePlayPause,
        seekRelative: timeline.seekRelative,
        updateVolume: settings.updateVolume,
        updateTimeline: timeline.updateTimeline,
        toggleFullscreen: viewport.toggleFullscreen,
        btnMute: settings.btnMute,
        btnTheater: viewport.btnTheater,
        btnPip: viewport.btnPip
    });

    // Decoupled EventBus listeners (eliminates circular imports across views)
    appEvents.on('view:changed', ({ from, to }) => {
        if (from === 'player' && to !== 'player') stopPlayback();
    });
    appEvents.on('player:stream', (video) => streamVideo(video));
    appEvents.on('player:play-local', (file) => playLocalVideo(file));
    appEvents.on('player:stop', () => stopPlayback());
}
export function updateDynamicResolutions(resolutions = []) {
    renderDynamicResolutions(resolutions);
}

export async function streamVideo(video) {
    return loadYoutubeStream(video, renderDynamicResolutions);
}

export function playLocalVideo(file) {
    loadLocalMediaFile(file);
}

export function stopVideoPlayer() {
    stopPlayback();
}

export function seekVideo(deltaSeconds) {
    seekMediaBy(deltaSeconds);
}
