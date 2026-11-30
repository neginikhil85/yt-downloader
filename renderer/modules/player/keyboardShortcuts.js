import { byId } from '../../core/domUtils.js';

export function bindPlayerKeyboardShortcuts({
    videoEl,
    togglePlayPause,
    seekRelative,
    updateVolume,
    updateTimeline,
    toggleFullscreen,
    btnMute,
    btnTheater,
    btnPip
}) {
    document.addEventListener('keydown', (e) => {
        const playerView = byId('view-player');
        if (!playerView || !playerView.classList.contains('active')) return;

        const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

        switch (e.key.toLowerCase()) {
            case ' ':
            case 'k':
                e.preventDefault();
                togglePlayPause(true);
                break;
            case 'arrowright':
            case 'l':
                e.preventDefault();
                seekRelative(10, true);
                break;
            case 'arrowleft':
            case 'j':
                e.preventDefault();
                seekRelative(-10, true);
                break;
            case 'arrowup':
                e.preventDefault();
                updateVolume(videoEl.volume + 0.05);
                break;
            case 'arrowdown':
                e.preventDefault();
                updateVolume(videoEl.volume - 0.05);
                break;
            case 'm':
                e.preventDefault();
                btnMute?.click();
                break;
            case 'f':
                e.preventDefault();
                toggleFullscreen();
                break;
            case 't':
                e.preventDefault();
                btnTheater?.click();
                break;
            case 'i':
                e.preventDefault();
                btnPip?.click();
                break;
            default:
                if (e.key >= '0' && e.key <= '9' && videoEl.duration) {
                    e.preventDefault();
                    videoEl.currentTime = (parseInt(e.key, 10) / 10) * videoEl.duration;
                    updateTimeline();
                }
                break;
        }
    });
}
