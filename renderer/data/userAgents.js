// ==========================================================================
// YT Studio Pro — User Agent Profiles Data
// ==========================================================================

import uaConfig from '../../src/shared/userAgents.json' with { type: 'json' };

// Must match the real bundled Chromium major, otherwise Cloudflare-protected
// sites (Indeed etc.) loop on "Verify you are human".
export const CHROME_MAJOR = String((window.electronAPI && window.electronAPI.chromeVersion) || '132').split('.')[0];

const resolveUa = (tpl) => String(tpl || '').replace(/\{CHROME_MAJOR\}/g, CHROME_MAJOR);

const isMac = (navigator.userAgent && navigator.userAgent.includes('Mac')) ||
    (navigator.platform && navigator.platform.includes('Mac'));

export const DEFAULT_DESKTOP_UA = resolveUa(
    isMac ? uaConfig.templates.desktopMac : uaConfig.templates.desktopWin
);

export const USER_AGENTS = {
    desktop: resolveUa(uaConfig.templates.desktopWin),
    firefox: resolveUa(uaConfig.templates.firefoxWin),
    iphone: resolveUa(uaConfig.templates.iphone),
    android: resolveUa(uaConfig.templates.android),
    ipad: resolveUa(uaConfig.templates.ipad),
    'safari-mac': resolveUa(uaConfig.templates.safariMac)
};
