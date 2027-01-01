/* =============================================
   Forum Boards, Topics, Latest Posts, Stats & Online Modernizer
   Emerald Theme – all lists in one module
   ============================================= */
'use strict';

const ForumBoardsModule = (function () {
    console.log('🔥 ForumBoardsModule loaded (boards + topics + latest posts + stats + online + members + group + role avatars + observer + vote + groups legend)');

    // =========================================================================
    // CONFIGURATION
    // =========================================================================
    const CONFIG = Object.freeze({
        // Board list
        BOARD_LIST_SELECTOR: 'ul.board.List',
        CATEGORY_SELECTOR: 'li.skin_tbl',
        FORUM_ROW_SELECTOR: 'ul.big_list > li',
        BOARD_CONTAINER_ID: 'modern-board-list',

        // Topic list (forum view, subscriptions, search)
        FORUM_WRAPPER_SELECTOR: 'div.forum',
        TOPIC_LIST_SELECTOR: 'ol.big_list',
        TOPIC_ROW_SELECTOR: 'li[id^="t"], li[class*=" t"]',
        TOPIC_CONTAINER_ID: 'modern-topic-list',

        // Latest posts
        LATEST_POSTS_SELECTOR: 'div.side_topics',
        LATEST_POST_ITEM_SELECTOR: 'div.topic',
        LATEST_POSTS_CONTAINER_ID: 'modern-latest-posts',

        // Stats (who's online + forum statistics)
        STATS_SELECTOR: 'ul.stats.List',
        STATS_CONTAINER_ID: 'modern-stats',

        // Online page
        ONLINE_PAGE_SELECTOR: 'div.online',
        ONLINE_ROW_SELECTOR: 'ol.big_list > li',
        ONLINE_CONTAINER_ID: 'modern-online-list',

        // Members page (generic)
        MEMBERS_ROW_SELECTOR: 'ol.big_list > li',
        MEMBERS_CONTAINER_ID: 'modern-members-list',

        // Group page
        GROUP_PAGE_SELECTOR: 'div.group',
        GROUP_INFO_SELECTOR: 'div.group .list',
        GROUP_INFO_CONTAINER_ID: 'modern-group-info',
        GROUP_MEMBERS_CONTAINER_ID: 'modern-group-members',
        GROUP_MEMBERS_ROW_SELECTOR: 'div.group .skin_tbl:last-of-type ol.big_list > li',

        // Shared
        WRAPPER_ID: 'modern-forum-wrapper',
        INSERT_AFTER_SELECTOR: '.carousel-wrapper',

        // Avatar
        AVATAR_SIZE_MINI: 20,
        AVATAR_SIZE_SMALL: 32,
        AVATAR_SIZE_ONLINE: 32,
        WESERV_CDN: 'https://images.weserv.nl/',
        CACHE: '1y',
        QUALITY: 80,

        // Collapse
        COLLAPSE_STORAGE_PREFIX: 'board-cat-',

        // Container order
        ORDERED_CONTAINERS: [
            'modern-latest-posts',
            'modern-board-list',
            'modern-topic-list',
            'modern-pagination',
            'modern-stats',
            'modern-online-list',
            'modern-members-list',
            'modern-group-info',
            'modern-group-members'
        ],

        // Latest posts limit
        LATEST_POSTS_LIMIT: 8,

        // API timeout (ms)
        API_TIMEOUT: 3000
    });

   // =========================================================================
    // API MIGRATION FLAG
    // =========================================================================
    // Three convert* functions have an API fast-path: the board list
    // (convertBoardsViaApi), the latest-posts sidebar (RSS), and the
    // stats block (getStatsFromApi — counts, newest member, online
    // users when the index returns them in a usable shape). Set to
    // false to force every path back to the DOM scraper. Section topic
    // lists (?f=) also have an API path now; the online page, members,
    // group pages and the groups legend stay DOM-based.
    const ENABLE_API_BOARDS = true;

    // Cached forum index — convertBoards() and convertStats() both
    // consume the same `?` bare response. One fetch per page load.
    let _forumIndexPromise = null;
    function fetchForumIndex() {
        if (_forumIndexPromise) return _forumIndexPromise;
        _forumIndexPromise = (async () => {
            try {
                // Join the request media-optimizer / media-dimensions already
                // started (fresh, no-store); fetch ourselves only if none exists.
                let data = globalThis.ForumApiPrefetch
                    ? await globalThis.ForumApiPrefetch.start('/api.php') : null;
                if (!data) {
                    const r = await fetch('/api.php', {
                        credentials: 'same-origin',
                        cache: 'no-store'
                    });
                    if (!r.ok) return null;
                    data = await r.json();
                }
                // Seed the shared cache so top-menu (section filter) and the
                // media scripts reuse this response instead of refetching.
                try { if (globalThis.ForumApiCache) globalThis.ForumApiCache.set('/api.php', data); } catch (e) {}
                return data;
            } catch (e) {
                console.warn('[BoardsModule] Forum index API failed:', e);
                return null;
            }
        })();
        return _forumIndexPromise;
    }

    // =========================================================================
    // AVATAR COLOUR PALETTE
    // =========================================================================
const AVATAR_COLORS = [
  'B4532A','A8505A','8C3B4E','8E4A8B','7A4B8F','6B4E9B','6D5BB5','5B5F9A','4B63B8','3F6B8F',
  '2F6F9F','1F7A7A','2E7D5B','7A6A2B','87571F','9A4F2F','A0522D','B5483D','5B6B82','4A6A60'
];

    // =========================================================================
    // TOPIC PLACEHOLDER COLORS
    // =========================================================================
const TOPIC_PLACEHOLDER_COLORS = [
    '#C2410C', // burnt orange  (warm)
    '#2F6F9F', // night blue
    '#8A6A00', // mustard       (warm)
    '#1F7A7A', // deep teal
    '#8C3B4E', // wine          (warm)
    '#5B5F9A', // dusk indigo
    '#B45309', // amber         (warm)
    '#2E7D5B', // forest
    '#A12F5E', // raspberry     (warm)
    '#7A4B8F'  // plum
];

function placeholderColorFor(key) {
    const n = Number(key);
    let i;
    if (Number.isFinite(n)) {
        i = Math.abs(Math.trunc(n));
    } else {
        i = 0;
        for (const c of String(key)) i = (i * 31 + c.charCodeAt(0)) | 0;
        i = Math.abs(i);
    }
    return TOPIC_PLACEHOLDER_COLORS[i % TOPIC_PLACEHOLDER_COLORS.length];
}

    // =========================================================================
    // UTILITIES
    // =========================================================================
        const escapeHtml = (str) => {
            if (str == null) return '';
            return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
        };

    const decodeHtmlEntities = (str) => {
        if (!str || typeof str !== 'string') return str || '';
        if (str.indexOf('&') === -1) return str;
        const ta = document.createElement('textarea');
        ta.innerHTML = str;
        return ta.value;
    };

    function parseDateFromTitle(title) {
        if (!title) return null;
        title = title.replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?:(\d+)/i, '$1:$2 $3');
        const hasMeridiem = /[ap]m/i.test(title);
        const nums = title.match(/\d+/g);
        if (!nums || nums.length < 3) return null;
        let year, month, day, hour, minute, second;
        if (hasMeridiem) {
            month = parseInt(nums[0], 10) - 1;
            day = parseInt(nums[1], 10);
            year = parseInt(nums[2], 10);
            hour = parseInt(nums[3] || 0, 10);
            minute = parseInt(nums[4] || 0, 10);
            second = parseInt(nums[5] || 0, 10);
            const isPM = /pm/i.test(title);
            if (isPM && hour < 12) hour += 12;
            if (!isPM && hour === 12) hour = 0;
        } else {
            day = parseInt(nums[0], 10);
            month = parseInt(nums[1], 10) - 1;
            year = parseInt(nums[2], 10);
            hour = parseInt(nums[3] || 0, 10);
            minute = parseInt(nums[4] || 0, 10);
            second = parseInt(nums[5] || 0, 10);
        }
        return new Date(year, month, day, hour, minute, second);
    }

    function getLastSundayOfMonth(year, monthIndex) {
        var lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
        var dayOfWeek = lastDay.getUTCDay();
        lastDay.setUTCDate(lastDay.getUTCDate() - dayOfWeek);
        lastDay.setUTCHours(0, 0, 0, 0);
        return lastDay.getTime();
    }

    function isItalianDST(day, month, year) {
        var dstStart = getLastSundayOfMonth(year, 2);
        var dstEnd   = getLastSundayOfMonth(year, 9);
        var target = Date.UTC(year, month - 1, day);
        return target >= dstStart && target < dstEnd;
    }

    function parseItalianDate(dateStr) {
        if (!dateStr) return null;
        var parts = dateStr.trim().split(/[\s,]+/);
        if (parts.length < 2) return null;
        var dateNums = parts[0].split('/');
        var timeNums = parts[1].split(':');
        if (dateNums.length < 3 || timeNums.length < 2) return null;
        var day   = parseInt(dateNums[0], 10);
        var month = parseInt(dateNums[1], 10);
        var year  = parseInt(dateNums[2], 10);
        var hour  = parseInt(timeNums[0], 10);
        var min   = parseInt(timeNums[1], 10);
        var offsetMinutes = isItalianDST(day, month, year) ? 120 : 60;
        var utcMs = Date.UTC(year, month - 1, day, hour, min) - offsetMinutes * 60000;
        return new Date(utcMs);
    }

        function getRelativeTimeString(date) {
        if (!date || isNaN(date.getTime())) return 'Unknown';
        const now = new Date();
        const diff = date - now;                          // ms, signed
        const absDiff = Math.abs(diff) / 1000;
        const rtf = new Intl.RelativeTimeFormat(document.documentElement.lang || 'en', { numeric: 'auto' });
        // Math.trunc truncates toward zero: -1.083 → -1. Math.floor on
        // negative values rounds away from zero (-1.083 → -2), inflating
        // every "N hours/minutes ago" by 1 when the elapsed count wasn't
        // an exact integer.
        if (absDiff < 60)       return rtf.format(Math.trunc(diff / 1000), 'second');
        if (absDiff < 3600)     return rtf.format(Math.trunc(diff / 60000), 'minute');
        if (absDiff < 86400)    return rtf.format(Math.trunc(diff / 3600000), 'hour');
        if (absDiff < 2592000)  return rtf.format(Math.trunc(diff / 86400000), 'day');
        if (absDiff < 31536000) return rtf.format(Math.trunc(diff / 2592000000), 'month');
        return rtf.format(Math.trunc(diff / 31536000000), 'year');
    }

    function formatNumber(num) {
        return (num || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function extractTopicIdFromClass(row) {
        for (const cls of row.classList) {
            if (cls.startsWith('t') && /^t\d+$/.test(cls)) return cls.substring(1);
        }
        return '';
    }

    function extractMidFromUrl(url) {
        if (!url) return null;
        const match = url.match(/MID=(\d+)/);
        return match ? match[1] : null;
    }

    // =========================================================================
    // DATE FORMAT DETECTION – BASED ON BODY LANGUAGE CLASS
    // =========================================================================
    function getBodyLanguage() {
        const classList = document.body.className.split(/\s+/);
        const lastClass = classList[classList.length - 1];
        const european = ['it', 'es', 'fr', 'de', 'pt', 'nl', 'sv', 'no', 'da', 'fi', 'pl', 'hu', 'cs', 'ro', 'bg', 'el'];
        if (european.includes(lastClass)) {
            return 'eu';
        }
        return 'us';
    }

    function parseAndFormatDate(dateStr) {
        if (!dateStr) return '';
        const parts = dateStr.split('/');
        if (parts.length !== 3) return dateStr;

        let month, day, year;
        let first = parseInt(parts[0], 10);
        let second = parseInt(parts[1], 10);
        let yearVal = parseInt(parts[2], 10);
        if (yearVal < 100) yearVal += 2000;

        const format = getBodyLanguage();

        if (format === 'eu') {
            day = first;
            month = second;
            year = yearVal;
        } else {
            month = first;
            day = second;
            year = yearVal;
        }

        const dateObj = new Date(year, month - 1, day);
        if (isNaN(dateObj)) return dateStr;
        return dateObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }

    // =========================================================================
    // AVATAR HELPERS
    // =========================================================================
    const userDataCache = new Map();

    // User profiles go through the shared ForumApiCache (same endpoint string
    // as top-menu.js), so the same ?mid= is requested once across modules.
    async function fetchUserDataWithTimeout(mid, timeoutMs) {
        if (mid == null) return null;
        const key = String(mid);
        if (userDataCache.has(key)) return userDataCache.get(key);
        const ep = '/api.php?mid=' + encodeURIComponent(key);
        const cache = globalThis.ForumApiCache;
        let timer;
        try {
            const request = cache
                ? (cache.getUser
                    ? cache.getUser(key).then(function (u) { if (!u) return null; const o = {}; o['m' + key] = u; return o; })
                    : cache.get(ep))
                : fetch(ep, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; });
            const timeout = new Promise(function (resolve) {
                timer = setTimeout(function () { resolve(null); }, timeoutMs || CONFIG.API_TIMEOUT);
            });
            const data = await Promise.race([request, timeout]);
            const user = data && (data['m' + key] || data.info);
            if (user && user.id) {
                userDataCache.set(key, user);
                return user;
            }
            return null;
        } catch (e) {
            console.warn('[BoardsModule] User fetch error for MID', mid, e);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    async function fetchUserData(mid) {
        return fetchUserDataWithTimeout(mid);
    }

    function getColorFromNickname(nickname, userId) {
        let hash = 0;
        const str = nickname || userId || 'user';
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
    }

    function isValidAvatarUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const trimmed = url.trim();
        return /^(https?:)?\/\//i.test(trimmed) && trimmed.length > 3;
    }

    function optimizeImageUrl(url, width, height) {
        if (!isValidAvatarUrl(url)) return null;
        const lowerUrl = url.toLowerCase();
        if (lowerUrl.indexOf('weserv.nl') !== -1 || lowerUrl.indexOf('data:') === 0) return url;
        const encodedUrl = encodeURIComponent(url);
        return CONFIG.WESERV_CDN + '?url=' + encodedUrl +
            '&output=webp&maxage=' + CONFIG.CACHE + '&q=' + CONFIG.QUALITY +
            '&w=' + width + '&h=' + height + '&fit=cover&a=attention&il';
    }

    function getUserAvatarData(user, username, userId) {
        function isDefaultAvatarUrl(url) {
            return url && url.includes('style_images/default_avatar.png');
        }
        if (user && user.avatar && isValidAvatarUrl(user.avatar) && !isDefaultAvatarUrl(user.avatar)) {
            let avatarUrl = user.avatar;
            if (avatarUrl.startsWith('//')) avatarUrl = 'https:' + avatarUrl;
            if (avatarUrl.startsWith('http://') && window.location.protocol === 'https:') {
                avatarUrl = avatarUrl.replace('http://', 'https://');
            }
            const optimized = optimizeImageUrl(avatarUrl, CONFIG.AVATAR_SIZE_ONLINE, CONFIG.AVATAR_SIZE_ONLINE);
            if (optimized) return { type: 'img', url: optimized };
        }
        const initial = username ? username.charAt(0).toUpperCase() : '?';
        const safeInitial = (/[A-Z0-9]/i.test(initial)) ? initial : '?';
        const bgColor = getColorFromNickname(username, userId);
        return { type: 'initial', initial: safeInitial, bgColor: bgColor };
    }

    function sanitizeGroupName(groupName) {
        if (!groupName) return 'member';
        return groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }

    function getGroupClass(user) {
        if (!user || !user.group || !user.group.name) return 'group-member';
        const groupName = user.group.name;
        if (user.group.class && user.group.class.includes('founder')) return 'group-founder';
        const sanitized = sanitizeGroupName(groupName);
        return 'group-' + sanitized;
    }

    function generateAvatarHtml(user, username, userId, size) {
        const effectiveSize = size || CONFIG.AVATAR_SIZE_MINI;
        const avatarData = getUserAvatarData(user, username, userId);
        const groupClass = getGroupClass(user);
        if (avatarData.type === 'img') {
            let url = avatarData.url;
            if (effectiveSize !== CONFIG.AVATAR_SIZE_MINI && effectiveSize !== CONFIG.AVATAR_SIZE_SMALL && effectiveSize !== CONFIG.AVATAR_SIZE_ONLINE) {
                url = optimizeImageUrl(user.avatar, effectiveSize, effectiveSize) || url;
            }
            return '<img class="mini-avatar ' + groupClass + '" src="' + escapeHtml(url) +
                '" alt="' + escapeHtml(username) + '" width="' + effectiveSize +
                '" height="' + effectiveSize + '" loading="lazy">';
        } else {
            return '<span class="mini-avatar mini-avatar--initial ' + groupClass + '" style="background-color:#' +
                avatarData.bgColor + ';width:' + effectiveSize + 'px;height:' + effectiveSize + 'px;font-size:' + (effectiveSize * 0.618) + 'px;line-height:' + effectiveSize + 'px;">' +
                escapeHtml(avatarData.initial) + '</span>';
        }
    }

    // -----------------------------------------------------------------------
    // PROFILE TIP
    // -----------------------------------------------------------------------
    // Hovercard on user avatars / author names, mirroring the tip posts.js
    // already attaches on post cards and editor-module.js attaches on the
    // "Replying as:" header. The card markup carries the MID (from the
    // profile href) and the username; the user object comes from the
    // module's own userDataCache, which is populated before the cards are
    // rendered.
    //
    // ForumPostsModule.attachProfileTip is the single implementation of the
    // hovercard — reusing it keeps the markup, group-colour logic, and
    // online-dot rendering identical across post cards, reply headers,
    // similar-topic cards, and now boards cards.
    function attachBoardProfileTip(el, user, username, mid) {
        if (!el || !username || !mid) return;

        var tipData = {
            mid:        String(mid),
            username:   username,
            apiUser:    user || null,
            groupText:  (user && user.group && user.group.name) || 'Member',
            postCount:  (user && user.messages   != null) ? user.messages   : 0,
            reputation: (user && user.reputation != null) ? user.reputation : 0,
            isOnline:   !!(user && user.status === 'online')
        };

        // Guests don't get hovercards — applyTip falls back to a title-only
        // tooltip. Leave any existing title alone in that case; only strip
        // it when we know tippy is going to take over, otherwise we'd lose
        // the native tooltip and gain nothing.
        var isGuest = document.body.classList.contains('guest');

        var attempts = 0;
        function tryAttach() {
            var PM = window.ForumPostsModule;
            if (PM && typeof PM.attachProfileTip === 'function') {
                if (!isGuest && el.hasAttribute('title')) el.removeAttribute('title');
                PM.attachProfileTip(el, tipData);
                return;
            }
            if (++attempts < 25) setTimeout(tryAttach, 200);
        }
        tryAttach();
    }

    // Walk every user-bearing element in a freshly-rendered boards container
    // and attach the profile hovercard. Scoped to the container so it can be
    // called once per convert* function without touching unrelated markup
    // already on the page.
    function attachProfileTipsToCards(container) {
        if (!container) return;

        // Forum cards + topic cards: .last-post-author contains
        // [<a class="avatar-link">avatar</a>][<a>username</a>]. The name
        // link is what carries the username, so exclude .avatar-link here —
        // otherwise querySelector('a') returns the avatar anchor first and
        // textContent is empty, killing the tip.
        container.querySelectorAll('.last-post-author').forEach(function (el) {
            var link = el.querySelector('a:not(.avatar-link)');
            if (!link) return;
            var mid = extractMidFromUrl(link.getAttribute('href') || '');
            if (!mid) return;
            var username = link.textContent.trim();
            if (!username) return;
            attachBoardProfileTip(el, userDataCache.get(mid), username, mid);
        });

        // Topic cards: .topic-starter is "by <a>username</a>" — target just
        // the anchor so the "by " prefix doesn't become part of the tooltip.
        container.querySelectorAll('.topic-starter a').forEach(function (el) {
            var mid = extractMidFromUrl(el.getAttribute('href') || '');
            if (!mid) return;
            var username = el.textContent.trim();
            if (!username) return;
            attachBoardProfileTip(el, userDataCache.get(mid), username, mid);
        });

        // Latest posts: .latest-post-avatar (bare avatar, may wrap an
        // anchor) and .latest-post-author (link). Attach to both.
        container.querySelectorAll('.latest-post-card').forEach(function (card) {
            var authorLink = card.querySelector('.latest-post-author');
            if (!authorLink) return;
            var mid = extractMidFromUrl(authorLink.getAttribute('href') || '');
            if (!mid) return;
            var username = authorLink.textContent.trim();
            if (!username) return;

            var avatarCol = card.querySelector('.latest-post-avatar');
            if (avatarCol) attachBoardProfileTip(avatarCol, userDataCache.get(mid), username, mid);
            attachBoardProfileTip(authorLink, userDataCache.get(mid), username, mid);
        });

        // Online page + member list cards: .online-user-avatar-col (bare
        // avatar, may wrap an anchor) and .online-user-name (link).
        container.querySelectorAll('.online-user-card').forEach(function (card) {
            var nameLink = card.querySelector('.online-user-name');
            if (!nameLink) return;
            var mid = extractMidFromUrl(nameLink.getAttribute('href') || '');
            if (!mid) return;
            var username = nameLink.textContent.trim();
            if (!username) return;

            var avatarCol = card.querySelector('.online-user-avatar-col');
            if (avatarCol) attachBoardProfileTip(avatarCol, userDataCache.get(mid), username, mid);
            attachBoardProfileTip(nameLink, userDataCache.get(mid), username, mid);
        });

        // Stats section: each anchor has class .online-user-avatar, carries
        // title="username", and already wraps the avatar image. The helper
        // strips the title (for non-guests) before handing over to tippy.
        container.querySelectorAll('.online-user-avatar').forEach(function (el) {
            var mid = extractMidFromUrl(el.getAttribute('href') || '');
            if (!mid) return;
            var username = (el.getAttribute('title') || '').trim();
            if (!username) return;
            attachBoardProfileTip(el, userDataCache.get(mid), username, mid);
        });
    }

    // =========================================================================
    // CONTAINER HELPERS
    // =========================================================================
    function getWrapper() { return document.getElementById(CONFIG.WRAPPER_ID); }

    function getOrCreateContainer(containerId) {
        const wrapper = getWrapper();
        if (!wrapper) return null;
        let container = document.getElementById(containerId);
        if (container) return container;

        container = document.createElement('div');
        container.id = containerId;
        container.className = containerId;

        const breadcrumb = document.getElementById('modern-breadcrumbs');
        const afterEl = breadcrumb || wrapper.querySelector(CONFIG.INSERT_AFTER_SELECTOR);
        if (afterEl) {
            afterEl.insertAdjacentElement('afterend', container);
        } else {
            wrapper.appendChild(container);
        }
        return container;
    }

    function reorderContainers() {
        const wrapper = getWrapper();
        if (!wrapper) return;
        CONFIG.ORDERED_CONTAINERS.forEach(function (id) {
            const el = document.getElementById(id);
            if (el && el.parentNode === wrapper) {
                wrapper.appendChild(el);
            }
        });
    }

    // =========================================================================
    // BOARD LIST EXTRACTION & GENERATION
    // =========================================================================
    function extractForumData(row) {
        const id = row.id;
        const forumId = id ? id.replace('f', '') : '';

        const nameEl = row.querySelector('.bb h3 a');
        const forumName = nameEl ? nameEl.textContent.trim() : 'Unknown Forum';
        const forumUrl = nameEl ? nameEl.getAttribute('href') : '#';

        const thumbImg = row.querySelector('.bb img');
        var thumbnailUrl = null;
        if (thumbImg) {
            const style = thumbImg.getAttribute('style') || '';
            const bgMatch = style.match(/background-image:\s*url\(['"]?([^'")\s]+)['"]?\)/i);
            const dataOrig = thumbImg.getAttribute('data-original');
            var src = thumbImg.getAttribute('src');

            if (bgMatch && bgMatch[1]) {
                thumbnailUrl = bgMatch[1];
            } else if (dataOrig && isValidAvatarUrl(dataOrig) && dataOrig.indexOf('spacer.gif') === -1) {
                thumbnailUrl = dataOrig;
            } else if (src && src.indexOf('spacer.gif') === -1) {
                thumbnailUrl = src;
            }
        }

        const topicsEm = row.querySelector('.yy .topics em');
        const repliesEm = row.querySelector('.yy .replies em');
        const topicsCount = topicsEm ? parseInt(topicsEm.textContent, 10) || 0 : 0;
        const repliesCount = repliesEm ? parseInt(repliesEm.textContent, 10) || 0 : 0;

        const whenEl = row.querySelector('.zz .when');
        const lastPostDateStr = whenEl ? whenEl.textContent.trim() : '';
        const lastPostDate = parseDateFromTitle(lastPostDateStr);
        const lastPostRelative = lastPostDate ? getRelativeTimeString(lastPostDate) : '';

        const whereEl = row.querySelector('.zz .where');
        let lastTopicUrl = '', lastTopicHTML = '', subForumUrl = '', subForumName = '';
        if (whereEl) {
            const links = whereEl.querySelectorAll('a');
            if (links.length === 1) {
                lastTopicUrl = links[0].getAttribute('href') || '';
                lastTopicHTML = links[0].innerHTML;
            } else if (links.length >= 2) {
                subForumUrl = links[0].getAttribute('href') || '';
                subForumName = links[0].textContent.trim();
                lastTopicUrl = links[1].getAttribute('href') || '';
                lastTopicHTML = links[1].innerHTML;
            }
        }

        const whoLink = row.querySelector('.zz .who a');
        const lastPostAuthor = whoLink ? whoLink.textContent.trim() : '';
        const lastPostAuthorUrl = whoLink ? whoLink.getAttribute('href') : '';
        const lastPostAuthorMid = extractMidFromUrl(lastPostAuthorUrl);

        const iconEl = row.querySelector('.aa i');
        const iconClass = iconEl ? iconEl.className : 'fa-regular fa-folder';
        const isUnread = row.classList.contains('on');

        return {
            forumId, forumName, forumUrl,
            thumbnailUrl, topicsCount, repliesCount,
            lastPostRelative, lastPostDateStr,
            lastTopicUrl, lastTopicHTML,
            subForumUrl, subForumName,
            lastPostAuthor, lastPostAuthorUrl, lastPostAuthorMid,
            iconClass, isUnread
        };
    }

    function extractCategoryData(catLi) {
        const id = catLi.id;
        const categoryId = id ? id.replace('c', '') : '';
        const titleEl = catLi.querySelector('h2.mtitle');
        const categoryName = titleEl ? titleEl.textContent.trim() : 'Category';
        return { categoryId, categoryName };
    }

    function buildThumbnailDiv(linkUrl, label, bgUrl, placeholderColor) {
    const bgColor = placeholderColor || 'var(--surface-light)';
    let className = 'modern-thumbnail';
    let style = `background-color: ${bgColor};`;

    if (bgUrl) {
        className += ' modern-thumbnail--bg';
        style += ` background-image: url('${escapeHtml(bgUrl)}');`;
    } else {
        className += ' modern-thumbnail--placeholder-bg';
        style += ` background-image: url('https://res.cloudinary.com/dbdf6gwgo/image/upload/v1794071914/forum/Thumbnails/discuss_wm2uek.svg');`;
    }

    return `<div class="${className}" style="${style}">` +
               `<a href="${escapeHtml(linkUrl)}" aria-label="${escapeHtml(label)}" class="modern-thumbnail-cover-link"></a>` +
           `</div>`;
}
    function generateForumCard(data) {
        var imageHtml = buildThumbnailDiv(
    data.forumUrl,
    'Go to ' + data.forumName,
    data.thumbnailUrl,
    placeholderColorFor(data.forumId)
);

        var statusIconTitle = data.isUnread ? 'New posts' : 'No new posts';
        var statusIconHtml =
            '<span class="topic-status-icon" title="' + escapeHtml(statusIconTitle) + '">' +
                '<i class="' + escapeHtml(data.iconClass) + '" aria-hidden="true"></i>' +
            '</span>';

        var lastPostHtml = '';
        if (data.lastTopicUrl) {
            var subText = ' ';
            if (data.subForumName) {
                var subLink = data.subForumUrl
                    ? '<a href="' + escapeHtml(data.subForumUrl) + '">' + escapeHtml(data.subForumName) + '</a>'
                    : escapeHtml(data.subForumName);
                subText = ' <span class="last-post-in">in</span> ' + subLink + ' \u2192 ';
            }

            var avatarHtml = '';
            if (data.lastPostAuthorMid && data.lastPostAuthor) {
                const user = userDataCache.get(data.lastPostAuthorMid);
                var innerAvatar = generateAvatarHtml(user, data.lastPostAuthor, data.lastPostAuthorMid, CONFIG.AVATAR_SIZE_MINI);
                if (data.lastPostAuthorUrl && data.lastPostAuthorUrl !== '#') {
                    avatarHtml =
                        '<a href="' + escapeHtml(data.lastPostAuthorUrl) + '" ' +
                        'class="avatar-link" aria-label="Profile of ' + escapeHtml(data.lastPostAuthor) + '" rel="nofollow">' +
                        innerAvatar +
                        '</a>';
                } else {
                    avatarHtml = innerAvatar;
                }
            }
            var authorHtml = data.lastPostAuthor
                ? '<span class="last-post-author">' + avatarHtml +
                    '<a href="' + escapeHtml(data.lastPostAuthorUrl) + '">' + escapeHtml(data.lastPostAuthor) + '</a></span>'
                : '';

            lastPostHtml =
                '<div class="modern-last-post">' +
                    '<div class="last-post-topic">' +
                        subText + '<a href="' + escapeHtml(data.lastTopicUrl) + '">' + data.lastTopicHTML + '</a>' +
                    '</div>' +
                    '<div class="last-post-meta">' +
                        '<span class="last-post-date">' + escapeHtml(data.lastPostRelative) + '</span>' +
                        authorHtml +
                    '</div>' +
                '</div>';
        } else {
            lastPostHtml = '<div class="modern-last-post modern-last-post--empty">No posts yet</div>';
        }

        return (
            '<article class="modern-card" data-forum-id="' + data.forumId + '" data-original-id="f' + data.forumId + '">' +
                imageHtml +
                '<div class="modern-info">' +
                    '<h3 class="modern-title">' +
                        statusIconHtml +
                        '<a href="' + escapeHtml(data.forumUrl) + '">' + escapeHtml(data.forumName) + '</a>' +
                    '</h3>' +
                    '<div class="modern-meta">' +
                        '<span class="modern-stats">' +
                            '<span><i class="fa-regular fa-message" aria-hidden="true"></i> ' + formatNumber(data.topicsCount) + ' topics</span>' +
                            '<span><i class="fa-regular fa-reply" aria-hidden="true"></i> ' + formatNumber(data.repliesCount) + ' replies</span>' +
                        '</span>' +
                    '</div>' +
                    lastPostHtml +
                '</div>' +
            '</article>'
        );
    }

    // =========================================================================
    // TOPIC LIST EXTRACTION & GENERATION
    // =========================================================================
    function extractTopicData(row) {
        const topicId = extractTopicIdFromClass(row);
        const isUnread = row.classList.contains('on');
        const statusIconEl = row.querySelector('.aa i');
        const statusIconClass = statusIconEl ? statusIconEl.className : 'fa-regular fa-folder';

        const titleEl = row.querySelector('h3.web a');
        const topicTitle = titleEl ? titleEl.textContent.trim() : 'Unknown Topic';
        const topicUrl = titleEl ? titleEl.getAttribute('href') : '#';
        const topicTitleHTML = titleEl ? titleEl.innerHTML : escapeHtml(topicTitle);

        const thumbImg = row.querySelector('h4.desc img');
        let thumbnailUrl = null;
        if (thumbImg) {
            const dataOrig = thumbImg.getAttribute('data-original');
            const src = thumbImg.getAttribute('src');
            thumbnailUrl = (dataOrig && isValidAvatarUrl(dataOrig)) ? dataOrig : src;
        }

        const starterEl = row.querySelector('.xx a');
        const starterName = starterEl ? starterEl.textContent.trim() : '';
        const starterUrl = starterEl ? starterEl.getAttribute('href') : '#';
        const starterMid = starterEl ? extractMidFromUrl(starterUrl) : null;

        const repliesEl = row.querySelector('.yy .replies em');
        const viewsEl = row.querySelector('.yy .views em');
        const replyCount = repliesEl ? parseInt(repliesEl.textContent, 10) || 0 : 0;
        const viewCount = viewsEl ? parseInt(viewsEl.textContent, 10) || 0 : 0;

        const lastPostDateEl = row.querySelector('.zz .when a') || row.querySelector('.zz .when');
        const lastPostDateStr = lastPostDateEl ? lastPostDateEl.textContent.trim() : '';
        var lastPostDate = parseDateFromTitle(lastPostDateStr);
        if (!lastPostDate || isNaN(lastPostDate.getTime())) {
            lastPostDate = parseItalianDate(lastPostDateStr);
        }
        const lastPostRelative = lastPostDate ? getRelativeTimeString(lastPostDate) : '';
        const lastPostUrl = lastPostDateEl && lastPostDateEl.tagName === 'A'
            ? lastPostDateEl.getAttribute('href')
            : topicUrl + '#newpost';

        const lastPosterEl = row.querySelector('.zz .who a');
        const lastPosterName = lastPosterEl ? lastPosterEl.textContent.trim() : starterName;
        const lastPosterUrl = lastPosterEl ? lastPosterEl.getAttribute('href') : starterUrl;
        const lastPosterMid = extractMidFromUrl(lastPosterUrl);

        var forumName = '', forumUrl = '';
        var whereEl = row.querySelector('.bb .where');
        if (whereEl) {
            var whereLink = whereEl.querySelector('a');
            if (whereLink) {
                forumName = whereLink.textContent.trim();
                forumUrl = whereLink.getAttribute('href') || '';
            }
        }

        return {
            topicId, isUnread, statusIconClass,
            topicTitle, topicUrl, topicTitleHTML,
            thumbnailUrl,
            starterName, starterUrl, starterMid,
            replyCount, viewCount,
            lastPostRelative, lastPostUrl,
            lastPosterName, lastPosterUrl, lastPosterMid,
            forumName, forumUrl
        };
    }

    function generateTopicCard(data, placeholderColor) {
        var imageHtml = buildThumbnailDiv(data.topicUrl, 'View topic: ' + data.topicTitle, data.thumbnailUrl, placeholderColor);

        var statusIconTitle = data.isUnread ? 'New replies' : 'No new replies';
        var statusIconHtml =
            '<span class="topic-status-icon" title="' + escapeHtml(statusIconTitle) + '">' +
                '<i class="' + escapeHtml(data.statusIconClass) + '" aria-hidden="true"></i>' +
            '</span>';

        var unreadBadge = data.isUnread
            ? '<span class="topic-unread-badge" title="New replies"><i class="fa-regular fa-circle" aria-hidden="true"></i></span>'
            : '';

        var starterHtml = '';
        if (data.starterName) {
            starterHtml = '<span class="topic-starter">by <a href="' + escapeHtml(data.starterUrl) + '">' + escapeHtml(data.starterName) + '</a></span>';
        }

        var forumLocationHtml = '';
        if (data.forumName) {
            forumLocationHtml = '<span class="topic-forum-location">in <a href="' + escapeHtml(data.forumUrl) + '"><i class="fa-regular fa-folder" aria-hidden="true"></i> ' + escapeHtml(data.forumName) + '</a></span>';
        }

        var lastPosterAvatarHtml = '';
        if (data.lastPosterMid && data.lastPosterName) {
            const user = userDataCache.get(data.lastPosterMid);
            var innerAvatar = generateAvatarHtml(user, data.lastPosterName, data.lastPosterMid, CONFIG.AVATAR_SIZE_MINI);
            if (data.lastPosterUrl && data.lastPosterUrl !== '#') {
                lastPosterAvatarHtml =
                    '<a href="' + escapeHtml(data.lastPosterUrl) + '" ' +
                    'class="avatar-link" aria-label="Profile of ' + escapeHtml(data.lastPosterName) + '" rel="nofollow">' +
                    innerAvatar +
                    '</a>';
            } else {
                lastPosterAvatarHtml = innerAvatar;
            }
        }
        var lastPosterHtml =
            '<span class="last-post-author">' + lastPosterAvatarHtml +
                '<a href="' + escapeHtml(data.lastPosterUrl) + '">' + escapeHtml(data.lastPosterName) + '</a></span>';

        return (
            '<article class="modern-card" data-topic-id="' + data.topicId + '" data-original-id="t' + data.topicId + '">' +
                imageHtml +
                '<div class="modern-info">' +
                    '<h3 class="modern-title">' +
                        statusIconHtml + unreadBadge +
                        '<a href="' + escapeHtml(data.topicUrl) + '">' + data.topicTitleHTML + '</a>' +
                    '</h3>' +
                    '<div class="modern-meta">' +
                        starterHtml +
                        forumLocationHtml +
                        '<span class="modern-stats">' +
                            '<span><i class="fa-regular fa-reply" aria-hidden="true"></i> ' + formatNumber(data.replyCount) + ' replies</span>' +
                            '<span><i class="fa-regular fa-eye" aria-hidden="true"></i> ' + formatNumber(data.viewCount) + ' views</span>' +
                        '</span>' +
                    '</div>' +
                    '<div class="modern-last-post">' +
                        '<a href="' + escapeHtml(data.lastPostUrl) + '" class="last-post-date-link">' +
                            '<i class="fa-regular fa-clock" aria-hidden="true"></i> ' + escapeHtml(data.lastPostRelative) +
                        '</a>' +
                        lastPosterHtml +
                    '</div>' +
                '</div>' +
            '</article>'
        );
    }

    // =========================================================================
    // LATEST POSTS EXTRACTION & GENERATION
    // =========================================================================
    function extractLatestPostData(topicDiv) {
        const avatarImg = topicDiv.querySelector('.thumbs img');
        const avatarSrc = avatarImg ? avatarImg.getAttribute('src') : null;

        const whoLink = topicDiv.querySelector('.who a');
        const authorName = whoLink ? whoLink.textContent.trim() : 'Unknown';
        const authorProfileUrl = whoLink ? whoLink.getAttribute('href') : '#';
        const authorMid = extractMidFromUrl(authorProfileUrl);

        const topicLink = topicDiv.querySelector('a[href*="#lastpost"]');
        const topicUrl = topicLink ? topicLink.getAttribute('href') : '#';

        const boldEl = topicLink ? topicLink.querySelector('b') : null;
        const replyIcon = boldEl ? boldEl.querySelector('i.reply') : null;
        const isReply = !!replyIcon;

        var topicTitleHTML = boldEl ? boldEl.innerHTML : (topicLink ? topicLink.textContent : 'Untitled');
        if (replyIcon) {
            topicTitleHTML = topicTitleHTML.replace(/<i class="reply"[^>]*>[^<]*<\/i>\s*/i, '');
        }

        const whenSpan = topicDiv.querySelector('.when');
        var dateStr = '';
        if (whenSpan) {
            const text = whenSpan.textContent || '';
            const match = text.match(/on:\s*(.+)/);
            dateStr = match ? match[1].trim() : text.trim();
        }
        const postDate = parseItalianDate(dateStr);
        const relativeTime = postDate ? getRelativeTimeString(postDate) : '';

        const isNew = topicDiv.classList.contains('new');

        return {
            avatarSrc,
            authorName, authorProfileUrl, authorMid,
            topicUrl, topicTitleHTML,
            relativeTime, isNew,
            isReply
        };
    }

    function generateLatestPostCard(data) {
        var innerAvatar = '';
        if (data.authorMid) {
            const user = userDataCache.get(data.authorMid);
            innerAvatar = generateAvatarHtml(user, data.authorName, data.authorMid, CONFIG.AVATAR_SIZE_SMALL);
        } else if (data.avatarSrc) {
            innerAvatar = '<img class="mini-avatar group-member" src="' + escapeHtml(data.avatarSrc) +
                '" alt="' + escapeHtml(data.authorName) + '" width="' + CONFIG.AVATAR_SIZE_SMALL +
                '" height="' + CONFIG.AVATAR_SIZE_SMALL + '" loading="lazy">';
        } else {
            innerAvatar = '<span class="mini-avatar mini-avatar--initial group-member" style="background-color:#059669;width:' +
                CONFIG.AVATAR_SIZE_SMALL + 'px;height:' + CONFIG.AVATAR_SIZE_SMALL + 'px;font-size:' + (CONFIG.AVATAR_SIZE_SMALL * 0.618) + 'px;line-height:' + CONFIG.AVATAR_SIZE_SMALL + 'px;">?</span>';
        }

        var avatarHtml = innerAvatar;
        if (data.authorProfileUrl && data.authorProfileUrl !== '#') {
            avatarHtml =
                '<a href="' + escapeHtml(data.authorProfileUrl) + '" ' +
                'class="avatar-link" aria-label="Profile of ' + escapeHtml(data.authorName) + '" rel="nofollow">' +
                innerAvatar +
                '</a>';
        }

        var titlePrefix = '';
        if (data.isReply) {
            titlePrefix = '<i class="fa-regular fa-reply latest-reply-icon" aria-hidden="true"></i> ';
        }

        var titleLink = '<a href="' + escapeHtml(data.topicUrl) + '">' + titlePrefix + data.topicTitleHTML + '</a>';

        return '<article class="latest-post-card' + (data.isNew ? ' is-new' : '') + '">' +
            '<div class="latest-post-avatar">' + avatarHtml + '</div>' +
            '<div class="latest-post-content">' +
                '<div class="latest-post-title">' + titleLink + '</div>' +
                '<div class="latest-post-meta">' +
                    '<a href="' + escapeHtml(data.authorProfileUrl) + '" class="latest-post-author">' + escapeHtml(data.authorName) + '</a>' +
                    '<span class="latest-post-time">' + escapeHtml(data.relativeTime) + '</span>' +
                '</div>' +
            '</div>' +
        '</article>';
    }

    // =========================================================================
    // STATS EXTRACTION & GENERATION
    // =========================================================================
    function extractOnlineUsers(statsContainer) {
        var topSection = statsContainer.querySelector('li.skin_tbl.top');
        if (!topSection) return { users: [], counts: { guests: 0, members: 0, anon: 0 } };

        var guestEl = topSection.querySelector('.online_guests b');
        var memberEl = topSection.querySelector('.online_members b');
        var anonEl = topSection.querySelector('.online_anon b');
        var counts = {
            guests: guestEl ? parseInt(guestEl.textContent, 10) || 0 : 0,
            members: memberEl ? parseInt(memberEl.textContent, 10) || 0 : 0,
            anon: anonEl ? parseInt(anonEl.textContent, 10) || 0 : 0
        };

        var userEls = topSection.querySelectorAll('ol.users li');
        var users = [];
        for (var i = 0; i < userEls.length; i++) {
            var li = userEls[i];
            var link = li.querySelector('a');
            if (!link) continue;
            var username = link.textContent.trim();
            var profileUrl = link.getAttribute('href');
            var mid = extractMidFromUrl(profileUrl);
            var groupClass = '';
            var classList = link.className.split(/\s+/);
            if (classList.indexOf('amministratore') !== -1) groupClass = 'group-administrator';
            else if (classList.indexOf('founder') !== -1) groupClass = 'group-founder';
            else if (classList.indexOf('globalmod') !== -1 || classList.indexOf('gruppo1') !== -1) groupClass = 'group-global-moderator';
            else if (classList.indexOf('gamdev') !== -1 || classList.indexOf('gruppo2') !== -1) groupClass = 'group-game-dev';
            else if (classList.indexOf('fan') !== -1 || classList.indexOf('gruppo3') !== -1) groupClass = 'group-fan';
            else groupClass = 'group-member';

            users.push({
                username: username,
                profileUrl: profileUrl,
                mid: mid,
                groupClass: groupClass
            });
        }

        return { users: users, counts: counts };
    }

    function extractForumStatistics(statsContainer) {
        var bottomSection = statsContainer.querySelector('li.skin_tbl.bottom');
        if (!bottomSection) return {};

        var html = bottomSection.innerHTML;
        var stats = {};

        var postMatch = html.match(/<b>([\d,]+)<\/b>\s*<span>posts<\/span>/i);
        stats.posts = postMatch ? postMatch[1] : '0';

        var topicMatch = html.match(/<b>([\d,]+)<\/b>\s*<span>topics<\/span>/i);
        stats.topics = topicMatch ? topicMatch[1] : '0';

        var memberMatch = html.match(/<b>([\d,]+)<\/b>\s*<span>members<\/span>/i);
        stats.members = memberMatch ? memberMatch[1] : '0';

        var totalVisitMatch = html.match(/<b>([\d,]+)<\/b>\s*<span>total visits<\/span>/i);
        stats.totalVisits = totalVisitMatch ? totalVisitMatch[1] : '0';

        var monthlyVisitMatch = html.match(/<b>([\d,]+)<\/b>\s*<span>monthly visits<\/span>/i);
        stats.monthlyVisits = monthlyVisitMatch ? monthlyVisitMatch[1] : '0';

        var topForumMatch = html.match(/<b>(\d+º)<\/b>\s*<span>in Top Forum<\/span>/i);
        stats.topForum = topForumMatch ? topForumMatch[1] : '';

        var newestMemberLink = bottomSection.querySelector('.lastreg dd a');
        if (newestMemberLink) {
            stats.newestMember = {
                name: newestMemberLink.textContent.trim(),
                url: newestMemberLink.getAttribute('href'),
                mid: extractMidFromUrl(newestMemberLink.getAttribute('href'))
            };
        }

        var recordSpan = bottomSection.querySelector('.usersrecord');
        if (recordSpan) {
            var recordText = recordSpan.textContent || '';
            recordText = recordText.replace(/users record/i, '');
            var recordMatch = recordText.match(/Most users ever online was\s*(\d+)/i);
            if (recordMatch) {
                stats.mostOnline = {
                    count: recordMatch[1]
                };
            }
        }

        return stats;
    }

    function extractGroupsLegend(statsContainer) {
        var legendDl = statsContainer.querySelector('.groups');
        if (!legendDl) return '';

        var items = [];
        var dds = legendDl.querySelectorAll('dd');
        for (var i = 0; i < dds.length; i++) {
            var link = dds[i].querySelector('a');
            if (!link) continue;
            var span = link.querySelector('span');
            var name = span ? span.textContent.trim() : link.textContent.trim();
            var href = link.getAttribute('href');
            var cls = span ? span.className : '';
            items.push({ name: name, href: href, cls: cls });
        }
        if (items.length === 0) return '';

        var html = '<div class="groups-legend"><h4 class="groups-legend-title">Groups</h4><div class="groups-legend-list">';
        items.forEach(function (item) {
            html += '<a href="' + escapeHtml(item.href) + '" class="group-badge ' + escapeHtml(item.cls) + '">' + escapeHtml(item.name) + '</a>';
        });
        html += '</div></div>';
        return html;
    }

    function buildModernStats(onlineData, statsData) {
        var usersHtml = '';
        if (onlineData.users.length > 0) {
            var maxAvatars = 10;
            var limitedUsers = onlineData.users.slice(0, maxAvatars);
            var avatarItems = limitedUsers.map(function (u) {
                var avatarHtml;
                if (u.mid) {
                    const user = userDataCache.get(u.mid);
                    avatarHtml = generateAvatarHtml(user, u.username, u.mid, CONFIG.AVATAR_SIZE_ONLINE);
                } else {
                    var initial = u.username.charAt(0).toUpperCase();
                    avatarHtml = '<span class="mini-avatar mini-avatar--initial ' + u.groupClass + '" style="width:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;line-height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;">' + initial + '</span>';
                }
                return '<a href="' + escapeHtml(u.profileUrl) + '" class="online-user-avatar" title="' + escapeHtml(u.username) + '">' + avatarHtml + '</a>';
            }).join('');

            var ellipsisHtml = '';
            if (onlineData.users.length > maxAvatars) {
                var onlineLink = document.querySelector('#online_link a');
                var onlineHref = onlineLink ? onlineLink.getAttribute('href') : '/?act=Online';
                ellipsisHtml = '<a href="' + escapeHtml(onlineHref) + '" class="online-user-avatar online-ellipsis" title="View all ' + onlineData.counts.members + ' members online"><span class="ellipsis-icon"><i class="fa-regular fa-ellipsis" aria-hidden="true"></i></span></a>';
            }
            usersHtml = '<div class="online-users-avatars">' + avatarItems + ellipsisHtml + '</div>';
        }

        var countsHtml = '<div class="online-counts">' +
            '<span><i class="fa-regular fa-user" aria-hidden="true"></i> ' + onlineData.counts.members + ' members</span>' +
            '<span><i class="fa-regular fa-eye" aria-hidden="true"></i> ' + onlineData.counts.guests + ' guests</span>' +
            (onlineData.counts.anon ? '<span><i class="fa-regular fa-user-secret" aria-hidden="true"></i> ' + onlineData.counts.anon + ' anonymous</span>' : '');

        if (onlineData.users.length <= maxAvatars) {
            var viewAllLink = document.querySelector('#online_link a');
            if (viewAllLink) {
                countsHtml += ' <a href="' + escapeHtml(viewAllLink.getAttribute('href')) + '" class="online-view-all"><i class="fa-regular fa-users" aria-hidden="true"></i> View all</a>';
            }
        }

        countsHtml += '</div>';

        var groupsLegendHtml = extractGroupsLegend(document.querySelector(CONFIG.STATS_SELECTOR));
        if (groupsLegendHtml) {
            countsHtml += groupsLegendHtml;
        }

        var statsHtml = '<div class="stats-grid">';
        statsHtml += '<div class="stat-item"><i class="fa-regular fa-message" aria-hidden="true"></i><span class="stat-value">' + statsData.posts + '</span><span class="stat-label">posts</span></div>';
        statsHtml += '<div class="stat-item"><i class="fa-regular fa-comments" aria-hidden="true"></i><span class="stat-value">' + statsData.topics + '</span><span class="stat-label">topics</span></div>';
        statsHtml += '<div class="stat-item"><i class="fa-regular fa-users" aria-hidden="true"></i><span class="stat-value">' + statsData.members + '</span><span class="stat-label">members</span></div>';
        statsHtml += '<div class="stat-item"><i class="fa-regular fa-eye" aria-hidden="true"></i><span class="stat-value">' + statsData.totalVisits + '</span><span class="stat-label">total visits</span></div>';
        if (statsData.monthlyVisits) {
            statsHtml += '<div class="stat-item"><i class="fa-regular fa-calendar" aria-hidden="true"></i><span class="stat-value">' + statsData.monthlyVisits + '</span><span class="stat-label">monthly visits</span></div>';
        }
        if (statsData.topForum) {
            statsHtml += '<div class="stat-item"><i class="fa-regular fa-trophy" aria-hidden="true"></i><span class="stat-value">' + statsData.topForum + '</span><span class="stat-label">top forum</span></div>';
        }
        if (statsData.newestMember) {
            statsHtml += '<div class="stat-item"><i class="fa-regular fa-user-plus" aria-hidden="true"></i><span class="stat-value"><a href="' + escapeHtml(statsData.newestMember.url) + '">' + escapeHtml(statsData.newestMember.name) + '</a></span><span class="stat-label">newest member</span></div>';
        }
        if (statsData.mostOnline) {
            statsHtml += '<div class="stat-item"><i class="fa-regular fa-chart-line" aria-hidden="true"></i><span class="stat-value">' + statsData.mostOnline.count + '</span><span class="stat-label">most online</span></div>';
        }
        statsHtml += '</div>';

        return '<section class="modern-stats">' +
            '<header class="stats-header">' +
                '<h2 class="stats-title">Community stats</h2>' +
                '<button id="modern-vote-btn" class="modern-btn modern-btn-primary" style="display:none"><i class="fa-regular fa-star" aria-hidden="true"></i></button>' +
            '</header>' +
            '<div class="stats-card">' +
                '<div class="stats-section online-section">' +
                    '<h3 class="stats-section-title"><i class="fa-regular fa-bolt" aria-hidden="true"></i> Who\'s online</h3>' +
                    usersHtml +
                    countsHtml +
                '</div>' +
                '<div class="stats-section forum-stats-section">' +
                    '<h3 class="stats-section-title"><i class="fa-regular fa-chart-simple" aria-hidden="true"></i> Forum statistics</h3>' +
                    statsHtml +
                '</div>' +
            '</div>' +
        '</section>';
    }

    // =========================================================================
    // ONLINE PAGE EXTRACTION & GENERATION
    // =========================================================================
    function extractOnlineUserData(row) {
        var avatarImg = row.querySelector('.aa.thumbs img');
        var avatarSrc = avatarImg ? avatarImg.getAttribute('src') : null;

        var nickLink = row.querySelector('.nick a');
        var username = nickLink ? nickLink.textContent.trim() : 'Unknown';
        var profileUrl = nickLink ? nickLink.getAttribute('href') : '#';
        var mid = extractMidFromUrl(profileUrl);

        var activityEl = row.querySelector('.what');
        var activity = activityEl ? activityEl.textContent.trim() : '';

        var timeEl = row.querySelector('time.when');
        var relativeTime = '';
        if (timeEl) {
            relativeTime = timeEl.textContent.trim();
        } else {
            var whenDiv = row.querySelector('.yy .when');
            if (whenDiv) {
                var rawDate = whenDiv.textContent.trim();
                var parsed = parseDateFromTitle(rawDate) || parseItalianDate(rawDate);
                relativeTime = parsed ? getRelativeTimeString(parsed) : '';
            }
        }

        var groupClass = 'group-member';
        var classList = row.className.split(/\s+/);
        if (classList.indexOf('box_amministratore') !== -1) groupClass = 'group-administrator';
        else if (classList.indexOf('box_founder') !== -1) groupClass = 'group-founder';
        else if (classList.indexOf('box_gruppo1') !== -1) groupClass = 'group-global-moderator';
        else if (classList.indexOf('box_gruppo2') !== -1) groupClass = 'group-game-dev';
        else if (classList.indexOf('box_gruppo3') !== -1) groupClass = 'group-fan';

        return {
            avatarSrc,
            username,
            profileUrl,
            mid,
            activity,
            relativeTime,
            groupClass
        };
    }

    function generateOnlineUserCard(data) {
        var innerAvatar = '';
        if (data.mid) {
            const user = userDataCache.get(data.mid);
            innerAvatar = generateAvatarHtml(user, data.username, data.mid, CONFIG.AVATAR_SIZE_ONLINE);
        } else if (data.avatarSrc) {
            innerAvatar = '<img class="mini-avatar ' + data.groupClass + '" src="' + escapeHtml(data.avatarSrc) +
                '" alt="' + escapeHtml(data.username) + '" width="' + CONFIG.AVATAR_SIZE_ONLINE +
                '" height="' + CONFIG.AVATAR_SIZE_ONLINE + '" loading="lazy">';
        } else {
            innerAvatar = '<span class="mini-avatar mini-avatar--initial ' + data.groupClass + '" style="background-color:#059669;width:' +
                CONFIG.AVATAR_SIZE_ONLINE + 'px;height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;font-size:' + (CONFIG.AVATAR_SIZE_ONLINE * 0.618) + 'px;line-height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;">?</span>';
        }

        var avatarHtml = innerAvatar;
        if (data.profileUrl && data.profileUrl !== '#') {
            avatarHtml =
                '<a href="' + escapeHtml(data.profileUrl) + '" ' +
                'class="avatar-link" aria-label="Profile of ' + escapeHtml(data.username) + '" rel="nofollow">' +
                innerAvatar +
                '</a>';
        }

        return '<article class="online-user-card">' +
            '<div class="online-user-avatar-col">' + avatarHtml + '</div>' +
            '<div class="online-user-info">' +
                '<a href="' + escapeHtml(data.profileUrl) + '" class="online-user-name">' + escapeHtml(data.username) + '</a>' +
                '<div class="online-user-activity">' + escapeHtml(data.activity) + '</div>' +
                '<time class="online-user-time">' + escapeHtml(data.relativeTime) + '</time>' +
            '</div>' +
        '</article>';
    }

    function buildModernOnlineList(onlineWrapper) {
        var rows = onlineWrapper.querySelectorAll(CONFIG.ONLINE_ROW_SELECTOR);
        if (rows.length === 0) return '';

        var html = '<section class="online-list-section">' +
            '<header class="online-list-header">' +
                '<h2 class="online-list-title"><i class="fa-regular fa-users" aria-hidden="true"></i> Online users</h2>' +
            '</header>' +
            '<div class="online-users-grid">';

        rows.forEach(function (row) {
            var data = extractOnlineUserData(row);
            html += generateOnlineUserCard(data);
        });

        html += '</div></section>';
        return html;
    }

    // =========================================================================
    // MEMBERS & GROUP – DYNAMIC COLUMN MAPPING
    // =========================================================================
    function getGroupColumnMapping(titleDiv) {
        if (!titleDiv) return null;
        const mapping = {};
        const children = titleDiv.children;
        for (let i = 0; i < children.length; i++) {
            const el = children[i];
            const cls = el.className.trim().split(/\s+/)[0];
            const text = el.textContent.trim().toLowerCase();
            mapping[cls] = { text, el };
        }
        const fields = {};
        for (const [cls, data] of Object.entries(mapping)) {
            const t = data.text;
            if (t.includes('name') || t.includes('gender')) fields[cls] = 'name';
            else if (t.includes('registration') || t.includes('joined')) fields[cls] = 'joined';
            else if (t.includes('reputation')) fields[cls] = 'reputation';
            else if (t.includes('friends')) fields[cls] = 'friends';
            else if (t.includes('posts')) fields[cls] = 'posts';
            else if (t.includes('contacts')) fields[cls] = 'contacts';
            else if (t.includes('level')) fields[cls] = 'level';
            else fields[cls] = 'unknown';
        }
        return fields;
    }

    // =========================================================================
    // MEMBER EXTRACTION – FIXED AVATAR, DATE FORMAT, REPUTATION
    // =========================================================================
    function extractMemberData(row, columnMapping) {
        const noResults = row.querySelector('.aa[style*="width:98%"]');
        if (noResults) return null;

        let avatarSrc = null;
        const img = row.querySelector('.aa.thumbs img');
        if (img) {
            const dataOrig = img.getAttribute('data-original');
            if (dataOrig && isValidAvatarUrl(dataOrig)) {
                avatarSrc = dataOrig;
            } else {
                const src = img.getAttribute('src');
                if (src && isValidAvatarUrl(src)) {
                    avatarSrc = src;
                }
            }
        }

        const nickLink = row.querySelector('.nick a');
        const username = nickLink ? nickLink.textContent.trim() : 'Unknown';
        const profileUrl = nickLink ? nickLink.getAttribute('href') : '#';
        const mid = extractMidFromUrl(profileUrl);

        let groupName = 'Member';
        let groupClass = 'group-member';
        const classList = row.className.split(/\s+/);
        if (classList.indexOf('box_amministratore') !== -1) { groupName = 'Administrator'; groupClass = 'group-administrator'; }
        else if (classList.indexOf('box_founder') !== -1) { groupName = 'Founder'; groupClass = 'group-founder'; }
        else if (classList.indexOf('box_gruppo1') !== -1) { groupName = 'Global Moderator'; groupClass = 'group-global-moderator'; }
        else if (classList.indexOf('box_gruppo2') !== -1) { groupName = 'Game Developer'; groupClass = 'group-game-dev'; }
        else if (classList.indexOf('box_gruppo3') !== -1) { groupName = 'Fan'; groupClass = 'group-fan'; }
        else if (classList.indexOf('box_gruppo4') !== -1) { groupName = 'Member'; groupClass = 'group-member'; }
        else if (classList.indexOf('box_moderatore') !== -1) { groupName = 'Moderator'; groupClass = 'group-moderator'; }

        const groupEl = row.querySelector('.bb h4');
        if (groupEl) {
            const groupText = groupEl.textContent.trim();
            if (groupText.toLowerCase().includes('administrator')) { groupName = 'Administrator'; groupClass = 'group-administrator'; }
            else if (groupText.toLowerCase().includes('founder')) { groupName = 'Founder'; groupClass = 'group-founder'; }
            else if (groupText.toLowerCase().includes('moderator')) { groupName = 'Moderator'; groupClass = 'group-moderator'; }
        }

        const defaultMapping = { aa: 'avatar', bb: 'name', cc: 'level', xx: 'posts', yy: 'joined', zz: 'contacts' };
        const map = columnMapping || defaultMapping;

        let level = '', posts = '', joined = '', reputation = '', friends = '';
        for (const [cls, field] of Object.entries(map)) {
            const el = row.querySelector('.' + cls);
            if (!el) continue;
            const text = el.textContent.trim();
            if (field === 'level') level = text;
            else if (field === 'posts') posts = text.replace(/,/g, '');
            else if (field === 'joined') joined = text;
            else if (field === 'reputation') reputation = text.replace(/^\+/, '');
            else if (field === 'friends') friends = text;
        }

        if (!posts) {
            const postsEl = row.querySelector('.xx a');
            if (postsEl) posts = postsEl.textContent.trim().replace(/,/g, '');
        }

        const formattedJoined = parseAndFormatDate(joined);
        const contactLink = row.querySelector('.zz .mini_buttons a:first-child');
        let contactUrl = contactLink ? contactLink.getAttribute('href') : '';

        return {
            avatarSrc,
            username,
            profileUrl,
            mid,
            groupName,
            groupClass,
            level,
            posts: posts || '0',
            joined,
            formattedJoined,
            reputation,
            friends,
            contactUrl
        };
    }

    // =========================================================================
    // GENERATE MEMBER CARD – no friends, rep as link
    // =========================================================================
    function generateMemberCard(data) {
        var innerAvatar;
        if (data.mid) {
            const user = userDataCache.get(data.mid);
            innerAvatar = generateAvatarHtml(user, data.username, data.mid, CONFIG.AVATAR_SIZE_ONLINE);
        } else if (data.avatarSrc) {
            innerAvatar = '<img class="mini-avatar ' + data.groupClass + '" src="' + escapeHtml(data.avatarSrc) +
                '" alt="' + escapeHtml(data.username) + '" width="' + CONFIG.AVATAR_SIZE_ONLINE +
                '" height="' + CONFIG.AVATAR_SIZE_ONLINE + '" loading="lazy">';
        } else {
            const initial = data.username ? data.username.charAt(0).toUpperCase() : '?';
            innerAvatar = '<span class="mini-avatar mini-avatar--initial ' + data.groupClass + '" style="background-color:#059669;width:' +
                CONFIG.AVATAR_SIZE_ONLINE + 'px;height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;font-size:' + (CONFIG.AVATAR_SIZE_ONLINE * 0.618) + 'px;line-height:' + CONFIG.AVATAR_SIZE_ONLINE + 'px;">' +
                escapeHtml(initial) + '</span>';
        }

        var avatarHtml = innerAvatar;
        if (data.profileUrl && data.profileUrl !== '#') {
            avatarHtml =
                '<a href="' + escapeHtml(data.profileUrl) + '" ' +
                'class="avatar-link" aria-label="Profile of ' + escapeHtml(data.username) + '" rel="nofollow">' +
                innerAvatar +
                '</a>';
        }

        let contactHtml = '';
        if (data.contactUrl) {
            contactHtml = '<a href="' + escapeHtml(data.contactUrl) + '" class="modern-btn modern-btn-secondary modern-member-contact" title="Send PM"><i class="fa-regular fa-envelope" aria-hidden="true"></i></a>';
        }

        let statsHtml = '';
        if (data.level && data.level !== '—') statsHtml += '<span><i class="fa-regular fa-fire" aria-hidden="true"></i> ' + escapeHtml(data.level) + '</span>';
        if (data.posts && data.posts !== '0') statsHtml += '<span><i class="fa-regular fa-message" aria-hidden="true"></i> ' + formatNumber(parseInt(data.posts, 10)) + ' posts</span>';
        const joinedDisplay = data.formattedJoined || data.joined;
        if (joinedDisplay) statsHtml += '<span><i class="fa-regular fa-calendar" aria-hidden="true"></i> ' + escapeHtml(joinedDisplay) + '</span>';
        if (data.reputation) {
            let repLink = '#';
            if (data.mid) {
                repLink = '/?act=Search&MID=' + data.mid + '&CODE=votes_taken';
            }
            statsHtml += '<span><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i> <a href="' + escapeHtml(repLink) + '" rel="nofollow">' + escapeHtml(data.reputation) + ' rep</a></span>';
        }

        if (!statsHtml) {
            statsHtml = '<span><i class="fa-regular fa-user" aria-hidden="true"></i> Member</span>';
        }

        return '<article class="online-user-card member-card">' +
            '<div class="online-user-avatar-col">' + avatarHtml + '</div>' +
            '<div class="online-user-info">' +
                '<div class="member-name-row">' +
                    '<a href="' + escapeHtml(data.profileUrl) + '" class="online-user-name">' + escapeHtml(data.username) + '</a>' +
                    '<span class="role-badge ' + data.groupClass.replace('group-', '') + '">' + escapeHtml(data.groupName) + '</span>' +
                '</div>' +
                '<div class="member-stats-row">' + statsHtml + '</div>' +
            '</div>' +
            (contactHtml ? '<div class="member-contact-action">' + contactHtml + '</div>' : '') +
        '</article>';
    }

    // =========================================================================
    // CONVERT MEMBERS (generic – works for any list inside body#members)
    // =========================================================================
    async function convertMembers() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            const container = getOrCreateContainer(CONFIG.MEMBERS_CONTAINER_ID);
            if (!container) return;

            const list = document.querySelector('ol.big_list');
            if (!list) return;

            const rows = list.querySelectorAll(CONFIG.MEMBERS_ROW_SELECTOR);
            if (rows.length === 0) return;

            const titleEl = document.querySelector('h2.mtitle');
            const pageTitle = titleEl ? titleEl.textContent.trim() : 'Member List';

            let titleDiv = null;
            let parent = list.parentElement;
            while (parent) {
                const candidate = parent.querySelector('.title.top');
                if (candidate) {
                    titleDiv = candidate;
                    break;
                }
                parent = parent.parentElement;
            }
            const columnMapping = titleDiv ? getGroupColumnMapping(titleDiv) : null;

            await fetchMemberUsers(Array.from(rows));

            let html = '<section class="member-list-section">' +
                '<header class="member-list-header">' +
                    '<h2 class="member-list-title"><i class="fa-regular fa-users" aria-hidden="true"></i> ' + escapeHtml(pageTitle) + '</h2>' +
                '</header>' +
                '<div class="member-list-grid">';

            rows.forEach(row => {
                const data = extractMemberData(row, columnMapping);
                if (data) html += generateMemberCard(data);
            });

            html += '</div></section>';
            container.innerHTML = html;
            applyEmojiNow(container);
            attachProfileTipsToCards(container);
            console.log('[BoardsModule] Members page modernized (' + rows.length + ' members)');
        } catch (err) {
            console.error('[BoardsModule] Members conversion error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    // =========================================================================
    // CONVERT GROUP (only for body#group)
    // =========================================================================
    async function convertGroup() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            const groupWrapper = document.querySelector(CONFIG.GROUP_PAGE_SELECTOR);
            if (!groupWrapper) return;

            const infoContainer = getOrCreateContainer(CONFIG.GROUP_INFO_CONTAINER_ID);
            if (infoContainer) {
                const groupInfoData = extractGroupInfo(groupWrapper);
                if (groupInfoData) {
                    infoContainer.innerHTML = generateGroupInfoHtml(groupInfoData);
                }
            }

            const membersContainer = getOrCreateContainer(CONFIG.GROUP_MEMBERS_CONTAINER_ID);
            if (membersContainer) {
                const membersHtml = buildModernGroupMembers(groupWrapper);
                membersContainer.innerHTML = membersHtml;
                attachProfileTipsToCards(membersContainer);
            }

            console.log('[BoardsModule] Group page modernized');
        } catch (err) {
            console.error('[BoardsModule] Group conversion error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    // =========================================================================
    // BUILD MODERN GROUP MEMBERS (for group page)
    // =========================================================================
    function buildModernGroupMembers(groupWrapper) {
        const skinTables = groupWrapper.querySelectorAll('.skin_tbl');
        let membersTable = null;
        let titleDiv = null;
        for (let i = skinTables.length - 1; i >= 0; i--) {
            const tbl = skinTables[i];
            const ol = tbl.querySelector('ol.big_list');
            if (ol) {
                membersTable = tbl;
                const mainbg = tbl.querySelector('.mainbg');
                if (mainbg) {
                    titleDiv = mainbg.querySelector('.title.top');
                }
                break;
            }
        }
        if (!membersTable) return '<div class="modern-empty">No members in this group.</div>';

        const rows = membersTable.querySelectorAll('ol.big_list > li');
        if (rows.length === 0) return '<div class="modern-empty">No members in this group.</div>';

        const columnMapping = titleDiv ? getGroupColumnMapping(titleDiv) : null;
        let validData = [];
        rows.forEach(row => {
            const data = extractMemberData(row, columnMapping);
            if (data) validData.push(data);
        });
        if (validData.length === 0) return '<div class="modern-empty">No members in this group.</div>';

        let html = '<section class="member-list-section">' +
            '<header class="member-list-header">' +
                '<h2 class="member-list-title"><i class="fa-regular fa-users" aria-hidden="true"></i> Group Members</h2>' +
            '</header>' +
            '<div class="member-list-grid">';
        validData.forEach(data => {
            html += generateMemberCard(data);
        });
        html += '</div></section>';
        return html;
    }

    // =========================================================================
    // GROUP INFO EXTRACTION & GENERATION
    // =========================================================================
    function extractGroupInfo(groupContainer) {
        const list = groupContainer.querySelector(CONFIG.GROUP_INFO_SELECTOR);
        if (!list) return null;

        let groupName = 'Unknown';
        let privileges = 'None';
        let membership = null;

        const dts = list.querySelectorAll('dt');
        const dds = list.querySelectorAll('dd');
        for (let i = 0; i < dts.length; i++) {
            const dt = dts[i];
            const dd = dds[i];
            if (!dd) continue;
            const label = dt.textContent.trim();
            if (label.includes('Group name')) {
                const span = dd.querySelector('span');
                if (span) groupName = span.textContent.trim();
                else groupName = dd.textContent.trim();
            } else if (label.includes('Privileges')) {
                privileges = dd.textContent.trim();
            } else if (label.includes('Group membership')) {
                const form = dd.querySelector('form');
                if (form) {
                    const action = form.getAttribute('action');
                    const method = form.getAttribute('method') || 'POST';
                    const submit = form.querySelector('input[type="submit"]');
                    const buttonText = submit ? submit.value.trim() : 'Submit';
                    if (buttonText.toLowerCase().includes('unsubscribe')) {
                        membership = { type: 'unsubscribe', action, method, buttonText };
                    } else if (buttonText.toLowerCase().includes('subscribe')) {
                        membership = { type: 'subscribe', action, method, buttonText };
                    } else {
                        membership = { type: 'unknown', action, method, buttonText };
                    }
                }
            }
        }

        return { groupName, privileges, membership };
    }

    function generateGroupInfoHtml(data) {
        if (!data) return '';

        let membershipHtml = '';
        if (data.membership) {
            const btnClass = data.membership.type === 'unsubscribe' ? 'modern-btn-danger' : 'modern-btn-primary';
            membershipHtml = '<form action="' + escapeHtml(data.membership.action) + '" method="' + escapeHtml(data.membership.method) + '" class="group-membership-form">' +
                '<input type="hidden" name="s" value="' + (document.querySelector('input[name="s"]')?.value || '') + '">' +
                '<input type="hidden" name="CODE" value="' + (data.membership.type === 'unsubscribe' ? '02' : '01') + '">' +
                '<button type="submit" class="modern-btn ' + btnClass + '">' + escapeHtml(data.membership.buttonText) + '</button>' +
            '</form>';
        }

        return '<section class="group-info-section">' +
            '<div class="group-info-card">' +
                '<div class="group-info-header">' +
                    '<h2 class="group-info-title"><i class="fa-regular fa-users-gear" aria-hidden="true"></i> Group Information</h2>' +
                '</div>' +
                '<div class="group-info-body">' +
                    '<dl><dt>Group name</dt><dd><span class="group-name-badge">' + escapeHtml(data.groupName) + '</span></dd></dl>' +
                    '<dl><dt>Privileges</dt><dd>' + escapeHtml(data.privileges) + '</dd></dl>' +
                    (membershipHtml ? '<dl><dt>Membership</dt><dd>' + membershipHtml + '</dd></dl>' : '') +
                '</div>' +
            '</div>' +
        '</section>';
    }

    // =========================================================================
    // DATA FETCHING (with concurrency limiter)
    // =========================================================================
    async function mapWithConcurrencyLimit(items, worker, limit) {
        limit = limit || 6;
        if (items.length === 0) return [];
        const results = new Array(items.length);
        let index = 0;
        const workers = new Array(limit).fill(null).map(async function () {
            while (index < items.length) {
                const current = index++;
                results[current] = await worker(items[current], current);
            }
        });
        await Promise.all(workers);
        return results;
    }

    async function fetchAllRelevantUsers(boardRows, topicRows) {
        const mids = new Set();
        boardRows.forEach(function (row) {
            const whoLink = row.querySelector('.zz .who a');
            if (whoLink) {
                const mid = extractMidFromUrl(whoLink.getAttribute('href'));
                if (mid) mids.add(mid);
            }
        });
        topicRows.forEach(function (row) {
            const whoLink = row.querySelector('.zz .who a');
            if (whoLink) {
                const mid = extractMidFromUrl(whoLink.getAttribute('href'));
                if (mid) mids.add(mid);
            }
        });
        const midsArray = Array.from(mids);
        if (midsArray.length === 0) return;
        try {
            await mapWithConcurrencyLimit(midsArray, async function (mid) {
                await fetchUserDataWithTimeout(mid);
            });
        } catch (e) {
            console.warn('[BoardsModule] User data fetch failed, using initials only');
        }
    }

    async function fetchLatestPostAuthors(latestPostElements) {
        const mids = new Set();
        latestPostElements.forEach(function (div) {
            const whoLink = div.querySelector('.who a');
            if (whoLink) {
                const mid = extractMidFromUrl(whoLink.getAttribute('href'));
                if (mid) mids.add(mid);
            }
        });
        const midsArray = Array.from(mids);
        if (midsArray.length === 0) return;
        try {
            await mapWithConcurrencyLimit(midsArray, async function (mid) {
                await fetchUserDataWithTimeout(mid);
            });
        } catch (e) {
            console.warn('[BoardsModule] Latest post author fetch failed');
        }
    }

    async function fetchOnlineUsers(onlineUsers) {
        const mids = new Set();
        onlineUsers.forEach(function (u) {
            if (u.mid) mids.add(u.mid);
        });
        const midsArray = Array.from(mids);
        if (midsArray.length === 0) return;
        try {
            await mapWithConcurrencyLimit(midsArray, async function (mid) {
                await fetchUserDataWithTimeout(mid);
            });
        } catch (e) {
            console.warn('[BoardsModule] Online user fetch failed');
        }
    }

    async function fetchMemberUsers(memberRows) {
        const mids = new Set();
        memberRows.forEach(function (row) {
            const nickLink = row.querySelector('.nick a');
            if (nickLink) {
                const mid = extractMidFromUrl(nickLink.getAttribute('href'));
                if (mid) mids.add(mid);
            }
        });
        const midsArray = Array.from(mids);
        if (midsArray.length === 0) return;
        try {
            await mapWithConcurrencyLimit(midsArray, async function (mid) {
                await fetchUserDataWithTimeout(mid);
            });
        } catch (e) {
            console.warn('[BoardsModule] Member user fetch failed');
        }
    }

    // =========================================================================
    // BUILD MODERN LISTS (boards, topics, latest posts)
    // =========================================================================
    function buildModernBoardList(categories) {
        var html = '';
        categories.forEach(function (cat) {
            const catData = extractCategoryData(cat);
            const forumRows = cat.querySelectorAll(CONFIG.FORUM_ROW_SELECTOR);
            if (forumRows.length === 0) return;

            html +=
                '<section class="board-category" data-category-id="' + catData.categoryId + '">' +
                    '<header class="board-category-header">' +
                        '<h2 class="board-category-title">' + escapeHtml(catData.categoryName) + '</h2>' +
                        '<button class="category-toggle-btn" aria-label="Toggle category" title="Collapse / expand" data-category-id="' + catData.categoryId + '">' +
                            '<i class="fa-regular fa-angle-down" aria-hidden="true"></i>' +
                        '</button>' +
                    '</header>' +
                    '<div class="modern-cards-grid">';

            forumRows.forEach(function (row) {
                const data = extractForumData(row);
                html += generateForumCard(data);
            });

            html += '</div></section>';
        });
        return html;
    }

    function buildModernTopicList(forumWrapper) {
        const topicList = forumWrapper.querySelector(CONFIG.TOPIC_LIST_SELECTOR);
        if (!topicList) return '';

        const rows = topicList.querySelectorAll(CONFIG.TOPIC_ROW_SELECTOR);
        if (rows.length === 0) return '';

        const forumTitleEl = forumWrapper.querySelector('div.mtitle h1, h1.mtitle, h2.mtitle');
        const forumTitle = forumTitleEl ? forumTitleEl.textContent.trim() : 'Forum';

        var html =
            '<section class="topic-list-section">' +
                '<header class="topic-list-header">' +
                    '<h2 class="topic-list-title">' + escapeHtml(forumTitle) + '</h2>' +
                '</header>' +
                '<div class="modern-cards-grid">';

        rows.forEach(function (row, index) {
            const data = extractTopicData(row);
            const color = TOPIC_PLACEHOLDER_COLORS[index % TOPIC_PLACEHOLDER_COLORS.length];
            html += generateTopicCard(data, color);
        });

        html += '</div></section>';
        return html;
    }

    function buildLatestPostsList(latestDivs) {
        if (latestDivs.length === 0) return '';
        var html =
            '<section class="latest-posts-section">' +
                '<header class="latest-posts-header">' +
                    '<h2 class="latest-posts-title">Latest posts</h2>' +
                '</header>' +
                '<div class="latest-posts-grid">';

        latestDivs.forEach(function (div) {
            const data = extractLatestPostData(div);
            html += generateLatestPostCard(data);
        });

        html += '</div></section>';
        return html;
    }

    // =========================================================================
    // COLLAPSIBLE CATEGORY TOGGLE
    // =========================================================================
    function attachCategoryToggleEvents() {
        document.addEventListener('click', function (e) {
            const btn = e.target.closest('.category-toggle-btn');
            if (!btn) return;
            const categoryId = btn.getAttribute('data-category-id');
            const section = document.querySelector('.board-category[data-category-id="' + categoryId + '"]');
            if (!section) return;
            section.classList.toggle('collapsed');
            const collapsed = section.classList.contains('collapsed');
            try {
                localStorage.setItem(CONFIG.COLLAPSE_STORAGE_PREFIX + categoryId, collapsed ? '1' : '0');
            } catch (ignore) {}
        });
    }

    function restoreCategoryStates() {
        document.querySelectorAll('.board-category').forEach(function (section) {
            const id = section.getAttribute('data-category-id');
            if (!id) return;
            try {
                if (localStorage.getItem(CONFIG.COLLAPSE_STORAGE_PREFIX + id) === '1') section.classList.add('collapsed');
            } catch (ignore) {}
        });
    }

    // =========================================================================
    // CONVERSION FUNCTIONS
    // =========================================================================
    let conversionInProgress = false;

        // =========================================================================
    // BOARD CONVERSION — dispatcher + legacy + API
    // =========================================================================
    async function convertBoards() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            if (ENABLE_API_BOARDS) {
                const apiResult = await convertBoardsViaApi();
                if (apiResult) {
                    console.log('[BoardsModule] Board list modernised via API (' +
                        apiResult.count + ' forums)');
                    return;
                }
            }
            await convertBoardsLegacy();
        } catch (err) {
            console.error('[BoardsModule] Board conversion error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    // ─── Legacy DOM path (unchanged) ─────────────────────────────────────
    async function convertBoardsLegacy() {
        const container = getOrCreateContainer(CONFIG.BOARD_CONTAINER_ID);
        if (!container) return;

        const legacyList = document.querySelector(CONFIG.BOARD_LIST_SELECTOR);
        if (!legacyList) return;

        const categories = legacyList.querySelectorAll(CONFIG.CATEGORY_SELECTOR);
        if (categories.length === 0) return;

        const allForumRows = [];
        categories.forEach(function (cat) {
            const rows = cat.querySelectorAll(CONFIG.FORUM_ROW_SELECTOR);
            rows.forEach(function (row) { allForumRows.push(row); });
        });

        await fetchAllRelevantUsers(allForumRows, []);

        const modernHtml = buildModernBoardList(categories);
        container.innerHTML = modernHtml || '';
        applyEmojiNow(container);

        attachCategoryToggleEvents();
        restoreCategoryStates();
        attachProfileTipsToCards(container);

        console.log('[BoardsModule] Board list modernized');
    }

    // ─── API path ────────────────────────────────────────────────────────
    async function convertBoardsViaApi() {
        const container = getOrCreateContainer(CONFIG.BOARD_CONTAINER_ID);
        if (!container) return null;

        const idx = await fetchForumIndex();
        if (!idx || !Array.isArray(idx.sections) || idx.sections.length === 0) {
            return null;
        }

        const domStructure = extractBoardStructureFromDom() || [{
            categoryId: 'all',
            categoryName: 'Forums',
            forums: idx.sections.map(function (s) {
                return {
                    forumId: String(s.id),
                    iconClass: 'fa-regular fa-folder',
                    isUnread: false,
                    subForumUrl: '',
                    subForumName: ''
                };
            })
        }];

        const mids = [];
        idx.sections.forEach(function (s) {
            if (s.lastTopic && s.lastTopic.poster && s.lastTopic.poster.id) {
                mids.push(String(s.lastTopic.poster.id));
            }
        });
        await fetchAllRelevantUsersByMidList(mids);

        const categories = buildBoardCategoriesFromApi(domStructure, idx.sections);
        if (categories.length === 0) return null;

        container.innerHTML = renderBoardCategories(categories);
        applyEmojiNow(container);

        attachCategoryToggleEvents();
        restoreCategoryStates();
        attachProfileTipsToCards(container);

        return {
            count: categories.reduce(function (n, c) { return n + c.forums.length; }, 0)
        };
    }

    // Walk the legacy DOM once to capture structure + non-API fields:
    //   - category grouping (id + name)
    //   - forum row order within each category
    //   - icon class (.aa i — no API equivalent)
    //   - unread state (.on class — no API equivalent)
    //   - subforum link (.zz .where first <a> when 2+ links present —
    //     API's lastTopic doesn't say which subsection)
    function extractBoardStructureFromDom() {
        const categories = document.querySelectorAll('ul.board.List > li.skin_tbl');
        if (!categories.length) return null;

        return Array.from(categories).map(function (cat) {
            const forums = Array.from(cat.querySelectorAll('ul.big_list > li')).map(function (li) {
                const iconEl = li.querySelector('.aa i');
                const whereEl = li.querySelector('.zz .where');
                const whereLinks = whereEl ? whereEl.querySelectorAll('a') : [];
                return {
                    forumId: li.id ? li.id.replace('f', '') : '',
                    iconClass: iconEl ? iconEl.className : 'fa-regular fa-folder',
                    isUnread: li.classList.contains('on'),
                    subForumUrl: whereLinks.length >= 2 ? (whereLinks[0].getAttribute('href') || '') : '',
                    subForumName: whereLinks.length >= 2 ? whereLinks[0].textContent.trim() : ''
                };
            }).filter(function (f) { return f.forumId; });

            return {
                categoryId: cat.id ? cat.id.replace('c', '') : '',
                categoryName: cat.querySelector('h2.mtitle') ?
                    cat.querySelector('h2.mtitle').textContent.trim() : 'Category',
                forums: forums
            };
        }).filter(function (c) { return c.forums.length > 0; });
    }

    // Produce the exact `data` shape generateForumCard() consumes, using
    // API content for everything available and DOM for the rest.
    function buildBoardCategoriesFromApi(domStructure, apiSections) {
        const sectionById = new Map(apiSections.map(function (s) {
            return [String(s.id), s];
        }));

        return domStructure.map(function (category) {
            return {
                categoryId: category.categoryId,
                categoryName: category.categoryName,
                forums: category.forums.map(function (dom) {
                    const section = sectionById.get(dom.forumId);
                    if (!section) return null;

                    const last = section.lastTopic || {};
                    const lastDate = last.date ? new Date(last.date) : null;
                    const lastDateValid = lastDate && !isNaN(lastDate.getTime());

                    const lastTopicId = last.topic && last.topic.id ? last.topic.id : null;
                    const lastTopicName = last.topic && last.topic.name
                        ? decodeHtmlEntities(last.topic.name) : '';

                    return {
                        forumId: String(section.id),
                        forumName: section.name || 'Unknown Forum',
                        forumUrl: '/?f=' + section.id,
                        thumbnailUrl: section.targhetta || null,
                        topicsCount: section.topics || 0,
                        repliesCount: section.replies || 0,
                        lastPostRelative: lastDateValid ? getRelativeTimeString(lastDate) : '',
                        lastPostDateStr: last.date || '',
                        lastTopicUrl: lastTopicId ? '?t=' + lastTopicId + '&st=lastpost' : '',
                        lastTopicHTML: lastTopicName ? escapeHtml(lastTopicName) : '',
                        subForumUrl: dom.subForumUrl,
                        subForumName: dom.subForumName,
                        lastPostAuthor: (last.poster && last.poster.name) || '',
                        lastPostAuthorUrl: (last.poster && last.poster.id)
                            ? '/?act=Profile&MID=' + last.poster.id : '',
                        lastPostAuthorMid: (last.poster && last.poster.id)
                            ? String(last.poster.id) : '',
                        iconClass: dom.iconClass,
                        isUnread: dom.isUnread
                    };
                }).filter(Boolean)
            };
        }).filter(function (c) { return c.forums.length > 0; });
    }

    // Reuses the existing generateForumCard() so visuals are identical
    // between API and legacy paths.
    function renderBoardCategories(categories) {
        return categories.map(function (cat) {
            return '<section class="board-category" data-category-id="' + cat.categoryId + '">' +
                '<header class="board-category-header">' +
                    '<h2 class="board-category-title">' + escapeHtml(cat.categoryName) + '</h2>' +
                    '<button class="category-toggle-btn" aria-label="Toggle category" title="Collapse / expand" data-category-id="' + cat.categoryId + '">' +
                        '<i class="fa-regular fa-angle-down" aria-hidden="true"></i>' +
                    '</button>' +
                '</header>' +
                '<div class="modern-cards-grid">' +
                    cat.forums.map(generateForumCard).join('') +
                '</div>' +
            '</section>';
        }).join('');
    }

    // Simpler variant of fetchAllRelevantUsers that takes a MID list
    // directly. Used by the API path since we never have DOM rows.
    async function fetchAllRelevantUsersByMidList(midList) {
        const unique = Array.from(new Set(midList.filter(function (mid) {
            return mid && !userDataCache.has(String(mid));
        })));
        if (!unique.length) return;
        try {
            await mapWithConcurrencyLimit(unique, async function (mid) {
                await fetchUserDataWithTimeout(mid);
            });
        } catch (e) {
            console.warn('[BoardsModule] User pre-fetch failed:', e);
        }
    }

    // =========================================================================
    // TOPIC LIST — API path (?f=<sectionId>[&st=<offset>])
    // =========================================================================
    // Verified shape of ?f= → threads[]:
    //   { id, title (entity-encoded), desc (thumbnail <img> html),
    //     info: { stats:{replies,views,points,pages},
    //             start:{id,name,post_id,date}, last:{id,name,date},
    //             status, pinned, poll_state, tracked } }
    // Only two things still come from the legacy rows, because the API has
    // no equivalent: the per-row status icon class and the unread (.on) flag.
    // Rows are optional — without them sensible defaults are used.
    // Swap emoticons / Unicode emoji in freshly rendered markup. Everything in
    // boards.js is built from strings *after* twemoji.js's one-off body pass
    // and none of the observer selectors cover these containers, so each
    // render has to ask for the swap itself. If twemoji.js isn't ready yet the
    // node is queued; its initial body pass (or the ready event) covers it.
    const _emojiPending = [];
    let _emojiListenerAttached = false;
    function applyEmojiNow(node) {
        if (!node) return;
        const r = window.emojiReplacer;
        if (r && typeof r.replaceSync === 'function') {
            try { r.replaceSync(node); } catch (e) {}
            return;
        }
        _emojiPending.push(node);
        if (!_emojiListenerAttached) {
            _emojiListenerAttached = true;
            window.addEventListener('emoji-replacer-ready', function () {
                _emojiPending.splice(0).forEach(function (n) {
                    if (n.isConnected && window.emojiReplacer) {
                        try { window.emojiReplacer.replaceSync(n); } catch (e) {}
                    }
                });
            }, { once: true });
        }
    }

    const TOPIC_PAGE_SIZE = 15; // posts per topic page on this board

    function isBlogFeedPage() {
    if (document.body.id !== 'blog') return false;
    return !new URLSearchParams(window.location.search).get('t');
}

function extractBlogArticleMetaMap() {
    const map = new Map();
    document.querySelectorAll('div.blog ol.List > li.article').forEach(function (li) {
        const cls = Array.from(li.classList).find(function (c) { return /^a\d+$/.test(c); });
        if (!cls) return;
        map.set(cls.slice(1), {
            isUnread: li.classList.contains('on'),
            statusIconClass: 'fa-regular fa-newspaper'
        });
    });
    return map;
}

function unwrapWeservUrl(url) {
    if (!url) return null;
    try {
        const u = new URL(url, window.location.origin);
        if (u.hostname.includes('images.weserv.nl')) {
            const inner = u.searchParams.get('url');
            if (inner && isValidAvatarUrl(inner)) return inner;
        }
    } catch (e) {}
    return isValidAvatarUrl(url) ? url : null;
}

function extractBlogThumbnailFallback(topicId) {
    const li = document.querySelector('div.blog ol.List > li.article.a' + CSS.escape(String(topicId)));
    if (!li) return null;
    const img = li.querySelector('.bdesc img, .center .color > img, .center .color > p img');
    if (!img) return null;
    const raw = img.getAttribute('data-original') || img.getAttribute('src') || '';
    const normalized = raw.startsWith('//') ? 'https:' + raw : raw;
    return unwrapWeservUrl(normalized);
}
   
    async function fetchSectionFromApi(forumId, st) {
        const controller = new AbortController();
        const timer = setTimeout(function () { controller.abort(); }, CONFIG.API_TIMEOUT);
        try {
            const stNum = st ? parseInt(st, 10) : 0;
            const url = '/api.php?f=' + encodeURIComponent(forumId) +
                (stNum > 0 ? '&st=' + stNum : '');
            // Join the request media-optimizer / breadcrumbs started for this endpoint.
            const prefetched = globalThis.ForumApiPrefetch
                ? globalThis.ForumApiPrefetch.start(url) : null;
            let data = prefetched ? await prefetched : null;
            if (!data) {
                const r = await fetch(url, {
                    credentials: 'same-origin',
                    cache: 'no-store',
                    signal: controller.signal
                });
                if (!r.ok) return null;
                data = await r.json();
            }
            if (!data || !Array.isArray(data.threads) || data.threads.length === 0) return null;
            return data;
        } catch (e) {
            console.warn('[BoardsModule] Section API fetch failed:', e);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

   async function fetchBlogSectionFromApi(forumId, st) {
        const controller = new AbortController();
        const timer = setTimeout(function () { controller.abort(); }, CONFIG.API_TIMEOUT);
        try {
            const stNum = st ? parseInt(st, 10) : 0;
            const url = '/api.php?f=' + encodeURIComponent(forumId) +
                (stNum > 0 ? '&st=' + stNum : '');
            const prefetched = globalThis.ForumApiPrefetch
                ? globalThis.ForumApiPrefetch.start(url) : null;
            let data = prefetched ? await prefetched : null;
            if (!data) {
                const r = await fetch(url, {
                    credentials: 'same-origin',
                    cache: 'no-store',
                    signal: controller.signal
                });
                if (!r.ok) return null;
                data = await r.json();
            }
            try { if (globalThis.ForumApiCache) globalThis.ForumApiCache.set(url, data); } catch (e) {}
            const list = Array.isArray(data && data.articles)
                ? data.articles
                : (Array.isArray(data && data.threads) ? data.threads : null);
            if (!list || list.length === 0) return null;
            return Object.assign({}, data, { articles: list });
        } catch (e) {
            console.warn('[BoardsModule] Blog API fetch failed:', e);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    // desc is an <img> tag, sometimes entity-escaped. <template> parsing
    // never loads or executes anything.
    function thumbnailFromApiDesc(desc) {
        if (!desc || typeof desc !== 'string') return null;
        function findImg(html) {
            const tpl = document.createElement('template');
            tpl.innerHTML = html;
            return tpl.content.querySelector('img');
        }
        let img = findImg(desc);
        if (!img) img = findImg(_decodeEntities(desc));
        if (!img) return null;
        let url = img.getAttribute('data-original') || img.getAttribute('src') || '';
        if (url.indexOf('//') === 0) url = 'https:' + url;
        return isValidAvatarUrl(url) ? url : null;
    }

    function buildTopicDataFromApi(thread, rowById) {
        const info = thread.info || {};
        const stats = info.stats || {};
        const start = info.start || {};
        const last = info.last || {};
        const id = String(thread.id);
        const row = rowById.get(id) || null;

        const title = _decodeEntities(String(thread.title || '')) || 'Unknown Topic';
        const topicUrl = '/?t=' + id;
        const pages = parseInt(stats.pages, 10) || 1;

        const lastDate = last.date ? new Date(last.date) : null;
        const hasLastDate = lastDate && !isNaN(lastDate.getTime());

        const starterName = _decodeEntities(String(start.name || ''));
        const starterMid = start.id ? String(start.id) : null;
        const lastPosterName = _decodeEntities(String(last.name || '')) || starterName;
        const lastPosterMid = last.id ? String(last.id) : starterMid;

        let statusIconClass = 'fa-regular fa-folder';
        const rowIcon = row && row.querySelector('.aa i');
        if (rowIcon) statusIconClass = rowIcon.className;
        else if (info.status === 'closed' || info.status === 'locked') statusIconClass = 'fa-regular fa-lock';
        else if (info.pinned) statusIconClass = 'fa-regular fa-thumbtack';

        return {
            topicId: id,
            isUnread: !!(row && row.classList.contains('on')),
            statusIconClass: statusIconClass,
            topicTitle: title,
            topicUrl: topicUrl,
            topicTitleHTML: escapeHtml(title),
            thumbnailUrl: thumbnailFromApiDesc(thread.desc),
            starterName: starterName,
            starterUrl: starterMid ? '/?act=Profile&MID=' + starterMid : '#',
            starterMid: starterMid,
            replyCount: parseInt(stats.replies, 10) || 0,
            viewCount: parseInt(stats.views, 10) || 0,
            lastPostRelative: hasLastDate ? getRelativeTimeString(lastDate) : '',
            lastPostUrl: topicUrl + (pages > 1 ? '&st=' + ((pages - 1) * TOPIC_PAGE_SIZE) : '') + '#lastpost',
            lastPosterName: lastPosterName,
            lastPosterUrl: lastPosterMid ? '/?act=Profile&MID=' + lastPosterMid : '#',
            lastPosterMid: lastPosterMid,
            forumName: '',
            forumUrl: ''
        };
    }

    async function convertTopicsViaApi(container, topicRows) {
        const params = new URLSearchParams(window.location.search);
        const forumId = params.get('f');
        if (!forumId || !/^\d+$/.test(forumId)) return null;
        const st = params.get('st');
        if (st && !/^\d+$/.test(st)) return null;

        const section = await fetchSectionFromApi(forumId, st);
        if (!section) return null;

        const rowById = new Map();
        topicRows.forEach(function (row) {
            const rid = extractTopicIdFromClass(row);
            if (rid) rowById.set(rid, row);
        });

        const topics = section.threads.map(function (t) { return buildTopicDataFromApi(t, rowById); });

        await fetchAllRelevantUsersByMidList(topics.map(function (t) { return t.lastPosterMid; }));

        const sectionName = section.info && section.info.name
            ? _decodeEntities(String(section.info.name)) : 'Forum';

        var html =
            '<section class="topic-list-section">' +
                '<header class="topic-list-header">' +
                    '<h2 class="topic-list-title">' + escapeHtml(sectionName) + '</h2>' +
                '</header>' +
                '<div class="modern-cards-grid">';
        topics.forEach(function (data, index) {
            html += generateTopicCard(data, placeholderColorFor(data.topicId || index));
        });
        html += '</div></section>';

        container.innerHTML = html;
        applyEmojiNow(container);
        attachProfileTipsToCards(container);
        return { count: topics.length };
    }

   function normalizeBlogArticle(item) {
        if (!item || typeof item !== 'object') return item;
        const info = item.info || {};
        const stats = info.stats || {};
        const start = info.start || {};
        const last = info.last || {};

        return {
            id: item.id != null ? item.id : item.article_id,
            title: item.title || item.name || '',
            desc: item.desc || item.thumbnail || item.image || '',
            info: {
                status: info.status || item.status || '',
                pinned: info.pinned != null ? info.pinned : !!item.pinned,
                stats: {
                    replies: stats.replies != null ? stats.replies : (item.replies || item.comments || 0),
                    views: stats.views != null ? stats.views : (item.views || 0),
                    pages: stats.pages != null ? stats.pages : (item.pages || 1)
                },
                start: {
                    id: start.id != null ? start.id : (item.author_id || item.mid || null),
                    name: start.name || item.author || item.author_name || '',
                    date: start.date || item.date || item.created_at || ''
                },
                last: {
                    id: last.id != null ? last.id : (start.id != null ? start.id : (item.author_id || item.mid || null)),
                    name: last.name || start.name || item.author || item.author_name || '',
                    date: last.date || item.last_date || start.date || item.date || item.created_at || ''
                }
            }
        };
    }

    async function convertBlogArticlesViaApi(container) {
        const params = new URLSearchParams(window.location.search);
        const forumId = params.get('f');
        if (!forumId || !/^\d+$/.test(forumId)) return null;
        const st = params.get('st');
        if (st && !/^\d+$/.test(st)) return null;

        const section = await fetchBlogSectionFromApi(forumId, st);
        const rawItems = section && (Array.isArray(section.articles) ? section.articles : section.threads);
        if (!rawItems || !rawItems.length) return null;

        const metaById = extractBlogArticleMetaMap();
        const rowById = new Map();
        metaById.forEach(function (meta, id) {
            rowById.set(id, {
                classList: { contains: function (c) { return c === 'on' && meta.isUnread; } },
                querySelector: function () { return { className: meta.statusIconClass }; }
            });
        });

        const topics = rawItems.map(function (item) {
            const data = buildTopicDataFromApi(normalizeBlogArticle(item), rowById);
            if (!data.thumbnailUrl) {
                data.thumbnailUrl = extractBlogThumbnailFallback(data.topicId);
            }
            return data;
        });

        await fetchAllRelevantUsersByMidList(topics.map(function (t) { return t.lastPosterMid; }));

        const sectionName = (section.info && section.info.name)
            ? _decodeEntities(String(section.info.name)) : 'Blog';

        container.innerHTML =
            '<section class="topic-list-section blog-list-section">' +
                '<header class="topic-list-header">' +
                    '<h2 class="topic-list-title">' + escapeHtml(sectionName) + '</h2>' +
                '</header>' +
                '<div class="modern-cards-grid">' +
                    topics.map(function (data, index) {
                        return generateTopicCard(data, placeholderColorFor(data.topicId || index));
                    }).join('') +
                '</div>' +
            '</section>';

        applyEmojiNow(container);
        attachProfileTipsToCards(container);
        return { count: topics.length };
    }function normalizeBlogArticle(item) {
        if (!item || typeof item !== 'object') return item;
        const info = item.info || {};
        const stats = info.stats || {};
        const start = info.start || {};
        const last = info.last || {};

        return {
            id: item.id != null ? item.id : item.article_id,
            title: item.title || item.name || '',
            desc: item.desc || item.thumbnail || item.image || '',
            info: {
                status: info.status || item.status || '',
                pinned: info.pinned != null ? info.pinned : !!item.pinned,
                stats: {
                    replies: stats.replies != null ? stats.replies : (item.replies || item.comments || 0),
                    views: stats.views != null ? stats.views : (item.views || 0),
                    pages: stats.pages != null ? stats.pages : (item.pages || 1)
                },
                start: {
                    id: start.id != null ? start.id : (item.author_id || item.mid || null),
                    name: start.name || item.author || item.author_name || '',
                    date: start.date || item.date || item.created_at || ''
                },
                last: {
                    id: last.id != null ? last.id : (start.id != null ? start.id : (item.author_id || item.mid || null)),
                    name: last.name || start.name || item.author || item.author_name || '',
                    date: last.date || item.last_date || start.date || item.date || item.created_at || ''
                }
            }
        };
    }

    function normalizeBlogArticle(item) {
        if (!item || typeof item !== 'object') return item;
        const info = item.info || {};
        const stats = info.stats || {};
        const start = info.start || {};
        const last = info.last || {};

        return {
            id: item.id != null ? item.id : item.article_id,
            title: item.title || item.name || '',
            desc: item.desc || item.thumbnail || item.image || '',
            info: {
                status: info.status || item.status || '',
                pinned: info.pinned != null ? info.pinned : !!item.pinned,
                stats: {
                    replies: stats.replies != null ? stats.replies : (item.replies || item.comments || 0),
                    views: stats.views != null ? stats.views : (item.views || 0),
                    pages: stats.pages != null ? stats.pages : (item.pages || 1)
                },
                start: {
                    id: start.id != null ? start.id : (item.author_id || item.mid || null),
                    name: start.name || item.author || item.author_name || '',
                    date: start.date || item.date || item.created_at || ''
                },
                last: {
                    id: last.id != null ? last.id : (start.id != null ? start.id : (item.author_id || item.mid || null)),
                    name: last.name || start.name || item.author || item.author_name || '',
                    date: last.date || item.last_date || start.date || item.date || item.created_at || ''
                }
            }
        };
    }

    async function convertBlogArticlesViaApi(container) {
        const params = new URLSearchParams(window.location.search);
        const forumId = params.get('f');
        if (!forumId || !/^\d+$/.test(forumId)) return null;
        const st = params.get('st');
        if (st && !/^\d+$/.test(st)) return null;

        const section = await fetchBlogSectionFromApi(forumId, st);
        const rawItems = section && (Array.isArray(section.articles) ? section.articles : section.threads);
        if (!rawItems || !rawItems.length) return null;

        const metaById = extractBlogArticleMetaMap();
        const rowById = new Map();
        metaById.forEach(function (meta, id) {
            rowById.set(id, {
                classList: { contains: function (c) { return c === 'on' && meta.isUnread; } },
                querySelector: function () { return { className: meta.statusIconClass }; }
            });
        });

        const topics = rawItems.map(function (item) {
            const data = buildTopicDataFromApi(normalizeBlogArticle(item), rowById);
            if (!data.thumbnailUrl) {
                data.thumbnailUrl = extractBlogThumbnailFallback(data.topicId);
            }
            return data;
        });

        await fetchAllRelevantUsersByMidList(topics.map(function (t) { return t.lastPosterMid; }));

        const sectionName = (section.info && section.info.name)
            ? _decodeEntities(String(section.info.name)) : 'Blog';

        container.innerHTML =
            '<section class="topic-list-section blog-list-section">' +
                '<header class="topic-list-header">' +
                    '<h2 class="topic-list-title">' + escapeHtml(sectionName) + '</h2>' +
                '</header>' +
                '<div class="modern-cards-grid">' +
                    topics.map(function (data, index) {
                        return generateTopicCard(data, placeholderColorFor(data.topicId || index));
                    }).join('') +
                '</div>' +
            '</section>';

        applyEmojiNow(container);
        attachProfileTipsToCards(container);
        return { count: topics.length };
    }
   
    async function convertTopics() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            const container = getOrCreateContainer(CONFIG.TOPIC_CONTAINER_ID);
            if (!container) return;

            // Blog feed uses <div class="blog">, not <div class="forum">
            if (ENABLE_API_BOARDS && isBlogFeedPage()) {
                try {
                    const blogResult = await convertBlogArticlesViaApi(container);
                    if (blogResult) {
                        console.log('[BoardsModule] Blog feed modernised via API (' + blogResult.count + ' articles)');
                        return;
                    }
                } catch (e) {
                    console.warn('[BoardsModule] Blog API path threw:', e);
                }
            }

            const forumWrapper = document.querySelector(CONFIG.FORUM_WRAPPER_SELECTOR);
            if (!forumWrapper) return;

            const topicList = forumWrapper.querySelector(CONFIG.TOPIC_LIST_SELECTOR);
            const topicRows = topicList
                ? topicList.querySelectorAll(CONFIG.TOPIC_ROW_SELECTOR)
                : [];

            // API path first (section pages only). Legacy rows are only
            // consulted for icon class + unread state.
            if (ENABLE_API_BOARDS && document.body.id === 'forum') {
                try {
                    const apiResult = await convertTopicsViaApi(container, Array.from(topicRows));
                    if (apiResult) {
                        console.log('[BoardsModule] Topic list modernised via API (' + apiResult.count + ' topics)');
                        return;
                    }
                } catch (e) {
                    console.warn('[BoardsModule] Topic API path threw, falling back to DOM:', e);
                }
            }

            if (!topicList) return;
            if (topicRows.length === 0) return;

            await fetchAllRelevantUsers([], Array.from(topicRows));

            const modernHtml = buildModernTopicList(forumWrapper);
            container.innerHTML = modernHtml || '';
            applyEmojiNow(container);
            attachProfileTipsToCards(container);
            console.log('[BoardsModule] Topic list modernized (' + topicRows.length + ' topics)');
        } catch (err) {
            console.error('[BoardsModule] Topic conversion error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

        // =========================================================================
    // LATEST POSTS CONVERSION — dispatcher + legacy + API (RSS)
    // =========================================================================
    async function convertLatestPosts() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            if (ENABLE_API_BOARDS) {
                const apiResult = await convertLatestPostsViaApi();
                if (apiResult) {
                    console.log('[BoardsModule] Latest posts modernised via RSS (' +
                        apiResult.count + ' items)');
                    return;
                }
            }
            await convertLatestPostsLegacy();
        } catch (err) {
            console.error('[BoardsModule] Latest posts error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    // ─── Legacy DOM path (unchanged) ─────────────────────────────────────
    async function convertLatestPostsLegacy() {
        const container = getOrCreateContainer(CONFIG.LATEST_POSTS_CONTAINER_ID);
        if (!container) return;

        const legacyLatest = document.querySelector(CONFIG.LATEST_POSTS_SELECTOR);
        if (!legacyLatest) return;

        const allTopicDivs = legacyLatest.querySelectorAll(CONFIG.LATEST_POST_ITEM_SELECTOR);
        if (allTopicDivs.length === 0) return;

        const limitedDivs = Array.from(allTopicDivs).slice(0, CONFIG.LATEST_POSTS_LIMIT);

        await fetchLatestPostAuthors(limitedDivs);

        const modernHtml = buildLatestPostsList(limitedDivs);
        container.innerHTML = modernHtml || '';
        applyEmojiNow(container);
        attachProfileTipsToCards(container);
        console.log('[BoardsModule] Latest posts modernized (' + limitedDivs.length + ' shown)');
    }

    // ─── API path via rss.php?type=xml ───────────────────────────────────
    async function convertLatestPostsViaApi() {
        const container = getOrCreateContainer(CONFIG.LATEST_POSTS_CONTAINER_ID);
        if (!container) return null;

        // Forum ID from cached index (already fetched by convertBoards
        // or convertStats — free at this point).
        const idx = await fetchForumIndex();
        const forumId = idx && idx.idForum;
        if (!forumId) return null;

        // Fetch RSS feed. responseType text; decode as windows-1252
        // because the endpoint declares that charset and topic titles
        // may carry non-ASCII bytes.
        let xmlText;
        try {
            const r = await fetch('/rss.php?a=' + forumId +
                '&type=xml&n=' + CONFIG.LATEST_POSTS_LIMIT, {
                credentials: 'same-origin',
                cache: 'no-store'
            });
            if (!r.ok) return null;
            const buf = await r.arrayBuffer();
            xmlText = new TextDecoder('windows-1252').decode(buf);
        } catch (e) {
            console.warn('[BoardsModule] RSS fetch failed:', e);
            return null;
        }
        if (!xmlText || xmlText.indexOf('<item') === -1) return null;

        // Parse
        let doc;
        try {
            doc = new DOMParser().parseFromString(xmlText, 'application/xml');
        } catch (e) {
            return null;
        }
        if (doc.querySelector('parsererror')) return null;

        const items = doc.querySelectorAll('channel > item');
        if (!items.length) return null;

        function rssField(el, name) {
            const direct = el.querySelector(name);
            if (direct) return (direct.textContent || '').trim();
            const nsList = el.getElementsByTagName('dc:' + name);
            return nsList.length ? (nsList[0].textContent || '').trim() : '';
        }

        const postsData = [];
        const mids = [];

        items.forEach(function (item, i) {
            if (i >= CONFIG.LATEST_POSTS_LIMIT) return;

            const title = rssField(item, 'title');
            const creator = rssField(item, 'creator');
            const link = rssField(item, 'link');
            const pubDate = rssField(item, 'pubDate') || rssField(item, 'date');

            // Description carries the author profile link (with MID) and
            // section link as HTML entities. Parse to extract MID.
            const descHtml = rssField(item, 'description');
            let authorMid = null;
            if (descHtml) {
                const tmp = document.createElement('div');
                tmp.innerHTML = descHtml;
                const profileLink = tmp.querySelector('a[href*="MID="]');
                if (profileLink) {
                    const m = profileLink.getAttribute('href').match(/MID=(\d+)/);
                    if (m) authorMid = m[1];
                }
            }
            if (authorMid) mids.push(authorMid);

            // Detect reply — RSS prepends "Re:" for reply posts
            const isReply = /^Re:\s*/i.test(title);
            const cleanTitle = title.replace(/^Re:\s*/i, '').trim();

            const postDate = pubDate ? new Date(pubDate) : null;
            const relativeTime = (postDate && !isNaN(postDate.getTime()))
                ? getRelativeTimeString(postDate) : '';

            postsData.push({
                avatarSrc: null,        // filled from userDataCache
                authorName: creator || 'Unknown',
                authorProfileUrl: authorMid ? '/?act=Profile&MID=' + authorMid : '#',
                authorMid: authorMid,
                topicUrl: link || '#',
                topicTitleHTML: escapeHtml(cleanTitle),
                relativeTime: relativeTime,
                isNew: false,           // RSS doesn't expose unread state
                isReply: isReply
            });
        });

        if (postsData.length === 0) return null;

        // Pre-fetch authors so avatars are ready at first paint
        await fetchAllRelevantUsersByMidList(mids);

               // ── Fix RSS timestamps by fetching exact values from api.php ──
        // rss.php emits wall-clock from ForumFree's server timezone
        // (Europe/Rome) labeled with a stale +0200 offset marker,
        // producing instants that are 1 hour behind the truth. Rather
        // than trying to guess the server's actual timezone and DST
        // rules, fetch the exact ISO timestamp per item.
        //
        // Two paths:
        //   - #entry<pid> in the link   → ?p=<pid>, reads info.date
        //   - otherwise ?t=<tid> link   → ?t=<tid>&st=lastpost, reads
        //                                 messages[0].info.date
        // Both return ISO 8601 UTC, confirmed correct against ?t=.
        // The index we already hold has each section's latest topic with the
        // exact ISO date of that topic's last post. A topic-only link (no
        // #entry) is resolved by reading exactly that value (?t=…&st=lastpost →
        // last post's date), so reuse it and skip the request.
        const lastTopicDates = new Map();
        ((idx && idx.sections) || []).forEach(function (sec) {
            const lt = sec && sec.lastTopic;
            if (lt && lt.topic && lt.topic.id && lt.date) {
                const dt = new Date(lt.date);
                if (!isNaN(dt.getTime())) lastTopicDates.set(String(lt.topic.id), dt);
            }
        });

        // A post's date never changes, so ?p= responses go through the shared
        // cache. ?t=…&st=lastpost must NOT be cached — a new reply changes it.
        async function fetchJson(endpoint, useCache) {
            if (useCache && globalThis.ForumApiCache) {
                return globalThis.ForumApiCache.get(endpoint);
            }
            const r = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
            return r.ok ? r.json() : null;
        }

        await mapWithConcurrencyLimit(postsData, async function (d) {
            const link = d.topicUrl || '';
            const entryMatch = link.match(/#entry(\d+)/);
            const topicMatch = link.match(/[?&]t=(\d+)/);
            let exact = null;
            try {
                if (entryMatch) {
                    const j = await fetchJson('/api.php?p=' + entryMatch[1], true);
                    const entry = j && j['p' + entryMatch[1]];
                    const iso = entry && entry.info ? entry.info.date : null;
                    if (iso) exact = new Date(iso);
                } else if (topicMatch) {
                    const known = lastTopicDates.get(topicMatch[1]);
                    if (known) {
                        exact = known;
                    } else {
                        const j = await fetchJson('/api.php?t=' + topicMatch[1] + '&st=lastpost&cookie=1', false);
                        const iso = j && j.messages && j.messages[0] && j.messages[0].info
                            ? j.messages[0].info.date : null;
                        if (iso) exact = new Date(iso);
                    }
                }
            } catch (e) {}
            if (exact && !isNaN(exact.getTime())) {
                d.postDate = exact;
                d.relativeTime = getRelativeTimeString(exact);
            }
        });

        // Render with existing generateLatestPostCard()
        let html = '<section class="latest-posts-section">' +
            '<header class="latest-posts-header">' +
                '<h2 class="latest-posts-title">Latest posts</h2>' +
            '</header>' +
            '<div class="latest-posts-grid">';
        postsData.forEach(function (data) {
            html += generateLatestPostCard(data);
        });
        html += '</div></section>';

        container.innerHTML = html;
        applyEmojiNow(container);
        attachProfileTipsToCards(container);

        return { count: postsData.length };
    }
   
    // ─── Stats from the cached forum index (/api.php) ────────────────────
    // Field names verified against the index dump: members, posts, topics,
    // totalVisits, monthVisits, topForum, lastMemberId, lastMemberName,
    // guestsOnline, anonOnline, usersOnline[]. Anything missing or
    // malformed is simply left out, so the caller keeps the DOM value.
    function _isNum(v) {
        return v !== null && v !== '' && v !== undefined && isFinite(Number(v));
    }
    function _fmtNum(v) {
        return Number(v).toLocaleString('en-US');
    }
    function _decodeEntities(str) {
        if (!str || typeof str !== 'string' || str.indexOf('&') === -1) return str || '';
        var ta = document.createElement('textarea');
        ta.innerHTML = str;
        return ta.value;
    }

    async function getStatsFromApi() {
        var idx = await fetchForumIndex();
        var st = idx && idx.stats;
        if (!st || typeof st !== 'object') return null;
        // Require the three core counters; otherwise treat the response
        // as unusable and let the DOM scraper handle everything.
        if (!_isNum(st.members) || !_isNum(st.posts) || !_isNum(st.topics)) return null;

        var stats = {
            posts: _fmtNum(st.posts),
            topics: _fmtNum(st.topics),
            members: _fmtNum(st.members)
        };
        if (_isNum(st.totalVisits)) stats.totalVisits = _fmtNum(st.totalVisits);
        if (_isNum(st.monthVisits)) stats.monthlyVisits = _fmtNum(st.monthVisits);
        if (_isNum(st.topForum))    stats.topForum = st.topForum + 'º';
        // stats.topMembers is the "most users ever online" record (24 on the
        // live board, matching .usersrecord). Only the count is exposed — the
        // record date is DOM-only, but the card doesn't display it.
        if (_isNum(st.topMembers))  stats.mostOnline = { count: String(parseInt(st.topMembers, 10)) };
        if (_isNum(st.lastMemberId) && st.lastMemberName) {
            stats.newestMember = {
                name: _decodeEntities(String(st.lastMemberName)),
                url: '/?act=Profile&MID=' + st.lastMemberId,
                mid: String(st.lastMemberId)
            };
        }

        var online = { counts: {} };
        if (_isNum(st.guestsOnline)) online.counts.guests = parseInt(st.guestsOnline, 10);
        if (_isNum(st.anonOnline))   online.counts.anon = parseInt(st.anonOnline, 10);

        // Online users: only trusted when every entry has an id and a
        // name. An empty or oddly-shaped list means "don't know", not
        // "nobody is online", so the DOM list is kept in that case.
        if (Array.isArray(st.usersOnline) && st.usersOnline.length > 0) {
            var list = [];
            var ok = true;
            st.usersOnline.forEach(function (u) {
                if (!u || typeof u !== 'object') { ok = false; return; }
                var id = u.id != null ? u.id : u.mid;
                var name = u.nickname || u.name || u.username;
                if (id == null || !name) { ok = false; return; }
                list.push({
                    username: _decodeEntities(String(name)),
                    profileUrl: '/?act=Profile&MID=' + id,
                    mid: String(id),
                    groupClass: u.group && u.group.name ? getGroupClass(u) : 'group-member'
                });
            });
            if (ok && list.length > 0) {
                online.users = list;
                online.counts.members = list.length;
            }
        }
        return { stats: stats, online: online };
    }

    async function convertStats() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            const container = getOrCreateContainer(CONFIG.STATS_CONTAINER_ID);
            if (!container) return;

            const legacyStats = document.querySelector(CONFIG.STATS_SELECTOR);
            if (!legacyStats) return;

            var onlineData = extractOnlineUsers(legacyStats);
            var statsData = extractForumStatistics(legacyStats);

            // API values win where present; DOM-only fields (e.g. the
            // "most online" record) and any missing values are kept.
            if (ENABLE_API_BOARDS) {
                try {
                    var apiStats = await getStatsFromApi();
                    if (apiStats) {
                        statsData = Object.assign({}, statsData, apiStats.stats);
                        Object.assign(onlineData.counts, apiStats.online.counts);
                        if (apiStats.online.users) onlineData.users = apiStats.online.users;
                    }
                } catch (e) {
                    console.warn('[BoardsModule] Stats API failed, using DOM values:', e);
                }
            }

            await fetchOnlineUsers(onlineData.users);

            var modernHtml = buildModernStats(onlineData, statsData);
            container.innerHTML = modernHtml || '';
        applyEmojiNow(container);
            attachProfileTipsToCards(container);

            setTimeout(function () {
                var legacyForm = document.querySelector('#legacy-topbutton form.topbutton');
                var modernBtn = document.getElementById('modern-vote-btn');
                if (legacyForm && modernBtn) {
                    var submitInput = legacyForm.querySelector('input[type="submit"]');
                    var buttonText = 'Vote for us!';
                    if (submitInput) {
                        var fullText = submitInput.value;
                        buttonText = fullText.replace(/in Top Forum for /i, 'in ');
                    }
                    modernBtn.innerHTML = '<i class="fa-regular fa-star" aria-hidden="true"></i> ' + buttonText;
                    modernBtn.style.display = '';
                    modernBtn.addEventListener('click', function (e) {
                        e.preventDefault();
                        var hiddenSubmit = legacyForm.querySelector('input[type="submit"]');
                        if (hiddenSubmit) hiddenSubmit.click();
                    });
                }
            }, 200);

            console.log('[BoardsModule] Stats modernized');
        } catch (err) {
            console.error('[BoardsModule] Stats error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    async function convertOnlinePage() {
        if (conversionInProgress) return;
        conversionInProgress = true;
        try {
            const container = getOrCreateContainer(CONFIG.ONLINE_CONTAINER_ID);
            if (!container) return;

            const legacyOnline = document.querySelector(CONFIG.ONLINE_PAGE_SELECTOR);
            if (!legacyOnline) return;

            var rows = legacyOnline.querySelectorAll(CONFIG.ONLINE_ROW_SELECTOR);
            var mids = [];
            for (var i = 0; i < rows.length; i++) {
                var nickLink = rows[i].querySelector('.nick a');
                if (nickLink) {
                    var mid = extractMidFromUrl(nickLink.getAttribute('href'));
                    if (mid) mids.push(mid);
                }
            }

            try {
                await mapWithConcurrencyLimit(mids, async function (mid) {
                    await fetchUserDataWithTimeout(mid);
                });
            } catch (e) {
                console.warn('[BoardsModule] Online user fetch failed');
            }

            var modernHtml = buildModernOnlineList(legacyOnline);
            container.innerHTML = modernHtml || '';
        applyEmojiNow(container);
            attachProfileTipsToCards(container);
            console.log('[BoardsModule] Online page modernized');
        } catch (err) {
            console.error('[BoardsModule] Online page error:', err);
        } finally {
            conversionInProgress = false;
        }
    }

    // =========================================================================
    // OBSERVER REGISTRATION
    // =========================================================================
    var registeredObserverIds = new Set();

    function registerObservers() {
        if (!globalThis.forumObserver) return;

        function safeRegister(id, selector, callback) {
            if (registeredObserverIds.has(id)) return;
            try {
                globalThis.forumObserver.register({
                    id: id,
                    selector: selector,
                    priority: 'high',
                    callback: callback
                });
                registeredObserverIds.add(id);
            } catch (e) {
                console.error('[BoardsModule] Failed to register observer ' + id + ':', e);
            }
        }

        safeRegister('boards-module-board-list', CONFIG.BOARD_LIST_SELECTOR, function () { convertBoards(); });
        safeRegister('boards-module-topic-list', CONFIG.FORUM_WRAPPER_SELECTOR, function () { convertTopics(); });
        safeRegister('boards-module-blog-list', 'div.blog ol.List', function () { if (isBlogFeedPage()) convertTopics(); });
        safeRegister('boards-module-latest-posts', CONFIG.LATEST_POSTS_SELECTOR, function () { convertLatestPosts(); });
        safeRegister('boards-module-stats', CONFIG.STATS_SELECTOR, function () { convertStats(); });
        safeRegister('boards-module-online-page', CONFIG.ONLINE_PAGE_SELECTOR, function () { convertOnlinePage(); });
        safeRegister('boards-module-members-page', 'ol.big_list', function () { if (document.body.id === 'members') convertMembers(); });
        safeRegister('boards-module-group-page', CONFIG.GROUP_PAGE_SELECTOR, function () { if (document.body.id === 'group') convertGroup(); });

        console.log('[BoardsModule] Registered with ForumCoreObserver');
    }
    // =========================================================================
    // INITIALIZATION
    // =========================================================================
    async function initialize() {
                var hasLatest = !!document.querySelector(CONFIG.LATEST_POSTS_SELECTOR);

        // When the legacy .side_topics plugin is not present, render the
        // sidebar via the RSS endpoint on the same page types the plugin
        // targeted (forum index + section pages). The RSS path doesn't
        // need any DOM scaffolding — it produces its own container.
        if (!hasLatest && ENABLE_API_BOARDS) {
            var bid = document.body.id;
            hasLatest = (bid === 'board' || bid === 'forum');
        }
        var hasBoard = !!document.querySelector(CONFIG.BOARD_LIST_SELECTOR);
        var hasForum = !!document.querySelector(CONFIG.FORUM_WRAPPER_SELECTOR);
        var hasStats = !!document.querySelector(CONFIG.STATS_SELECTOR);
        var hasOnline = !!document.querySelector(CONFIG.ONLINE_PAGE_SELECTOR);

       if (!hasForum && ENABLE_API_BOARDS && isBlogFeedPage()) {
            hasForum = true;
         }
       
        if (document.body.id === 'search') {
            if (hasForum) {
                const wrapper = document.querySelector(CONFIG.FORUM_WRAPPER_SELECTOR);
                const rows = wrapper ? wrapper.querySelectorAll(CONFIG.TOPIC_ROW_SELECTOR) : [];
                if (rows.length === 0) hasForum = false;
            }
        }

        if (hasLatest) await convertLatestPosts();
        if (hasBoard) await convertBoards();
        if (hasForum) await convertTopics();
        if (hasStats) await convertStats();
        if (hasOnline) await convertOnlinePage();

        if (document.body.id === 'members') {
            await convertMembers();
        } else if (document.body.id === 'group') {
            await convertGroup();
        }

        reorderContainers();
        registerObservers();

        console.log('[BoardsModule] All lists modernized and observing');
    }

    return {
        initialize: initialize,
        refresh: async function () {
            userDataCache.clear();
            await initialize();
        }
    };
})();

// Auto‑initialize when DOM is ready
if (document.readyState === 'interactive' || document.readyState === 'complete') {
    setTimeout(function () { ForumBoardsModule.initialize(); }, 0);
} else {
    document.addEventListener('DOMContentLoaded', function () { ForumBoardsModule.initialize(); });
}

if (typeof window !== 'undefined') {
    window.ForumBoardsModule = ForumBoardsModule;
    window.dispatchEvent(new CustomEvent('boards-module-ready'));
}
