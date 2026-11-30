// ==========================================================================
// YT Studio Pro — Browser URL Parser & Route Utilities
// ==========================================================================

export function isHomeUrl(url) {
    return !url || url === 'about:home' || url === 'about:blank' || url === 'home';
}

export function isAddonsUrl(url) {
    return url === 'about:addons' || url === 'about:extensions' || url === 'about:themes';
}

export const SEARCH_ENGINES = {
    google: {
        id: 'google',
        label: 'Google',
        badge: 'Google Search',
        placeholder: 'Search Google or enter address...',
        buildUrl: (query) => `https://www.google.com/search?q=${encodeURIComponent(query)}`
    },
    duckduckgo: {
        id: 'duckduckgo',
        label: 'DuckDuckGo',
        badge: 'DuckDuckGo (Private)',
        placeholder: 'Search DuckDuckGo privately or enter address...',
        buildUrl: (query) => `https://duckduckgo.com/?q=${encodeURIComponent(query)}`
    }
};

export function getSearchEngineConfig(engineId = 'google') {
    return SEARCH_ENGINES[engineId] || SEARCH_ENGINES.google;
}

export function buildSearchUrl(query, engineId = 'google') {
    return getSearchEngineConfig(engineId).buildUrl(query);
}

export function parseUrl(input, { searchEngine = 'google' } = {}) {
    let trimmed = (input || '').trim();
    if (!trimmed || isHomeUrl(trimmed)) {
        return 'about:home';
    }
    if (isAddonsUrl(trimmed)) {
        return 'about:addons';
    }

    if (/^https?:\/\//i.test(trimmed)) {
        return trimmed;
    }

    const domainRegex = /^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(:\d+)?(\/.*)?$/;
    if (domainRegex.test(trimmed) || /^localhost(:\d+)?/i.test(trimmed)) {
        return 'https://' + trimmed;
    }

    return buildSearchUrl(trimmed, searchEngine);
}
