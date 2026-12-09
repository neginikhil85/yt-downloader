// "Also share system audio" switch for the screen share picker; remembers the user's last choice.
const STORAGE_KEY = 'bruno_screen_share_system_audio';

const SPEAKER_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';

const HINTS = {
    on: 'Everyone in the call will hear your PC sound',
    off: "Your PC sound won't be shared",
    unsupported: 'System audio sharing works on Windows only'
};

export const AUDIO_TOGGLE_MARKUP = `
    <button class="ssp-audio" id="ssp-audio" type="button" role="switch" aria-checked="false">
        <span class="ssp-audio-icon">${SPEAKER_SVG}</span>
        <span class="ssp-audio-text">
            <span class="ssp-audio-label">Also share system audio</span>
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

/**
 * Binds the audio switch inside `root` and returns `{ reset({ supported }), isOn() }`.
 */
export function bindAudioToggle(root) {
    const button = root.querySelector('#ssp-audio');
    const hint = root.querySelector('#ssp-audio-hint');
    let supported = false;
    let isOn = false;

    function render() {
        const effectiveOn = supported && isOn;
        button.disabled = !supported;
        button.setAttribute('aria-checked', String(effectiveOn));
        button.classList.toggle('is-on', effectiveOn);
        hint.textContent = !supported ? HINTS.unsupported : (effectiveOn ? HINTS.on : HINTS.off);
    }

    button.addEventListener('click', () => {
        if (!supported) return;
        isOn = !isOn;
        savePreference(isOn);
        render();
    });

    return {
        reset(availability = {}) {
            supported = Boolean(availability.supported);
            isOn = readPreference();
            render();
        },
        isOn: () => supported && isOn
    };
}
