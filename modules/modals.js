// modals
// ==UserScript==
// @name         Modern Modals for ForumFree (Likes + Report)
// @namespace    http://tampermonkey.net/
// @version      7.9
// @description  Replaces old likes popup, report modal, and admin report-notify modal – uses ForumCoreObserver exclusively. Added group classes to like items.
// @author       You
// @match        *://*.forumfree.it/*
// @match        *://*.forumcommunity.net/*
// @grant        none
// ==/UserScript==

var ModalsModule = (function() {
    'use strict';

    // ===== USER TIMING: mark start =====
    if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('modals-start');
    }
    // ====================================

    // ========== STATE (Likes) ==========
    var currentModal = null;
    var currentLegacyModal = null;
    var closeCooldown = false;
    var cooldownTimer = null;
    var processingModal = false;
    var triggerElement = null;
    var previousActiveElement = null;
    var focusableElements = [];
    var firstFocusable = null;
    var lastFocusable = null;
    var isDialogPolyfilled = false;

    // ========== STATE (Report - user) ==========
    var currentReportModal = null;
    var currentLegacyReportModal = null;
    var reportProcessing = false;
    var reportTriggerElement = null;
    var reportFocusable = [];
    var reportFirstFocusable = null;
    var reportLastFocusable = null;
    var reportCloseCooldown = false;

    // ========== STATE (Report Notify - admin) ==========
    var currentReportNotifyModal = null;
    var currentLegacyReportNotifyModal = null;
    var reportNotifyProcessing = false;
    var reportNotifyTriggerElement = null;
    var reportNotifyFocusable = [];
    var reportNotifyFirstFocusable = null;
    var reportNotifyLastFocusable = null;
    var reportNotifyCloseCooldown = false;

    // ========== CONFIGURATION ==========
    var WESERV_CONFIG = {
        cdn: 'https://images.weserv.nl/',
        cache: '1y',
        quality: 90,
        avatarWidth: 48,
        avatarHeight: 48
    };

    var AVATAR_COLORS = [
        '059669', '10B981', '34D399', '6EE7B7', 'A7F3D0',
        '0D9488', '14B8A6', '2DD4BF', '5EEAD4', '99F6E4',
        '3B82F6', '60A5FA', '93C5FD', '2563EB', '1D4ED8',
        '6366F1', '818CF8', 'A5B4FC', '4F46E5', '4338CA',
        '8B5CF6', 'A78BFA', 'C4B5FD', '7C3AED', '6D28D9',
        'D97706', 'F59E0B', 'FBBF24', 'FCD34D', 'B45309',
        '64748B', '94A3B8', 'CBD5E1', '475569', '334155'
    ];

    var userProfileLinks = new Map();

    // ========== HELPERS ==========
    function sanitizeGroupName(groupName) {
        if (!groupName) return 'unknown';
        return groupName.toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function getColorFromNickname(nickname, userId) {
        var hash = 0;
        var str = nickname || userId || 'user';
        for (var i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        var colorIndex = Math.abs(hash) % AVATAR_COLORS.length;
        return AVATAR_COLORS[colorIndex];
    }

    function parseDateFromTitle(title) {
        if (!title) return null;
        title = title.replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?:(\d+)/i, '$1:$2 $3');
        var hasMeridiem = /[ap]m/i.test(title);
        var nums = title.match(/\d+/g);
        if (!nums || nums.length < 3) return null;
        var year, month, day, hour, minute;
        if (hasMeridiem) {
            month = parseInt(nums[0], 10) - 1;
            day   = parseInt(nums[1], 10);
            year  = parseInt(nums[2], 10);
            hour  = parseInt(nums[3] || 0, 10);
            minute = parseInt(nums[4] || 0, 10);
            var isPM = /pm/i.test(title);
            if (isPM && hour < 12) hour += 12;
            if (!isPM && hour === 12) hour = 0;
        } else {
            day   = parseInt(nums[0], 10);
            month = parseInt(nums[1], 10) - 1;
            year  = parseInt(nums[2], 10);
            hour  = parseInt(nums[3] || 0, 10);
            minute = parseInt(nums[4] || 0, 10);
        }
        return new Date(year, month, day, hour, minute);
    }

    function getRelativeTimeString(date) {
        if (!date || isNaN(date.getTime())) return 'Unknown';
        var now = new Date();
        var diff = (date - now);
        var absDiff = Math.abs(diff) / 1000;
        var rtf = new Intl.RelativeTimeFormat(document.documentElement.lang || 'en', { numeric: 'auto' });
        if (absDiff < 60) return rtf.format(Math.floor(diff / 1000), 'second');
        if (absDiff < 3600) return rtf.format(Math.floor(diff / 60000), 'minute');
        if (absDiff < 86400) return rtf.format(Math.floor(diff / 3600000), 'hour');
        if (absDiff < 2592000) {
            var days = Math.floor(absDiff / 86400);
            return rtf.format(-days, 'day');
        }
        if (absDiff < 31536000) {
            var months = Math.floor(absDiff / 2592000);
            return rtf.format(-months, 'month');
        }
        var years = Math.floor(absDiff / 31536000);
        return rtf.format(-years, 'year');
    }

    function italianTimeToLocalDate(dateStr) {
        var parts = dateStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
        if (!parts) return null;
        var day = parseInt(parts[1], 10);
        var month = parseInt(parts[2], 10) - 1;
        var year = parseInt(parts[3], 10);
        var hour = parseInt(parts[4], 10);
        var minute = parseInt(parts[5], 10);

        function getLastSundayUtc(y, m) {
            var lastDay = new Date(Date.UTC(y, m+1, 0)).getUTCDate();
            for (var d = lastDay; d >= 1; d--) {
                var test = new Date(Date.UTC(y, m, d));
                if (test.getUTCDay() === 0) return d;
            }
            return 0;
        }

        function isItalianDST(y, m, d) {
            var lastSunMar = getLastSundayUtc(y, 2);
            var lastSunOct = getLastSundayUtc(y, 9);
            var dateUtc = new Date(Date.UTC(y, m, d));
            var time = dateUtc.getTime();
            var startDST = new Date(Date.UTC(y, 2, lastSunMar, 1)).getTime();
            var endDST   = new Date(Date.UTC(y, 9, lastSunOct, 1)).getTime();
            return time >= startDST && time < endDST;
        }

        var isDST = isItalianDST(year, month, day);
        var italianOffsetMinutes = isDST ? -120 : -60;
        var pseudoUtc = Date.UTC(year, month, day, hour, minute);
        var realUtcMs = pseudoUtc + (italianOffsetMinutes * 60 * 1000);
        return new Date(realUtcMs);
    }

    // ========== AVATAR HANDLING ==========
    function isValidAvatarUrl(url) {
        if (!url || typeof url !== 'string') return false;
        var trimmed = url.trim();
        if (!/^(https?:)?\/\//i.test(trimmed)) return false;
        if (trimmed === 'http' || trimmed === 'https' || trimmed === '//') return false;
        return true;
    }

    function optimizeImageUrl(url, width, height) {
        if (!isValidAvatarUrl(url)) return { url: url, quality: null, format: null, isGif: false };
        var lowerUrl = url.toLowerCase();
        if (lowerUrl.indexOf('weserv.nl') !== -1 || lowerUrl.indexOf('data:') === 0) {
            return { url: url, quality: null, format: null, isGif: false };
        }
        var targetWidth = width || WESERV_CONFIG.avatarWidth;
        var targetHeight = height || WESERV_CONFIG.avatarHeight;
        var isGif = (lowerUrl.indexOf('.gif') !== -1 || /\.gif($|\?|#)/i.test(lowerUrl));
        var outputFormat = 'webp';
        var quality = WESERV_CONFIG.quality;
        var encodedUrl = encodeURIComponent(url);
        var optimizedUrl = WESERV_CONFIG.cdn + '?url=' + encodedUrl +
            '&output=' + outputFormat +
            '&maxage=' + WESERV_CONFIG.cache +
            '&q=' + quality +
            '&w=' + targetWidth +
            '&h=' + targetHeight +
            '&fit=cover' +
            '&a=attention' +
            '&il';
        if (isGif) optimizedUrl += '&n=-1&lossless=true';
        return {
            url: optimizedUrl,
            quality: quality,
            format: outputFormat,
            isGif: isGif,
            width: targetWidth,
            height: targetHeight
        };
    }

    function getAvatarData(user, username, userId) {
        if (user && user.avatar && isValidAvatarUrl(user.avatar)) {
            var avatarUrl = user.avatar;
            if (avatarUrl.startsWith('//')) avatarUrl = 'https:' + avatarUrl;
            if (avatarUrl.startsWith('http://') && window.location.protocol === 'https:')
                avatarUrl = avatarUrl.replace('http://', 'https://');
            var optimized = optimizeImageUrl(avatarUrl, WESERV_CONFIG.avatarWidth, WESERV_CONFIG.avatarHeight);
            if (optimized && optimized.url) return { type: 'img', url: optimized.url };
        }
        var initial = username ? username.charAt(0).toUpperCase() : '?';
        if (!initial.match(/[A-Z0-9]/i)) initial = '?';
        var bgColor = getColorFromNickname(username, userId);
        return { type: 'initial', initial: initial, bgColor: bgColor };
    }

    function storeProfileLinks(legacyModal) {
    if (!legacyModal) return;   // ← new: direct-fetch path passes null
    var userLinks = legacyModal.querySelectorAll('.users li a');
    for (var i = 0; i < userLinks.length; i++) {
        var link = userLinks[i];
        var match = link.href.match(/MID=(\d+)/);
        if (match) userProfileLinks.set(match[1], link.href);
    }
}

    function navigateToProfile(userId) {
    if (!userId) return;
    var profileUrl = userProfileLinks.get(userId);
    if (!profileUrl) {
        // Direct-fetch path never opened the legacy overlay, so the
        // map wasn't populated. Build the canonical profile URL.
        profileUrl = '/?act=Profile&MID=' + userId;
    }
    window.location.href = profileUrl;
}

    function clickOriginalCloseButton(legacyModal) {
        if (!legacyModal) return;
        var closeButton = legacyModal.querySelector('a.close');
        if (closeButton) {
            var clickEvent = document.createEvent('MouseEvents');
            clickEvent.initEvent('click', true, true);
            closeButton.dispatchEvent(clickEvent);
        }
    }

    function extractUserIdsFromLegacyModal(legacyModal) {
        var userIds = [];
        var userLinks = legacyModal.querySelectorAll('.users a[href*="MID="], .points_pos');
        for (var i = 0; i < userLinks.length; i++) {
            var link = userLinks[i];
            var match = link.href ? link.href.match(/MID=(\d+)/) : null;
            if (match && userIds.indexOf(match[1]) === -1) userIds.push(match[1]);
        }
        return userIds;
    }

    async function fetchUsersFromApi(userIds) {
        if (!userIds || userIds.length === 0) return [];
        // Shared cache + batching: ids asked for together become one
        // /api.php?mid=a,b,c request, and anything already known is reused.
        if (globalThis.ForumApiCache && typeof globalThis.ForumApiCache.getUser === 'function') {
            try {
                var found = await Promise.all(userIds.map(function (id) {
                    return globalThis.ForumApiCache.getUser(id);
                }));
                return found.filter(Boolean);
            } catch (error) { /* fall through to the direct request */ }
        }
        try {
            var response = await fetch('/api.php?mid=' + userIds.join(','));
            var data = await response.json();
            var users = [];
            for (var key in data) {
                if (data.hasOwnProperty(key) && key.indexOf('m') === 0 && data[key].id) {
                    users.push(data[key]);
                }
            }
            return users;
        } catch (error) {
            console.error('[Modern Modals] API Error:', error);
            return [];
        }
    }

    // Fetches the legacy overlay HTML for a post's likers and parses out
// the MIDs. Replaces the "click count → legacy overlay opens → scrape
// DOM → close overlay" chain with a single fetch + DOMParser pass.
// Same data, no jQuery, no animation timing.
async function fetchLikersFromOverlay(pid) {
    var postEl = document.getElementById('ee' + pid);
    if (!postEl) return [];

    var pointsPos = postEl.querySelector('.points .points_pos');
    var overlayLink = pointsPos ? pointsPos.closest('a[rel="#overlay"]') : null;
    if (!overlayLink) return [];

    var baseHref = overlayLink.getAttribute('href');
    if (!baseHref) return [];

    var allIds = [];
    var seen = {};
    var pageSize = 15;
    var maxPages = 20;

    for (var page = 0; page < maxPages; page++) {
        var url = baseHref + (baseHref.indexOf('?') === -1 ? '?' : '&') + 'popup=1';
        if (page > 0) url += '&st=' + (page * pageSize);

        var r;
        try {
            r = await fetch(url, { credentials: 'include' });
        } catch (e) {
            break;
        }
        if (!r.ok) break;

        var html = await r.text();
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var links = doc.querySelectorAll('ol.users a[href*="MID="]');

        var added = 0;
        links.forEach(function (a) {
            var href = a.getAttribute('href') || '';
            var m = href.match(/MID=(\d+)/);
            var id = m ? m[1] : null;
            if (!id) {
                // ForumFree stamps the MID into the class as `user<MID>`
                // too — catches relative/rewritten hrefs.
                var cls = (a.className || '').match(/\buser(\d+)\b/);
                if (cls) id = cls[1];
            }
            if (id && !seen[id]) {
                seen[id] = true;
                allIds.push(id);
                added++;
            }
        });

        // Stop when a page returns no new likers OR when the page
        // returned fewer than pageSize items (last page). This makes
        // the loop robust even if the server uses a different
        // pagination param than `st` — the worst case is that
        // `st=N` is ignored, page N matches page 1, added === 0,
        // and we stop cleanly with whatever page 1 gave us.
        if (added === 0 || links.length < pageSize) break;
    }

    return allIds;
}
    var _openLikesModalPending = false;

// Public entry point for the likes modal. Replaces the observer ->
// legacy-overlay -> scrape chain with a direct call from posts.js's
// click handler.
async function openLikesModal(pid, triggerEl) {
    if (!pid) return;
    if (currentModal || _openLikesModalPending) return;

    _openLikesModalPending = true;
    var userIds;
    try {
        userIds = await fetchLikersFromOverlay(pid);
    } finally {
        _openLikesModalPending = false;
    }

    if (!userIds || userIds.length === 0) return;
    showModernModal(userIds, null, triggerEl || document.activeElement);
}

    // ========== REPORTING API (ffp.) ==========
    // Same endpoint script 51 (the "Reporting System" forum add-on) posts to.
    // We only use act=Notify here — reading the report list for enrichment.
    // Never touches act=Report; the user-facing report flow lives in
    // report.js, which submits act=Report directly to the same endpoint.
    function getReportingEndpoint() {
        var m = location.hostname.match(/(forumfree|blogfree|forumcommunity)\.(it|net)$/);
        return m ? 'https://ffp.' + m[0] + '/php7/reporting/reporting.php' : null;
    }

    function getReportCookie() {
        var m = document.cookie.match(/(?:^|;\s*)ffp_auth=([^;]+)/);
        return m ? m[1] : null;
    }

    function setReportCookie(value) {
        try {
            document.cookie = 'ffp_auth=' + value +
                '; path=/; max-age=14400; Secure; SameSite=Lax';
        } catch (_) {}
    }

    async function fetchNotifyFromApi() {
        var endpoint = getReportingEndpoint();
        if (!endpoint) return [];
        var cookie = getReportCookie();
        var body = new URLSearchParams({
            act: 'Notify',
            domain: location.hostname
        });
        if (cookie) body.set('auth_personal', cookie);

        try {
            var r = await fetch(endpoint, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body
            });
            if (!r.ok) return [];
            var data = await r.json();
            if (data && data.ffp_auth) setReportCookie(data.ffp_auth);
            return Array.isArray(data && data.notify) ? data.notify : [];
        } catch (e) {
            console.warn('[Modern Modals] Notify API fetch failed:', e);
            return [];
        }
    }

    // Enriches rendered .report-item elements with the reporter's group,
    // so their avatar border picks up --group-<slug> via the CSS rules in
    // modern-forum.css. Runs after the modal has mounted (fire-and-forget)
    // so the modal opens immediately; group class fades in ~200ms later.
    async function enrichReportItems(container) {
        if (!container) return;

        var apiReports = await fetchNotifyFromApi();
        if (!apiReports.length) return;

        var apiByReportId = new Map();
        for (var i = 0; i < apiReports.length; i++) {
            var n = apiReports[i];
            if (n && n.id) apiByReportId.set(String(n.id), n);
        }

        var uidSet = new Set();
        var reportToUid = new Map();
        var items = container.querySelectorAll('.report-item[data-report-id]');
        for (var j = 0; j < items.length; j++) {
            var rid = items[j].getAttribute('data-report-id');
            var api = apiByReportId.get(String(rid));
            if (api && api.FFUid) {
                reportToUid.set(String(rid), String(api.FFUid));
                uidSet.add(String(api.FFUid));
            }
        }
        if (!uidSet.size) return;

        var users = await fetchUsersFromApi(Array.from(uidSet));
        var userMap = new Map();
        for (var k = 0; k < users.length; k++) {
            userMap.set(String(users[k].id), users[k]);
        }

        for (var l = 0; l < items.length; l++) {
            var itemEl = items[l];
            var itemRid = itemEl.getAttribute('data-report-id');
            var itemUid = reportToUid.get(String(itemRid));
            if (!itemUid) continue;
            var user = userMap.get(itemUid);
            if (!user) continue;

            // Use the same role derivation the likes modal uses, so founders
            // are detected here too (group.class / group.bodyclass / group.name).
            // Passing user.group.name directly was the bug — "Administrator"
            // wins before the founder markers get checked.
            var roleInfo = getUserRoleInfo(user);
            if (roleInfo && roleInfo.groupNameForClass) {
                itemEl.classList.add('group-' + sanitizeGroupName(roleInfo.groupNameForClass));
            }

            // Second-chance avatar fix: if the initial render fell back
            // to an initial-avatar for some reason (empty scrape, broken
            // weserv URL), a good ?mid= response can replace it here.
            var avatarDiv = itemEl.querySelector('.report-avatar');
            if (avatarDiv && !avatarDiv.querySelector('img') && user.avatar) {
                var opt = optimizeImageUrl(user.avatar, 48, 48);
                var src = (opt && opt.url) ? opt.url : user.avatar;
                avatarDiv.innerHTML = '<img src="' + escapeHtml(src) +
                    '" alt="Avatar" width="48" height="48">';
            }
        }
    }

    function getUserRoleInfo(user) {
    if (user.banned === 1) {
        return { class: 'role-banned', text: 'Banned', groupNameForClass: 'banned' };
    }

    if (user.group) {
        var groupName = (user.group.name      || '').toLowerCase();
        var groupCls  = (user.group.class     || '').toLowerCase();
        var groupBody = (user.group.bodyclass || '').toLowerCase();
        var all       = groupName + ' ' + groupCls + ' ' + groupBody;

        // ── Founder — most specific ─────────────────────────────
        if (all.indexOf('founder') !== -1) {
            return { class: 'role-founder', text: 'Founder', groupNameForClass: 'founder' };
        }

        // ── Global Moderator — BEFORE admin ─────────────────────
        // Ported from similar-topics.js getGroupClass(). Two reasons
        // it must precede admin:
        //   (a) on some forums group id 1 is the global-mod group,
        //       not admin. So `groupId === 1` is not a safe admin
        //       signal and must never be used.
        //   (b) a demoted user keeps stale `class: "admin"` or
        //       `bodyclass: "admin_sez"` tokens while the group name
        //       says "Global Moderator". Word-boundary matching on
        //       "global" + "mod" catches the current role first.
        var isGlobal = /\bglobal\b/.test(all)
                    || all.indexOf('globalmod') !== -1
                    || /\bgmod\b/.test(all);
        var isMod    = /\bmod(erator)?s?\b/.test(all)
                    || /\bmoderat/.test(all)       // Italian "moderatore"
                    || all.indexOf('globalmod') !== -1;
        if (isGlobal && isMod) {
            return { class: 'role-global-mod', text: 'Global Mod', groupNameForClass: 'global-moderator' };
        }

        // ── Administrator — word boundaries matter ──────────────
        // `/\badmin(istrator)?s?\b/` will NOT match `admin_sez`,
        // because `_` is a word char so there is no `\b` after
        // "admin". That's what stops section-admin flags from
        // promoting a global mod to full admin.
        if (/\badmin(istrator)?s?\b/.test(all) || all.indexOf('amministrat') !== -1) {
            return { class: 'role-administrator', text: 'Administrator', groupNameForClass: 'administrator' };
        }

        // ── Moderator — plain ───────────────────────────────────
        if (isMod) {
            return { class: 'role-moderator', text: 'Moderator', groupNameForClass: 'moderator' };
        }

        // ── Developer ───────────────────────────────────────────
        if (all.indexOf('developer') !== -1) {
            return { class: 'role-developer', text: 'Developer', groupNameForClass: 'developer' };
        }

        // ── Game dev ────────────────────────────────────────────
        if (all.indexOf('game dev') !== -1 || all.indexOf('game_dev') !== -1) {
            return { class: 'role-game-dev', text: 'Game Dev', groupNameForClass: 'game-dev' };
        }

        // ── Fan ─────────────────────────────────────────────────
        if (/\bfan(s)?\b/.test(all)) {
            return { class: 'role-fan', text: 'Fan', groupNameForClass: 'fan' };
        }

        // ── Premium ─────────────────────────────────────────────
        if (all.indexOf('premium') !== -1) {
            return { class: 'role-premium', text: 'Premium', groupNameForClass: 'premium' };
        }

        // ── VIP ─────────────────────────────────────────────────
        if (all.indexOf('vip') !== -1) {
            return { class: 'role-vip', text: 'VIP', groupNameForClass: 'vip' };
        }

        return {
            class: 'role-member',
            text: user.group.name || 'Member',
            groupNameForClass: user.group.name || 'member'
        };
    }

    // ── Fallback: permission flags (no group object) ────────────
    if (user.permission) {
        if (user.permission.founder === 1)     return { class: 'role-founder', text: 'Founder', groupNameForClass: 'founder' };
        if (user.permission.admin === 1)       return { class: 'role-administrator', text: 'Administrator', groupNameForClass: 'administrator' };
        if (user.permission.global_mod === 1)  return { class: 'role-global-mod', text: 'Global Mod', groupNameForClass: 'global-moderator' };
        if (user.permission.mod_sez === 1)     return { class: 'role-moderator', text: 'Moderator', groupNameForClass: 'moderator' };
    }
    return { class: 'role-member', text: 'Member', groupNameForClass: 'member' };
}

    function formatNumber(num) {
        if (!num && num !== 0) return '0';
        return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/[&<>"]/g, function(m) {
            if (m === '&') return '&amp;';
            if (m === '<') return '&lt;';
            if (m === '>') return '&gt;';
            if (m === '"') return '&quot;';
            return m;
        });
    }

    function getCurrentTime() {
        var now = new Date();
        var hours = now.getHours().toString().padStart(2, '0');
        var minutes = now.getMinutes().toString().padStart(2, '0');
        return hours + ':' + minutes;
    }

    // ========== SCROLLBAR UTILITIES ==========
    function getScrollbarWidth() {
        var scrollDiv = document.createElement('div');
        scrollDiv.className = 'modal-scrollbar-measure';
        document.body.appendChild(scrollDiv);
        var scrollbarWidth = scrollDiv.offsetWidth - scrollDiv.clientWidth;
        document.body.removeChild(scrollDiv);
        return scrollbarWidth;
    }

    var scrollbarWidth = 0;
    function lockBodyScroll() {
        scrollbarWidth = getScrollbarWidth();
        document.body.style.overflow = 'hidden';
        document.body.style.paddingRight = scrollbarWidth + 'px';
        document.body.classList.add('modal-open');
    }
    function unlockBodyScroll() {
        document.body.style.overflow = '';
        document.body.style.paddingRight = '';
        document.body.classList.remove('modal-open');
    }

    // ========== FOCUS TRAP ==========
    function getFocusableElements(modalElement) {
        var selectors = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
        var elements = modalElement.querySelectorAll(selectors);
        return Array.prototype.filter.call(elements, function(el) {
            return !el.hasAttribute('disabled') && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        });
    }

    function trapFocus(e, focusableList, first, last) {
        if (e.key !== 'Tab') return;
        if (!focusableList.length) {
            e.preventDefault();
            return;
        }
        if (e.shiftKey) {
            if (document.activeElement === first) {
                e.preventDefault();
                last.focus();
            }
        } else {
            if (document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    }

    // ========== LIKES MODAL ==========
    function setLikesFocusTrap(modalElement) {
        focusableElements = getFocusableElements(modalElement);
        if (focusableElements.length) {
            firstFocusable = focusableElements[0];
            lastFocusable = focusableElements[focusableElements.length - 1];
            firstFocusable.focus();
        } else {
            modalElement.setAttribute('tabindex', '-1');
            modalElement.focus();
        }
        document.addEventListener('keydown', function(e) { trapFocus(e, focusableElements, firstFocusable, lastFocusable); });
    }

    function announceToScreenReader(message) {
        var liveRegion = document.querySelector('.modal-live-region');
        if (!liveRegion) {
            liveRegion = document.createElement('div');
            liveRegion.className = 'modal-live-region';
            liveRegion.setAttribute('aria-live', 'polite');
            liveRegion.setAttribute('aria-atomic', 'true');
            document.body.appendChild(liveRegion);
        }
        liveRegion.textContent = message;
        setTimeout(function() { if (liveRegion.textContent === message) liveRegion.textContent = ''; }, 3000);
    }

    function closeCustomModal(legacyModal, skipOriginalClose) {
        if (currentModal) {
            unlockBodyScroll();
            document.removeEventListener('keydown', trapFocus);
            var dialog = currentModal.querySelector('.modern-likes-modal');
            if (dialog && dialog.close && typeof dialog.close === 'function' && !isDialogPolyfilled) {
                dialog.close();
            }
            currentModal.remove();
            currentModal = null;
        }
        if (legacyModal && !skipOriginalClose && !closeCooldown) {
            clickOriginalCloseButton(legacyModal);
            closeCooldown = true;
            if (cooldownTimer) clearTimeout(cooldownTimer);
            cooldownTimer = setTimeout(function() { closeCooldown = false; }, 500);
        }
        currentLegacyModal = null;
        processingModal = false;
        if (triggerElement && triggerElement.focus) triggerElement.focus();
        triggerElement = null;
    }

    function createModalStructure(userIds, legacyModal) {
        var overlay = document.createElement('div');
        overlay.className = 'modern-modal-overlay';
        var modal = document.createElement('div');
        modal.className = 'modern-likes-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'modal-title');
        modal.setAttribute('aria-describedby', 'modal-description');

        var currentTime = getCurrentTime();
        modal.innerHTML =
            '<div class="modern-modal-header">' +
                '<div class="modern-modal-title">' +
                    '<i class="fa-regular fa-thumbs-up" aria-hidden="true"></i>' +
                    '<h3 id="modal-title">Liked by</h3>' +
                    '<span class="modal-like-count" aria-live="polite">' + userIds.length + '</span>' +
                '</div>' +
                '<button class="modern-modal-close" aria-label="Close modal">' +
                    '<i class="fa-regular fa-xmark" aria-hidden="true"></i>' +
                '</button>' +
            '</div>' +
            '<div id="modal-description" class="screen-reader-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);border:0">List of users who liked this post</div>' +
            '<div class="modern-likes-list" aria-live="polite" aria-busy="true">' +
                '<div class="modern-loading">' +
                    '<i class="fa-regular fa-spinner fa-pulse" aria-hidden="true"></i>' +
                    '<p>Loading user data...</p>' +
                '</div>' +
            '</div>' +
            '<div class="modern-modal-footer">' +
                '<i class="fa-regular fa-clock" aria-hidden="true"></i> ' + currentTime + ' · post feedback' +
            '</div>';

        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        return { overlay: overlay, modal: modal };
    }

    async function showModernModal(userIds, legacyModal, triggerEl) {
        if (closeCooldown || processingModal) return;
        processingModal = true;

        triggerElement = triggerEl || document.activeElement;
        previousActiveElement = document.activeElement;

        storeProfileLinks(legacyModal);

        if (currentModal) {
            closeCustomModal(legacyModal, true);
        }

        currentLegacyModal = legacyModal;

        var structures = createModalStructure(userIds, legacyModal);
        var overlay = structures.overlay;
        var modal = structures.modal;
        currentModal = overlay;

        lockBodyScroll();
        setLikesFocusTrap(modal);

        var closeBtn = modal.querySelector('.modern-modal-close');
        closeBtn.addEventListener('click', function() { closeCustomModal(legacyModal, false); });
        overlay.addEventListener('click', function(e) { if (e.target === overlay) closeCustomModal(legacyModal, false); });
        var escHandler = function(e) { if (e.key === 'Escape') { closeCustomModal(legacyModal, false); document.removeEventListener('keydown', escHandler); } };
        document.addEventListener('keydown', escHandler);

        var likesList = modal.querySelector('.modern-likes-list');
        var countSpan = modal.querySelector('.modal-like-count');

        announceToScreenReader('Loading users who liked this post');

        try {
            var users = await fetchUsersFromApi(userIds);
            likesList.removeAttribute('aria-busy');
            if (!users || users.length === 0) {
                likesList.innerHTML = '<div class="modern-empty"><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i><p>No user data available</p></div>';
                announceToScreenReader('No user data available');
                processingModal = false;
                return;
            }

            var sortedUsers = users.slice().sort(function(a, b) {
                var aIsStaff = (a.permission && (a.permission.founder || a.permission.admin || a.permission.global_mod));
                var bIsStaff = (b.permission && (b.permission.founder || b.permission.admin || b.permission.global_mod));
                if (aIsStaff && !bIsStaff) return -1;
                if (!aIsStaff && bIsStaff) return 1;
                return (b.reputation || 0) - (a.reputation || 0);
            });

            var itemsHtml = '';
            for (var i = 0; i < sortedUsers.length; i++) {
                var user = sortedUsers[i];
                var roleInfo = getUserRoleInfo(user);
                var avatarData = getAvatarData(user, user.nickname, user.id);
                var statusText = user.status || 'offline';
                var statusClass = user.status === 'online' ? 'online' : (user.status === 'idle' ? 'idle' : (user.status === 'dnd' ? 'dnd' : 'offline'));
                var escapedNickname = escapeHtml(user.nickname);

                var groupRaw = (user.group && user.group.name) ? user.group.name : roleInfo.text;
                var groupNameForClass = roleInfo.groupNameForClass;
                var groupClass = 'group-' + sanitizeGroupName(groupNameForClass || groupRaw);

                if (avatarData.type === 'img') {
                    itemsHtml +=
                        '<div class="modern-like-item ' + groupClass + '" data-user-id="' + user.id + '" tabindex="0" role="button" aria-label="View profile of ' + escapedNickname + '">' +
                            '<div class="modern-like-avatar-wrapper">' +
                                '<img class="modern-like-avatar" src="' + avatarData.url + '" alt="Avatar of ' + escapedNickname + '" loading="lazy" decoding="async" width="48" height="48">' +
                                '<span class="modern-status-dot ' + statusClass + '" role="img" data-status="' + statusText + '" aria-label="User is ' + statusText + '"></span>' +
                            '</div>' +
                            '<div class="modern-like-info" data-user-id="' + user.id + '">' +
                                '<div class="modern-like-name-row">' +
                                    '<span class="modern-like-name" data-user-id="' + user.id + '">' + escapedNickname + '</span>' +
                                    '<span class="modern-role-badge ' + roleInfo.class + '">' + escapeHtml(roleInfo.text) + '</span>' +
                                '</div>' +
                                '<div class="modern-like-stats">' +
                                    '<span><i class="fa-regular fa-message" aria-hidden="true"></i> ' + formatNumber(user.messages) + ' posts</span>' +
                                    '<span><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i> ' + formatNumber(user.reputation) + ' rep</span>' +
                                '</div>' +
                            '</div>' +
                        '</div>';
                } else {
                    itemsHtml +=
                        '<div class="modern-like-item ' + groupClass + '" data-user-id="' + user.id + '" tabindex="0" role="button" aria-label="View profile of ' + escapedNickname + '">' +
                            '<div class="modern-like-avatar-wrapper">' +
                                '<div class="modal-initial-avatar" style="background-color: #' + avatarData.bgColor + ';">' + escapeHtml(avatarData.initial) + '</div>' +
                                '<span class="modern-status-dot ' + statusClass + '" role="img" data-status="' + statusText + '" aria-label="User is ' + statusText + '"></span>' +
                            '</div>' +
                            '<div class="modern-like-info" data-user-id="' + user.id + '">' +
                                '<div class="modern-like-name-row">' +
                                    '<span class="modern-like-name" data-user-id="' + user.id + '">' + escapedNickname + '</span>' +
                                    '<span class="modern-role-badge ' + roleInfo.class + '">' + escapeHtml(roleInfo.text) + '</span>' +
                                '</div>' +
                                '<div class="modern-like-stats">' +
                                    '<span><i class="fa-regular fa-message" aria-hidden="true"></i> ' + formatNumber(user.messages) + ' posts</span>' +
                                    '<span><i class="fa-regular fa-thumbs-up" aria-hidden="true"></i> ' + formatNumber(user.reputation) + ' rep</span>' +
                                '</div>' +
                            '</div>' +
                        '</div>';
                }
            }
            likesList.innerHTML = itemsHtml;
            countSpan.textContent = sortedUsers.length;
            announceToScreenReader('Loaded ' + sortedUsers.length + ' users');

            var clickableElements = likesList.querySelectorAll('.modern-like-item, .modern-like-avatar, .modern-like-info, .modern-like-name');
            for (var i = 0; i < clickableElements.length; i++) {
                var element = clickableElements[i];
                var uid = element.getAttribute('data-user-id');
                if (uid) {
                    element.addEventListener('click', function(e) {
                        e.stopPropagation();
                        var uid2 = this.getAttribute('data-user-id');
                        if (uid2) navigateToProfile(uid2);
                    });
                    element.addEventListener('keydown', function(e) {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            var uid2 = this.getAttribute('data-user-id');
                            if (uid2) navigateToProfile(uid2);
                        }
                    });
                }
            }
            document.removeEventListener('keydown', trapFocus);
            setLikesFocusTrap(modal);
        } catch (error) {
            console.error('[Modern Modals] Error:', error);
            likesList.innerHTML = '<div class="modern-empty"><i class="fa-regular fa-circle-exclamation" aria-hidden="true"></i><p>Error loading user data.</p></div>';
            announceToScreenReader('Error loading user data');
        }
        processingModal = false;
    }

    // ========== USER REPORT MODAL ==========
    function autoGrowTextarea(textarea) {
        if (!textarea) return;
        textarea.style.height = 'auto';
        textarea.style.height = textarea.scrollHeight + 'px';
    }

    function closeModernReportModal(legacyModal, skipOriginalClose) {
        if (currentReportModal) {
            unlockBodyScroll();
            document.removeEventListener('keydown', reportTrapHandler);
            currentReportModal.remove();
            currentReportModal = null;
        }
        if (legacyModal && !skipOriginalClose && !reportCloseCooldown) {
            var closeLink = legacyModal.querySelector('a.close-modal, a.close');
            if (closeLink) {
                var clickEv = document.createEvent('MouseEvents');
                clickEv.initEvent('click', true, true);
                closeLink.dispatchEvent(clickEv);
            }
            reportCloseCooldown = true;
            setTimeout(function() { reportCloseCooldown = false; }, 500);
        }
        currentLegacyReportModal = null;
        reportProcessing = false;
        if (reportTriggerElement && reportTriggerElement.focus) reportTriggerElement.focus();
        reportTriggerElement = null;
    }

    var reportTrapHandler = function(e) {
        if (e.key !== 'Tab') return;
        if (!reportFocusable.length) {
            e.preventDefault();
            return;
        }
        if (e.shiftKey) {
            if (document.activeElement === reportFirstFocusable) {
                e.preventDefault();
                reportLastFocusable.focus();
            }
        } else {
            if (document.activeElement === reportLastFocusable) {
                e.preventDefault();
                reportFirstFocusable.focus();
            }
        }
    };

    function setReportFocusTrap(container) {
        reportFocusable = getFocusableElements(container);
        if (reportFocusable.length) {
            reportFirstFocusable = reportFocusable[0];
            reportLastFocusable = reportFocusable[reportFocusable.length - 1];
            reportFirstFocusable.focus();
        } else {
            container.setAttribute('tabindex', '-1');
            container.focus();
        }
        document.addEventListener('keydown', reportTrapHandler);
    }

    function createReportModalStructure(legacyModal) {
        var postLink = legacyModal.querySelector('.modal-title a');
        var postHref = postLink ? postLink.getAttribute('href') : '#';
        var postNumberMatch = postHref.match(/p=(\d+)/);
        var postId = postNumberMatch ? postNumberMatch[1] : 'unknown';
        var nicknameSpan = legacyModal.querySelector('.nickname');
        var nickname = nicknameSpan ? nicknameSpan.textContent.trim() : 'Unknown user';

        var overlay = document.createElement('div');
        overlay.className = 'modern-report-overlay';
        var container = document.createElement('div');
        container.className = 'modern-report-container';
        container.setAttribute('role', 'dialog');
        container.setAttribute('aria-modal', 'true');
        container.setAttribute('aria-labelledby', 'reportModalTitle');
        container.setAttribute('aria-describedby', 'reportModalDesc');

        container.innerHTML =
            '<div class="report-modal-header">' +
                '<div class="report-modal-title">' +
                    '<i class="fa-regular fa-circle-exclamation" aria-hidden="true"></i>' +
                    '<h3 id="reportModalTitle">Report post</h3>' +
                '</div>' +
                '<button class="report-modal-close" aria-label="Close modal">' +
                    '<i class="fa-regular fa-xmark" aria-hidden="true"></i>' +
                '</button>' +
            '</div>' +
            '<div class="report-modal-content">' +
                '<div class="report-context">' +
                    '<div class="report-intro">' +
                        '<i class="fa-regular fa-user-pen" aria-hidden="true"></i> You are reporting the post of:' +
                    '</div>' +
                    '<div class="reported-nickname">' + escapeHtml(nickname) + '</div>' +
                    '<div class="post-ref-link clickable-post" data-post-url="' + escapeHtml(postHref) + '" role="link" tabindex="0">' +
                        '<i class="fa-regular fa-link" aria-hidden="true"></i> post #' + escapeHtml(postId) +
                    '</div>' +
                '</div>' +
                '<div class="report-field">' +
                    '<label for="reportReasonTextarea">' +
                        '<span><i class="fa-regular fa-message" aria-hidden="true"></i> Reason for report</span>' +
                        '<span class="counter-value" id="reportCharCounter">0/300</span>' +
                    '</label>' +
                    '<textarea id="reportReasonTextarea" class="report-textarea" rows="3" maxlength="300" placeholder="Write your report here… (minimum 5 characters)" aria-describedby="charHint"></textarea>' +
                    '<span id="charHint" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);border:0">Maximum 300 characters, minimum 5 characters required.</span>' +
                '</div>' +
            '</div>' +
            '<div class="report-modal-footer">' +
                '<div class="footer-note">' +
                    '<i class="fa-regular fa-circle-info" aria-hidden="true"></i> Once the report has been sent, it cannot be canceled.' +
                '</div>' +
                '<div class="action-buttons">' +
                    '<button class="btn-primary-filled" id="reportSendBtn">' +
                        '<i class="fa-regular fa-reply" aria-hidden="true"></i> Send Report' +
                    '</button>' +
                '</div>' +
            '</div>' +
            '<div id="reportModalDesc" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Dialog to report an inappropriate post. Fill in the reason and confirm sending. The action cannot be undone.</div>';

        overlay.appendChild(container);
        document.body.appendChild(overlay);
        return { overlay: overlay, container: container, postId: postId, nickname: nickname, postHref: postHref };
    }

    function showModernReportModal(legacyModal, triggerEl) {
        if (reportCloseCooldown || reportProcessing) return;
        reportProcessing = true;
        reportTriggerElement = triggerEl || document.activeElement;

        if (currentReportModal) closeModernReportModal(legacyModal, true);
        currentLegacyReportModal = legacyModal;

        var struct = createReportModalStructure(legacyModal);
        var overlay = struct.overlay;
        var container = struct.container;
        var postHref = struct.postHref;
        currentReportModal = overlay;

        lockBodyScroll();
        setReportFocusTrap(container);

        var closeBtn = container.querySelector('.report-modal-close');
        var sendBtn = container.querySelector('#reportSendBtn');
        var textarea = container.querySelector('#reportReasonTextarea');
        var counterSpan = container.querySelector('#reportCharCounter');
        var clickablePostDiv = container.querySelector('.clickable-post');

        if (clickablePostDiv && postHref && postHref !== '#') {
            function goToPost(e) {
                e.preventDefault();
                var targetUrl = postHref;
                if (targetUrl.startsWith('/')) {
                    targetUrl = window.location.origin + targetUrl;
                }
                window.location.href = targetUrl;
            }
            clickablePostDiv.addEventListener('click', goToPost);
            clickablePostDiv.addEventListener('keydown', function(e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    goToPost(e);
                }
            });
        }

        function updateCounter() {
            var len = textarea.value.length;
            var max = 300;
            counterSpan.textContent = len + '/' + max;
            counterSpan.classList.remove('warning', 'exceed');
            if (len > max) {
                counterSpan.classList.add('exceed');
                sendBtn.disabled = true;
            } else if (len > 240) {
                counterSpan.classList.add('warning');
                sendBtn.disabled = (len < 5);
            } else {
                sendBtn.disabled = (len < 5);
            }
            if (len > max) sendBtn.disabled = true;
            autoGrowTextarea(textarea);
        }

        if (textarea) {
            textarea.addEventListener('input', updateCounter);
            updateCounter();
            setTimeout(function() { textarea.focus(); }, 50);
        }

        var closeHandler = function() { closeModernReportModal(legacyModal, false); };
        closeBtn.addEventListener('click', closeHandler);
        overlay.addEventListener('click', function(e) { if (e.target === overlay) closeHandler(); });

        var escHandler = function(e) { if (e.key === 'Escape') { closeHandler(); document.removeEventListener('keydown', escHandler); } };
        document.addEventListener('keydown', escHandler);

        sendBtn.addEventListener('click', function(e) {
            e.preventDefault();
            var reason = textarea ? textarea.value.trim() : '';
            if (reason.length < 5) {
                if (counterSpan) counterSpan.style.color = '#DC2626';
                textarea.style.borderColor = '#DC2626';
                setTimeout(function() {
                    if (textarea) textarea.style.borderColor = '';
                    if (counterSpan) counterSpan.style.color = '';
                }, 1200);
                announceToScreenReader('Report reason must be at least 5 characters');
                return;
            }
            if (reason.length > 300) {
                announceToScreenReader('Reason cannot exceed 300 characters');
                return;
            }
            var legacyTextarea = legacyModal.querySelector('textarea.textinput.report_textarea');
            if (legacyTextarea) legacyTextarea.value = reason;
            var legacySend = legacyModal.querySelector('input.report_send_button, .report_send_button');
            if (legacySend) {
                var clickEvent = document.createEvent('MouseEvents');
                clickEvent.initEvent('click', true, true);
                legacySend.dispatchEvent(clickEvent);
            }
            announceToScreenReader('Report sent. Thank you.');
            closeModernReportModal(legacyModal, false);
        });
    }

    // ========== ADMIN REPORT NOTIFY MODAL ==========
    function closeModernReportNotifyModal(legacyModal, skipOriginalClose) {
        if (currentReportNotifyModal) {
            unlockBodyScroll();
            document.removeEventListener('keydown', reportNotifyTrapHandler);
            currentReportNotifyModal.remove();
            currentReportNotifyModal = null;
        }
        if (legacyModal && !skipOriginalClose && !reportNotifyCloseCooldown) {
            var closeLink = legacyModal.querySelector('a.close-modal, a.close');
            if (closeLink) {
                var clickEv = document.createEvent('MouseEvents');
                clickEv.initEvent('click', true, true);
                closeLink.dispatchEvent(clickEv);
            }
            reportNotifyCloseCooldown = true;
            setTimeout(function() { reportNotifyCloseCooldown = false; }, 500);
        }
        currentLegacyReportNotifyModal = null;
        reportNotifyProcessing = false;
        if (reportNotifyTriggerElement && reportNotifyTriggerElement.focus) reportNotifyTriggerElement.focus();
        reportNotifyTriggerElement = null;
    }

    var reportNotifyTrapHandler = function(e) {
        if (e.key !== 'Tab') return;
        if (!reportNotifyFocusable.length) {
            e.preventDefault();
            return;
        }
        if (e.shiftKey) {
            if (document.activeElement === reportNotifyFirstFocusable) {
                e.preventDefault();
                reportNotifyLastFocusable.focus();
            }
        } else {
            if (document.activeElement === reportNotifyLastFocusable) {
                e.preventDefault();
                reportNotifyFirstFocusable.focus();
            }
        }
    };

    function setReportNotifyFocusTrap(container) {
        reportNotifyFocusable = getFocusableElements(container);
        if (reportNotifyFocusable.length) {
            reportNotifyFirstFocusable = reportNotifyFocusable[0];
            reportNotifyLastFocusable = reportNotifyFocusable[reportNotifyFocusable.length - 1];
            reportNotifyFirstFocusable.focus();
        } else {
            container.setAttribute('tabindex', '-1');
            container.focus();
        }
        document.addEventListener('keydown', reportNotifyTrapHandler);
    }

    function extractNotifyReports(legacyModal) {
        var reportRows = legacyModal.querySelectorAll('.report_row');
        var reports = [];
        for (var i = 0; i < reportRows.length; i++) {
            var row = reportRows[i];
            var avatarImg = row.querySelector('.avatar img');
            var avatarUrl = avatarImg ? avatarImg.src : '';
            var usernameElem = row.querySelector('b');
            var username = usernameElem ? usernameElem.textContent.trim() : 'Unknown';
            var reasonDiv = row.querySelector('.report');
            var reason = reasonDiv ? reasonDiv.textContent.trim() : '';
            var timeSmall = row.querySelector('.time small');
            var time = timeSmall ? timeSmall.textContent.trim() : '';
            var reportId = row.getAttribute('data-id') || '';
            var postLinkElem = row.querySelector('.content_row a[href*="p="]');
            var postUrl = postLinkElem ? postLinkElem.getAttribute('href') : '#';
            if (postUrl && postUrl !== '#') {
                if (postUrl.startsWith('/')) {
                    postUrl = window.location.origin + postUrl;
                }
            }
            reports.push({
                avatarUrl: avatarUrl,
                username: username,
                reason: reason,
                time: time,
                reportId: reportId,
                postUrl: postUrl
            });
        }
        return reports;
    }

    function getLegacySelectedGroups(legacyModal) {
        var select = legacyModal.querySelector('.select_reporting_group');
        if (!select) return [];
        var selected = [];
        for (var i = 0; i < select.options.length; i++) {
            if (select.options[i].selected) {
                selected.push(select.options[i].value);
            }
        }
        return selected;
    }

    function createReportNotifyModalStructure(legacyModal) {
        var reports = extractNotifyReports(legacyModal);
        var groupsSelectHtml = '';
        var legacySelect = legacyModal.querySelector('.select_reporting_group');
        if (legacySelect) {
            var optionsHtml = '';
            for (var i = 0; i < legacySelect.options.length; i++) {
                var opt = legacySelect.options[i];
                var selectedAttr = opt.selected ? ' selected' : '';
                optionsHtml += '<option value="' + escapeHtml(opt.value) + '"' + selectedAttr + '>' + escapeHtml(opt.text) + '</option>';
            }
            groupsSelectHtml = '<select multiple class="multi-select" size="4">' + optionsHtml + '</select>';
        }

        var reportsHtml = '';
        for (var i = 0; i < reports.length; i++) {
            var r = reports[i];

            // CRITICAL: pass the avatar URL scraped from the legacy .report_row.
            // The legacy DOM carries the reporter's actual avatar in an
            // <img>; passing null here was why -JuNioR- (and every other
            // reporter with an image avatar) fell through to the initial
            // fallback. Note: the group class cannot be derived from the
            // legacy DOM because script 51's row markup has no MID — the
            // group class is added later by enrichReportItems() via the
            // ffp. Notify API + /api.php?mid=.
            var avatarData = getAvatarData(
                r.avatarUrl ? { avatar: r.avatarUrl } : null,
                r.username,
                r.reportId
            );
            var avatarHtml = '';
            if (avatarData.type === 'img') {
                avatarHtml = '<img src="' + escapeHtml(avatarData.url) + '" alt="Avatar" width="48" height="48">';
            } else {
                avatarHtml = '<div class="modal-initial-avatar" style="background-color: #' + avatarData.bgColor + ';">' + escapeHtml(avatarData.initial) + '</div>';
            }
            var localDate = italianTimeToLocalDate(r.time);
            var relativeTime = localDate ? getRelativeTimeString(localDate) : r.time;
            var datetimeAttr = localDate ? localDate.toISOString() : '';
            var titleAttr = localDate ? localDate.toLocaleString() : r.time;

            reportsHtml +=
                '<div class="report-item" data-report-id="' + escapeHtml(r.reportId) + '" data-post-url="' + escapeHtml(r.postUrl) + '">' +
                    '<div class="report-avatar">' + avatarHtml + '</div>' +
                    '<div class="report-details">' +
                        '<div class="report-header">' +
                            '<span class="report-username">' + escapeHtml(r.username) + '</span>' +
                            '<span class="report-badge"><i class="fa-regular fa-circle-exclamation" aria-hidden="true"></i> reported a post</span>' +
                        '</div>' +
                        '<div class="report-reason">' + escapeHtml(r.reason) + '</div>' +
                        '<div class="report-time">' +
                            '<i class="fa-regular fa-clock" aria-hidden="true"></i> ' +
                            '<time datetime="' + datetimeAttr + '" title="' + escapeHtml(titleAttr) + '">' +
                                escapeHtml(relativeTime) +
                            '</time>' +
                        '</div>' +
                    '</div>' +
                    '<div class="report-actions">' +
                        '<button class="delete-report" data-report-id="' + escapeHtml(r.reportId) + '"><i class="fa-regular fa-trash-can" aria-hidden="true"></i> Delete</button>' +
                    '</div>' +
                '</div>';
        }

        var overlay = document.createElement('div');
        overlay.className = 'modern-report-notify-overlay';
        var container = document.createElement('div');
        container.className = 'modern-report-notify-container';
        container.setAttribute('role', 'dialog');
        container.setAttribute('aria-modal', 'true');
        container.setAttribute('aria-labelledby', 'notifyModalTitle');
        container.setAttribute('aria-describedby', 'notifyModalDesc');

        container.innerHTML =
            '<div class="notify-modal-header">' +
                '<div class="notify-modal-title">' +
                    '<i class="fa-regular fa-flag" aria-hidden="true"></i>' +
                    '<h3 id="notifyModalTitle">Reporting System</h3>' +
                '</div>' +
                '<button class="notify-modal-close" aria-label="Close modal">' +
                    '<i class="fa-regular fa-xmark" aria-hidden="true"></i>' +
                '</button>' +
            '</div>' +
            '<div class="notify-tabs">' +
                '<button class="tab-btn active" data-tab="reports" id="notifyTabReports"><i class="fa-regular fa-list" aria-hidden="true"></i> Reports</button>' +
                '<button class="tab-btn" data-tab="group" id="notifyTabGroup"><i class="fa-regular fa-users" aria-hidden="true"></i> Group Management</button>' +
            '</div>' +
            '<div class="notify-modal-content">' +
                '<div id="notifyReportsPanel" class="report-list">' + reportsHtml + '</div>' +
                '<div id="notifyGroupPanel" class="group-management-panel">' +
                    '<div class="group-selector">' +
                        '<label><i class="fa-regular fa-layer-group" aria-hidden="true"></i> Groups enabled to view reports</label>' +
                        '<small>Choose the groups to be enabled to view the reports (CTRL to select individual groups)</small>' +
                        groupsSelectHtml +
                        '<button class="save-groups-btn"><i class="fa-regular fa-floppy-disk" aria-hidden="true"></i> Save settings</button>' +
                    '</div>' +
                    '<div class="footer-note" style="font-size:0.7rem; padding:0.5rem 0;">' +
                        '<i class="fa-regular fa-circle-info" aria-hidden="true"></i> Remember: if you move a group in administration, update these settings.' +
                    '</div>' +
                '</div>' +
            '</div>' +
            '<div class="notify-modal-footer">' +
                '<i class="fa-regular fa-shield" aria-hidden="true"></i> Reported posts are visible to staff only' +
            '</div>' +
            // Fixed: was class="sr-only", which is not defined anywhere in the
            // stylesheet, so it rendered as visible italic text. Now uses the
            // same inline-style clipping the likes modal uses.
            '<div id="notifyModalDesc" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Admin panel for managing user reports and group permissions.</div>';

        overlay.appendChild(container);
        document.body.appendChild(overlay);
        return { overlay: overlay, container: container, reports: reports };
    }

    function showModernReportNotifyModal(legacyModal, triggerEl) {
        if (reportNotifyCloseCooldown || reportNotifyProcessing) return;
        reportNotifyProcessing = true;
        reportNotifyTriggerElement = triggerEl || document.activeElement;

        if (currentReportNotifyModal) closeModernReportNotifyModal(legacyModal, true);
        currentLegacyReportNotifyModal = legacyModal;

        var struct = createReportNotifyModalStructure(legacyModal);
        var overlay = struct.overlay;
        var container = struct.container;
        currentReportNotifyModal = overlay;

        lockBodyScroll();
        setReportNotifyFocusTrap(container);

        var closeBtn = container.querySelector('.notify-modal-close');
        var tabReports = container.querySelector('#notifyTabReports');
        var tabGroup = container.querySelector('#notifyTabGroup');
        var reportsPanel = container.querySelector('#notifyReportsPanel');
        var groupPanel = container.querySelector('#notifyGroupPanel');
        var saveGroupsBtn = container.querySelector('.save-groups-btn');
        var multiSelect = container.querySelector('.multi-select');

        function setActiveTab(active) {
            if (active === 'reports') {
                reportsPanel.style.display = 'flex';
                groupPanel.classList.remove('active');
                groupPanel.style.display = 'none';
                tabReports.classList.add('active');
                tabGroup.classList.remove('active');
            } else {
                reportsPanel.style.display = 'none';
                groupPanel.classList.add('active');
                groupPanel.style.display = 'flex';
                tabReports.classList.remove('active');
                tabGroup.classList.add('active');
            }
        }
        reportsPanel.style.display = 'flex';
        groupPanel.style.display = 'none';
        tabReports.classList.add('active');
        tabGroup.classList.remove('active');
        tabReports.addEventListener('click', function(e) { e.preventDefault(); setActiveTab('reports'); });
        tabGroup.addEventListener('click', function(e) { e.preventDefault(); setActiveTab('group'); });

        var reportItems = container.querySelectorAll('.report-item');
        for (var i = 0; i < reportItems.length; i++) {
            var item = reportItems[i];
            var postUrl = item.getAttribute('data-post-url');
            if (postUrl && postUrl !== '#') {
                var avatarDiv = item.querySelector('.report-avatar');
                var detailsDiv = item.querySelector('.report-details');
                (function(targetPostUrl, avatarEl, detailsEl) {
                    function goToPost(e) {
                        if (e.target.closest('.delete-report')) return;
                        e.preventDefault();
                        window.location.href = targetPostUrl;
                    }
                    avatarEl.style.cursor = 'pointer';
                    detailsEl.style.cursor = 'pointer';
                    avatarEl.addEventListener('click', goToPost);
                    detailsEl.addEventListener('click', goToPost);
                    avatarEl.setAttribute('tabindex', '0');
                    detailsEl.setAttribute('tabindex', '0');
                    avatarEl.setAttribute('role', 'link');
                    detailsEl.setAttribute('role', 'link');
                    avatarEl.setAttribute('aria-label', 'Go to reported post');
                    detailsEl.setAttribute('aria-label', 'Go to reported post');
                })(postUrl, avatarDiv, detailsDiv);
            }
        }

        var deleteBtns = container.querySelectorAll('.delete-report');
        for (var i = 0; i < deleteBtns.length; i++) {
            deleteBtns[i].addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                var reportId = this.getAttribute('data-report-id');
                var legacyDeleteBtn = legacyModal.querySelector('.report_row[data-id="' + reportId + '"] .delete');
                if (legacyDeleteBtn) {
                    var clickEv = document.createEvent('MouseEvents');
                    clickEv.initEvent('click', true, true);
                    legacyDeleteBtn.dispatchEvent(clickEv);
                }
                var reportItem = this.closest('.report-item');
                if (reportItem) reportItem.remove();
                announceToScreenReader('Report deleted');
            });
        }

        if (saveGroupsBtn) {
            saveGroupsBtn.addEventListener('click', function(e) {
                e.preventDefault();
                var selectedValues = [];
                if (multiSelect) {
                    for (var i = 0; i < multiSelect.options.length; i++) {
                        if (multiSelect.options[i].selected) {
                            selectedValues.push(multiSelect.options[i].value);
                        }
                    }
                }
                var legacySelect = legacyModal.querySelector('.select_reporting_group');
                if (legacySelect) {
                    for (var i = 0; i < legacySelect.options.length; i++) {
                        legacySelect.options[i].selected = (selectedValues.indexOf(legacySelect.options[i].value) !== -1);
                    }
                    var changeEvent = document.createEvent('HTMLEvents');
                    changeEvent.initEvent('change', true, true);
                    legacySelect.dispatchEvent(changeEvent);
                }
                announceToScreenReader('Group settings saved');
            });
        }

        var closeHandler = function() { closeModernReportNotifyModal(legacyModal, false); };
        closeBtn.addEventListener('click', closeHandler);
        overlay.addEventListener('click', function(e) { if (e.target === overlay) closeHandler(); });
        var escHandler = function(e) { if (e.key === 'Escape') { closeHandler(); document.removeEventListener('keydown', escHandler); } };
        document.addEventListener('keydown', escHandler);

        // Enrich report items asynchronously — adds group-<slug> so the
        // avatar border picks up --group-* via CSS. Fire-and-forget: the
        // modal is already visible with correct avatars (from the scrape);
        // this only upgrades border colour ~200ms later. Never blocks.
        enrichReportItems(container).catch(function(e) {
            console.warn('[Modern Modals] enrichReportItems failed:', e);
        });
    }

    // ========== INITIALIZATION ==========
    async function waitForForumObserver() {
        if (globalThis.forumObserver) return true;
        return new Promise((resolve) => {
            var handler = function() {
                window.removeEventListener('forum-observer-ready', handler);
                resolve(true);
            };
            window.addEventListener('forum-observer-ready', handler);
            setTimeout(function() {
                window.removeEventListener('forum-observer-ready', handler);
                console.warn('[Modals] ForumCoreObserver not ready after 5 seconds – modals will not be enhanced.');
                resolve(false);
            }, 5000);
        });
    }

    async function init() {
        var observerReady = await waitForForumObserver();
        if (!observerReady || !globalThis.forumObserver) {
            console.warn('[Modals] ForumCoreObserver missing – modern modals disabled.');
            return;
        }

        if (!document.querySelector('link[href*="font-awesome"], link[href*="fa.css"]')) {
            var faLink = document.createElement('link');
            faLink.rel = 'stylesheet';
            faLink.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta3/css/all.min.css';
            document.head.appendChild(faLink);
        }

        function getTriggerElement() { return document.activeElement; }

        globalThis.forumObserver.register({
            id: 'modern-likes-modal',
            selector: '.popup.pop_points, #overlay.pop_points',
            priority: 'high',
            reprocessOnStyle: true,
            callback: function(node) {
                if (node && node.style && node.style.display === 'block') {
                    var userIds = extractUserIdsFromLegacyModal(node);
                    if (userIds.length > 0 && !currentModal) {
                        showModernModal(userIds, node, getTriggerElement());
                    }
                }
            }
        });

        // reprocessOnStyle: true is required here. Script 51's legacy modal
        // starts with no inline display and gains display:block when the
        // reporter clicks the legacy button / the staffer opens the menu.
        // Without reprocessOnStyle, the observer marks the modal as
        // "processed" on the initial insert (when display is '') and then
        // skips the style mutation that actually makes it visible.
        globalThis.forumObserver.register({
            id: 'modern-report-modal',
            selector: '.ff-modal.modal.report-modal, .report-modal',
            priority: 'high',
            reprocessOnStyle: true,
            callback: function(node) {
                if (node && (node.style.display === 'inline-block' || node.style.display === 'block') && !currentReportModal) {
                    showModernReportModal(node, getTriggerElement());
                }
            }
        });
        globalThis.forumObserver.register({
            id: 'modern-report-notify-modal',
            selector: '.ff-modal.modal.report-modal-notify, .report-modal-notify',
            priority: 'high',
            reprocessOnStyle: true,
            callback: function(node) {
                if (node && (node.style.display === 'inline-block' || node.style.display === 'block') && !currentReportNotifyModal) {
                    showModernReportNotifyModal(node, getTriggerElement());
                }
            }
        });
        console.log('[Modern Modals] Registered with ForumCoreObserver (likes + report modals use reprocessOnStyle flag)');
    }

    var initialized = false;
    async function initialize() {
        if (initialized) return;
        await init();
        initialized = true;

        if (typeof performance !== 'undefined' && performance.mark) {
            performance.mark('modals-ready');
            try {
                performance.measure('modals-load-time', 'modals-start', 'modals-ready');
            } catch (e) {}
        }
    }

    return {
    initialize: initialize,
    openLikesModal: openLikesModal,
    name: 'modals',
    dependencies: ['forumObserver']
};
})();
