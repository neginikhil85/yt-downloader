// ==========================================================================
// YT Studio Pro — Settings Modal Tab Switcher (General / Appearance)
// ==========================================================================

export function bindSettingsTabs(modal) {
    const tabs = Array.from(modal.querySelectorAll('[data-settings-tab]'));
    const panes = Array.from(modal.querySelectorAll('[data-settings-pane]'));

    function showTab(tabName) {
        const target = tabs.some((tab) => tab.dataset.settingsTab === tabName) ? tabName : 'general';
        tabs.forEach((tab) => {
            const isActive = tab.dataset.settingsTab === target;
            tab.classList.toggle('active', isActive);
            tab.setAttribute('aria-selected', String(isActive));
        });
        panes.forEach((pane) => {
            const isActive = pane.dataset.settingsPane === target;
            pane.classList.toggle('active', isActive);
            pane.hidden = !isActive;
        });
    }

    tabs.forEach((tab) => {
        tab.addEventListener('click', () => showTab(tab.dataset.settingsTab));
    });

    return { showTab };
}
