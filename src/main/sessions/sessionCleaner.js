const { session } = require('electron');

const ALL_STORAGES = [
    'cookies',
    'filesystem',
    'indexdb',
    'localstorage',
    'shadercache',
    'websql',
    'serviceworkers',
    'cachestorage'
];

async function clearPartitionData(partition) {
    if (!partition || partition === 'persist:main') {
        return { success: false, reason: 'Refusing full wipe of shared persist:main partition' };
    }
    const sess = session.fromPartition(partition);
    await Promise.allSettled([
        sess.clearStorageData({ storages: ALL_STORAGES }),
        sess.clearCache(),
        sess.clearAuthCache(),
        sess.clearHostResolverCache()
    ]);
    try {
        const { releaseBrowserSession } = require('./browserSessionFactory');
        releaseBrowserSession(partition);
    } catch {}
    return { success: true, partition };
}

async function clearOriginsData(partition = 'persist:main', origins = []) {
    const sess = session.fromPartition(partition);
    const validOrigins = Array.from(new Set(
        (origins || []).filter((o) => typeof o === 'string' && /^https?:\/\//i.test(o))
    ));
    for (const origin of validOrigins) {
        await sess.clearStorageData({ origin, storages: ALL_STORAGES }).catch(() => {});
    }
    return { success: true, clearedCount: validOrigins.length };
}

module.exports = {
    clearPartitionData,
    clearOriginsData
};
