const {
    ALLOWED_COOKIE_SOURCES,
    EXTERNAL_BROWSER_SOURCES,
    getCookieSource,
    setCookieSource,
    setUseAccountForFeed,
    getYtCookieArgs,
    getYouTubeCookieStatus
} = require('./youtube/accounts/accountStore');
const {
    openAccountLoginWindow,
    logoutYouTubeAccount,
    getEnrichedYouTubeAuthStatus
} = require('./youtube/accounts/accountAuthFlow');

module.exports = {
    ALLOWED_COOKIE_SOURCES,
    EXTERNAL_BROWSER_SOURCES,
    getCookieSource,
    setCookieSource,
    setUseAccountForFeed,
    getYtCookieArgs,
    getYouTubeCookieStatus,
    getEnrichedYouTubeAuthStatus,
    openAccountLoginWindow,
    logoutYouTubeAccount
};
