import { getBrandIconHtml } from '../../../data/brandIcons.js';

export class TabBarView {
    constructor({ container, onSelectTab, onCloseTab, onToggleAudio }) {
        this.container = container;
        this.onSelectTab = onSelectTab;
        this.onCloseTab = onCloseTab;
        this.onToggleAudio = onToggleAudio;
        this._actionProviders = [];
    }

    /**
     * Allows plug-in features (e.g. Fire Tab toggle) to mount per-tab action buttons
     * without modifying TabBarView or TabController (Open/Closed Principle).
     */
    registerTabAction(providerFn) {
        if (typeof providerFn === 'function') this._actionProviders.push(providerFn);
    }

    mountTab(tabData) {
        const tabEl = document.createElement('div');
        tabEl.className = 'browser-tab';
        tabEl.id = `header-tab-${tabData.id}`;
        tabEl.innerHTML = `
            <div class="tab-favicon-container">
                ${getBrandIconHtml(tabData.url, tabData.title)}
            </div>
            <div class="tab-spinner"></div>
            <span class="tab-title"></span>
            <span class="tab-custom-actions"></span>
            <span class="tab-audio-icon" style="display: none;" title="Audio playing — Click to mute">🔊</span>
            <button class="tab-close-btn" title="Close Tab (⌘W / Ctrl+W)">✕</button>
        `;

        const titleSpan = tabEl.querySelector('.tab-title');
        if (titleSpan) titleSpan.textContent = tabData.title;

        const customActionsSlot = tabEl.querySelector('.tab-custom-actions');
        for (const provide of this._actionProviders) {
            const actionEl = provide(tabData);
            if (actionEl && customActionsSlot) customActionsSlot.appendChild(actionEl);
        }

        tabEl.addEventListener('click', (e) => {
            if (e.target.closest('.tab-close-btn')) {
                e.stopPropagation();
                this.onCloseTab(tabData.id);
                return;
            }
            if (e.target.closest('.tab-audio-icon')) {
                e.stopPropagation();
                this.onToggleAudio(tabData.id);
                return;
            }
            if (e.target.closest('.tab-custom-actions')) {
                return;
            }
            this.onSelectTab(tabData.id);
        });

        tabEl.addEventListener('auxclick', (e) => {
            if (e.button === 1) {
                e.preventDefault();
                this.onCloseTab(tabData.id);
            }
        });

        tabData.tabEl = tabEl;
        this.container.appendChild(tabEl);
        this.container.scrollLeft = this.container.scrollWidth;
        return tabEl;
    }

    setTitle(tabData, title) {
        const span = tabData.tabEl?.querySelector('.tab-title');
        if (span) span.textContent = title;
    }

    refreshFavicon(tabData) {
        const favBox = tabData.tabEl?.querySelector('.tab-favicon-container');
        if (favBox) favBox.innerHTML = getBrandIconHtml(tabData.url, tabData.title);
    }

    setLoading(tabData, isLoading) {
        tabData.tabEl?.classList.toggle('loading', !!isLoading);
    }

    setAudioPlaying(tabData, isPlaying) {
        const audioIcon = tabData.tabEl?.querySelector('.tab-audio-icon');
        if (audioIcon) audioIcon.style.display = isPlaying ? 'inline-block' : 'none';
    }

    syncAudioMuteIcon(tabData) {
        const audioIcon = tabData.tabEl?.querySelector('.tab-audio-icon');
        if (!audioIcon) return;
        audioIcon.textContent = tabData.isAudioMuted ? '🔇' : '🔊';
        audioIcon.title = tabData.isAudioMuted
            ? 'Muted — Click to unmute'
            : 'Audio playing — Click to mute';
    }

    scrollIntoView(tabData) {
        tabData.tabEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
}
