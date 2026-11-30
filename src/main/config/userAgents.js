const uaConfig = require('../../shared/userAgents.json');

const CHROME_MAJOR = (process.versions.chrome || '132').split('.')[0];

function resolveTemplate(template) {
    return String(template || '').replace(/\{CHROME_MAJOR\}/g, CHROME_MAJOR);
}

const isMac = process.platform === 'darwin';

const DESKTOP_UA = resolveTemplate(
    isMac ? uaConfig.templates.desktopMac : uaConfig.templates.desktopWin
);

const FIREFOX_UA = resolveTemplate(
    isMac ? uaConfig.templates.firefoxMac : uaConfig.templates.firefoxWin
);

module.exports = {
    CHROME_MAJOR,
    DESKTOP_UA,
    FIREFOX_UA,
    resolveTemplate
};
