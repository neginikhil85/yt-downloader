// "Share system audio" switch for the screen share picker; remembers the user's last choice.
const STORAGE_KEY = 'bruno_screen_share_system_audio';

const SPEAKER_ON_SVG = '<svg class="ssp-audio-icon-on" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
const SPEAKER_OFF_SVG = '<svg class="ssp-audio-icon-off" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>';

const HINTS = {
    on: 'Everyone will hear your PC sound (videos, music, alerts)',
    off: 'Only your screen is shared — no PC sound',
    notRequested: "This site didn't ask for audio",
    unsupported: 'System audio sharing works on Windows only'
};

export const AUDIO_TOGGLE_MARKUP = `
    <button class="ssp-audio" id="ssp-audio" type="button" role="switch" aria-checked="false">
        <span class="ssp-audio-icon">${SPEAKER_ON_SVG}${SPEAKER_OFF_SVG}</span>
        <span class="ssp-audio-text">
            <span class="ssp-audio-label">Share system audio</span>
            <span class="ssp-audio-hint" id="ssp-audio-hint"></span>
        </span>
        <span class="ssp-switch" aria-hidden="true"><span class="ssp-switch-knob"></span></span>
    </button>
`;

function readPreference() {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch (_) {
        return false;
    }
}

function savePreference(isOn) {
    try {
        localStorage.setItem(STORAGE_KEY, isOn ? '1' : '0');
    } catch (_) {}
}

function pickHint(availability, isOn) {
    if (!availability.supported) return HINTS.unsupported;
    if (!availability.requested) return HINTS.notRequested;
    return isOn ? HINTS.on : HINTS.off;
}

/**
 * Binds the audio switch inside `root`. `onChange(isOn)` fires whenever the effective state changes.
 */
export function bindAudioToggle(root, onChange = () => {}) {
    const button = root.querySelector('#ssp-audio');
    const hint = root.querySelector('#ssp-audio-hint');
    let availability = { requested: false, supported: false };
    let isOn = false;

    const isAvailable = () => availability.requested && availability.supported;

    function render() {
        const effectiveOn = isAvailable() && isOn;
        button.disabled = !isAvailable();
        button.setAttribute('aria-checked', String(effectiveOn));
        button.classList.toggle('is-on', effectiveOn);
        hint.textContent = pickHint(availability, effectiveOn);
        onChange(effectiveOn);
    }

    button.addEventListener('click', () => {
        if (!isAvailable()) return;
        isOn = !isOn;
        savePreference(isOn);
        render();
    });

    return {
        reset(nextAvailability = {}) {
            availability = { requested: Boolean(nextAvailability.requested), supported: Boolean(nextAvailability.supported) };
            isOn = readPreference();
            render();
        },
        isOn: () => isAvailable() && isOn
    };
}
