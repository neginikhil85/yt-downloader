function extractPlaylistId(input) {
    if (!input || typeof input !== 'string') return null;
    try {
        const parsed = new URL(input.trim());
        const host = parsed.hostname.toLowerCase();
        if (!host.includes('youtube.com') && !host.includes('youtu.be')) return null;
        const listId = parsed.searchParams.get('list');
        if (!listId) return null;
        if (parsed.pathname.includes('/playlist') || !parsed.searchParams.get('v')) {
            return listId;
        }
    } catch (_) {}
    return null;
}

function extractVideoId(input) {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
        const parsed = new URL(trimmed);
        const host = parsed.hostname.toLowerCase();
        if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
            const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
            return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
        }
        if (host.includes('youtube.com')) {
            const v = parsed.searchParams.get('v');
            if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
            const segments = parsed.pathname.split('/').filter(Boolean);
            if (['shorts', 'live', 'embed', 'v'].includes(segments[0]) && /^[a-zA-Z0-9_-]{11}$/.test(segments[1] || '')) {
                return segments[1];
            }
        }
    } catch (_) {}
    return null;
}

function getContinuationToken(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.continuationItemRenderer) {
        return node.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token || null;
    }
    if (node.continuationItemViewModel) {
        return node.continuationItemViewModel.continuationCommand?.innertubeCommand?.continuationCommand?.token ||
            node.continuationItemViewModel.continuationCommand?.continuationCommand?.token ||
            null;
    }
    return null;
}

function hasMembersOnlyBadge(badges = []) {
    return (badges || []).some((b) => {
        const vm = b?.badgeViewModel;
        const mr = b?.metadataBadgeRenderer;
        const style = vm?.badgeStyle || mr?.style || '';
        const text = vm?.badgeText || mr?.label || '';
        return style === 'BADGE_MEMBERS_ONLY' || style === 'BADGE_STYLE_TYPE_MEMBERS_ONLY' || /members\s*only/i.test(text);
    });
}

function parseVideoRenderer(v, index = 0) {
    if (!v || !v.videoId) return null;
    const title = v.title?.runs?.map((r) => r.text).join('') || v.title?.simpleText || 'YouTube Video';
    const uploader = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || 'YouTube Creator';
    const views = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || v.videoInfo?.runs?.map((r) => r.text).join('') || 'N/A';
    const durationStr = v.lengthText?.simpleText || 'LIVE';
    const thumb = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
    const isMembersOnly = hasMembersOnlyBadge(v.badges);
    return {
        type: 'video',
        id: v.videoId,
        index,
        title,
        uploader,
        durationStr,
        views,
        isMembersOnly,
        thumbnail: thumb,
        url: `https://www.youtube.com/watch?v=${v.videoId}`
    };
}

function parsePlaylistRenderer(p, index = 0) {
    if (!p || !p.playlistId) return null;
    const title = p.title?.simpleText || p.title?.runs?.map((r) => r.text).join('') || 'YouTube Playlist';
    const uploader = p.shortBylineText?.runs?.[0]?.text || p.longBylineText?.runs?.[0]?.text || 'YouTube Creator';
    const videoCount = p.videoCountText?.runs?.map((r) => r.text).join('') || (p.videoCount ? `${p.videoCount} videos` : 'Playlist');
    const thumb = p.thumbnails?.[0]?.thumbnails?.slice(-1)[0]?.url ||
        p.thumbnailRenderer?.playlistVideoThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
        '';
    return {
        type: 'playlist',
        id: p.playlistId,
        index,
        title,
        uploader,
        durationStr: videoCount,
        videoCountText: videoCount,
        views: 'Playlist',
        thumbnail: thumb,
        url: `https://www.youtube.com/playlist?list=${p.playlistId}`
    };
}

