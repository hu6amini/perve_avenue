/**
 * SimilarTopicsModule — Modern
 *
 * Scans the current topic's section via /api.php?f=<sectionId>, ranks
 * candidate topics using title/description token overlap, section-level
 * token rarity (IDF), and adjacent-token phrase bonuses, and fills any
 * remaining slots up to `limit` with random threads from the same
 * section (reserving the empty state only when no other topics exist in
 * the section or a fetch error occurs)[cite: 7].
 *
 * Starter avatars are resolved through /api.php?mid=<starterId>, so
 * every card gets the same mini-avatar + group-class border the rest
 * of the theme uses. Expansion previews reuse .modern-quote[cite: 7].
 *
 * Read-only, per-page-load operation — no forumObserver registration,
 * no re-runs[cite: 7].
 *
 * Registered with ForumEnhancer via registerModule(), not via the
 * observer[cite: 7].
 */
var SimilarTopicsModule = (function () {
    'use strict';

    /* ================================================================
       CONFIG
       ================================================================ */
    var CONFIG = {
        containerId: 'modern-similar-topics',

        limit:            5,
        maxPages:         20,
        pageSize:         30,
        minHits:          2,
        candidatePoolCap: 40,

        // Gates
        firstPageOnly: false,
        whitelist:     [],
        blacklist:     [],

        // Cache
        enableCache: true,
        cachePrefix: 'similar-topics:',
        cacheTtlMs:  30 * 60 * 1000,

        // Preview
        previewMaxChars: 450,

        // Avatar pipeline
        weservCdn:     'https://images.weserv.nl/',
        weservCache:   '1y',
        weservQuality: 80,
        avatarSize:    32,

        // Debug
        debug: false
    };

    /* ================================================================
       STOP WORDS (English + Italian, ASCII-folded)
       ================================================================ */
    var STOP_WORDS = {};
    [
        'a','an','and','are','as','at','be','but','by','for','from','has','have',
        'how','i','in','is','it','its','of','on','or','that','the','this','to',
        'was','were','what','when','where','which','who','will','with','you',
        'ad','al','alla','alle','alli','allo','agli','all','anche','che','chi',
        'ci','come','con','da','dal','dalla','dalle','dallo','dagli','dei','del',
        'della','delle','dello','degli','di','e','ed','era','erano','gli','ha',
        'hai','hanno','ho','il','io','la','le','lei','lo','loro','lui','ma','mi',
        'mio','ne','nei','nel','nella','nelle','nello','negli','noi','non','o',
        'per','perche','piu','puo','qual','quale','quali','quando','se','sei',
        'si','sia','sono','su','sua','sue','sui','sul','sulla','sulle','sullo',
        'sugli','te','ti','tra','tu','tua','tuo','un','una','uno','vi','voi',
        'vostro'
    ].forEach(function (w) { STOP_WORDS[w] = true; });

    /* ================================================================
       AVATAR COLOUR PALETTE — mirrors boards.js / posts.js
       ================================================================ */
    var AVATAR_COLORS = [
        '059669', '10B981', '34D399', '6EE7B7', 'A7F3D0',
        '0D9488', '14B8A6', '2DD4BF', '5EEAD4', '99F6E4',
        '3B82F6', '60A5FA', '93C5FD', '2563EB', '1D4ED8',
        '6366F1', '818CF8', 'A5B4FC', '4F46E5', '4338CA',
        '8B5CF6', 'A78BFA', 'C4B5FD', '7C3AED', '6D28D9',
        'D97706', 'F59E0B', 'FBBF24', 'FCD34D', 'B45309',
        '64748B', '94A3B8', 'CBD5E1', '475569', '334155'
    ];

    /* ================================================================
       STATE
       ================================================================ */
    var initialized      = false;
    var topicId          = null;
    var sectionId        = null;
    var domain           = '';
    var queryTokens      = [];
    var effectiveMinHits = 0;
    var cacheKey         = null;

    var userDataCache = new Map();

    /* ================================================================
       TEXT HELPERS
       ================================================================ */
    function stripDiacritics(s) {
        return s.normalize
            ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            : s;
    }

    function tokenize(text) {
        if (!text) return [];
        var s = stripDiacritics(stripHtml(String(text))).toLowerCase();
        s = s.replace(/[^a-z0-9\s]/g, ' ');
        var raw = s.split(/\s+/);
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var w = raw[i];
            if (w.length < 2) continue;
            if (STOP_WORDS[w]) continue;
            out.push(w);
        }
        return out;
    }

    function stripHtml(html) {
        return html ? String(html).replace(/<[^>]*>/g, ' ') : '';
    }

    function truncate(s, n) {
        if (!s || s.length <= n) return s || '';
        return s.slice(0, n).replace(/\s+\S*$/, '') + '…';
    }

    function decodeHtmlEntities(str) {
        if (!str || typeof str !== 'string') return str || '';
        if (str.indexOf('&') === -1) return str;
        var ta = document.createElement('textarea');
        ta.innerHTML = str;
        return ta.value;
    }

    function escapeHtml(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[&<>"']/g, function (c) {
            return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[c];
        });
    }

    function shuffleCopy(list) {
        var arr = list.slice();
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    /* ================================================================
       AVATAR HELPERS
       ================================================================ */
    function getColorFromNickname(nickname, userId) {
        var hash = 0;
        var str = nickname || userId || 'user';
        for (var i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
    }

    function isValidAvatarUrl(url) {
        if (!url || typeof url !== 'string') return false;
        var trimmed = url.trim();
        if (!/^(https?:)?\/\//i.test(trimmed)) return false;
        if (trimmed === 'http' || trimmed === 'https' || trimmed === '//') return false;
        return true;
    }

    function optimizeImageUrl(url, width, height) {
        if (!isValidAvatarUrl(url)) return url;
        var lowerUrl = url.toLowerCase();
        if (lowerUrl.indexOf('weserv.nl') !== -1 || lowerUrl.indexOf('data:') === 0) return url;
        var w = width || CONFIG.avatarSize;
        var h = height || CONFIG.avatarSize;
        return CONFIG.weservCdn + '?url=' + encodeURIComponent(url) +
            '&output=webp&maxage=' + CONFIG.weservCache +
            '&q=' + CONFIG.weservQuality +
            '&w=' + w + '&h=' + h +
            '&fit=cover&a=attention&il';
    }

    function getGroupClass(user) {
        if (!user || !user.group) return 'group-member';

        var name = (user.group.name      || '').toLowerCase();
        var cls  = (user.group.class     || '').toLowerCase();
        var body = (user.group.bodyclass || '').toLowerCase();
        var all  = name + ' ' + cls + ' ' + body;

        if (all.indexOf('founder') !== -1) return 'group-founder';

        var isGlobal = /\bglobal\b/.test(all)
                    || all.indexOf('globalmod') !== -1
                    || /\bgmod\b/.test(all);
        var isMod    = /\bmod(erator)?s?\b/.test(all)
                    || /\bmoderat/.test(all)
                    || all.indexOf('globalmod') !== -1;
        if (isGlobal && isMod) return 'group-global-moderator';

        if (/\badmin(istrator)?s?\b/.test(all)
            || all.indexOf('amministrat') !== -1) {
            return 'group-administrator';
        }

        if (isMod) return 'group-moderator';

        if (all.indexOf('developer') !== -1) return 'group-developer';
        if (all.indexOf('game dev') !== -1 || all.indexOf('game_dev') !== -1) return 'group-game-dev';
        if (/\bfan(s)?\b/.test(all)) return 'group-fan';

        return 'group-member';
    }

    function generateAvatarHtml(user, username, userId, size) {
        size = size || CONFIG.avatarSize;
        var avatarUrl = null;

        if (user && user.avatar && isValidAvatarUrl(user.avatar)) {
            var u = String(user.avatar).trim();
            if (u.indexOf('//') === 0) u = 'https:' + u;
            if (u.indexOf('http://') === 0 && window.location.protocol === 'https:') {
                u = u.replace('http://', 'https://');
            }
            if (u.toLowerCase().indexOf('style_images/default_avatar.png') === -1) {
                avatarUrl = u;
            }
        }

        var groupClass = getGroupClass(user);

        if (avatarUrl) {
            var optimized = optimizeImageUrl(avatarUrl, size, size);
            return '<img class="mini-avatar ' + groupClass + '" ' +
                'src="' + escapeHtml(optimized) + '" ' +
                'alt="' + escapeHtml(username) + '" ' +
                'width="' + size + '" height="' + size + '" ' +
                'loading="lazy" decoding="async">';
        }

        var initial = username ? String(username).charAt(0).toUpperCase() : '?';
        if (!/[A-Z0-9]/i.test(initial)) initial = '?';
        var bg = getColorFromNickname(username, userId);
        return '<span class="mini-avatar mini-avatar--initial ' + groupClass + '" ' +
            'style="background-color:#' + bg + ';' +
            'width:' + size + 'px;height:' + size + 'px;' +
            'font-size:' + (size * 0.618) + 'px;line-height:' + size + 'px;">' +
            escapeHtml(initial) + '</span>';
    }

    async function fetchUserData(mid) {
        if (!mid) return null;
        if (userDataCache.has(mid)) return userDataCache.get(mid);
        try {
            var response = await fetch('/api.php?mid=' + encodeURIComponent(mid), {
                cache: 'no-store'
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            var data = await response.json();
            var user = data['m' + mid] || data.info;
            if (user && user.id) {
                userDataCache.set(mid, user);
                return user;
            }
            return null;
        } catch (e) {
            if (CONFIG.debug) console.warn('[SimilarTopics] API error for MID ' + mid, e);
            return null;
        }
    }

    async function mapWithConcurrencyLimit(items, worker, limit) {
        limit = limit || 6;
        if (items.length === 0) return [];
        var results = new Array(items.length);
        var index = 0;
        var workers = new Array(limit).fill(null).map(async function () {
            while (index < items.length) {
                var current = index++;
                results[current] = await worker(items[current], current);
            }
        });
        await Promise.all(workers);
        return results;
    }

    async function prefetchStarterUsers(threads) {
        var mids = [];
        var seenMids = {};
        threads.forEach(function (t) {
            var id = t.info && t.info.start ? t.info.start.id : 0;
            if (id && !seenMids[id]) {
                seenMids[id] = true;
                mids.push(id);
            }
        });
        if (!mids.length) return;
        await mapWithConcurrencyLimit(mids, fetchUserData, 4);
    }

    /* ================================================================
       CACHE
       ================================================================ */
    function readCache() {
        if (!CONFIG.enableCache || !cacheKey) return null;
        try {
            var raw = sessionStorage.getItem(cacheKey);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            if (!obj || typeof obj.ts !== 'number') return null;
            if (Date.now() - obj.ts > CONFIG.cacheTtlMs) {
                sessionStorage.removeItem(cacheKey);
                return null;
            }
            return Array.isArray(obj.items) ? obj.items : null;
        } catch (e) { return null; }
    }

    function writeCache(items) {
        if (!CONFIG.enableCache || !cacheKey) return;
        try {
            sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items: items }));
        } catch (e) { /* quota — ignore */ }
    }

    /* ================================================================
       CONTEXT RESOLUTION
       ================================================================ */
    function getTopicContext() {
        if (window.Commons && window.Commons.location && window.Commons.location.topic) {
            var c = window.Commons.location;
            if (c.isTopic && c.topic.id && c.section && c.section.id && c.topic.title) {
                return {
                    topicId:   c.topic.id,
                    sectionId: c.section.id,
                    title:     stripHtml(c.topic.title || '').trim()
                };
            }
        }

        var isTopic = document.body.id === 'topic' ||
                      /(?:^|\s)t\d+(?:\s|$)/.test(document.body.className);
        if (!isTopic) return null;

        var params = new URLSearchParams(window.location.search);

        var tId = parseInt(params.get('t') || '0', 10);
        if (!tId) {
            var tMatch = document.body.className.match(/(?:^|\s)t(\d+)(?:\s|$)/);
            if (tMatch) tId = parseInt(tMatch[1], 10);
        }

        var sId = parseInt(params.get('f') || '0', 10);
        if (!sId) {
            var fMatch = document.body.className.match(/(?:^|\s)f(\d+)(?:\s|$)/);
            if (fMatch) sId = parseInt(fMatch[1], 10);
        }
        if (!sId) {
            var navLink = document.querySelector('.nav a[href*="?f="]');
            if (navLink) {
                var fMatch2 = navLink.href.match(/[?&]f=(\d+)/);
                if (fMatch2) sId = parseInt(fMatch2[1], 10);
            }
        }

        var title = '';
        var titleEl = document.querySelector(
            'div.mtitle h1, h1.mtitle, h2.mtitle, .topic .mback .mtitle'
        );
        if (titleEl) title = titleEl.textContent.trim();

        return { topicId: tId, sectionId: sId, title: title };
    }

    /* ================================================================
       SCORING (title/desc overlap + IDF rarity + adjacent title bigrams)
       ================================================================ */
    var corpusDocCount = 0;
    var docFreq        = {};

    function recordCorpusThread(thread) {
        var titleTokens = tokenize(decodeHtmlEntities(thread.title || ''));
        var descTokens  = tokenize(decodeHtmlEntities(thread.desc  || ''));
        var unique = {};
        var i;
        for (i = 0; i < titleTokens.length; i++) unique[titleTokens[i]] = true;
        for (i = 0; i < descTokens.length;  i++) unique[descTokens[i]]  = true;

        corpusDocCount++;
        Object.keys(unique).forEach(function (tok) {
            docFreq[tok] = (docFreq[tok] || 0) + 1;
        });
    }

    function getTokenIdf(token) {
        if (corpusDocCount <= 1) return 1;
        var df = docFreq[token] || 1;
        return 0.35 + Math.log(1 + corpusDocCount / df);
    }

    function countAdjacentTitleMatches(titleTokens) {
        if (queryTokens.length < 2 || titleTokens.length < 2) return 0;
        var phraseBonus = 0;
        for (var i = 0; i < queryTokens.length - 1; i++) {
            var a = queryTokens[i];
            var b = queryTokens[i + 1];
            for (var j = 0; j < titleTokens.length - 1; j++) {
                if (titleTokens[j] === a && titleTokens[j + 1] === b) {
                    phraseBonus += 0.25;
                    break;
                }
            }
        }
        return phraseBonus;
    }

    function scoreCandidate(thread) {
        if (!queryTokens.length) return null;

        var titleTokens = tokenize(decodeHtmlEntities(thread.title || ''));
        var descTokens  = tokenize(decodeHtmlEntities(thread.desc  || ''));

        var titleSet = {}, descSet = {}, i;
        for (i = 0; i < titleTokens.length; i++) titleSet[titleTokens[i]] = true;
        for (i = 0; i < descTokens.length;  i++) descSet[descTokens[i]]  = true;

        var hits = 0;
        var weightedHits = 0;
        var maxPossibleWeight = 0;

        for (i = 0; i < queryTokens.length; i++) {
            var q = queryTokens[i];
            var idf = getTokenIdf(q);
            maxPossibleWeight += idf * 1.5;

            if (titleSet[q]) {
                hits++;
                weightedHits += idf * 1.5;
            } else if (descSet[q]) {
                hits++;
                weightedHits += idf * 1.0;
            }
        }

        if (!hits || hits < effectiveMinHits) return null;

        var coverage = hits / queryTokens.length;
        var ratio = maxPossibleWeight > 0 ? (weightedHits / maxPossibleWeight) : 0;
        var bigramBonus = countAdjacentTitleMatches(titleTokens);

        return {
            thread: thread,
            score:  coverage * (1 + ratio) + bigramBonus
        };
    }

    function selectThreadsWithFallback(scoredCandidates) {
        var picked = [];
        var pickedIds = {};

        scoredCandidates.sort(function (a, b) { return b.score - a.score; });

        for (var i = 0; i < scoredCandidates.length && picked.length < CONFIG.limit; i++) {
            var t = scoredCandidates[i].thread;
            if (!t || !t.id || pickedIds[t.id]) continue;
            pickedIds[t.id] = true;
            picked.push(t);
        }

        if (picked.length < CONFIG.limit && rawCandidates.length > 0) {
            var shuffled = shuffleCopy(rawCandidates);
            for (var j = 0; j < shuffled.length && picked.length < CONFIG.limit; j++) {
                var fallbackThread = shuffled[j];
                if (!fallbackThread || !fallbackThread.id || pickedIds[fallbackThread.id]) continue;
                pickedIds[fallbackThread.id] = true;
                picked.push(fallbackThread);
            }
        }

        return picked;
    }

    /* ================================================================
       FETCH
       ================================================================ */
    var rawCandidates = [];
    var seen          = {};
    var hadError      = false;

    function fetchPage(offset) {
        var url = '/api.php?f=' + sectionId + '&st=' + offset + '&cookie=1';
        return fetch(url, { credentials: 'include' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }

    function consumePage(data) {
        var threads = (data.articles && data.articles.length)
            ? data.articles
            : (data.threads || []);
        for (var i = 0; i < threads.length; i++) {
            var t = threads[i];
            if (!t || !t.id || seen[t.id]) continue;
            seen[t.id] = true;
            recordCorpusThread(t);
            rawCandidates.push(t);
        }
    }

    function collect(onDone) {
        var page = 0;
        var totalPages = 1;
        var threadsSeen = 0;

        function step() {
            if (page >= CONFIG.maxPages) return onDone(threadsSeen);
            if (page > 0 && page >= totalPages) return onDone(threadsSeen);
            if (rawCandidates.length >= CONFIG.candidatePoolCap) return onDone(threadsSeen);

            fetchPage(page * CONFIG.pageSize)
                .then(function (data) {
                    if (!data || !data.info) {
                        hadError = true;
                        return onDone(threadsSeen);
                    }
                    totalPages = data.info.pages || 1;

                    var threads = (data.articles && data.articles.length)
                        ? data.articles
                        : (data.threads || []);
                    threadsSeen += threads.length;

                    consumePage(data);
                    page++;
                    step();
                })
                .catch(function () {
                    hadError = true;
                    onDone(threadsSeen);
                });
        }
        step();
    }

    function runCollectWithRetry(attempt) {
        var sectionAtStart = sectionId;

        collect(function (threadsSeen) {
            if (rawCandidates.length > 0) {
                var scored = [];
                for (var i = 0; i < rawCandidates.length; i++) {
                    var item = scoreCandidate(rawCandidates[i]);
                    if (item) scored.push(item);
                }
                finish(selectThreadsWithFallback(scored));
                return;
            }

            if (hadError) {
                finish([]);
                return;
            }

            if (attempt >= 1) {
                finish([]);
                return;
            }

            var fresh = getTopicContext();
            var sectionChanged = fresh && fresh.sectionId && fresh.sectionId !== sectionAtStart;
            var sectionSuspiciouslyEmpty = threadsSeen < 5;

            if (!sectionChanged && !sectionSuspiciouslyEmpty) {
                finish([]);
                return;
            }

            if (sectionChanged) {
                sectionId = fresh.sectionId;
                if (CONFIG.debug) {
                    console.log('[SimilarTopics] section changed from',
                        sectionAtStart, 'to', sectionId, '— retrying');
                }
            } else if (CONFIG.debug) {
                console.log('[SimilarTopics] section returned', threadsSeen,
                    'threads — retrying (possible cold cache)');
            }

            rawCandidates.length = 0;
            corpusDocCount = 0;
            docFreq = {};
            seen = {};
            seen[topicId] = true;
            hadError = false;

            setTimeout(function () { runCollectWithRetry(attempt + 1); }, 800);
        });
    }

    async function finish(threads) {
        if (!threads || threads.length === 0) {
            renderEmpty(hadError);
            return;
        }

        await prefetchStarterUsers(threads);

        writeCache(threads);
        renderList(threads);
    }

    /* ================================================================
       CONTAINER
       ================================================================ */
    function findLastFooter() {
        var all = document.querySelectorAll('.footer');
        return all.length ? all[all.length - 1] : null;
    }

    function findInsertionPoint() {
        var editorEl = document.getElementById('modern-editor-fastreply');
        if (editorEl && editorEl.parentNode) {
            return { el: editorEl, position: 'afterend' };
        }

        var paginationEl = document.getElementById('modern-pagination');
        if (paginationEl && paginationEl.parentNode) {
            return { el: paginationEl, position: 'afterend' };
        }

        var footer = findLastFooter();
        if (footer && footer.parentNode) {
            return { el: footer, position: 'beforebegin' };
        }

        return null;
    }

    function injectContainer() {
        if (document.getElementById(CONFIG.containerId)) return;

        var html = '' +
            '<section id="' + CONFIG.containerId + '" class="similar-topics-section" aria-labelledby="similar-topics-title">' +
                '<header class="similar-topics-header">' +
                    '<h2 id="similar-topics-title" class="similar-topics-title">' +
                        '<i class="fa-regular fa-sparkles" aria-hidden="true"></i> Similar topics' +
                    '</h2>' +
                '</header>' +
                '<div class="similar-topics-list" role="list">' +
                    '<div class="similar-topics-loading">' +
                        '<i class="fa-regular fa-spinner fa-spin" aria-hidden="true"></i>' +
                        '<span>Finding similar topics…</span>' +
                    '</div>' +
                '</div>' +
            '</section>';

        var point = findInsertionPoint();
        if (point) {
            point.el.insertAdjacentHTML(point.position, html);
        } else {
            document.body.insertAdjacentHTML('beforeend', html);
        }
    }

    /* ================================================================
       RENDERING
       ================================================================ */
    function buildTopicCard(thread) {
        var start       = (thread.info && thread.info.start) ? thread.info.start : {};
        var starterId   = start.id   || 0;
        var starterName = decodeHtmlEntities(start.name || '') || 'Unknown';
        var titleText   = decodeHtmlEntities(thread.title  || '') || '(untitled)';
        var cardTopicId = thread.id;

        var user        = starterId ? userDataCache.get(starterId) : null;
        var groupClass  = getGroupClass(user);
        var avatarHtml  = generateAvatarHtml(user, starterName, starterId, CONFIG.avatarSize);
        var profileUrl  = starterId ? '/?act=Profile&MID=' + starterId : '#';
        var topicUrl    = '?t=' + cardTopicId;

        return (
            '<article class="latest-post-card similar-topic-card ' + groupClass + '" data-topic-id="' + cardTopicId + '" role="listitem">' +
                '<div class="latest-post-avatar">' +
                    '<a href="' + escapeHtml(profileUrl) + '" aria-label="View ' + escapeHtml(starterName) + '\'s profile" rel="nofollow">' +
                        avatarHtml +
                    '</a>' +
                '</div>' +
                '<div class="latest-post-content">' +
                    '<div class="latest-post-title">' +
                        '<a href="' + escapeHtml(topicUrl) + '">' + escapeHtml(titleText) + '</a>' +
                    '</div>' +
                    '<div class="latest-post-meta">' +
                        '<a href="' + escapeHtml(profileUrl) + '" class="latest-post-author" rel="nofollow">' + escapeHtml(starterName) + '</a>' +
                        '<button type="button" class="similar-topic-preview-toggle" ' +
                            'data-topic-id="' + cardTopicId + '" ' +
                            'aria-expanded="false" ' +
                            'aria-controls="similar-topic-preview-' + cardTopicId + '" ' +
                            'title="Show preview" aria-label="Show preview of this topic">' +
                            '<i class="fa-regular fa-eye" aria-hidden="true"></i>' +
                        '</button>' +
                    '</div>' +
                '</div>' +
                '<div id="similar-topic-preview-' + cardTopicId + '" class="similar-topic-preview" aria-hidden="true"></div>' +
            '</article>'
        );
    }

    function attachTopicTips(card, thread, user) {
        if (!card || !thread) return;

        var start = (thread.info && thread.info.start) ? thread.info.start : {};
        var mid = start.id || null;
        if (!mid) return;
        var username = decodeHtmlEntities(start.name || '') || 'Unknown';

        var tipData = {
            mid:        mid,
            username:   username,
            apiUser:    user || null,
            groupText:  (user && user.group && user.group.name) || 'Member',
            postCount:  (user && user.messages   != null) ? user.messages   : 0,
            reputation: (user && user.reputation != null) ? user.reputation : 0,
            isOnline:   !!(user && user.status === 'online')
        };

        var attempts = 0;
        function tryAttach() {
            var PM = window.ForumPostsModule;
            if (PM && typeof PM.attachProfileTip === 'function') {
                var avatarLink = card.querySelector('.latest-post-avatar a');
                if (avatarLink) PM.attachProfileTip(avatarLink, tipData);

                var authorLink = card.querySelector('.latest-post-author');
                if (authorLink) PM.attachProfileTip(authorLink, tipData);
                return;
            }
            if (++attempts < 25) setTimeout(tryAttach, 200);
        }
        tryAttach();
    }

    function renderList(threads) {
        var listEl = document.querySelector('#' + CONFIG.containerId + ' .similar-topics-list');
        if (!listEl) return;

        if (threads.length === 0) { renderEmpty(false); return; }

        var html = '';
        for (var i = 0; i < threads.length; i++) {
            html += buildTopicCard(threads[i]);
        }
        listEl.innerHTML = html;

        if (window.emojiReplacer && typeof window.emojiReplacer.replaceSync === 'function') {
            window.emojiReplacer.replaceSync(listEl);
        } else if (window.twemoji && typeof window.twemoji.parse === 'function') {
            window.twemoji.parse(listEl, {
                folder: 'svg', ext: '.svg',
                base: 'https://twemoji.maxcdn.com/v/latest/',
                className: 'twemoji', size: 'svg'
            });
        }

        threads.forEach(function (thread) {
            var card = listEl.querySelector(
                '.similar-topic-card[data-topic-id="' + thread.id + '"]'
            );
            if (!card) return;
            var start = (thread.info && thread.info.start) ? thread.info.start : {};
            var starterId = start.id || 0;
            var user = starterId ? userDataCache.get(starterId) : null;
            attachTopicTips(card, thread, user);
        });

        attachPreviewHandlers(listEl);
    }

    function renderEmpty(isError) {
        var listEl = document.querySelector('#' + CONFIG.containerId + ' .similar-topics-list');
        if (!listEl) return;

        if (isError) {
            listEl.innerHTML =
                '<div class="similar-topics-empty">' +
                    '<i class="fa-regular fa-circle-exclamation" aria-hidden="true"></i>' +
                    '<span>Could not load similar topics.</span>' +
                '</div>';
        } else {
            listEl.innerHTML =
                '<div class="similar-topics-empty">' +
                    '<i class="fa-regular fa-circle-info" aria-hidden="true"></i>' +
                    '<span>No similar topics found.</span>' +
                '</div>';
        }
    }

    /* ================================================================
       PREVIEW
       ================================================================ */
    function attachPreviewHandlers(root) {
        root.querySelectorAll('.similar-topic-preview-toggle').forEach(function (btn) {
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                togglePreview(btn);
            });
        });
    }

    async function togglePreview(btn) {
        var previewTopicId = btn.getAttribute('data-topic-id');
        var previewEl = document.getElementById('similar-topic-preview-' + previewTopicId);
        if (!previewEl) return;

        var isExpanded = btn.getAttribute('aria-expanded') === 'true';

        if (isExpanded) {
            previewEl.style.maxHeight = previewEl.scrollHeight + 'px';
            void previewEl.offsetHeight;
            previewEl.style.maxHeight = '0px';
            previewEl.setAttribute('aria-hidden', 'true');

            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('title', 'Show preview');
            btn.setAttribute('aria-label', 'Show preview of this topic');
            btn.setAttribute('data-tippy-content', '<div class="tip-plain">Show preview</div>');
            btn.innerHTML = '<i class="fa-regular fa-eye" aria-hidden="true"></i>';

            previewEl.addEventListener('transitionend', function onEnd(e) {
                if (e.propertyName !== 'max-height') return;
                previewEl.removeEventListener('transitionend', onEnd);
                previewEl.style.maxHeight = '';
            });
            return;
        }

        btn.setAttribute('aria-expanded', 'true');
        btn.setAttribute('title', 'Hide preview');
        btn.setAttribute('aria-label', 'Hide preview of this topic');
        btn.setAttribute('data-tippy-content', '<div class="tip-plain">Hide preview</div>');
        btn.innerHTML = '<i class="fa-regular fa-eye-slash" aria-hidden="true"></i>';
        previewEl.setAttribute('aria-hidden', 'false');

        if (previewEl.dataset.loaded === 'true') {
            animateOpen(previewEl);
            return;
        }

        previewEl.innerHTML =
            '<div class="similar-topic-preview-loading">' +
                '<i class="fa-regular fa-spinner fa-spin" aria-hidden="true"></i> Loading preview…' +
            '</div>';
        animateOpen(previewEl);

        try {
            var url = '/api.php?t=' + encodeURIComponent(previewTopicId) + '&cookie=1';
            var response = await fetch(url, { credentials: 'include' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            var data = await response.json();
            var first = data && data.messages && data.messages[0];

            if (!first || !first.content) {
                previewEl.innerHTML =
                    '<div class="similar-topic-preview-empty">' +
                        '<i class="fa-regular fa-circle-info" aria-hidden="true"></i> Preview not available.' +
                    '</div>';
                animateOpen(previewEl);
                previewEl.dataset.loaded = 'true';
                return;
            }

            var contentHtml = '';
            if (window.ForumPostsModule &&
                typeof window.ForumPostsModule.transformContentHtml === 'function') {
                contentHtml = window.ForumPostsModule.transformContentHtml(first.content);
            } else {
                var text = stripHtml(first.content).replace(/\s+/g, ' ').trim();
                contentHtml = '<p>' + escapeHtml(truncate(text, CONFIG.previewMaxChars)) + '</p>';
            }

            if (!contentHtml.trim()) {
                previewEl.innerHTML =
                    '<div class="similar-topic-preview-empty">' +
                        '<i class="fa-regular fa-circle-info" aria-hidden="true"></i> Preview not available.' +
                    '</div>';
                animateOpen(previewEl);
                previewEl.dataset.loaded = 'true';
                return;
            }

            var continueUrl = '?t=' + previewTopicId + '#entry' + first.id;

            previewEl.innerHTML =
                '<div class="modern-quote long-quote similar-topic-preview-quote">' +
                    '<div class="quote-header">' +
                        '<div class="quote-meta">' +
                            '<div class="quote-icon"><i class="fa-regular fa-eye" aria-hidden="true"></i></div>' +
                            '<div class="quote-info"><span class="quote-author">Preview</span></div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="quote-content">' + contentHtml + '</div>' +
                    '<button class="quote-expand-btn" type="button" aria-expanded="false" aria-label="Show full preview">' +
                        '<i class="fa-regular fa-angle-down" aria-hidden="true"></i> <span class="expand-text">Show more</span>' +
                    '</button>' +
                '</div>' +
                '<a href="' + escapeHtml(continueUrl) + '" class="similar-topic-continue">' +
                    'Continue reading <i class="fa-regular fa-arrow-right" aria-hidden="true"></i>' +
                '</a>';

            if (window.ForumPostsModule &&
                typeof window.ForumPostsModule.postProcessPreviewContent === 'function') {
                await window.ForumPostsModule.postProcessPreviewContent(previewEl);
            }
            animateOpen(previewEl);

            previewEl.dataset.loaded = 'true';
        } catch (e) {
            previewEl.innerHTML =
                '<div class="similar-topic-preview-empty">' +
                    '<i class="fa-regular fa-circle-exclamation" aria-hidden="true"></i> Could not load preview.' +
                '</div>';
            animateOpen(previewEl);
        }
    }

    function animateOpen(previewEl) {
        var target = previewEl.scrollHeight;
        var current = parseFloat(previewEl.style.maxHeight) || 0;

        if (Math.abs(current - target) < 1) {
            previewEl.style.maxHeight = 'none';
            return;
        }

        previewEl.style.maxHeight = target + 'px';

        var onEnd = function (e) {
            if (e.propertyName !== 'max-height') return;
            previewEl.removeEventListener('transitionend', onEnd);
            previewEl.style.maxHeight = 'none';
        };
        previewEl.addEventListener('transitionend', onEnd);
    }

    /* ================================================================
       LIFECYCLE
       ================================================================ */
    var _initRetryTimer = null;

    function initialize() {
        if (initialized) return Promise.resolve();

        if (CONFIG.firstPageOnly) {
            var params = new URLSearchParams(window.location.search);
            if (parseInt(params.get('st') || '0', 10) > 0) {
                initialized = true;
                return Promise.resolve();
            }
        }

        var ctx = getTopicContext();
        if (CONFIG.debug) console.log('[SimilarTopics] context:', ctx);

        var missing =
            !ctx ||
            !ctx.topicId ||
            !ctx.sectionId ||
            !ctx.title;

        if (missing) {
            if (!_initRetryTimer) {
                _initRetryTimer = setTimeout(function () {
                    _initRetryTimer = null;
                    initialize();
                }, 250);
            }
            return Promise.resolve();
        }

        initialized = true;
        if (_initRetryTimer) {
            clearTimeout(_initRetryTimer);
            _initRetryTimer = null;
        }

        if (CONFIG.blacklist.length &&
            (CONFIG.blacklist.indexOf(ctx.sectionId) !== -1 ||
             CONFIG.blacklist.indexOf(String(ctx.sectionId)) !== -1)) return Promise.resolve();
        if (CONFIG.whitelist.length &&
            CONFIG.whitelist.indexOf(ctx.sectionId) === -1 &&
            CONFIG.whitelist.indexOf(String(ctx.sectionId)) === -1) return Promise.resolve();

        topicId   = ctx.topicId;
        sectionId = ctx.sectionId;
        domain    = document.domain;

        queryTokens = tokenize(ctx.title);

        effectiveMinHits = (queryTokens.length > CONFIG.minHits)
            ? CONFIG.minHits
            : Math.max(1, queryTokens.length - 1);

        cacheKey = CONFIG.cachePrefix + topicId;

        injectContainer();

        var cached = readCache();
        if (cached) {
            prefetchStarterUsers(cached).then(function () {
                renderList(cached);
            });
            return Promise.resolve();
        }

        rawCandidates.length = 0;
        corpusDocCount = 0;
        docFreq = {};
        seen = {};
        seen[topicId] = true;
        hadError = false;

        runCollectWithRetry(0);
        return Promise.resolve();
    }

    function reset() {
        initialized = false;
        if (_initRetryTimer) {
            clearTimeout(_initRetryTimer);
            _initRetryTimer = null;
        }
        topicId          = null;
        sectionId        = null;
        domain           = '';
        queryTokens      = [];
        effectiveMinHits = 0;
        cacheKey         = null;
        rawCandidates.length = 0;
        corpusDocCount   = 0;
        docFreq          = {};
        seen             = {};
        hadError         = false;
        userDataCache.clear();
        var root = document.getElementById(CONFIG.containerId);
        if (root) root.remove();
    }

    return {
        initialize: initialize,
        reset:      reset,
        name:       'similar-topics',
        dependencies: []
    };
})();

if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', function (e) {
        if (!e.persisted) return;
        if (document.body.id !== 'topic') return;
        SimilarTopicsModule.reset();
        SimilarTopicsModule.initialize();
    });
}
