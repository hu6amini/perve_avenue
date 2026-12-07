/* =============================================
   Forum Top Menu Modernizer
   Emerald Theme — modern sticky top nav
   ============================================= */
'use strict';

const ForumTopMenuModule = (function () {
    console.log('🧭 ForumTopMenuModule loaded');

    const CONFIG = Object.freeze({
        LEGACY_MENU_SELECTOR: '.menuwrap',
        NAV_ID: 'modern-forum-nav',
        HIDDEN_CLASS: 'mfn--hidden',
        SCROLLED_CLASS: 'mfn--scrolled',
        OPEN_CLASS: 'mfn--open',
        SCROLL_THRESHOLD: 80,
        SCROLL_DELTA: 8,
        SITE_FILTER: 'patestt.forumcommunity.net',
        LOGIN_URL: 'https://accounts.forumcommunity.net/?act=Login&cid=660892',
        REGISTER_URL: 'https://accounts.forumcommunity.net/?act=Reg&cid=660892',
        DATE_SELECTOR: '.mfn-ac-date',
        HASHTAG_SELECTORS: '.mfn-ac-hashtag, .mfn-ac-hashtags a, .topic-tag, mark.ht-entity',
        TICK_INTERVAL_MS: 60 * 1000,
        HASHTAG_TTL_MS: 60 * 1000
    });

    const LOGO_SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 227 60.08" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" d="M9.39 41.3V60.08H0V0H16.9A19.93 19.93 0 0 1 31.51 6a19.82 19.82 0 0 1 6 14.61 19.88 19.88 0 0 1-6 14.6 19.9 19.9 0 0 1-14.6 6ZM16.9 9.39H9.39V31.91H16.9a10.86 10.86 0 0 0 8-3.3 10.83 10.83 0 0 0 3.3-8 10.84 10.84 0 0 0-3.3-8 10.86 10.86 0 0 0-8-3.3ZM57 60.07H47.68V0H85.24V9.39H57V22.53H70.36v9.38H57V50.69H85.38v9.39H57ZM112.56 0a19.9 19.9 0 0 1 14.61 6 19.9 19.9 0 0 1 6 14.61 20.5 20.5 0 0 1-2.52 9.28 20.33 20.33 0 0 1-6 7.47 19.71 19.71 0 0 1 4.73 7 20.54 20.54 0 0 1 1.94 8.22v7.51H122V52.56A11.29 11.29 0 0 0 110.68 41.3h-5.63V60.08H95.67V0Zm-7.51 31.91h7.51a10.83 10.83 0 0 0 8-3.3 10.87 10.87 0 0 0 3.31-8 10.89 10.89 0 0 0-3.31-8 10.83 10.83 0 0 0-8-3.3h-7.51Zm60 28.16h-9.31l-7.06-30L141.62 0h9.61l1.13 4.66 1.13 4.73 3.45 14.79L160.39 39l3.46-14.79L167.3 9.39l1.13-4.73L169.56 0h9.61l-7.06 30-7.06 30Zm33.57 0H189.3V0h37.56V9.39H198.62V22.53H212v9.38H198.62V50.69H227v9.39H198.62Z"/>' +
        '</svg>';

    let navEl = null;
    let lastY = 0;
    let ticking = false;
    let openDropdownTrigger = null;
    let cachedSections = null;
    let cachedForumFeed = null;
    let drawerEl = null;
    let scrimEl = null;
    let relativeTimeTicker = null;
    let formatObserver = null;
    let scheduledFormatFrame = null;
    const MOBILE_MQ = '(max-width: 900px)';

    // ─── Helpers ──────────────────────────────────────────────
    const escapeHtml = (str) => {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    };

    function h(tag, attrs, children) {
        const node = document.createElement(tag);
        if (attrs) {
            for (const k in attrs) {
                const v = attrs[k];
                if (v == null || v === false) continue;
                if (k === 'className') node.className = v;
                else if (k === 'textContent') node.textContent = v;
                else if (k === 'innerHTML') node.innerHTML = v;
                else if (v === true) node.setAttribute(k, '');
                else node.setAttribute(k, v);
            }
        }
        (Array.isArray(children) ? children : [children]).forEach(c => {
            if (c == null) return;
            node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return node;
    }

    function icon(name, style) {
        return '<i class="fa-' + (style || 'regular') + ' ' + name + '" aria-hidden="true"></i>';
    }

    function isExcludedMenuItem(href, className, label) {
        const u = String(href || '');
        if (
            u.includes('act=Msg&CODE=07') ||
            u.includes('act=Msg&CODE=14') ||
            u.includes('act=UserCP&CODE=00') ||
            u.includes('act=newsletter')
        ) {
            return true;
        }
        if (
            (className && /\bsn-open-modal\b/.test(className)) ||
            label === 'Notifications from scripts'
        ) {
            return true;
        }
        return false;
    }

    function cleanSeparators(items) {
        if (!Array.isArray(items) || items.length === 0) return [];
        const out = [];
        for (const item of items) {
            if (!item) continue;
            if (item.type === 'separator') {
                if (out.length === 0 || out[out.length - 1].type === 'separator') continue;
                out.push(item);
            } else {
                out.push(item);
            }
        }
        while (out.length > 0 && out[out.length - 1].type === 'separator') {
            out.pop();
        }
        return out;
    }

    // ── Friendly Relative Dates & Hashtag Space Formatting ──
    function getRelativeTimeString(date) {
        if (!date || isNaN(date.getTime())) return '';
        const now = new Date();
        const diff = date - now;
        const absDiff = Math.abs(diff) / 1000;
        const lang = document.documentElement.lang || 'en';
        const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });

        if (absDiff < 60)       return rtf.format(Math.trunc(diff / 1000), 'second');
        if (absDiff < 3600)     return rtf.format(Math.trunc(diff / 60000), 'minute');
        if (absDiff < 86400)    return rtf.format(Math.trunc(diff / 3600000), 'hour');
        if (absDiff < 2592000)  return rtf.format(Math.trunc(diff / 86400000), 'day');
        if (absDiff < 31536000) return rtf.format(Math.trunc(diff / 2592000000), 'month');
        return rtf.format(Math.trunc(diff / 31536000000), 'year');
    }

    function parseIsoOrDate(raw) {
        if (!raw) return null;
        const cleaned = String(raw).trim().replace(/^\[|\]$/g, '');
        if (!cleaned) return null;
        const parsed = new Date(cleaned);
        return isNaN(parsed.getTime()) ? null : parsed;
    }

    function formatDateElement(el) {
        if (!el || !(el instanceof Element)) return;

        let isoSource = el.getAttribute('data-iso-date');
        if (!isoSource) {
            const rawText = (el.textContent || '').trim();
            const parsedFromText = parseIsoOrDate(rawText);
            if (!parsedFromText) return;
            isoSource = parsedFromText.toISOString();
            el.setAttribute('data-iso-date', isoSource);
            el.setAttribute('datetime', isoSource);
            if (!el.hasAttribute('title')) {
                el.setAttribute('title', parsedFromText.toLocaleString(undefined, {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                }));
            }
        }

        const dateObj = new Date(isoSource);
        if (isNaN(dateObj.getTime())) return;

        const friendlyText = getRelativeTimeString(dateObj);
        if (friendlyText && el.textContent !== friendlyText) {
            el.textContent = friendlyText;
        }
        el.classList.add('mfn-ac-date--updated');
    }

    function formatAllDates(root) {
        const scope = root && root.querySelectorAll ? root : document;
        if (scope instanceof Element && scope.matches(CONFIG.DATE_SELECTOR)) {
            formatDateElement(scope);
        }
        scope.querySelectorAll(CONFIG.DATE_SELECTOR).forEach(formatDateElement);
    }

    function formatHashtagLabel(text) {
        if (!text || typeof text !== 'string') return text;
        return text
            .replace(/_+/g, ' ')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
    }

    function normalizeHashtagElement(el) {
        if (!el || !(el instanceof Element)) return;
        const labelTarget = el.querySelector('.mfn-ac-hashtag-label, .tag-label') || el;
        if (labelTarget.children.length > 0) {
            Array.from(labelTarget.childNodes).forEach(node => {
                if (node.nodeType === Node.TEXT_NODE && node.nodeValue.indexOf('_') !== -1) {
                    const formatted = formatHashtagLabel(node.nodeValue);
                    if (node.nodeValue !== formatted) node.nodeValue = formatted;
                }
            });
            return;
        }

        const current = labelTarget.textContent || '';
        if (current.indexOf('_') === -1) return;
        const formatted = formatHashtagLabel(current);
        if (formatted && current !== formatted) {
            labelTarget.textContent = formatted;
        }
    }

    function normalizeHashtagsInTextNodes(container) {
        if (!container || !(container instanceof Element)) return;
        const skipSelector = 'a, code, pre, script, style, textarea, input, .mfn-ac-date';
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) {
            textNodes.push(node);
        }

        textNodes.forEach(tn => {
            if (!tn.nodeValue || tn.nodeValue.indexOf('#') === -1 || tn.nodeValue.indexOf('_') === -1) {
                return;
            }
            const host = tn.parentElement;
            if (host && host.closest(skipSelector)) return;

            const updated = tn.nodeValue.replace(
                /(^|[\s(\[{>,;:!?"'«])#([\p{L}\p{N}_]+(?:_+[\p{L}\p{N}_]+)+)/gu,
                (match, prefix, body) => prefix + '#' + formatHashtagLabel(body)
            );
            if (updated !== tn.nodeValue) {
                tn.nodeValue = updated;
            }
        });
    }

    function formatAllHashtags(root) {
        const scope = root && root.querySelectorAll ? root : document;
        if (scope instanceof Element && scope.matches(CONFIG.HASHTAG_SELECTORS)) {
            normalizeHashtagElement(scope);
        }
        scope.querySelectorAll(CONFIG.HASHTAG_SELECTORS).forEach(normalizeHashtagElement);

        const menuRoots = scope.querySelectorAll
            ? scope.querySelectorAll('.mfn-wrapper, .mfn-menu, .mfn-ac-list, .mfn-ac-hashtags, .topic-tags, .mfn-search-autocomplete')
            : [];
        menuRoots.forEach(normalizeHashtagsInTextNodes);
        if (scope instanceof Element && scope.matches('.mfn-wrapper, .mfn-menu, .mfn-ac-list, .mfn-ac-hashtags, .topic-tags, .mfn-search-autocomplete')) {
            normalizeHashtagsInTextNodes(scope);
        }
    }

    function runFormattingPass(target) {
        const root = target || document;
        formatAllDates(root);
        formatAllHashtags(root);
    }

    function queueFormattingPass(target) {
        if (scheduledFormatFrame) return;
        scheduledFormatFrame = requestAnimationFrame(() => {
            scheduledFormatFrame = null;
            runFormattingPass(target || document);
        });
    }

    function initDateAndHashtagFormatting() {
        runFormattingPass(document);

        if (!formatObserver && document.body) {
            formatObserver = new MutationObserver(mutations => {
                for (const mutation of mutations) {
                    if (mutation.type === 'childList') {
                        mutation.addedNodes.forEach(node => {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                queueFormattingPass(node);
                            }
                        });
                    } else if (mutation.type === 'characterData') {
                        const parentEl = mutation.target && mutation.target.parentElement;
                        if (parentEl && (
                            parentEl.matches(CONFIG.DATE_SELECTOR) ||
                            parentEl.closest(CONFIG.DATE_SELECTOR) ||
                            parentEl.matches(CONFIG.HASHTAG_SELECTORS) ||
                            parentEl.closest(CONFIG.HASHTAG_SELECTORS)
                        )) {
                            queueFormattingPass(parentEl);
                        }
                    }
                }
            });

            formatObserver.observe(document.body, {
                childList: true,
                subtree: true,
                characterData: true
            });
        }

        if (!relativeTimeTicker) {
            relativeTimeTicker = setInterval(() => {
                if (document.hidden) return;
                formatAllDates(document);
            }, CONFIG.TICK_INTERVAL_MS);
        }
    }

    // ── Forum / Sections Loader (via ForumApiCache when available) ───
    async function fetchForumApiRoot() {
        const cache = globalThis.ForumApiCache;
        const peeked = cache && typeof cache.peek === 'function' ? cache.peek('/api.php') : null;
        if (peeked && typeof peeked === 'object') return peeked;
        try {
            return cache && typeof cache.get === 'function'
                ? await cache.get('/api.php')
                : await (await fetch('/api.php', { credentials: 'same-origin' })).json();
        } catch (err) {
            console.warn('[TopMenu] Failed to load /api.php:', err);
            return null;
        }
    }

    async function loadSections() {
        if (Array.isArray(cachedSections)) return cachedSections;
        const payload = await fetchForumApiRoot();
        cachedSections = (payload && Array.isArray(payload.sections)) ? payload.sections : [];
        return cachedSections;
    }

    async function loadRecentTopics() {
        if (Array.isArray(cachedForumFeed)) return cachedForumFeed;
        const payload = await fetchForumApiRoot();
        const raw = (payload && (payload.threads || payload.topics || payload.recent)) || [];
        cachedForumFeed = Array.isArray(raw) ? raw : [];
        return cachedForumFeed;
    }

    async function searchTopicsLive(query, signal) {
        const q = String(query || '').trim();
        if (!q) return [];
        const needle = q.toLowerCase();

        // 1. Try ForumFree API title/topic search if supported
        try {
            const res = await fetch(`/api.php?search&title=${encodeURIComponent(q)}&n=10&cookie=1`, {
                credentials: 'include',
                signal
            });
            if (res.ok) {
                const data = await res.json();
                const list = (data && (data.threads || data.topics)) || [];
                if (Array.isArray(list) && list.length > 0) {
                    return list.slice(0, 10);
                }
            }
        } catch (err) {
            if (err.name === 'AbortError') throw err;
        }

        // 2. Fallback: filter cached/recent forum topics from /api.php
        const recent = await loadRecentTopics();
        return recent
            .filter(t => (t.title || '').toLowerCase().includes(needle))
            .slice(0, 10);
    }

    // ── Hashtag GraphQL & Post Lookup Helpers ───────────────
    const HASHTAG_GQL = window.location.search.indexOf('localEnv') !== -1
        ? 'http://localhost:8443/graphql-http'
        : 'https://script.forumfree.it:8443/i/graphql-http';

    let _hashtagEntriesCache = null;

    async function getInnovationToken() {
        const cache = window.innovationTokenCache;
        if (cache && cache.value) return cache.value;
        if (cache && cache.pendingRequest) return cache.pendingRequest;

        const authSession = window.Commons && window.Commons.utilities &&
            typeof window.Commons.utilities.getCookie === 'function'
                ? window.Commons.utilities.getCookie('auth_session')
                : null;
        if (!authSession || (window.Commons && window.Commons.user && window.Commons.user.isGuest)) {
            return null;
        }

        try {
            const domain = (window.Commons && window.Commons.forum && window.Commons.forum.domain)
                ? window.Commons.forum.domain
                : 'forumcommunity.net';
            const res = await fetch(
                'https://script.' + domain + ':8443/i/jwt-forum-token',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-forumfree-token': authSession
                    },
                    credentials: 'include',
                    body: '{}'
                }
            );
            const data = await res.json();
            if (data && data.token) {
                window.innovationTokenCache = window.innovationTokenCache || {};
                window.innovationTokenCache.value = data.token;
                return data.token;
            }
        } catch (e) {
            console.warn('[TopMenu] Hashtag token error', e);
        }
        return null;
    }

    async function fetchAllHashtagEntries(forceRefresh = false) {
        const now = Date.now();
        if (!forceRefresh && _hashtagEntriesCache) {
            if (_hashtagEntriesCache.promise) return _hashtagEntriesCache.promise;
            if (now - _hashtagEntriesCache.fetchedAt < CONFIG.HASHTAG_TTL_MS) {
                return _hashtagEntriesCache.entries;
            }
        }

        const communityId = window.Commons && window.Commons.forum && window.Commons.forum.cid;
        if (!communityId) return [];

        const promise = (async () => {
            try {
                const token = await getInnovationToken();
                const query =
                    'query GetHashtags($communityId: String!) {' +
                    '  getHashtags(communityId: $communityId) {' +
                    '    userId' +
                    '    entities' +
                    '    sectionId' +
                    '    topicId' +
                    '    startPostId' +
                    '    postId' +
                    '    date' +
                    '  }' +
                    '}';

                const headers = {
                    'Content-Type': 'application/json',
                    'X-GQL-Operation': 'query:GetHashtags'
                };
                if (token) headers.Authorization = 'Bearer ' + token;

                const res = await fetch(HASHTAG_GQL, {
                    method: 'POST',
                    headers: headers,
                    credentials: 'include',
                    body: JSON.stringify({
                        query: query,
                        variables: { communityId: communityId },
                        operationName: 'GetHashtags'
                    })
                });
                const json = await res.json();
                if (json && json.errors) {
                    throw new Error(JSON.stringify(json.errors));
                }
                const entries = (json && json.data && json.data.getHashtags) || [];
                _hashtagEntriesCache = { entries, fetchedAt: Date.now(), promise: null };
                return entries;
            } catch (err) {
                _hashtagEntriesCache = null;
                console.warn('[TopMenu] getHashtags failed', err);
                return [];
            }
        })();

        _hashtagEntriesCache = {
            entries: (_hashtagEntriesCache && _hashtagEntriesCache.entries) || [],
            fetchedAt: 0,
            promise
        };
        return promise;
    }

    async function listHashtags(startsWith, forceRefresh = false) {
        const needle = String(startsWith || '').trim().replace(/^#+/, '').replace(/_+/g, ' ').toLowerCase();
        const entries = await fetchAllHashtagEntries(forceRefresh);
        const counts = new Map();

        entries.forEach(entry => {
            (entry.entities || []).forEach(rawTag => {
                const tag = String(rawTag || '').trim();
                if (!tag) return;
                const normalized = tag.startsWith('#') ? tag : '#' + tag;
                const displayTag = formatHashtagLabel(normalized);
                const plain = displayTag.replace(/^#+/, '').toLowerCase();
                if (!needle || plain.startsWith(needle) || plain.includes(needle)) {
                    const key = normalized.toLowerCase();
                    const prev = counts.get(key);
                    if (prev) {
                        prev.count += 1;
                    } else {
                        counts.set(key, { entity: normalized, label: displayTag, count: 1 });
                    }
                }
            });
        });

        return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }

    function normalizeHashtagQuery(rawQuery) {
        return String(rawQuery || '')
            .split(/[,\n]+/)
            .map(token => token.trim().toLowerCase())
            .filter(Boolean)
            .map(token => (token.startsWith('#') ? token : '#' + token));
    }

    async function searchPostsByHashtags(rawQuery) {
        const tags = normalizeHashtagQuery(rawQuery);
        if (!tags.length) return [];

        const entries = await fetchAllHashtagEntries();
        const matchingPostIds = [
            ...new Set(
                entries
                    .filter(entry => {
                        const entities = (entry.entities || []).map(e => {
                            const s = String(e || '').trim().toLowerCase();
                            return s.startsWith('#') ? s : '#' + s;
                        });
                        return tags.every(tag => entities.includes(tag));
                    })
                    .map(entry => Number(entry.postId))
                    .filter(Boolean)
            )
        ].sort((a, b) => b - a);

        if (!matchingPostIds.length) return [];

        const apiUrl = `/api.php?p=${encodeURIComponent(matchingPostIds.join(','))}&cookie=1`;
        const res = await fetch(apiUrl, { credentials: 'include' });
        if (!res.ok) return [];
        const payload = await res.json();

        const posts = matchingPostIds
            .map(pid => {
                const post = payload && payload['p' + pid];
                if (!post || !post.info) return null;
                const authorId = post.user && post.user.id ? post.user.id : null;
                const authorName = (post.user && (post.user.nickname || post.user.name)) || '';
                const cachedUser = authorId ? peekUserData(authorId) : null;
                const resolvedUser = cachedUser || (post.user && post.user.group ? post.user : null);
                const groupClass = getGroupClass(resolvedUser);
                const rawAvatar = (cachedUser && cachedUser.avatar) || (post.user && post.user.avatar) || '';

                return {
                    postId: pid,
                    topicId: post.info.topic_id,
                    topicTitle: post.info.topic_title || ('Topic #' + post.info.topic_id),
                    date: post.info.date || '',
                    authorId,
                    authorName,
                    groupClass,
                    avatarUrl: rawAvatar ? optimizeImageUrl(rawAvatar, 36, 36) : null,
                    url: `/?t=${post.info.topic_id}&p=${pid}&ht-redirect=1`
                };
            })
            .filter(Boolean);

        const uniqueAuthorIds = [...new Set(posts.map(p => p.authorId).filter(id => id && !peekUserData(id)))];
        if (uniqueAuthorIds.length) {
            Promise.all(uniqueAuthorIds.map(id => fetchUserData(id).then(u => [id, u]))).then(pairs => {
                pairs.forEach(([id, u]) => {
                    if (!u) return;
                    const gClass = getGroupClass(u);
                    const optAvatar = u.avatar ? optimizeImageUrl(u.avatar, 36, 36) : null;
                    posts.forEach(p => {
                        if (String(p.authorId) === String(id)) {
                            p.groupClass = gClass;
                            if (optAvatar) p.avatarUrl = optAvatar;
                        }
                    });
                    document.querySelectorAll(`.mfn-ac-avatar-wrap[data-mid="${id}"]`).forEach(wrap => {
                        wrap.className = `mfn-ac-avatar-wrap ${gClass}`;
                        wrap.setAttribute('data-mid', String(id));
                        const pMatch = posts.find(p => String(p.authorId) === String(id));
                        if (pMatch) {
                            wrap.innerHTML = buildAcAvatarInnerHtml(pMatch);
                        }
                    });
                });
            });
        }

        return posts;
    }

    function buildAcAvatarInnerHtml(post) {
        const isDefaultAvatar = post.avatarUrl && post.avatarUrl.includes('default_avatar');
        if (post.avatarUrl && !isDefaultAvatar) {
            return `<img class="mfn-ac-avatar-img" src="${escapeHtml(post.avatarUrl)}" alt="${escapeHtml(post.authorName)}" width="28" height="28" loading="lazy">`;
        }
        const initial = (post.authorName || '?').charAt(0).toUpperCase();
        const bgColor = getColorFromNickname(post.authorName, post.authorId);
        return `<span class="mfn-ac-avatar-initial" style="background-color:#${bgColor}">${escapeHtml(initial)}</span>`;
    }

    // ── Tippy Polling Loader ──────────────────────────────────
    function initHeaderTippys() {
        if (typeof window.tippy !== 'function') {
            setTimeout(initHeaderTippys, 100);
            return;
        }

        document.querySelectorAll('#modern-forum-nav [data-tippy-content]').forEach(el => {
            if (el._tippy) return;

            window.tippy(el, {
                theme: 'emerald',
                placement: 'bottom',
                delay: [400, 0],
                animation: 'fade',
                touch: false,
                allowHTML: true,
                appendTo: () => document.body
            });
        });
    }

    // ── Avatar Utilities ──────────────────────────────────────
    const AVATAR_COLORS = [
        '059669', '10B981', '34D399', '6EE7B7', 'A7F3D0',
        '0D9488', '14B8A6', '2DD4BF', '5EEAD4', '99F6E4',
        '3B82F6', '60A5FA', '93C5FD', '2563EB', '1D4ED8',
        '6366F1', '818CF8', 'A5B4FC', '4F46E5', '4338CA',
        '8B5CF6', 'A78BFA', 'C4B5FD', '7C3AED', '6D28D9',
        'D97706', 'F59E0B', 'FBBF24', 'FCD34D', 'B45309',
        '64748B', '94A3B8', 'CBD5E1', '475569', '334155'
    ];

    function getColorFromNickname(nickname, userId) {
        let hash = 0;
        const str = nickname || userId || 'user';
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
    }

    function optimizeImageUrl(url, width, height) {
        if (!url || typeof url !== 'string') return null;
        const trimmed = url.trim();
        if (!/^(https?:)?\/\//i.test(trimmed)) return null;
        if (trimmed.indexOf('weserv.nl') !== -1 || trimmed.indexOf('data:') === 0) return trimmed;
        const finalUrl = trimmed.startsWith('//') ? 'https:' + trimmed : trimmed;
        return `https://images.weserv.nl/?url=${encodeURIComponent(finalUrl)}&output=webp&maxage=1y&q=85&w=${width}&h=${height}&fit=cover&a=attention&il`;
    }

    function findUserAnchor(menuWrap) {
        const root = menuWrap || document.querySelector(CONFIG.LEGACY_MENU_SELECTOR);
        if (!root) return null;
        const byProfile = root.querySelector('.left > li.menu > a[href*="act=Profile"]');
        if (byProfile) return byProfile;
        const anchors = root.querySelectorAll('.left > li.menu > a');
        for (const a of anchors) {
            if (a.querySelector('.avatar, .nick')) return a;
        }
        return null;
    }

    function getCurrentUserId() {
        const userAnchor = findUserAnchor();
        if (userAnchor) {
            const hm = (userAnchor.getAttribute('href') || '').match(/MID=(\d+)/);
            if (hm) return hm[1];
            const ai = userAnchor.querySelector('.avatar img');
            if (ai) {
                const o = (ai.getAttribute('data-original') || ai.getAttribute('src') || '').match(/\/fc(\d{5,})\//);
                if (o) return o[1];
            }
        }
        const menuLink = document.querySelector('.menuwrap a[href*="MID="]');
        if (menuLink) {
            const m = menuLink.getAttribute('href').match(/MID=(\d+)/);
            if (m) return m[1];
        }
        const avatarImg = document.querySelector('.menuwrap .avatar img');
        if (avatarImg) {
            const orig = avatarImg.getAttribute('data-original') || '';
            const om = orig.match(/\/fc(\d{5,})\//);
            if (om) return om[1];
            const src = avatarImg.getAttribute('src') || '';
            const sm = src.match(/fc(\d{5,})/);
            if (sm) return sm[1];
        }
        const bodyMatch = document.body.className.match(/\ba(\d{5,})\b/);
        if (bodyMatch) return bodyMatch[1];
        return null;
    }

    function sanitizeGroupName(n) {
        if (!n) return 'member';
        return n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }

    function getGroupClass(user) {
        if (!user || !user.group || !user.group.name) return 'group-member';
        if ((user.group.class || '').includes('founder')) return 'group-founder';
        return 'group-' + sanitizeGroupName(user.group.name);
    }

    function generateAvatarHtml(user, username, userId, size) {
        const groupClass = getGroupClass(user);
        const avatarUrl = user && user.avatar ? optimizeImageUrl(user.avatar, size, size) : null;
        const isDefaultAvatar = user && user.avatar && user.avatar.includes('default_avatar');

        if (avatarUrl && !isDefaultAvatar) {
            return `<img class="mfn-avatar-img ${groupClass}" src="${avatarUrl}" alt="${escapeHtml(username)}" width="${size}" height="${size}" loading="lazy">`;
        } else {
            const initial = (username || '?').charAt(0).toUpperCase();
            const bgColor = getColorFromNickname(username, userId);
            return `<span class="mfn-avatar-initial ${groupClass}" style="background-color:#${bgColor}; width:${size}px; height:${size}px; font-size:${size * 0.618}px; line-height:${size}px;">${escapeHtml(initial)}</span>`;
        }
    }

    // ─── Viewer / user lookups via the shared ForumApiCache ───
    const API_TIMEOUT_MS = 3000;

    function userEndpoint(mid) {
        return '/api.php?mid=' + encodeURIComponent(String(mid));
    }

    function pickUser(data, mid) {
        if (!data || typeof data !== 'object') return null;
        const user = data['m' + mid] || data.info || null;
        return user && user.id ? user : null;
    }

    function peekUserData(mid) {
        const cache = globalThis.ForumApiCache;
        if (!cache || mid == null) return null;
        return pickUser(cache.peek(userEndpoint(mid)), mid);
    }

    async function fetchUserData(mid) {
        if (mid == null) return null;
        const ep = userEndpoint(mid);
        const cache = globalThis.ForumApiCache;
        let timer;
        try {
            const request = cache
                ? (cache.getUser
                    ? cache.getUser(mid).then(u => { if (!u) return null; const o = {}; o['m' + mid] = u; return o; })
                    : cache.get(ep))
                : fetch(ep, { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null);
            const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), API_TIMEOUT_MS); });
            return pickUser(await Promise.race([request, timeout]), mid);
        } catch (e) {
            console.warn('[TopMenu] Failed to fetch user data', e);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    function isLoggedIn() {
        return getCurrentUserId() !== null;
    }

    function iconForLabel(label) {
        const l = (label || '').toLowerCase();
        const map = {
            'edit topic title': 'fa-pen-to-square', 'edit this topic': 'fa-pen-to-square',
            'move selected topics': 'fa-arrows-left-right', 'move selected posts': 'fa-arrows-left-right',
            'move this topic': 'fa-arrows-left-right', 'delete selected topics': 'fa-trash-can',
            'delete selected posts': 'fa-trash-can', 'delete this topic': 'fa-trash-can',
            'close selected topics': 'fa-lock', 'close this topic': 'fa-lock',
            'open selected topics': 'fa-lock-open', 'unpin selected topics': 'fa-thumbtack',
            'unpin this topic': 'fa-thumbtack', 'pin selected topics': 'fa-thumbtack',
            'remove announcement': 'fa-bullhorn', 'create announcement': 'fa-bullhorn',
            'mass moving/deleting': 'fa-layer-group', 'add': 'fa-plus',
            'edit profile': 'fa-user-pen', 'edit avatar': 'fa-image-portrait',
            'edit signature': 'fa-signature', 'my album': 'fa-images',
            'ffupload': 'fa-cloud-arrow-up', 'forum settings': 'fa-gear',
            'email settings': 'fa-envelope', 'change password': 'fa-key',
            'log out': 'fa-right-from-bracket', 'send new pm': 'fa-paper-plane',
            'go to inbox': 'fa-inbox', 'edit folders': 'fa-folder-tree',
            'archive messages': 'fa-box-archive', 'contact list': 'fa-address-book',
            'notepad': 'fa-notebook', 'active topics': 'fa-fire',
            'popular topics': 'fa-star', 'subscriptions': 'fa-bell',
            'notification centre': 'fa-bell-on', 'mark all as read': 'fa-check-double',
            'my topics': 'fa-user-pen', 'my posts': 'fa-message',
            'subscribe to the forum': 'fa-bell', 'subscribe': 'fa-bell',
            'site\'s messages': 'fa-shield-halved', 'topics planned': 'fa-calendar-check',
            'notifications from scripts': 'fa-bell', 'website': 'fa-globe',
            'users': 'fa-users', 'graphic': 'fa-palette',
            'additional features': 'fa-plus', 'posts reported': 'fa-flag',
            'scripts and codes': 'fa-code', 'top forum/blog': 'fa-trophy',
            'attachments': 'fa-paperclip', 'chat/tagboard': 'fa-comments',
            'name, categories': 'fa-tag', 'manage sections': 'fa-folder-tree',
            'custom pages': 'fa-file', 'manage blog': 'fa-newspaper',
            'logs and data': 'fa-database', 'logs': 'fa-database',
            'moderation queue': 'fa-list-check', 'stats and options': 'fa-chart-line',
            'transfer sections': 'fa-arrow-right-arrow-left', 'delete site': 'fa-trash',
            'send newsletter': 'fa-envelope-open-text', 'groups': 'fa-user-group',
            'ban': 'fa-ban', 'user approval': 'fa-user-check',
            'validate user': 'fa-user-shield', 'edit user': 'fa-user-pen',
            'user ranks': 'fa-ranking-star', 'avatars and signatures': 'fa-image',
            'mobile/app': 'fa-mobile-screen', 'html code': 'fa-code',
            'colors and styles': 'fa-palette', 'logo and images': 'fa-image',
            'site skin': 'fa-shirt', 'emoticons': 'fa-face-smile',
            'menu': 'fa-bars', 'tabs': 'fa-table-columns',
            'messenger': 'fa-comment', 'topics': 'fa-list',
            'reactions': 'fa-face-smile', 'notifications': 'fa-bell',
            'administration': 'fa-shield-halved', 'moderation': 'fa-gavel',
            'announcement': 'fa-bullhorn', 'unpin': 'fa-thumbtack',
            'pin': 'fa-thumbtack', 'move': 'fa-arrows-left-right',
            'delete': 'fa-trash-can', 'open': 'fa-lock-open',
            'close': 'fa-lock', 'edit': 'fa-pen-to-square'
        };
        for (const k in map) if (l.includes(k)) return map[k];
        return 'fa-circle';
    }

    function extractSearch(menuWrap) {
        const form = menuWrap.querySelector('.right form.search');
        return {
            action: form ? (form.getAttribute('action') || 'https://www.google.com/search') : 'https://www.google.com/search',
            method: form ? (form.getAttribute('method') || 'get') : 'get'
        };
    }

    function extractUser() {
        const mid = getCurrentUserId();
        if (!mid) return null;
        const link = findUserAnchor() || document.querySelector('.menuwrap a[href*="MID="]');
        let username = 'User';
        let avatarSrc = '';
        let profileUrl = '/?act=Profile&MID=' + mid;

        if (link) {
            const nick = link.querySelector('.nick');
            if (nick) username = nick.textContent.trim();
            const img = link.querySelector('.avatar img');
            if (img) avatarSrc = img.getAttribute('data-original') || img.getAttribute('src') || '';
            if (nick || img) profileUrl = link.getAttribute('href') || profileUrl;
        } else {
            const img = document.querySelector('.menuwrap .avatar img');
            if (img) avatarSrc = img.getAttribute('data-original') || img.getAttribute('src') || '';
        }
        return { mid, avatarSrc, username, profileUrl };
    }

    function extractItems(ul) {
        const out = [];
        for (const li of ul.children) {
            if (li.tagName !== 'LI') continue;
            if (li.querySelector(':scope > hr')) { out.push({ type: 'separator' }); continue; }
            const a = li.querySelector(':scope > a');
            if (!a) continue;

            const submenu = li.querySelector(':scope > ul');
            const em = a.querySelector('em');
            let badge = null;
            let rawLabel = a.textContent.replace(/\s+/g, ' ').trim();

            if (em && /^\d+$/.test(em.textContent.trim())) {
                badge = em.textContent.trim();
                rawLabel = rawLabel.replace(badge, '').trim();
            } else {
                const match = rawLabel.match(/\s+(\d+)$/);
                if (match) {
                    badge = match[1];
                    rawLabel = rawLabel.replace(/\s+\d+$/, '').trim();
                }
            }

            const href = a.getAttribute('href') || '';
            const className = a.className || '';
            const label = getEnglishLabel(rawLabel, href, false, a);

            if (!submenu && isExcludedMenuItem(href, className, label)) {
                continue;
            }

            if (submenu) {
                const subItems = cleanSeparators(extractItems(submenu));
                out.push({
                    type: 'submenu',
                    label,
                    icon: iconForLabel(label),
                    badge,
                    items: subItems
                });
            } else {
                out.push({
                    type: 'link',
                    label,
                    href: href,
                    id: a.getAttribute('id') || '',
                    liClass: li.className || '',
                    onclick: a.getAttribute('onclick') || '',
                    role: a.getAttribute('role') || '',
                    tabindex: a.getAttribute('tabindex') || '',
                    dataToggle: a.getAttribute('data-toggle') || '',
                    className: className,
                    bold: /font-weight:\s*(600|bold)/i.test(a.getAttribute('style') || ''),
                    badge,
                    icon: iconForLabel(label)
                });
            }
        }
        return cleanSeparators(out);
    }

    const MOD_CODE_LABELS = {
        '00': 'Close this topic', '05': 'Edit this Topic', '16': 'Pin / unpin topic',
        '18': 'Announcement', '02': 'Move this topic', '03': 'Delete this topic',
        '26': 'Move selected posts', '24': 'Delete selected posts',
        '41': 'Close', '20': 'Edit', '22': 'Delete'
    };

    function structuralLabel(a, isTopLevel) {
        if (!a) return null;
        const li = a.parentElement;
        const onclick = a.getAttribute('onclick') || '';
        const id = a.getAttribute('id') || '';
        let m;

        if (/Logout\.CODE\.value\s*=\s*'05'/.test(onclick)) return 'Mark all as read';
        if (/^\s*Logout\.submit\(\)\s*;?\s*$/.test(onclick)) return 'Log Out';
        if ((m = onclick.match(/modform\.CODE\.value\s*=\s*'(\d+)'/)) && MOD_CODE_LABELS[m[1]]) return MOD_CODE_LABELS[m[1]];
        if (a.classList && a.classList.contains('sn-open-modal')) return 'Notifications from scripts';
        if (li && li.classList) {
            if (li.classList.contains('report_menu')) return 'Posts reported';
            if (li.classList.contains('st-emoji-notice')) return 'Reactions';
        }
        if (/^n\d+$/.test(id)) return 'Notifications';
        if (isTopLevel && /^i\d+$/.test(id)) return 'Messenger';

        const sub = li && li.querySelector ? li.querySelector(':scope > ul') : null;
        if (sub) {
            const links = Array.prototype.slice.call(sub.querySelectorAll('a'));
            const hrefs = links.map(x => x.getAttribute('href') || '').join(' ');
            const clicks = links.map(x => x.getAttribute('onclick') || '').join(' ');
            const hasPostsReported = !!(sub.querySelector && sub.querySelector('li.report_menu'));
            if (isTopLevel) {
                if (/modform\.CODE/.test(clicks)) return 'Moderation';
                if (/act=(modforum|modsezioni|newsletter|gruppi|modhtml|mobile)\b/.test(hrefs)) return 'Administration';
                if (/act=UserCP&CODE=26/.test(hrefs)) return 'Topics';
                if (/act=Msg&CODE=04/.test(hrefs)) return 'Messenger';
            } else {
                if (/act=(modforum|modsezioni|modpages|blog|logs|queue|stats|transfer|delforum)\b/.test(hrefs)) return 'Website';
                if (/act=(newsletter|gruppi|ban|userapprove|convalida|modnick|modlivelli|avatar)\b/.test(hrefs)) return 'Users';
                if (/act=(mobile|modhtml|modcss|modimg|modskin|modemo|modmenu|modtabs)\b/.test(hrefs)) return 'Graphic';
                if (hasPostsReported || /act=(link|top|allegati|addtagboard)\b/.test(hrefs)) return 'Additional features';
            }
        }
        return null;
    }

    function getEnglishLabel(originalLabel, href, isTopLevel = false, anchor = null) {
        if (!href) href = '';
        const structural = structuralLabel(anchor, isTopLevel);
        if (structural) return structural;
        const lower = originalLabel.toLowerCase();

        if (isTopLevel) {
            if (href.includes('act=Msg&CODE=01')) return 'Messenger';
            if (href.includes('act=UserCP&CODE=26')) return 'Topics';
        }

        const itToEn = {
            'profilo': 'Profile', 'messaggi': 'Messenger', 'argomenti': 'Topics',
            'reazioni': 'Reactions', 'notifiche': 'Notifications', 'amministrazione': 'Administration',
            'moderazione': 'Moderation', 'sito web': 'Website', 'utenti': 'Users',
            'grafica': 'Graphic', 'funzioni aggiuntive': 'Additional features',
            'segnalazioni': 'Posts reported', 'nome, categorie e indirizzo': 'Name, categories and address',
            'gestione sezioni': 'Manage sections', 'pagine personalizzate': 'Custom pages',
            'gestisci blog': 'Manage Blog', 'log e ripristino dati': 'Logs and data recovery',
            'coda di moderazione': 'Moderation queue', 'statistiche e opzioni': 'Stats and options',
            'sposta sezioni': 'Transfer sections', 'elimina sito': 'Delete site',
            'invia newsletter': 'Send newsletter', 'gruppi': 'Groups', 'ban': 'Ban',
            'approvazione utenti': 'User approval', 'convalida utente': 'Validate user',
            'modifica nome utente': "Edit user's name", 'livelli utente': 'User ranks',
            'avatar e firme': 'Avatars and signatures', 'mobile/app': 'Mobile/App',
            'codice html': 'HTML code', 'colori e stili': 'Colors and styles',
            'logo e immagini': 'Logo and images', 'skin del sito': 'Site skin',
            'emoticon': 'Emoticons', 'menu': 'Menu', 'tabs': 'Tabs',
            'script e codici': 'Scripts and codes', 'top forum/blog': 'Top Forum/Blog',
            'allegati': 'Attachments', 'chat/tagboard': 'Chat/TagBoard',
            'esci': 'Log Out', 'registrati': 'Register', 'accedi': 'Login'
        };

        for (const [it, en] of Object.entries(itToEn)) {
            if (lower === it || lower.includes(it)) return en;
        }

        if (href.includes('act=Profile')) return 'Profile';
        if (href.includes('act=Msg&CODE=04')) return 'Send New PM';
        if (href.includes('act=Msg&CODE=01')) return 'Go to Inbox';
        if (href.includes('act=Msg&CODE=07')) return 'Edit Folders';
        if (href.includes('act=Msg&CODE=14')) return 'Archive Messages';
        if (href.includes('act=Msg&CODE=02')) return 'Contact List';
        if (href.includes('act=Msg&CODE=16')) return 'Notification centre';
        if (href.includes('act=UserCP&CODE=00')) return 'Notepad';
        if (href.includes('act=UserCP&CODE=01')) return 'Edit Profile info';
        if (href.includes('act=UserCP&CODE=24')) return 'Edit Avatar Settings';
        if (href.includes('act=UserCP&CODE=22')) return 'Edit Signature';
        if (href.includes('act=UserCP&CODE=04')) return 'Forum Settings';
        if (href.includes('act=UserCP&CODE=02')) return 'Email Settings and Notifications';
        if (href.includes('act=UserCP&CODE=28')) return 'Change Password';
        if (href.includes('act=UserCP&CODE=26')) return 'Subscriptions';
        if (href.includes('act=Search&CODE=getactive&pop=1')) return 'Popular topics';
        if (href.includes('act=Search&CODE=getactive')) return 'Active topics';
        if (href.includes('act=Search&CODE=cron') && /[?&]admin\b/.test(href)) return "Site's messages";
        if (href.includes('act=Search&CODE=cron')) return 'Topics planned';
        if (/[?&]act=image(&|$)/.test(href)) return 'My album';
        if (href.includes('act=newsletter')) return 'Send newsletter';
        if (href.includes('act=Search&CODE=02')) return 'My topics';
        if (href.includes('act=Search') && !href.includes('CODE')) return 'My posts';
        if (href.includes('act=Members&rep=1')) return 'Top Members';
        if (href.includes('act=Members')) return 'Members';
        if (href.includes('act=staff')) return 'Staff';
        if (href.includes('act=modforum')) return 'Name, categories and address';
        if (href.includes('act=modsezioni')) return 'Manage sections';
        if (href.includes('act=modpages')) return 'Custom pages';
        if (href.includes('act=blog')) return 'Manage Blog';
        if (href.includes('act=logs')) return 'Logs and data recovery';
        if (href.includes('act=queue')) return 'Moderation queue';
        if (href.includes('act=stats')) return 'Stats and options';
        if (href.includes('act=transfer')) return 'Transfer sections';
        if (href.includes('act=delforum')) return 'Delete site';
        if (href.includes('act=gruppi')) return 'Groups';
        if (href.includes('act=ban')) return 'Ban';
        if (href.includes('act=userapprove')) return 'User approval';
        if (href.includes('act=convalida')) return 'Validate user';
        if (href.includes('act=modnick')) return "Edit user's name";
        if (href.includes('act=modlivelli')) return 'User ranks';
        if (href.includes('act=avatar')) return 'Avatars and signatures';
        if (href.includes('act=mobile')) return 'Mobile/App';
        if (href.includes('act=modhtml')) return 'HTML code';
        if (href.includes('act=modcss')) return 'Colors and styles';
        if (href.includes('act=modimg')) return 'Logo and images';
        if (href.includes('act=modskin')) return 'Site skin';
        if (href.includes('act=modemo')) return 'Emoticons';
        if (href.includes('act=modmenu')) return 'Menu';
        if (href.includes('act=modtabs')) return 'Tabs';
        if (href.includes('act=link')) return 'Scripts and codes';
        if (href.includes('act=top')) return 'Top Forum/Blog';
        if (href.includes('act=allegati')) return 'Attachments';
        if (href.includes('act=addtagboard')) return 'Chat/TagBoard';

        return originalLabel;
    }

    function extractTopActions(menuWrap, userLink) {
        const out = [];
        for (const li of menuWrap.querySelectorAll('.left > li.menu')) {
            const a = li.querySelector(':scope > a');
            if (!a || a === userLink) continue;

            const submenu = li.querySelector(':scope > ul');
            const em = a.querySelector('em');
            let badge = null;
            let rawLabel = a.textContent.replace(/\s+/g, ' ').trim();

            if (em && /^\d+$/.test(em.textContent.trim())) {
                badge = em.textContent.trim();
                rawLabel = rawLabel.replace(badge, '').trim();
            } else {
                const match = rawLabel.match(/\s+(\d+)$/);
                if (match) {
                    badge = match[1];
                    rawLabel = rawLabel.replace(/\s+\d+$/, '').trim();
                }
            }

            const href = a.getAttribute('href') || '';
            const className = a.className || '';
            const label = getEnglishLabel(rawLabel, href, true, a);

            if (!submenu && isExcludedMenuItem(href, className, label)) {
                continue;
            }

            if (submenu) {
                out.push({
                    type: 'submenu',
                    label,
                    icon: iconForLabel(label),
                    badge,
                    items: cleanSeparators(extractItems(submenu))
                });
            } else {
                out.push({
                    type: 'link',
                    label,
                    href: href,
                    id: a.getAttribute('id') || '',
                    liClass: li.className || '',
                    onclick: a.getAttribute('onclick') || '',
                    role: a.getAttribute('role') || '',
                    tabindex: a.getAttribute('tabindex') || '',
                    dataToggle: a.getAttribute('data-toggle') || '',
                    className: className,
                    badge,
                    icon: iconForLabel(label)
                });
            }
        }
        return cleanSeparators(out);
    }

    function extractGuest(menuWrap) {
        const socials = [];
        menuWrap.querySelectorAll('.login_with button[data-url]').forEach(btn => {
            const service = btn.getAttribute('data-service');
            const url = btn.getAttribute('data-url');
            if (service && url) socials.push({ service, url });
        });

        if (!document.getElementById('legacy-login-puppet')) {
            const legacyForm = menuWrap.querySelector('#loginForm');
            if (legacyForm) {
                const clone = legacyForm.cloneNode(true);
                clone.id = 'legacy-login-puppet';
                clone.style.display = 'none';
                document.body.appendChild(clone);
            }
        }
        return { socials };
    }

    function buildDropdownBody(items) {
        const frag = document.createDocumentFragment();
        cleanSeparators(items).forEach(item => {
            if (item.type === 'separator') {
                frag.appendChild(h('hr', { className: 'mfn-sep' }));
                return;
            }
            if (item.type === 'submenu') {
                const det = h('details', { className: 'mfn-submenu' });
                const summary = h('summary', {
                    className: 'mfn-submenu-summary',
                    'data-menu-label': item.label
                });

                summary.innerHTML =
                    '<span class="mfn-submenu-left">' + icon(item.icon) + ' ' + escapeHtml(item.label) + '</span>' +
                    (item.badge ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>' : '') +
                    '<i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>';

                det.appendChild(summary);
                const body = h('div', { className: 'mfn-submenu-body' });
                body.appendChild(buildDropdownBody(item.items));
                det.appendChild(body);
                frag.appendChild(det);
                return;
            }
            const isAction = !item.href || item.href === '#' || /^javascript:/i.test(item.href);
            const a = h(isAction ? 'button' : 'a', {
                type: isAction ? 'button' : undefined,
                className: 'mfn-dd-link' + (item.bold ? ' mfn-dd-link--bold' : '') + (item.className ? ' ' + item.className : ''),
                href: isAction ? undefined : item.href, onclick: item.onclick || undefined,
                role: item.role || undefined, tabindex: item.tabindex || undefined
            });
            if (item.dataToggle) a.setAttribute('data-toggle', item.dataToggle);
            if (item.dataToggle) {
                a.setAttribute('data-legacy-selector', `.menuwrap [data-toggle="${item.dataToggle}"]`);
            } else if (item.className && item.className.includes('sn-open-modal')) {
                a.setAttribute('data-legacy-selector', '.menuwrap .sn-open-modal');
            } else if (item.label === 'Posts reported' || (item.liClass && item.liClass.includes('report_menu'))) {
                a.setAttribute('data-legacy-selector', '.menuwrap .report_menu a');
            }
            a.innerHTML =
                '<span class="mfn-dd-link-left">' + icon(item.icon) + ' ' + escapeHtml(item.label) + '</span>' +
                (item.badge ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>' : '');
            frag.appendChild(a);
        });
        return frag;
    }

    function buildTopAction(item) {
        if (item.type === 'submenu') {
            const wrap = h('div', { className: 'mfn-dropdown' });
            const trigger = h('button', {
                type: 'button',
                className: 'mfn-action mfn-action--has-menu',
                'aria-haspopup': 'true',
                'aria-expanded': 'false',
                'aria-label': item.label,
                'data-menu-label': item.label,
                'data-tippy-content': item.label,
                innerHTML: icon(item.icon) +
                    (item.badge ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>' : '')
            });
            const panel = h('div', { className: 'mfn-dropdown-panel' });
            panel.appendChild(buildDropdownBody(item.items));
            wrap.appendChild(trigger);
            wrap.appendChild(panel);
            return wrap;
        }

        const tag = (item.dataToggle || item.onclick) ? 'button' : 'a';
        const attrs = {
            type: tag === 'button' ? 'button' : undefined,
            className: 'mfn-action' + (item.className ? ' ' + item.className : ''),
            role: item.role || undefined, tabindex: item.tabindex || undefined,
            href: tag === 'a' ? (item.href || '#') : undefined,
            onclick: item.onclick || undefined, 'data-toggle': item.dataToggle || undefined,
            'data-menu-label': item.label,
            'aria-label': item.label,
            'data-tippy-content': item.label,
            innerHTML: icon(item.icon) +
                (item.badge ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>' : '')
        };
        if (item.id && item.id.startsWith('n')) {
            attrs['data-legacy-selector'] = '#' + item.id;
        } else if (item.label === 'Notifications') {
            attrs['data-legacy-selector'] = '.menuwrap a[id^="n"]';
        } else if (item.dataToggle) {
            attrs['data-legacy-selector'] = `.menuwrap [data-toggle="${item.dataToggle}"]`;
        } else if (item.liClass && item.liClass.includes('st-emoji-notice')) {
            attrs['data-legacy-selector'] = '.menuwrap .st-emoji-notice a';
        }
        return h(tag, attrs);
    }

    function buildUserDropdown(user, items, apiUser) {
        const wrap = h('div', { className: 'mfn-dropdown mfn-user-dropdown' });
        const avatarHtml = generateAvatarHtml(apiUser, user.username, user.mid, 32);
        const groupClass = getGroupClass(apiUser);

        const trigger = h('button', { type: 'button', className: 'mfn-user-trigger', 'aria-haspopup': 'true', 'aria-expanded': 'false' });
        trigger.innerHTML = `<span class="mfn-avatar ${groupClass}">${avatarHtml}</span>` +
            '<span class="mfn-user-name">' + escapeHtml(user.username) + '</span>' +
            '<i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>';

        const panel = h('div', { className: 'mfn-dropdown-panel mfn-user-panel' });
        const head = h('div', { className: 'mfn-user-panel-head' });
        const lgAvatarHtml = generateAvatarHtml(apiUser, user.username, user.mid, 44);
        head.innerHTML = `<span class="mfn-avatar mfn-avatar--lg ${groupClass}">${lgAvatarHtml}</span>` +
            '<div class="mfn-user-panel-meta">' +
                '<a class="mfn-user-panel-name" href="' + escapeHtml(user.profileUrl) + '">' + escapeHtml(user.username) + '</a>' +
                '<span class="mfn-user-panel-sub">Signed in</span>' +
            '</div>';

        panel.appendChild(head);
        panel.appendChild(h('hr', { className: 'mfn-sep' }));
        panel.appendChild(buildDropdownBody(items));
        wrap.appendChild(trigger);
        wrap.appendChild(panel);
        return wrap;
    }

    function buildGuestLoginBar(guest) {
        const wrap = h('div', { className: 'mfn-guest-login-bar' });
        const form = h('form', { className: 'mfn-login-inline' });
        form.innerHTML = `
            <input type="text" name="username" placeholder="E-mail or Nickname" autocomplete="username" required>
            <input type="password" name="password" placeholder="Password" autocomplete="current-password" required>
            <button type="submit" class="mfn-btn mfn-btn--primary">${icon('fa-right-to-bracket')} Log In</button>
        `;

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const u = form.querySelector('input[name="username"]').value;
            const p = form.querySelector('input[name="password"]').value;
            const puppet = document.getElementById('legacy-login-puppet');
            if (puppet) {
                puppet.querySelector('input[name="UserName"]').value = u;
                puppet.querySelector('input[name="PassWord"]').value = p;
                puppet.querySelector('input[name="UserSafe"]').value = '1';
                puppet.querySelector('input[type="submit"]').click();
            } else {
                window.location.href = CONFIG.LOGIN_URL;
            }
        });

        wrap.appendChild(form);
        wrap.appendChild(h('a', { className: 'mfn-btn mfn-btn--ghost', href: CONFIG.REGISTER_URL, innerHTML: icon('fa-user-plus') + ' Register' }));

        if (guest.socials.length) {
            const socialWrap = h('div', { className: 'mfn-dropdown' });
            const socialTrigger = h('button', {
                type: 'button', className: 'mfn-action mfn-action--ghost mfn-social-trigger',
                'aria-haspopup': 'true', 'aria-expanded': 'false',
                'data-tippy-content': 'Alternative login methods',
                innerHTML: icon('fa-fingerprint')
            });

            const socialPanel = h('div', { className: 'mfn-dropdown-panel mfn-social-panel' });
            const socialRow = h('div', { className: 'mfn-social-row' });
            guest.socials.forEach(s => {
                const btn = h('button', { type: 'button', className: 'mfn-social-btn', 'data-service': s.service, 'data-url': s.url });
                let brandIcon = s.service === 'google' ? '<i class="fa-brands fa-google"></i>' :
                                s.service === 'facebook' ? '<i class="fa-brands fa-facebook-f"></i>' :
                                s.service === 'telegram' ? '<i class="fa-brands fa-telegram"></i>' : '<i class="fa-regular fa-globe"></i>';
                btn.innerHTML = brandIcon + '<span>' + escapeHtml(s.service) + '</span>';
                socialRow.appendChild(btn);
            });
            socialPanel.appendChild(socialRow);
            socialWrap.appendChild(socialTrigger);
            socialWrap.appendChild(socialPanel);
            wrap.appendChild(socialWrap);
        }

        const mobileTrigger = h('button', { type: 'button', className: 'mfn-action mfn-action--primary mfn-mobile-login-trigger', innerHTML: icon('fa-right-to-bracket') });
        mobileTrigger.addEventListener('click', () => { window.location.href = CONFIG.LOGIN_URL; });
        wrap.appendChild(mobileTrigger);

        return wrap;
    }

    function buildMobileSearchToggle(searchForm) {
        const searchToggle = h('button', {
            type: 'button', className: 'mfn-action mfn-search-toggle',
            'aria-label': 'Toggle search', innerHTML: '<i class="fa-regular fa-magnifying-glass" aria-hidden="true"></i>'
        });
        searchToggle.style.display = 'none';
        searchToggle.addEventListener('click', () => {
            searchForm.classList.toggle('mfn-search--mobile-open');
        });
        return searchToggle;
    }

    // ── Shared Search Controller (Desktop + Mobile Drawer) ───
    function createSearchController(opts) {
        const {
            sToken,
            inputId,
            placeholderDefault = 'Search forum threads...',
            wrapperClass = 'mfn-search-wrap',
            formClass = 'mfn-search',
            panelClass = 'mfn-search-autocomplete'
        } = opts;

        const searchWrap = h('div', { className: wrapperClass });
        const scopeWrap = h('div', { className: 'mfn-dropdown mfn-scope-dropdown' });

        const scopeTrigger = h('button', {
            type: 'button',
            className: 'mfn-scope-trigger',
            'aria-haspopup': 'true',
            'aria-expanded': 'false'
        });
        scopeTrigger.innerHTML = '<span class="mfn-scope-label"><i class="fa-regular fa-folder" aria-hidden="true"></i> Forum</span><i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>';

        const scopePanel = h('div', { className: 'mfn-dropdown-panel mfn-scope-panel' });
        const scopeOptions = [
            { value: 'forum',   label: 'Forum',    icon: 'fa-regular fa-folder' },
            { value: 'user',    label: 'Users',    icon: 'fa-regular fa-user' },
            { value: 'section', label: 'Sections', icon: 'fa-regular fa-layer-group' },
            { value: 'hashtag', label: 'Hashtags', icon: 'fa-regular fa-hashtag' }
        ];

        scopeOptions.forEach(opt => {
            const btn = h('button', { type: 'button', className: 'mfn-dd-link mfn-scope-option', 'data-value': opt.value });
            btn.innerHTML = `<span class="mfn-dd-link-left"><i class="${opt.icon}"></i> ${opt.label}</span>`;
            scopePanel.appendChild(btn);
        });

        scopeWrap.appendChild(scopeTrigger);
        scopeWrap.appendChild(scopePanel);
        searchWrap.appendChild(scopeWrap);

        const form = h('form', {
            className: formClass,
            action: window.location.origin + '/',
            method: 'post',
            role: 'search'
        });

        const labelAttrs = { className: 'mfn-search-label' };
        if (inputId) labelAttrs.for = inputId;

        const inputAttrs = {
            type: 'search',
            name: 'keywords',
            placeholder: placeholderDefault,
            autocomplete: 'off',
            autocorrect: 'off',
            autocapitalize: 'off',
            spellcheck: 'false',
            maxlength: '150',
            required: true
        };
        if (inputId) inputAttrs.id = inputId;

        const searchInput = h('input', inputAttrs);
        const hiddenAct = h('input', { type: 'hidden', name: 'act', value: 'Search' });
        const hiddenCode = h('input', { type: 'hidden', name: 'CODE', value: '01' });

        form.appendChild(h('label', labelAttrs, 'Search'));
        form.appendChild(h('i', { className: 'fa-regular fa-magnifying-glass mfn-search-icon', 'aria-hidden': 'true' }));
        form.appendChild(searchInput);
        form.appendChild(hiddenAct);
        form.appendChild(hiddenCode);
        if (sToken) {
            form.appendChild(h('input', { type: 'hidden', name: 's', value: sToken }));
        }

        searchWrap.appendChild(form);

        const autocompletePanel = h('div', { className: panelClass });
        searchWrap.appendChild(autocompletePanel);

        let currentScope = 'forum';
        let searchTimeout = null;
        let searchAbort = null;
        let acResults = [];
        let acPostResults = [];
        let acSelectedTag = '';
        let acViewMode = 'tags'; // 'tags' | 'posts'
        let acFocusIndex = -1;
        let pointerInsidePanel = false;

        autocompletePanel.addEventListener('pointerdown', () => {
            pointerInsidePanel = true;
            setTimeout(() => { pointerInsidePanel = false; }, 350);
        });

        function closeAutocomplete() {
            autocompletePanel.classList.remove('is-active');
            acFocusIndex = -1;
        }

        async function selectHashtagAndLoadPosts(tagEntity) {
            acSelectedTag = tagEntity;
            acViewMode = 'posts';
            const displayTag = formatHashtagLabel(tagEntity);
            autocompletePanel.innerHTML =
                '<div class="mfn-ac-header">' +
                    '<span>Posts with ' + escapeHtml(displayTag) + '</span>' +
                    '<button type="button" class="mfn-ac-back-btn">All tags</button>' +
                '</div>' +
                '<div class="mfn-ac-loading"><i class="fa-regular fa-spinner fa-spin"></i> Loading posts…</div>';
            autocompletePanel.classList.add('is-active');

            try {
                acPostResults = await searchPostsByHashtags(tagEntity);
            } catch (err) {
                console.warn('[TopMenu] Hashtag post lookup failed:', err);
                acPostResults = [];
            }
            renderAutocomplete();
        }

        async function browseAllHashtags(forceRefresh = false) {
            acSelectedTag = '';
            acPostResults = [];
            acViewMode = 'tags';
            autocompletePanel.innerHTML = '<div class="mfn-ac-loading"><i class="fa-regular fa-spinner fa-spin"></i> Loading hashtags…</div>';
            autocompletePanel.classList.add('is-active');
            acResults = await listHashtags('', forceRefresh);
            renderAutocomplete();
        }

        function renderAutocomplete() {
            autocompletePanel.innerHTML = '';
            acFocusIndex = -1;

            if (currentScope === 'forum') {
                const q = searchInput.value.trim();
                if (!acResults.length) {
                    if (q.length >= 2) {
                        const fallbackLink = h('button', {
                            type: 'button',
                            className: 'mfn-ac-item mfn-ac-browse-all'
                        });
                        fallbackLink.innerHTML =
                            '<span class="mfn-ac-icon"><i class="fa-regular fa-magnifying-glass" aria-hidden="true"></i></span>' +
                            '<span class="mfn-ac-name">Search forum for “' + escapeHtml(q) + '”</span>';
                        fallbackLink.addEventListener('click', () => form.requestSubmit ? form.requestSubmit() : form.submit());
                        autocompletePanel.appendChild(fallbackLink);
                        autocompletePanel.classList.add('is-active');
                    } else {
                        closeAutocomplete();
                    }
                    return;
                }

                autocompletePanel.appendChild(
                    h('div', { className: 'mfn-ac-header', textContent: 'Matching topics' })
                );

                acResults.forEach((topic, i) => {
                    const topicId = topic.id || topic.topic_id;
                    const item = h('a', {
                        href: `/?t=${topicId}`,
                        className: 'mfn-ac-item mfn-ac-topic-item',
                        'data-index': String(i)
                    });
                    item.innerHTML =
                        '<span class="mfn-ac-icon"><i class="fa-regular fa-message" aria-hidden="true"></i></span>' +
                        '<span class="mfn-ac-post-body">' +
                            '<span class="mfn-ac-topic-title">' + escapeHtml(topic.title || ('Topic #' + topicId)) + '</span>' +
                            (topic.section_name ? '<span class="mfn-ac-topic-section">' + escapeHtml(topic.section_name) + '</span>' : '') +
                        '</span>';
                    autocompletePanel.appendChild(item);
                });

                const fullSearch = h('button', {
                    type: 'button',
                    className: 'mfn-ac-item mfn-ac-browse-all'
                });
                fullSearch.innerHTML =
                    '<span class="mfn-ac-icon"><i class="fa-regular fa-magnifying-glass" aria-hidden="true"></i></span>' +
                    '<span class="mfn-ac-name">Full search for “' + escapeHtml(q) + '”…</span>';
                fullSearch.addEventListener('click', () => form.requestSubmit ? form.requestSubmit() : form.submit());
                autocompletePanel.appendChild(fullSearch);

                autocompletePanel.classList.add('is-active');
                return;
            }

            if (currentScope === 'hashtag') {
                if (acViewMode === 'posts') {
                    const header = h('div', { className: 'mfn-ac-header' });
                    header.innerHTML =
                        '<span>' + escapeHtml(formatHashtagLabel(acSelectedTag) || 'Hashtag posts') + ' (' + acPostResults.length + ')</span>' +
                        '<button type="button" class="mfn-ac-back-btn">← Tags</button>';
                    header.querySelector('.mfn-ac-back-btn').addEventListener('click', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        acViewMode = 'tags';
                        acPostResults = [];
                        renderAutocomplete();
                    });
                    autocompletePanel.appendChild(header);

                    if (!acPostResults.length) {
                        autocompletePanel.appendChild(
                            h('div', { className: 'mfn-ac-empty', textContent: 'No posts found for this hashtag.' })
                        );
                    } else {
                        acPostResults.forEach((post, idx) => {
                            const link = h('a', {
                                href: post.url,
                                className: 'mfn-ac-item mfn-ac-topic-item',
                                'data-index': String(idx)
                            });
                            const groupClass = post.groupClass || 'group-member';
                            const midAttr = post.authorId ? ` data-mid="${escapeHtml(post.authorId)}"` : '';
                            link.innerHTML =
                                `<span class="mfn-ac-avatar-wrap ${groupClass}"${midAttr}>` +
                                    buildAcAvatarInnerHtml(post) +
                                '</span>' +
                                '<span class="mfn-ac-post-body">' +
                                    '<span class="mfn-ac-topic-title">' +
                                        (post.date ? '<span class="mfn-ac-date">[' + escapeHtml(post.date) + ']</span> ' : '') +
                                        escapeHtml(post.topicTitle) +
                                    '</span>' +
                                    (post.authorName ? '<span class="mfn-ac-topic-section">by ' + escapeHtml(post.authorName) + '</span>' : '') +
                                '</span>';
                            autocompletePanel.appendChild(link);
                        });
                    }

                    formatAllDates(autocompletePanel);
                    autocompletePanel.classList.add('is-active');
                    return;
                }

                if (!acResults.length) {
                    autocompletePanel.appendChild(
                        h('div', { className: 'mfn-ac-empty', textContent: 'No matching hashtags.' })
                    );
                } else {
                    autocompletePanel.appendChild(
                        h('div', { className: 'mfn-ac-header', textContent: 'Hashtag list' })
                    );
                    acResults.forEach((tag, i) => {
                        const tagDisplay = tag.label || formatHashtagLabel(tag.entity);
                        const item = h('button', {
                            type: 'button',
                            className: 'mfn-ac-item',
                            'data-index': String(i)
                        });
                        item.innerHTML =
                            '<span class="mfn-ac-icon"><i class="fa-regular fa-hashtag" aria-hidden="true"></i></span>' +
                            '<span class="mfn-ac-name">' + escapeHtml(tagDisplay) + '</span>' +
                            '<span class="mfn-ac-meta">' + (tag.count || 0) + '</span>';
                        item.addEventListener('click', (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            searchInput.value = tagDisplay;
                            selectHashtagAndLoadPosts(tag.entity);
                        });
                        autocompletePanel.appendChild(item);
                    });
                }

                const browse = h('button', {
                    type: 'button',
                    className: 'mfn-ac-item mfn-ac-browse-all'
                });
                browse.innerHTML =
                    '<span class="mfn-ac-icon"><i class="fa-regular fa-list" aria-hidden="true"></i></span>' +
                    '<span class="mfn-ac-name">Browse all hashtags…</span>';
                browse.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    browseAllHashtags(true);
                });
                autocompletePanel.appendChild(browse);

                autocompletePanel.classList.add('is-active');
                return;
            }

            if (currentScope === 'section') {
                const needle = searchInput.value.trim().toLowerCase();
                const matches = (cachedSections || [])
                    .filter(s => !needle || s.name.toLowerCase().includes(needle));
                if (!matches.length) {
                    autocompletePanel.appendChild(
                        h('div', { className: 'mfn-ac-empty', textContent: 'No matching sections.' })
                    );
                } else {
                    matches.forEach((sec, i) => {
                        const item = h('a', { href: `/?f=${sec.id}`, className: 'mfn-ac-item', 'data-index': i });
                        item.innerHTML = `<span class="mfn-ac-icon"><i class="fa-regular fa-folder"></i></span><span class="mfn-ac-name">${escapeHtml(sec.name)}</span>`;
                        autocompletePanel.appendChild(item);
                    });
                }
            } else if (currentScope === 'user') {
                if (!acResults.length) {
                    autocompletePanel.appendChild(
                        h('div', { className: 'mfn-ac-empty', textContent: 'No users found.' })
                    );
                } else {
                    acResults.forEach((user, i) => {
                        const profileUrl = `/?act=Profile&MID=${user.id}`;
                        const username = user.name || user.nickname || 'User';
                        const avatarHtml = generateAvatarHtml(user, username, user.id, 26);
                        const groupClass = getGroupClass(user);

                        const item = h('div', { className: 'mfn-ac-item', 'data-index': i });
                        item.innerHTML = `
                            <span class="mfn-ac-avatar-wrap ${groupClass}">${avatarHtml}</span>
                            <a href="${profileUrl}" class="mfn-ac-name">${escapeHtml(username)}</a>
                            <button type="button" class="mfn-ac-topics-btn" title="View topics by ${escapeHtml(username)}" data-mid="${user.id}">
                                <i class="fa-regular fa-list" aria-hidden="true"></i>
                            </button>
                        `;

                        item.querySelector('.mfn-ac-topics-btn').addEventListener('click', async (e) => {
                            e.preventDefault(); e.stopPropagation();
                            autocompletePanel.innerHTML = '<div class="mfn-ac-loading"><i class="fa-regular fa-spinner fa-spin"></i> Loading topics...</div>';
                            try {
                                const res = await fetch(`/api.php?starter=${user.id}&threads=1`, { credentials: 'same-origin' });
                                const data = await res.json();
                                if (data && data.threads && data.threads.length > 0) {
                                    autocompletePanel.innerHTML = `<div class="mfn-ac-header">Topics by ${escapeHtml(username)}</div>`;
                                    data.threads.forEach(t => {
                                        const tItem = h('a', { href: `/?t=${t.id}`, className: 'mfn-ac-topic-item' });
                                        tItem.innerHTML = `<span class="mfn-ac-topic-title">${escapeHtml(t.title)}</span><span class="mfn-ac-topic-section">${escapeHtml(t.section_name)}</span>`;
                                        autocompletePanel.appendChild(tItem);
                                    });
                                    const total = parseInt(data.count, 10);
                                    if (total > data.threads.length) {
                                        const more = document.createElement('div');
                                        more.className = 'mfn-ac-empty';
                                        more.textContent = 'Showing ' + data.threads.length + ' of ' + total + ' topics';
                                        autocompletePanel.appendChild(more);
                                    }
                                } else {
                                    autocompletePanel.innerHTML = '<div class="mfn-ac-empty">No topics found.</div>';
                                }
                            } catch (err) { autocompletePanel.innerHTML = '<div class="mfn-ac-empty">Failed to load topics.</div>'; }
                        });
                        autocompletePanel.appendChild(item);
                    });
                }
            }

            if (autocompletePanel.children.length > 0) {
                autocompletePanel.classList.add('is-active');
            } else {
                closeAutocomplete();
            }
        }

        function updateAcFocus(items) {
            items.forEach((item, i) => { item.classList.toggle('is-focused', i === acFocusIndex); });
            if (items[acFocusIndex]) items[acFocusIndex].scrollIntoView({ block: 'nearest' });
        }

        async function runQuery(rawQuery) {
            const query = String(rawQuery || '').trim();
            clearTimeout(searchTimeout);
            if (searchAbort) searchAbort.abort();

            if (currentScope === 'section') {
                if (!cachedSections) await loadSections();
                renderAutocomplete();
                return;
            }

            if (currentScope === 'hashtag') {
                acViewMode = 'tags';
                acPostResults = [];
                acSelectedTag = '';
                searchTimeout = setTimeout(async () => {
                    acResults = await listHashtags(query);
                    renderAutocomplete();
                }, query ? 150 : 0);
                return;
            }

            if (query.length < 2) {
                acResults = [];
                closeAutocomplete();
                return;
            }

            if (currentScope === 'forum') {
                searchTimeout = setTimeout(async () => {
                    searchAbort = new AbortController();
                    try {
                        acResults = await searchTopicsLive(query, searchAbort.signal);
                        renderAutocomplete();
                    } catch (err) {
                        if (err.name !== 'AbortError') console.warn('[TopMenu] Topic search failed:', err);
                    }
                }, 250);
                return;
            }

            if (currentScope === 'user') {
                searchTimeout = setTimeout(async () => {
                    searchAbort = new AbortController();
                    try {
                        const res = await fetch(`/api.php?search&name=${encodeURIComponent(query)}&n=10&cookie=1`, {
                            credentials: 'include', signal: searchAbort.signal
                        });
                        const data = await res.json();
                        acResults = (data && data.users) ? data.users : [];
                        renderAutocomplete();
                    } catch (err) {
                        if (err.name !== 'AbortError') console.warn('[TopMenu] User search failed:', err);
                    }
                }, 250);
            }
        }

        form.addEventListener('submit', (e) => {
            if (currentScope === 'section') {
                e.preventDefault();
                const first = autocompletePanel.querySelector('.mfn-ac-item');
                if (first) first.click();
            } else if (currentScope === 'hashtag') {
                e.preventDefault();
                const raw = searchInput.value.trim();
                if (!raw) {
                    browseAllHashtags();
                    return;
                }
                const tags = normalizeHashtagQuery(raw);
                selectHashtagAndLoadPosts(tags[0] || raw);
            }
        });

        searchInput.addEventListener('input', (e) => {
            runQuery(e.target.value);
        });

        searchInput.addEventListener('focus', () => {
            if (currentScope === 'section' || currentScope === 'hashtag' || searchInput.value.trim().length >= 2) {
                runQuery(searchInput.value);
            }
        });

        searchInput.addEventListener('keydown', (e) => {
            if (!autocompletePanel.classList.contains('is-active')) return;
            const items = autocompletePanel.querySelectorAll('.mfn-ac-item');
            if (!items.length) return;

            if (e.key === 'ArrowDown') {
                e.preventDefault(); acFocusIndex = (acFocusIndex + 1) % items.length; updateAcFocus(items);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault(); acFocusIndex = (acFocusIndex - 1 + items.length) % items.length; updateAcFocus(items);
            } else if (e.key === 'Enter' && acFocusIndex >= 0) {
                e.preventDefault(); items[acFocusIndex].click();
            } else if (e.key === 'Escape') {
                closeAutocomplete();
            }
        });

        searchWrap.addEventListener('focusout', (e) => {
            if (pointerInsidePanel) return;
            const nextFocused = e.relatedTarget;
            if (nextFocused && searchWrap.contains(nextFocused)) return;
            setTimeout(() => {
                if (pointerInsidePanel) return;
                if (!searchWrap.contains(document.activeElement)) {
                    closeAutocomplete();
                }
            }, 120);
        });

        scopePanel.addEventListener('click', async (e) => {
            const btn = e.target.closest('.mfn-scope-option');
            if (!btn) return;

            e.preventDefault();
            e.stopPropagation();
            const scope = btn.dataset.value;
            const label = btn.textContent.trim();
            const iconHTML = btn.querySelector('i') ? btn.querySelector('i').outerHTML : '';

            scopeTrigger.querySelector('.mfn-scope-label').innerHTML = iconHTML + ' ' + label;
            scopeWrap.classList.remove(CONFIG.OPEN_CLASS);
            scopeTrigger.setAttribute('aria-expanded', 'false');

            currentScope = scope;
            acResults = [];
            acPostResults = [];
            acSelectedTag = '';
            acViewMode = 'tags';
            searchInput.value = '';
            closeAutocomplete();

            form.querySelectorAll('input[type="hidden"]').forEach(el => el.remove());

            if (scope === 'forum') {
                form.action = window.location.origin + '/';
                form.method = 'post';
                searchInput.name = 'keywords';
                searchInput.placeholder = 'Search forum threads...';
                form.insertAdjacentHTML('beforeend', `<input type="hidden" name="act" value="Search"><input type="hidden" name="CODE" value="01">${sToken ? `<input type="hidden" name="s" value="${escapeHtml(sToken)}">` : ''}`);
            } else if (scope === 'user') {
                form.action = 'https://www.forumcommunity.net/';
                form.method = 'get';
                searchInput.name = 'keywords';
                searchInput.placeholder = 'Search members...';
                form.insertAdjacentHTML('beforeend', `<input type="hidden" name="act" value="cerca"><input type="hidden" name="select" value="utente">`);
            } else if (scope === 'section') {
                form.action = 'javascript:void(0)';
                form.method = 'get';
                searchInput.name = 'dummy';
                searchInput.placeholder = 'Loading sections...';
                await loadSections();
                searchInput.placeholder = 'Filter sections...';
                renderAutocomplete();
            } else if (scope === 'hashtag') {
                form.action = 'javascript:void(0)';
                form.method = 'get';
                searchInput.name = 'dummy';
                searchInput.placeholder = 'Search hashtags…';
                await browseAllHashtags();
            }

            searchInput.focus();
        });

        return {
            element: searchWrap,
            form,
            input: searchInput,
            closeAutocomplete
        };
    }

    // ─── Build: full nav ─────────────────────────────────────
    function buildNav(data) {
        const nav = h('nav', { id: CONFIG.NAV_ID, className: 'mfn', 'aria-label': 'Primary' });
        const inner = h('div', { className: 'mfn-inner' });

        inner.appendChild(h('a', { className: 'mfn-logo', href: '/', 'aria-label': 'Home', innerHTML: LOGO_SVG }));

        let searchForm = null;

        if (data.loggedIn) {
            const desktopSearch = createSearchController({
                sToken: data.sToken,
                inputId: 'mfn-search-input',
                placeholderDefault: 'Search forum threads...',
                wrapperClass: 'mfn-search-wrap',
                formClass: 'mfn-search',
                panelClass: 'mfn-search-autocomplete'
            });
            searchForm = desktopSearch.form;
            inner.appendChild(desktopSearch.element);
        } else {
            inner.appendChild(buildGuestLoginBar(data.guest));
        }

        const actions = h('div', { className: 'mfn-actions' });

        if (data.loggedIn && searchForm) actions.appendChild(buildMobileSearchToggle(searchForm));

        const themeToggle = h('button', { type: 'button', className: 'mfn-action mfn-theme-toggle', 'data-theme-toggle': '', 'aria-label': 'Toggle theme', 'data-tippy-content': 'Toggle theme' });
        themeToggle.innerHTML = '<i class="fa-regular fa-sun-bright" aria-hidden="true"></i>';
        actions.appendChild(themeToggle);

        if (data.loggedIn) {
            data.actions.forEach(item => actions.appendChild(buildTopAction(item)));
            actions.appendChild(buildUserDropdown(data.user, data.userDropdown, data.apiUser));
            actions.appendChild(h('button', {
                type: 'button', className: 'mfn-action mfn-menu-toggle',
                'aria-label': 'Open menu', 'aria-expanded': 'false', 'aria-controls': 'mfn-drawer',
                innerHTML: icon('fa-bars') + '<span class="mfn-menu-dot" aria-hidden="true"></span>'
            }));
        }

        inner.appendChild(actions);
        nav.appendChild(inner);
        return nav;
    }

    // ─── Mobile drawer ────────────────────────────────────────
    function legacySelectorFor(item) {
        if (item.id && item.id.startsWith('n')) return '#' + item.id;
        if (item.label === 'Notifications') return '.menuwrap a[id^="n"]';
        if (item.dataToggle) return '.menuwrap [data-toggle="' + item.dataToggle + '"]';
        if (item.liClass && item.liClass.includes('st-emoji-notice')) return '.menuwrap .st-emoji-notice a';
        return null;
    }

    function buildDrawerLink(item) {
        const isAction = !item.href || item.href === '#' || /^javascript:/i.test(item.href);
        const a = h(isAction ? 'button' : 'a', {
            type: isAction ? 'button' : undefined,
            className: 'mfn-dd-link mfn-dr-link' + (item.className ? ' ' + item.className : ''),
            href: isAction ? undefined : item.href,
            'data-menu-label': item.label
        });
        if (item.onclick) a.setAttribute('onclick', item.onclick);
        if (item.dataToggle) a.setAttribute('data-toggle', item.dataToggle);
        const sel = legacySelectorFor(item);
        if (sel) a.setAttribute('data-legacy-selector', sel);
        a.innerHTML =
            '<span class="mfn-dd-link-left">' + icon(item.icon) + ' ' + escapeHtml(item.label) + '</span>' +
            (item.badge ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>' : '');
        return a;
    }

    function buildDrawer(data) {
        const user = data.user;
        const groupClass = getGroupClass(data.apiUser);

        scrimEl = h('div', { className: 'mfn-scrim' });
        scrimEl.hidden = true;

        drawerEl = h('aside', {
            id: 'mfn-drawer', className: 'mfn-drawer', role: 'dialog',
            'aria-modal': 'true', 'aria-label': 'Main menu'
        });
        drawerEl.hidden = true;

        const head = h('div', { className: 'mfn-drawer-head' });
        head.innerHTML =
            '<span class="mfn-avatar mfn-avatar--lg mfn-drawer-avatar ' + groupClass + '">' +
                generateAvatarHtml(data.apiUser, user.username, user.mid, 44) + '</span>' +
            '<div class="mfn-drawer-meta">' +
                '<a class="mfn-drawer-name" href="' + escapeHtml(user.profileUrl) + '">' + escapeHtml(user.username) + '</a>' +
                '<span class="mfn-drawer-sub">Signed in</span>' +
            '</div>' +
            '<button type="button" class="mfn-drawer-close" aria-label="Close menu">' + icon('fa-xmark') + '</button>';
        drawerEl.appendChild(head);

        const mobileSearch = createSearchController({
            sToken: data.sToken,
            inputId: 'mfn-drawer-search-input',
            placeholderDefault: 'Search forum threads...',
            wrapperClass: 'mfn-drawer-search-wrap',
            formClass: 'mfn-drawer-search',
            panelClass: 'mfn-search-autocomplete mfn-drawer-search-autocomplete'
        });
        drawerEl.appendChild(mobileSearch.element);

        const body = h('div', { className: 'mfn-drawer-body' });
        data.actions.forEach(item => {
            if (item.type === 'submenu') body.appendChild(buildDropdownBody([item]));
            else body.appendChild(buildDrawerLink(item));
        });
        if (data.userDropdown && data.userDropdown.length) {
            body.appendChild(h('div', { className: 'mfn-drawer-section', textContent: 'Account' }));
            body.appendChild(buildDropdownBody(data.userDropdown));
        }
        drawerEl.appendChild(body);

        document.body.appendChild(scrimEl);
        document.body.appendChild(drawerEl);
    }

    function attachDrawer() {
        const toggle = navEl && navEl.querySelector('.mfn-menu-toggle');
        if (!toggle || !drawerEl) return;
        const mq = window.matchMedia ? window.matchMedia(MOBILE_MQ) : null;
        let closeTimer = null;

        function focusables() {
            return Array.from(drawerEl.querySelectorAll('a[href], button, input, summary'))
                .filter(el => !el.disabled && el.offsetParent !== null);
        }

        function openDrawer() {
            closeAllDropdowns();
            clearTimeout(closeTimer);
            drawerEl.hidden = false;
            scrimEl.hidden = false;
            requestAnimationFrame(() => {
                drawerEl.classList.add('is-open');
                scrimEl.classList.add('is-open');
            });
            document.documentElement.classList.add('mfn-drawer-open');
            toggle.setAttribute('aria-expanded', 'true');
            toggle.setAttribute('aria-label', 'Close menu');
            const first = drawerEl.querySelector('.mfn-drawer-close');
            if (first) first.focus({ preventScroll: true });
        }

        function closeDrawer(restoreFocus) {
            if (!drawerEl.classList.contains('is-open')) return;
            drawerEl.classList.remove('is-open');
            scrimEl.classList.remove('is-open');
            document.documentElement.classList.remove('mfn-drawer-open');
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('aria-label', 'Open menu');
            closeTimer = setTimeout(() => { drawerEl.hidden = true; scrimEl.hidden = true; }, 260);
            if (restoreFocus !== false) toggle.focus({ preventScroll: true });
        }

        toggle.addEventListener('click', () => {
            if (drawerEl.classList.contains('is-open')) closeDrawer(); else openDrawer();
        });
        scrimEl.addEventListener('click', () => closeDrawer());

        drawerEl.addEventListener('click', (e) => {
            if (e.target.closest('.mfn-drawer-close')) { closeDrawer(); return; }

            const scopeTrigger = e.target.closest('.mfn-scope-trigger');
            if (scopeTrigger) {
                const dd = scopeTrigger.closest('.mfn-dropdown');
                if (dd && dd.querySelector('.mfn-dropdown-panel')) {
                    e.preventDefault();
                    e.stopPropagation();
                    const isOpen = dd.classList.contains(CONFIG.OPEN_CLASS);
                    dd.classList.toggle(CONFIG.OPEN_CLASS, !isOpen);
                    scopeTrigger.setAttribute('aria-expanded', String(!isOpen));
                }
                return;
            }

            if (!e.target.closest('.mfn-scope-dropdown')) {
                const openScope = drawerEl.querySelector('.mfn-scope-dropdown.mfn--open');
                if (openScope) {
                    openScope.classList.remove(CONFIG.OPEN_CLASS);
                    const t = openScope.querySelector('[aria-expanded="true"]');
                    if (t) t.setAttribute('aria-expanded', 'false');
                }
            }

            const bridge = e.target.closest('[data-legacy-selector]');
            if (bridge) {
                e.preventDefault();
                e.stopPropagation();
                const legacyEl = document.querySelector(bridge.getAttribute('data-legacy-selector'));
                if (legacyEl) legacyEl.click();
                else console.warn('[TopMenu] Legacy target not found:', bridge.getAttribute('data-legacy-selector'));
                closeDrawer(false);
                return;
            }

            const link = e.target.closest('a');
            if (link && !link.closest('summary')) closeDrawer(false);
        });

        document.addEventListener('keydown', (e) => {
            if (!drawerEl.classList.contains('is-open')) return;
            if (e.key === 'Escape') { closeDrawer(); return; }
            if (e.key !== 'Tab') return;
            const items = focusables();
            if (!items.length) return;
            const firstEl = items[0], lastEl = items[items.length - 1];
            if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
            else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
        });

        if (mq) {
            const onChange = (ev) => { if (!ev.matches) closeDrawer(false); };
            if (mq.addEventListener) mq.addEventListener('change', onChange);
            else if (mq.addListener) mq.addListener(onChange);
        }
    }

    function sanitizeLegacyAnchors(root) {
        (root || document).querySelectorAll('a').forEach(function (a) {
            if (a.hasAttribute('data-ff-neutral')) return;
            if (a.closest('.lg-outer, .lg-container, #modern-forum-nav, .mfn-drawer')) return;
            const href = a.getAttribute('href');
            const noHref = href === null;
            if (!noHref && !/^javascript:/i.test(href)) return;
            if (noHref && !a.hasAttribute('onclick') && !a.hasAttribute('target') &&
                !a.textContent.trim() && !a.querySelector('img, i, span')) return;
            a.setAttribute('href', '#');
            a.setAttribute('data-ff-neutral', '');
        });
    }

    function initLegacyAnchorCleanup() {
        document.addEventListener('click', function (e) {
            const a = e.target.closest && e.target.closest('a[data-ff-neutral]');
            if (a) e.preventDefault();
        }, true);
        const run = function () { sanitizeLegacyAnchors(document); };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2500 });
        else setTimeout(run, 1500);
        const up = document.getElementById('f_up');
        if (up && !up.getAttribute('aria-label')) up.setAttribute('aria-label', 'Back to top');
    }

    function onScroll() {
        const y = window.scrollY;
        if (!navEl) return;
        if (y < CONFIG.SCROLL_THRESHOLD) {
            navEl.classList.remove(CONFIG.HIDDEN_CLASS, CONFIG.SCROLLED_CLASS);
        } else {
            if (y > lastY + CONFIG.SCROLL_DELTA) {
                navEl.classList.add(CONFIG.HIDDEN_CLASS);
                closeAllDropdowns();
            } else if (y < lastY - CONFIG.SCROLL_DELTA) {
                navEl.classList.remove(CONFIG.HIDDEN_CLASS);
            }
            navEl.classList.add(CONFIG.SCROLLED_CLASS);
        }
        lastY = y;
        ticking = false;
    }

    function requestScroll() {
        if (!ticking) {
            window.requestAnimationFrame(onScroll);
            ticking = true;
        }
    }

    function closeAllDropdowns(except) {
        if (!navEl) return;
        navEl.querySelectorAll('.mfn-dropdown.mfn--open').forEach(dd => {
            if (dd === except) return;
            dd.classList.remove(CONFIG.OPEN_CLASS);
            const t = dd.querySelector('[aria-expanded="true"]');
            if (t) t.setAttribute('aria-expanded', 'false');
        });
    }

    function attachEventDelegation() {
        navEl.addEventListener('click', (e) => {
            const bridge = e.target.closest('[data-legacy-selector]');
            if (bridge) {
                e.preventDefault();
                e.stopPropagation();
                closeAllDropdowns();

                const legacySelector = bridge.getAttribute('data-legacy-selector');
                const legacyEl = document.querySelector(legacySelector);
                if (legacyEl) {
                    legacyEl.click();
                } else {
                    console.warn('[TopMenu] Legacy target not found:', legacySelector);
                }
                return;
            }

            const trigger = e.target.closest('.mfn-user-trigger, .mfn-action--has-menu, .mfn-action--primary, .mfn-scope-trigger, .mfn-social-trigger');
            if (trigger && navEl.contains(trigger)) {
                const dd = trigger.closest('.mfn-dropdown');
                if (!dd || !dd.querySelector('.mfn-dropdown-panel')) return;
                e.preventDefault();
                const isOpen = dd.classList.contains(CONFIG.OPEN_CLASS);
                closeAllDropdowns(dd);
                if (isOpen) {
                    dd.classList.remove(CONFIG.OPEN_CLASS);
                    trigger.setAttribute('aria-expanded', 'false');
                } else {
                    dd.classList.add(CONFIG.OPEN_CLASS);
                    trigger.setAttribute('aria-expanded', 'true');
                }
                openDropdownTrigger = isOpen ? null : trigger;
                return;
            }

            const social = e.target.closest('.mfn-social-btn[data-service][data-url]');
            if (social) {
                e.preventDefault();
                document.cookie = 'social-login=' + social.dataset.service + '; expires=Wed, 1 Jan 2030 00:00:00 GMT; path=/;';
                window.location.href = social.dataset.url;
            }
        });

        document.addEventListener('click', (e) => {
            if (navEl && !navEl.contains(e.target)) {
                closeAllDropdowns();
                openDropdownTrigger = null;
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeAllDropdowns();
                openDropdownTrigger = null;
            }
        });
    }

    async function init() {
        const menuWrap = document.querySelector(CONFIG.LEGACY_MENU_SELECTOR);
        if (!menuWrap || document.getElementById(CONFIG.NAV_ID)) return;

        const loggedIn = isLoggedIn();
        const user = loggedIn ? extractUser() : null;

        let apiUser = null;
        let apiUserPending = null;
        if (user && user.mid) {
            apiUser = peekUserData(user.mid);
            if (apiUser) {
                user.username = apiUser.nickname || user.username;
                user.avatarSrc = apiUser.avatar || user.avatarSrc;
            } else {
                apiUserPending = fetchUserData(user.mid);
            }
        }

        const userLink = findUserAnchor(menuWrap);
        const sToken = menuWrap.querySelector('input[name="s"]')?.value || '';

        const data = {
            loggedIn,
            search: extractSearch(menuWrap),
            user,
            apiUser,
            sToken,
            userDropdown: loggedIn && userLink && userLink.nextElementSibling ? extractItems(userLink.nextElementSibling) : [],
            actions: loggedIn ? extractTopActions(menuWrap, userLink) : [],
            guest: !loggedIn ? extractGuest(menuWrap) : null
        };

        navEl = buildNav(data);
        menuWrap.parentNode.insertBefore(navEl, menuWrap);
        menuWrap.setAttribute('aria-hidden', 'true');
        if (loggedIn && user) {
            buildDrawer(data);
            attachDrawer();
        }
        initLegacyAnchorCleanup();
        initDateAndHashtagFormatting();

        if (apiUserPending) {
            apiUserPending.then(function (u) {
                if (!u || !navEl) return;
                user.username = u.nickname || user.username;
                user.avatarSrc = u.avatar || user.avatarSrc;
                const groupClass = getGroupClass(u);
                const small = navEl.querySelector('.mfn-user-trigger .mfn-avatar');
                if (small) {
                    small.className = 'mfn-avatar ' + groupClass;
                    small.innerHTML = generateAvatarHtml(u, user.username, user.mid, 32);
                }
                const large = navEl.querySelector('.mfn-user-panel-head .mfn-avatar');
                if (large) {
                    large.className = 'mfn-avatar mfn-avatar--lg ' + groupClass;
                    large.innerHTML = generateAvatarHtml(u, user.username, user.mid, 44);
                }
                navEl.querySelectorAll('.mfn-user-name, .mfn-user-panel-name').forEach(function (el) {
                    el.textContent = user.username;
                });
                if (drawerEl) {
                    const dAv = drawerEl.querySelector('.mfn-drawer-avatar');
                    if (dAv) {
                        dAv.className = 'mfn-avatar mfn-avatar--lg mfn-drawer-avatar ' + groupClass;
                        dAv.innerHTML = generateAvatarHtml(u, user.username, user.mid, 44);
                    }
                    const dName = drawerEl.querySelector('.mfn-drawer-name');
                    if (dName) dName.textContent = user.username;
                }
            });
        }

        initHeaderTippys();
        attachEventDelegation();
        window.addEventListener('scroll', requestScroll, { passive: true });

        function syncBadges() {
            menuWrap.querySelectorAll('.left > li.menu > a').forEach(a => {
                let rawLabel = a.textContent.replace(/\s+/g, ' ').trim();
                const em = a.querySelector('em');
                let badge = null;

                if (em && /^\d+$/.test(em.textContent.trim())) {
                    badge = em.textContent.trim();
                    rawLabel = rawLabel.replace(badge, '').trim();
                } else {
                    const match = rawLabel.match(/\s+(\d+)$/);
                    if (match) {
                        badge = match[1];
                        rawLabel = rawLabel.replace(/\s+\d+$/, '').trim();
                    }
                }

                const href = a.getAttribute('href') || '';
                const label = getEnglishLabel(rawLabel, href, true, a);
                const modernEl = navEl.querySelector(`.mfn-action[data-menu-label="${label}"]`);

                if (modernEl) {
                    let badgeEl = modernEl.querySelector('.mfn-badge');
                    if (badge) {
                        if (!badgeEl) {
                            badgeEl = document.createElement('span');
                            badgeEl.className = 'mfn-badge';
                            modernEl.appendChild(badgeEl);
                        }
                        badgeEl.textContent = badge;
                    } else if (badgeEl) {
                        badgeEl.remove();
                    }
                }

                const drawerEls = drawerEl ? drawerEl.querySelectorAll(
                    `.mfn-dr-link[data-menu-label="${label}"], .mfn-submenu-summary[data-menu-label="${label}"]`) : [];
                drawerEls.forEach(dEl => {
                    let dBadge = dEl.querySelector('.mfn-badge');
                    if (badge) {
                        if (!dBadge) {
                            dBadge = document.createElement('span');
                            dBadge.className = 'mfn-badge';
                            const chev = dEl.querySelector('.mfn-chev');
                            if (chev) dEl.insertBefore(dBadge, chev); else dEl.appendChild(dBadge);
                        }
                        dBadge.textContent = badge;
                    } else if (dBadge) {
                        dBadge.remove();
                    }
                });
            });

            const dotHost = navEl.querySelector('.mfn-menu-toggle');
            if (dotHost) {
                dotHost.classList.toggle('has-badge', !!navEl.querySelector('.mfn-actions > .mfn-action .mfn-badge, .mfn-actions > .mfn-dropdown > .mfn-action .mfn-badge'));
            }

            menuWrap.querySelectorAll('.submenu > a').forEach(a => {
                let label = a.textContent.replace(/\s+/g, ' ').trim();
                const em = a.querySelector('em');
                let badge = null;
                if (em && /^\d+$/.test(em.textContent.trim())) {
                    badge = em.textContent.trim();
                    label = label.replace(badge, '').trim();
                }
                label = getEnglishLabel(label, a.getAttribute('href') || '', false, a);
                [navEl, drawerEl].forEach(root => {
                    const modernEl = root && root.querySelector(`.mfn-submenu-summary[data-menu-label="${label}"]`);
                    if (!modernEl) return;
                    let badgeEl = modernEl.querySelector('.mfn-badge');
                    if (badge) {
                        if (!badgeEl) {
                            badgeEl = document.createElement('span'); badgeEl.className = 'mfn-badge';
                            const chev = modernEl.querySelector('.mfn-chev');
                            if (chev) modernEl.insertBefore(badgeEl, chev); else modernEl.appendChild(badgeEl);
                        }
                        badgeEl.textContent = badge;
                    } else if (badgeEl) { badgeEl.remove(); }
                });
            });
        }

        syncBadges();

        function rebuildSubmenus() {
            menuWrap.querySelectorAll('.submenu').forEach(legacySub => {
                const legacyLink = legacySub.querySelector(':scope > a');
                if (!legacyLink) return;

                let rawLabel = legacyLink.textContent.replace(/\s+/g, ' ').trim();
                const em = legacyLink.querySelector('em');
                if (em) rawLabel = rawLabel.replace(em.textContent.trim(), '').trim();

                const label = getEnglishLabel(rawLabel, legacyLink.getAttribute('href') || '', false, legacyLink);
                const legacyUl = legacySub.querySelector(':scope > ul');
                if (!legacyUl) return;

                [navEl, drawerEl].forEach(root => {
                    const modernSummary = root && root.querySelector(`.mfn-submenu-summary[data-menu-label="${label}"]`);
                    if (!modernSummary) return;
                    const modernBody = modernSummary.nextElementSibling;
                    if (modernBody && modernBody.classList.contains('mfn-submenu-body')) {
                        modernBody.innerHTML = '';
                        modernBody.appendChild(buildDropdownBody(extractItems(legacyUl)));
                    }
                });
            });
        }

        const badgeObserver = new MutationObserver((mutations) => {
            let needsRebuild = false;

            for (const m of mutations) {
                if (m.type === 'childList' && m.addedNodes.length > 0) {
                    const addedLi = Array.from(m.addedNodes).find(n => n.nodeType === 1 && n.tagName === 'LI');
                    if (addedLi && m.target.tagName === 'UL') {
                        needsRebuild = true;
                    }
                }
            }

            if (needsRebuild) rebuildSubmenus();

            clearTimeout(badgeObserver._timer);
            badgeObserver._timer = setTimeout(syncBadges, 100);
        });

        badgeObserver.observe(menuWrap, { childList: true, subtree: true, characterData: true });

        console.log('[TopMenu] Modern nav built (' + (loggedIn ? 'member' : 'guest') + ')');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }

    return {
        init,
        refreshFormatting: () => runFormattingPass(document),
        refreshHashtags: () => fetchAllHashtagEntries(true),
        formatDateElement,
        formatHashtagLabel
    };
})();