function parseLockupViewModel(l, index = 0, fallbackUploader = '') {
    if (!l || !l.contentId) return null;
    const contentType = l.contentType || '';
    const meta = l.metadata?.lockupMetadataViewModel;
    const title = meta?.title?.content || 'YouTube';
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];

    if (contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
        const firstRowParts = rows[0]?.metadataParts?.map((p) => p.text?.content).filter(Boolean) || [];
        const uploader = firstRowParts.find((t) => t.toLowerCase() !== 'playlist') || fallbackUploader || 'YouTube Creator';
        const thumbVm = l.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel ||
            l.contentImage?.thumbnailViewModel;
        const thumb = thumbVm?.image?.sources?.slice(-1)[0]?.url || '';
        let videoCountText = 'Playlist';
        for (const overlay of (thumbVm?.overlays || [])) {
            const badges = overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges ||
                overlay?.thumbnailBottomOverlayViewModel?.badges || [];
            const txt = badges[0]?.thumbnailBadgeViewModel?.text;
            if (txt) { videoCountText = txt; break; }
        }
        return {
            type: 'playlist',
            id: l.contentId,
            index,
            title,
            uploader,
            durationStr: videoCountText,
            videoCountText,
            views: 'Playlist',
            thumbnail: thumb,
            url: `https://www.youtube.com/playlist?list=${l.contentId}`
        };
    }

    if (contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' || (!contentType && /^[a-zA-Z0-9_-]{11}$/.test(l.contentId))) {
        const thumbVm = l.contentImage?.thumbnailViewModel;
        const thumb = thumbVm?.image?.sources?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${l.contentId}/hqdefault.jpg`;
        let durationStr = 'LIVE';
        for (const overlay of (thumbVm?.overlays || [])) {
            const badges = overlay?.thumbnailBottomOverlayViewModel?.badges ||
                overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
            const txt = badges[0]?.thumbnailBadgeViewModel?.text;
            if (txt) { durationStr = txt; break; }
        }
        const row0 = rows[0]?.metadataParts?.map((p) => p.text?.content).filter(Boolean) || [];
        const row1 = rows[1]?.metadataParts?.map((p) => p.text?.content).filter(Boolean) || [];
        const isMembersOnly = rows.some((r) => hasMembersOnlyBadge(r?.badges));
        const avatarA11y = meta?.image?.decoratedAvatarViewModel?.a11yLabel || '';
        const avatarUploader = avatarA11y.replace(/^Go to channel\s+/i, '').trim();
        const resolvedFallbackUploader = fallbackUploader || avatarUploader || 'YouTube Creator';

        const isMetaPart = (t) => /views?|watching/i.test(t) || /^(?:streamed\s+)?\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago$/i.test(t.trim());
        const looksLikeMetaOnly = row0.length > 0 && row0.every(isMetaPart) && row1.length === 0;
        const uploader = looksLikeMetaOnly ? resolvedFallbackUploader : (row0[0] || resolvedFallbackUploader);
        const views = looksLikeMetaOnly
            ? row0.join(' • ')
            : (row1[0] || row0[1] || (isMembersOnly ? 'Members only' : 'N/A'));

        return {
            type: 'video',
            id: l.contentId,
            index,
            title,
            uploader,
            durationStr,
            views,
            isMembersOnly,
            thumbnail: thumb,
            url: `https://www.youtube.com/watch?v=${l.contentId}`
        };
    }

    return null;
}

function parseInnerTubeItemsList(items, startIndex = 1, fallbackUploader = '') {
    const results = [];
    let nextContinuationToken = null;
    let currIdx = startIndex;

    for (const item of (items || [])) {
        if (!item || typeof item !== 'object') continue;

        const cont = getContinuationToken(item);
        if (cont) {
            nextContinuationToken = cont;
            continue;
        }

        const unwrapped = item.richItemRenderer?.content || item;

        if (unwrapped.videoRenderer || unwrapped.playlistVideoRenderer) {
            const parsed = parseVideoRenderer(unwrapped.videoRenderer || unwrapped.playlistVideoRenderer, currIdx++);
            if (parsed) results.push(parsed);
        } else if (unwrapped.playlistRenderer) {
            const parsed = parsePlaylistRenderer(unwrapped.playlistRenderer, currIdx++);
            if (parsed) results.push(parsed);
        } else if (unwrapped.lockupViewModel) {
            const parsed = parseLockupViewModel(unwrapped.lockupViewModel, currIdx++, fallbackUploader);
            if (parsed) results.push(parsed);
        } else if (unwrapped.playlistVideoListRenderer?.contents) {
            const sub = parseInnerTubeItemsList(unwrapped.playlistVideoListRenderer.contents, currIdx, fallbackUploader);
            results.push(...sub.results);
            currIdx += sub.results.length;
            if (sub.nextContinuationToken) nextContinuationToken = sub.nextContinuationToken;
        } else if (unwrapped.shelfRenderer?.content) {
            const shelfItems = unwrapped.shelfRenderer.content.verticalListRenderer?.items ||
                unwrapped.shelfRenderer.content.horizontalListRenderer?.items || [];
            const sub = parseInnerTubeItemsList(shelfItems, currIdx, fallbackUploader);
            results.push(...sub.results);
            currIdx += sub.results.length;
            if (sub.nextContinuationToken) nextContinuationToken = sub.nextContinuationToken;
        }
    }

    return { results, nextContinuationToken };
}

function parseInnerTubeSections(sections, startIndex = 1, fallbackUploader = '') {
    const results = [];
    let nextContinuationToken = null;
    let currIdx = startIndex;

    for (const section of (sections || [])) {
        const sectionCont = getContinuationToken(section);
        if (sectionCont) {
            nextContinuationToken = sectionCont;
            continue;
        }

        const items = section.itemSectionRenderer?.contents || (section.richItemRenderer ? [section] : []);
        const parsed = parseInnerTubeItemsList(items, currIdx, fallbackUploader);
        results.push(...parsed.results);
        currIdx += parsed.results.length;
        if (parsed.nextContinuationToken) {
            nextContinuationToken = parsed.nextContinuationToken;
        }
    }
    return { results, nextContinuationToken };
}

module.exports = {
    extractPlaylistId,
    extractVideoId,
    getContinuationToken,
    hasMembersOnlyBadge,
    parseVideoRenderer,
    parsePlaylistRenderer,
    parseLockupViewModel,
    parseInnerTubeItemsList,
    parseInnerTubeSections
};