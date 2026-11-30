import { byId, qs } from '../../core/domUtils.js';

export function bindViewportModes({ videoEl, screenWrapper, isScrubbing, isSettingsMenuOpen }) {
    const playerControls = byId('player-controls');
    const playerContainer = qs('.player-container');
    const btnLoop = byId('btn-loop');
    const btnPip = byId('btn-pip');
    const btnTheater = byId('btn-theater');
    const btnFullscreen = byId('btn-fullscreen');
    const iconFsEnter = byId('icon-fs-enter');
    const iconFsExit = byId('icon-fs-exit');

    let controlsTimer = null;

    function toggleFullscreen() {
        if (!document.fullscreenElement) {
            screenWrapper?.requestFullscreen().catch((err) => console.error(err));
        } else {
            document.exitFullscreen().catch((err) => console.error(err));
        }
    }

    function showControls() {
        playerControls?.classList.add('active');
        screenWrapper?.classList.remove('hide-cursor');
    }

    function resetControlsTimeout() {
        showControls();
        clearTimeout(controlsTimer);
        if (!videoEl.paused) {
            controlsTimer = setTimeout(() => {
                if (!videoEl.paused && !isScrubbing() && !isSettingsMenuOpen()) {
                    playerControls?.classList.remove('active');
                    if (screenWrapper && document.fullscreenElement) {
                        screenWrapper.classList.add('hide-cursor');
                    }
                }
            }, 2500);
        }
    }

    btnLoop?.addEventListener('click', (e) => {
        e.stopPropagation();
        videoEl.loop = !videoEl.loop;
        btnLoop.classList.toggle('active', videoEl.loop);
        btnLoop.title = `Toggle Loop (${videoEl.loop ? 'on' : 'off'})`;
    });

    btnPip?.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else if (document.pictureInPictureEnabled && videoEl.src) {
                await videoEl.requestPictureInPicture();
            }
        } catch (err) {
            console.error('PiP error:', err);
        }
    });

    if (btnTheater && playerContainer) {
        btnTheater.addEventListener('click', (e) => {
            e.stopPropagation();
            playerContainer.classList.toggle('theater-mode');
            btnTheater.classList.toggle('active', playerContainer.classList.contains('theater-mode'));
        });
    }

    document.addEventListener('fullscreenchange', () => {
        const isFs = !!document.fullscreenElement;
        if (iconFsEnter) iconFsEnter.style.display = isFs ? 'none' : 'block';
        if (iconFsExit) iconFsExit.style.display = isFs ? 'block' : 'none';
    });

    btnFullscreen?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFullscreen();
    });

    if (screenWrapper) {
        screenWrapper.addEventListener('mousemove', resetControlsTimeout);
        screenWrapper.addEventListener('mouseenter', showControls);
        screenWrapper.addEventListener('mouseleave', () => {
            if (!videoEl.paused && !isScrubbing()) {
                playerControls?.classList.remove('active');
            }
        });
    }

    return {
        toggleFullscreen,
        showControls,
        resetControlsTimeout,
        btnTheater,
        btnPip
    };
}
