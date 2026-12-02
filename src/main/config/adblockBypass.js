// ==========================================================================
// YT Studio Pro — Adblock & Bot-Protection Bypass Lists (Main / Preload)
// Re-exports canonical lists from src/shared/adblockBypass.json
// ==========================================================================

const bypassConfig = require('../../shared/adblockBypass.json');

module.exports = {
    BOT_PROTECTION_HOSTS: bypassConfig.botProtectionHosts || [],
    BOT_PROTECTION_PATH_FRAGMENTS: bypassConfig.botProtectionPathFragments || [],
    TRUSTED_PORTAL_DOMAINS: bypassConfig.trustedPortalDomains || [],
    CAPTCHA_FRAME_KEYWORDS: bypassConfig.captchaFrameKeywords || []
};
