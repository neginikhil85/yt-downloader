import { appEvents } from '../core/eventBus.js';

let currentView = 'browser';
let previousView = 'explore';

export function initNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const btnBackPlayer = document.getElementById('btn-back-player');

    navItems.forEach((item) => {
        item.addEventListener('click', () => {
            switchView(item.dataset.view);
        });
    });

    if (btnBackPlayer) {
        btnBackPlayer.addEventListener('click', () => {
            goBack();
        });
    }

    initSidebarToggle();
    switchView('browser');
}

export function toggleSidebar(forceState) {
    const sidebar = document.getElementById('app-sidebar') || document.querySelector('.sidebar');
    const toggleBtn = document.getElementById('btn-toggle-sidebar');
    if (!sidebar) return;

    const shouldCollapse = (typeof forceState === 'boolean')
        ? forceState
        : !sidebar.classList.contains('collapsed');

    sidebar.classList.toggle('collapsed', shouldCollapse);
    localStorage.setItem('yt_sidebar_collapsed', String(shouldCollapse));

    if (toggleBtn) {
        toggleBtn.title = shouldCollapse ? 'Expand sidebar (⌘\\)' : 'Collapse sidebar (⌘\\)';
        const label = toggleBtn.querySelector('.toggle-label');
        if (label) label.textContent = shouldCollapse ? 'Expand' : 'Collapse';
    }

    // Trigger window resize so webviews, popovers, and tab layouts update cleanly
    window.dispatchEvent(new Event('resize'));
}

export function initSidebarToggle() {
    const sidebar = document.getElementById('app-sidebar') || document.querySelector('.sidebar');
    const toggleBtn = document.getElementById('btn-toggle-sidebar');
    const brandLogoBtn = document.getElementById('brand-logo-btn');

    if (!sidebar) return;

    // Default to true (collapsed) unless user explicitly saved 'false'
    const stored = localStorage.getItem('yt_sidebar_collapsed');
    const isCollapsed = stored !== null ? stored === 'true' : true;

    toggleSidebar(isCollapsed);

    if (toggleBtn) {
        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleSidebar();
        });
    }

    if (brandLogoBtn) {
        brandLogoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleSidebar();
        });
    }

    // Keyboard shortcut Cmd+\ or Ctrl+\ to toggle sidebar
    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
            e.preventDefault();
            toggleSidebar();
        }
    });
}

export function switchView(viewName, options = {}) {
    const previousActiveView = currentView;
    if (viewName !== currentView) {
        if (currentView !== 'player') {
            previousView = currentView;
        }
        currentView = viewName;
    }

    const highlightView = options.navHighlight || viewName;
    const navItems = document.querySelectorAll('.nav-item');
    const viewPanels = document.querySelectorAll('.view-panel');

    navItems.forEach((item) => {
        if (item.dataset.view === highlightView) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });

    viewPanels.forEach((panel) => {
        if (panel.id === `view-${viewName}`) {
            panel.classList.add('active');
        } else {
            panel.classList.remove('active');
        }
    });

    // Update Back button text based on where the user came from
    const btnBackLabel = document.getElementById('btn-back-label');
    if (btnBackLabel) {
        const labels = {
            explore: 'Back to Feed',
            library: 'Back to Library',
            downloads: 'Back to Downloads',
            browser: 'Back to Research Browser',
            share: 'Back to Direct Share'
        };
        btnBackLabel.textContent = labels[previousView] || 'Back';
    }

    // Hide YouTube Search bar & Topic chips when in Research Browser or Direct Share view
    const topbar = document.querySelector('.topbar');
    const topicChips = document.getElementById('topic-chips');

    if (viewName === 'browser' || viewName === 'share') {
        if (topbar) topbar.style.display = 'none';
        if (topicChips) topicChips.style.display = 'none';
    } else {
        if (topbar) topbar.style.display = 'flex';
        if (topicChips) topicChips.style.display = (viewName === 'explore') ? 'flex' : 'none';
    }

    appEvents.emit('view:changed', { from: previousActiveView, to: viewName });
}

export function goBack() {
    switchView(previousView || 'explore');
}

