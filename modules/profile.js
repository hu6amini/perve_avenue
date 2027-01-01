// modules/profile.js
// Modern member profile — replaces the legacy tabbed table on body#profile.
//
// Data sources
//   API  (/api.php?mid=<id>, via ForumApiCache.getUser): nickname, avatar, group,
//        status, registration, lastActivity, messages, reputation, banned.
//   DOM  (the legacy .profile, kept in the page as a hidden data source): the
//        things the API does not expose — title, birthday, location, interests,
//        friends, signature, reaction counters.
//   Computed: posts per day.
//
// The legacy block stays in the DOM (hidden by CSS) because the ForumFree
// reactions plugin and the "add friend" form live inside it; the modern buttons
// click through to them instead of re-implementing them.
//
// Registered in forum-enhancer.js as `profile`, dependencies ['domUtils'].

var ProfileModule = (function (Utils) {
    'use strict';

    if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('profile-start');
    }

    var SLOT_ID = 'modern-profile';
    var API_WAIT_MS = 1200;     // never keep the (hidden-legacy) page blank longer than this
    var built = false;

    // =========================================================================
    // HELPERS
    // =========================================================================
    function esc(v) {
        if (Utils && typeof Utils.escapeHtml === 'function') return Utils.escapeHtml(v);
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function txt(el) {
        return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    }

    // "4974", "1,674", "1.674" -> integer
    function parseCount(str) {
        var m = String(str || '').match(/\d[\d.,]*/);
        if (!m) return 0;
        var n = parseInt(m[0].replace(/[.,]/g, ''), 10);
        return isNaN(n) ? 0 : n;
    }

    // "+5,076" / "-3" -> signed integer
    function parseSigned(str) {
        var s = String(str || '').replace(/[^\d+\-]/g, '');
        var n = parseInt(s, 10);
        return isNaN(n) ? 0 : n;
    }

    // The forum is moving to English as its only language: every label and every
    // date/number format on this page is English regardless of the page's lang.
    function lang() {
        return 'en';
    }

    function fmtNumber(n) {
        try { return new Intl.NumberFormat(lang()).format(n); } catch (e) { return String(n); }
    }

    function fmtSigned(n) {
        return (n > 0 ? '+' : '') + fmtNumber(n);
    }

    function fmtDate(date) {
        try { return new Intl.DateTimeFormat(lang(), { dateStyle: 'medium' }).format(date); }
        catch (e) { return date.toDateString(); }
    }

    function fmtDateTime(date) {
        try { return new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
        catch (e) { return date.toString(); }
    }

    function relativeTime(date, now) {
        var diff = (date.getTime() - (now == null ? Date.now() : now)) / 1000;
        var abs = Math.abs(diff);
        var units = [['year', 31536000], ['month', 2592000], ['week', 604800],
                     ['day', 86400], ['hour', 3600], ['minute', 60]];
        var rtf;
        try { rtf = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' }); }
        catch (e) { return fmtDate(date); }
        for (var i = 0; i < units.length; i++) {
            if (abs >= units[i][1]) return rtf.format(Math.round(diff / units[i][1]), units[i][0]);
        }
        return rtf.format(0, 'second');
    }

    function postsPerDay(messages, registrationIso, now) {
        var reg = new Date(registrationIso);
        if (isNaN(reg.getTime()) || !(messages >= 0)) return null;
        var days = Math.max(1, ((now == null ? Date.now() : now) - reg.getTime()) / 86400000);
        return Math.round((messages / days) * 10) / 10;
    }

    // Group colour token (maps to --group-<token> in the critical CSS). Group ids
    // differ between forums, so go by name / class, not by id.
    function groupToken(name, cls) {
        var n = String(name || '').toLowerCase();
        var all = n + ' ' + String(cls || '').toLowerCase();
        if (/founder/.test(all)) return 'founder';
        if (/global\s*mod/.test(n)) return 'global-moderator';
        if (/administrator|\badmin\b|amministratore/.test(all)) return 'administrator';
        if (/moderator|\bmod\b|moderatore/.test(all)) return 'moderator';
        if (/game\s*dev/.test(n)) return 'game-dev';
        if (/developer|\bdev\b/.test(n)) return 'developer';
        if (/\bfan\b/.test(n)) return 'fan';
        if (/guest|ospite/.test(all)) return 'guest';
        return 'member';
    }

    // The API returns text entity-encoded ("Mormont&trade;", "Maya&#039;s"). Decode
    // once, then escape on output like everything else. A <textarea> holds its
    // content as plain text, so decoding never creates elements.
    function decodeEntities(str) {
        if (str == null) return '';
        var s = String(str);
        if (s.indexOf('&') === -1) return s;
        var ta = document.createElement('textarea');
        ta.innerHTML = s;
        return ta.value;
    }

    function toPatesttSearchUrl(href) {
        if (!href) return '';
        return String(href).replace(
            /^(https?:\/\/)msg\.forumcommunity\.net(?=\/|\?|$)/i,
            '$1patestt.forumcommunity.net'
        );
    }

    // ---- Avatars: same logic and colours as the post cards (posts.js) --------
    // API avatar -> optimised image; no / default avatar -> a letter on a colour
    // hashed from the nickname, so a member looks identical in a post and here.
    var AVATAR_COLORS = [
  'B4532A','A8505A','8C3B4E','8E4A8B','7A4B8F','6B4E9B','6D5BB5','5B5F9A','4B63B8','3F6B8F',
  '2F6F9F','1F7A7A','2E7D5B','7A6A2B','87571F','9A4F2F','A0522D','B5483D','5B6B82','4A6A60'
];

    function colorFromNickname(nickname, userId) {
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
        var t = url.trim();
        if (!/^(https?:)?\/\//i.test(t)) return false;
        if (t === 'http' || t === 'https' || t === '//') return false;
        return true;
    }

    function isDefaultAvatarUrl(url) {
        return !!url && url.indexOf('style_images/default_avatar.png') !== -1;
    }

    function optimizeAvatarUrl(url, size) {
        var lower = url.toLowerCase();
        if (lower.indexOf('weserv.nl') !== -1 || lower.indexOf('data:') === 0) return url;
        var isGif = /\.gif($|\?|#)/i.test(lower);
        var out = 'https://images.weserv.nl/?url=' + encodeURIComponent(url) +
            '&output=webp&maxage=1y&q=80&w=' + size + '&h=' + size + '&fit=cover&a=attention&il';
        if (isGif) out += '&n=-1&lossless=true';
        return out;
    }

    // Returns { type: 'img', url } or { type: 'initial', initial, bgColor } — the
    // shape getUserAvatarData() returns in posts.js.
    function avatarData(url, name, mid, px) {
        if (url && isValidAvatarUrl(url) && !isDefaultAvatarUrl(url)) {
            var u = url;
            if (u.indexOf('//') === 0) u = 'https:' + u;
            if (u.indexOf('http://') === 0 && window.location.protocol === 'https:') u = u.replace('http://', 'https://');
            return { type: 'img', url: optimizeAvatarUrl(u, px) };
        }
        var initial = name ? String(name).charAt(0).toUpperCase() : '?';
        return {
            type: 'initial',
            initial: /[A-Z0-9]/i.test(initial) ? initial : '?',
            bgColor: colorFromNickname(name, mid)
        };
    }

    // ---- Birthday: the legacy text is in the forum language ("19 Novembro 1984",
    // "19 de noviembre de 1984", "19. November 1984"). Recognise the month in the
    // six languages the forum offers and print it in English.
    var MONTHS3 = {
        jan: 1, ene: 1, gen: 1, feb: 2, fev: 2, mar: 3, mrz: 3, apr: 4, abr: 4, avr: 4,
        may: 5, mai: 5, mag: 5, jun: 6, giu: 6, jul: 7, lug: 7, aug: 8, ago: 8, aou: 8,
        sep: 9, set: 9, oct: 10, okt: 10, ott: 10, out: 10, nov: 11, dec: 12, dez: 12, dic: 12
    };

    function monthFromWord(word) {
        var w = String(word || '').normalize('NFD').replace(/[\u0300-\u036f.]/g, '').toLowerCase();
        if (w.slice(0, 3) === 'jui') return w.slice(0, 4) === 'juil' ? 7 : 6;   // juin / juillet
        return MONTHS3[w.slice(0, 3)] || null;
    }

    function parseBirthday(text) {
        var s = String(text || '').trim();
        if (!s) return null;
        var nums = s.match(/\d+/g) || [];
        var words = s.match(/[A-Za-z\u00C0-\u024F]+\.?/g) || [];
        var day = null, year = null, month = null;
        nums.forEach(function (n) {
            if (n.length === 4 && year == null) year = parseInt(n, 10);
            else if (n.length <= 2 && day == null) day = parseInt(n, 10);
        });
        for (var i = 0; i < words.length && !month; i++) month = monthFromWord(words[i]);
        if (!day || !month || day > 31) return null;
        return { day: day, month: month, year: year };
    }

    function formatBirthday(text) {
        var b = parseBirthday(text);
        if (!b) return String(text || '').trim();       // unknown format: show it as written
        var d = new Date(Date.UTC(b.year || 2000, b.month - 1, b.day));   // leap year so Feb 29 works
        try {
            var opts = { day: 'numeric', month: 'long', timeZone: 'UTC' };
            if (b.year) opts.year = 'numeric';
            return new Intl.DateTimeFormat('en-US', opts).format(d);
        } catch (e) {
            return String(text).trim();
        }
    }

    // ---- Language: English name + Twemoji flag (never the ForumFree flag image) ----
    var LANG_FLAG = { en: 'gb', it: 'it', es: 'es', fr: 'fr', de: 'de', pt: 'pt' };
    var FLAG_LANG = { gb: 'en', it: 'it', es: 'es', fr: 'fr', de: 'de', pt: 'pt' };
    var LANG_NAMES = { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' };
    var TWEMOJI_SVG = 'https://twemoji.maxcdn.com/v/latest/svg/';

    function languageName(code) {
        if (!code) return '';
        try {
            var n = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
            if (n && n !== code) return n;
        } catch (e) { /* fall through */ }
        return LANG_NAMES[code] || String(code).toUpperCase();
    }

    // country code -> Twemoji file name: GB -> 1f1ec-1f1e7.svg (regional indicators)
    function flagFile(country) {
        var c = String(country || '').toUpperCase();
        if (!/^[A-Z]{2}$/.test(c)) return '';
        return c.split('').map(function (ch) { return (0x1F1E6 + ch.charCodeAt(0) - 65).toString(16); }).join('-') + '.svg';
    }

    function flagHtml(langCode) {
        var file = flagFile(LANG_FLAG[langCode]);
        if (!file) return '';
        return '<img class="twemoji" src="' + TWEMOJI_SVG + file + '" alt="" width="20" height="20" decoding="async" data-optimized="skipped"> ';
    }

    function icon(name) {
        return '<i class="fa-regular fa-' + name + '" aria-hidden="true"></i>';
    }

    function parseLegacyDate(dd) {
        if (!dd) return null;
        var t = dd.querySelector('time[datetime]');
        var d = t ? new Date(t.getAttribute('datetime')) : new Date(txt(dd));
        return isNaN(d.getTime()) ? null : d;
    }

    // Clone legacy nodes instead of re-serialising them: keeps the attributes the
    // other modules already set (optimised image URLs, sizes) and cannot execute
    // anything new. Ids are dropped so the page never has duplicates.
    function cloneInto(host, nodes) {
        nodes.forEach(function (n) {
            var c = n.cloneNode(true);
            if (c.removeAttribute) c.removeAttribute('id');
            if (c.querySelectorAll) {
                Array.prototype.forEach.call(c.querySelectorAll('[id]'), function (el) { el.removeAttribute('id'); });
            }
            host.appendChild(c);
        });
    }

    // =========================================================================
    // READ THE LEGACY PAGE
    // =========================================================================
    function legacyMenuLink(code) {
        return document.querySelector('.menuwrap a[href*="act=UserCP"][href*="CODE=' + code + '"]');
    }

    function readLegacy(root) {
        var wrap = root.closest('[class*="box_"]') || root.parentElement;
        var cls = wrap ? wrap.className : '';
        var midMatch = cls.match(/box_m(\d+)/);
        var mid = midMatch ? midMatch[1] : (new URLSearchParams(location.search).get('MID') || '');

        var groupSpan = root.querySelector('.profile-group dd span');
        var rep = root.querySelector('.profile-rep');
        var repLinks = rep ? rep.querySelectorAll('a[href]') : [];

        var friends = Array.prototype.map.call(root.querySelectorAll('.profile-friends dd > a'), function (a) {
            var href = a.getAttribute('href') || '';
            var m = href.match(/MID=(\d+)/);
            var img = a.querySelector('img');
            return {
                mid: m ? m[1] : '',
                href: href,
                name: img ? (img.getAttribute('title') || img.getAttribute('alt') || '') : '',
                img: img ? (img.getAttribute('data-original') || img.getAttribute('src') || '') : ''
            };
        });

        var langDd = root.querySelector('.profile-lang dd');

        return {
            mid: mid,
            isMine: /\bbox_mine\b/.test(cls),
            onlineClass: /\bbox_online\b/.test(cls),
            nick: txt(root.querySelector('.nick')),
            groupName: txt(groupSpan),
            groupClass: groupSpan ? groupSpan.className : '',
            titleNodes: (function () {
                var td = root.querySelector('.profile-title dd td');
                var dd = root.querySelector('.profile-title dd');
                var src = td || dd;
                return src ? Array.prototype.slice.call(src.childNodes) : [];
            })(),
            birthday: txt(root.querySelector('.profile-bday dd')),
            location: txt(root.querySelector('.profile-location dd')),
            langCode: (function () {
                var img = langDd ? langDd.querySelector('img') : null;
                var src = img ? (img.getAttribute('data-original') || img.getAttribute('src') || '') : '';
                var m = src.match(/flag-([a-z]{2})\.png/i);
                return m ? (FLAG_LANG[m[1].toLowerCase()] || '') : '';
            })(),
            interestsNodes: (function () {
                var dd = root.querySelector('.profile-interests dd');
                return dd ? Array.prototype.slice.call(dd.childNodes) : [];
            })(),
            signatureNodes: (function () {
                var it = root.querySelector('#tab4 .Item');
                return it ? Array.prototype.slice.call(it.childNodes) : [];
            })(),
            friends: friends,
            posts: parseCount(txt(root.querySelector('.profile-posts dd b'))),
            perDayDom: (function () {
                var m = txt(root.querySelector('.profile-posts small')).match(/(\d+(?:[.,]\d+)?)/);
                return m ? parseFloat(m[1].replace(',', '.')) : null;
            })(),
            reputation: parseSigned(txt(root.querySelector('.profile-rep dd a b'))),
            repGiven: parseCount(txt(root.querySelector('.profile-rep .given'))),
            repTakenHref: repLinks[0] ? repLinks[0].getAttribute('href') : '',
            repGivenHref: repLinks[1] ? repLinks[1].getAttribute('href') : '',
            joined: parseLegacyDate(root.querySelector('.profile-joined dd')),
            lastAction: parseLegacyDate(root.querySelector('.profile-lastaction dd')),
            reactionsReceived: parseCount(txt(root.querySelector('.st-emoji-profile-received a'))),
            reactionsSent: parseCount(txt(root.querySelector('.st-emoji-profile-sent a'))),
            hasReactions: !!root.querySelector('.st-emoji-profile-received a, .st-emoji-profile-sent a'),
            pmHref: (function () { var a = root.querySelector('.profile-mp a[href]'); return a ? a.getAttribute('href') : ''; })(),
            postsHref: (function () {
                var a = root.querySelector('a.member_posts[href]');
                return toPatesttSearchUrl(a ? a.getAttribute('href') : '');
            })(),
            topicsHref: (function () {
                var a = root.querySelector('.profile-search a[href]');
                return toPatesttSearchUrl(a ? a.getAttribute('href') : '');
            })(),
            canFriend: !!root.querySelector('form[name="addmem"]'),
            avatarEditHref: (function () { var a = root.querySelector('h2 > a[href*="UserCP"]'); return a ? a.getAttribute('href') : ''; })(),
            domAvatar: (function () {
                var img = root.querySelector('.avatar img');
                return img ? (img.getAttribute('data-original') || img.getAttribute('src') || '') : '';
            })()
        };
    }

    // =========================================================================
    // API
    // =========================================================================
    function loadUser(mid) {
        if (!mid) return Promise.resolve(null);
        var request;
        if (globalThis.ForumApiCache && typeof globalThis.ForumApiCache.getUser === 'function') {
            request = globalThis.ForumApiCache.getUser(mid);
        } else {
            request = fetch('/api.php?mid=' + encodeURIComponent(mid), { credentials: 'same-origin' })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (d) { return d && (d['m' + mid] || d.info) || null; })
                .catch(function () { return null; });
        }
        var timer;
        var timeout = new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, API_WAIT_MS); });
        return Promise.race([request, timeout]).then(function (u) { clearTimeout(timer); return u; });
    }

    // =========================================================================
    // RENDER
    // =========================================================================
    // px = image size to request (about 2x the displayed size for sharp screens)
    function avatarHtml(url, nick, cls, mid, px) {
        var a = avatarData(url, nick, mid, px || 120);
        if (a.type === 'img') {
            return '<span class="mp-avatar ' + (cls || '') + '"><img src="' + esc(a.url) + '" alt="" width="' + (px || 120) + '" height="' + (px || 120) + '" decoding="async"></span>';
        }
        return '<span class="mp-avatar mp-avatar--initial ' + (cls || '') + '" style="background-color: #' + a.bgColor + ';" aria-hidden="true">' + esc(a.initial) + '</span>';
    }

    function statCard(label, valueHtml, subHtml, extraCls) {
        return '<div class="mp-stat' + (extraCls ? ' ' + extraCls : '') + '">' +
            '<dt>' + esc(label) + '</dt>' +
            '<dd><span class="mp-stat-value">' + valueHtml + '</span>' +
            (subHtml ? '<span class="mp-stat-sub">' + subHtml + '</span>' : '') + '</dd></div>';
    }

    function aboutRow(label, valueHtml) {
        return '<div class="mp-row"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
    }

    function render(d, u) {
        var nick = (u && u.nickname) ? decodeEntities(u.nickname) : (d.nick || 'Member');
        var groupName = (u && u.group && u.group.name) ? decodeEntities(u.group.name) : (d.groupName || '');
        var groupCls = (u && u.group && u.group.class) || d.groupClass || '';
        var token = groupToken(groupName, groupCls);

        var status = (u && u.status) || (d.onlineClass ? 'online' : 'offline');
        var online = status === 'online';

        var lastActive = (u && u.lastActivity ? new Date(u.lastActivity) : d.lastAction);
        if (lastActive && isNaN(lastActive.getTime())) lastActive = d.lastAction;
        var joined = (u && u.registration ? new Date(u.registration) : d.joined);
        if (joined && isNaN(joined.getTime())) joined = d.joined;

        var posts = (u && typeof u.messages === 'number') ? u.messages : d.posts;
        var rep = (u && typeof u.reputation === 'number') ? u.reputation : d.reputation;
        var perDay = (u && u.registration) ? postsPerDay(posts, u.registration) : d.perDayDom;
        var banned = !!(u && Number(u.banned));

        var avatarUrl = (u && u.avatar) || d.domAvatar;

        var root = document.createElement('article');
        root.className = 'mp';
        root.id = 'modern-profile-card';
        root.setAttribute('data-group', token);
        root.setAttribute('data-status', online ? 'online' : 'offline');
        root.setAttribute('data-mid', d.mid);
        root.setAttribute('aria-labelledby', 'mp-name');

        // ---- actions ------------------------------------------------------
        var actions = [];
        if (d.isMine) {
            var editProfile = legacyMenuLink('01');
            var editAvatar = d.avatarEditHref || (legacyMenuLink('24') ? legacyMenuLink('24').getAttribute('href') : '');
            var editSig = legacyMenuLink('22');
            actions.push('<a class="mp-btn mp-btn--primary" href="' + esc(editProfile ? editProfile.getAttribute('href') : '/?act=UserCP&CODE=01') + '">' + icon('pen-to-square') + ' Edit profile</a>');
            if (editAvatar) actions.push('<a class="mp-btn" href="' + esc(editAvatar) + '">' + icon('image-portrait') + ' Avatar</a>');
            if (editSig) actions.push('<a class="mp-btn" href="' + esc(editSig.getAttribute('href')) + '">' + icon('signature') + ' Signature</a>');
        } else {
            if (d.pmHref) actions.push('<a class="mp-btn mp-btn--primary" href="' + esc(d.pmHref) + '" rel="nofollow">' + icon('envelope') + ' Message</a>');
            if (d.canFriend) actions.push('<button type="button" class="mp-btn" data-mp-bridge="friend">' + icon('user-plus') + ' Add friend</button>');
        }
        if (d.postsHref) actions.push('<a class="mp-btn" href="' + esc(d.postsHref) + '" rel="nofollow">' + icon('comments') + ' Posts</a>');
        if (d.topicsHref) actions.push('<a class="mp-btn" href="' + esc(d.topicsHref) + '" rel="nofollow">' + icon('folder-open') + ' Topics</a>');

        // ---- presence -----------------------------------------------------
        var presence = online
            ? 'Online now'
            : (lastActive ? 'Last seen ' + esc(relativeTime(lastActive)) : 'Offline');

        // ---- stats --------------------------------------------------------
        var stats = '';
        stats += statCard('Posts', esc(fmtNumber(posts)), perDay != null ? esc(fmtNumber(perDay)) + ' per day' : '');
        var repSub = '';
        if (d.repGivenHref) repSub = '<a href="' + esc(d.repGivenHref) + '" rel="nofollow">given ' + esc(fmtNumber(d.repGiven)) + '</a>';
        else if (d.repGiven) repSub = 'given ' + esc(fmtNumber(d.repGiven));
        var repVal = d.repTakenHref
            ? '<a href="' + esc(d.repTakenHref) + '" rel="nofollow">' + esc(fmtSigned(rep)) + '</a>'
            : esc(fmtSigned(rep));
        stats += statCard('Reputation', repVal, repSub);
        if (joined) {
            stats += statCard('Joined',
                '<time datetime="' + esc(joined.toISOString()) + '">' + esc(fmtDate(joined)) + '</time>',
                esc(relativeTime(joined)));
        }
        if (lastActive) {
            stats += statCard('Last active',
                '<time datetime="' + esc(lastActive.toISOString()) + '">' + esc(relativeTime(lastActive)) + '</time>',
                esc(fmtDateTime(lastActive)));
        }
        if (d.hasReactions) {
            stats += '<div class="mp-stat mp-stat--reactions"><dt>Reactions</dt><dd>' +
                '<button type="button" class="mp-chip-btn" data-mp-bridge="reactions-received" aria-label="Reactions received: ' + d.reactionsReceived + '">' +
                    icon('thumbs-up') + ' <span class="mp-stat-value">' + esc(fmtNumber(d.reactionsReceived)) + '</span><span class="mp-stat-sub">received</span></button>' +
                '<button type="button" class="mp-chip-btn" data-mp-bridge="reactions-sent" aria-label="Reactions sent: ' + d.reactionsSent + '">' +
                    icon('thumbs-up') + ' <span class="mp-stat-value">' + esc(fmtNumber(d.reactionsSent)) + '</span><span class="mp-stat-sub">sent</span></button>' +
                '</dd></div>';
        }

        // ---- about --------------------------------------------------------
        var about = '';
        if (d.birthday) about += aboutRow('Birthday', esc(formatBirthday(d.birthday)));
        if (d.location) about += aboutRow('Location', esc(d.location));
        var langCode = String((u && u.language) || d.langCode || '').toLowerCase();
        if (langCode) about += aboutRow('Language', flagHtml(langCode) + esc(languageName(langCode)));

        // ---- friends ------------------------------------------------------
        var friendsHtml = '';
        if (d.friends.length) {
            friendsHtml = '<ul class="mp-friends">' + d.friends.map(function (f) {
                var label = f.name || ('Member ' + f.mid);
                // No name in the page and no image: the letter and colour depend on the
                // real nickname, which only the API has — show a neutral circle until then
                // instead of a letter/colour that would change.
                var pending = !f.name && !isValidAvatarUrl(f.img);
                return '<li><a class="mp-friend" href="' + esc(f.href) + '" rel="nofollow" data-mid="' + esc(f.mid) + '">' +
                    (pending
                        ? '<span class="mp-avatar mp-avatar--sm mp-avatar--pending" aria-hidden="true"></span>'
                        : avatarHtml(f.img, label, 'mp-avatar--sm', f.mid, 120)) +
                    '<span class="mp-friend-name">' + esc(label) + '</span>' +
                    '<span class="mp-friend-status" aria-hidden="true"></span></a></li>';
            }).join('') + '</ul>';
        }

        // ---- assemble -----------------------------------------------------
        root.innerHTML =
            '<header class="mp-hero">' +
                '<div class="mp-avatar-wrap">' + avatarHtml(avatarUrl, nick, 'mp-avatar--lg', d.mid, 320) +
                    '<span class="mp-presence-dot" aria-hidden="true"></span></div>' +
                '<div class="mp-ident">' +
                    '<h1 class="mp-name" id="mp-name">' + esc(nick) + '</h1>' +
                    '<p class="mp-badges">' +
                        (groupName ? '<span class="mp-badge mp-badge--group">' + esc(groupName) + '</span>' : '') +
                        (banned ? '<span class="mp-badge mp-badge--banned">' + icon('ban') + ' Banned</span>' : '') +
                        (d.isMine ? '<span class="mp-badge">You</span>' : '') +
                    '</p>' +
                    '<div class="mp-title" data-slot="title"></div>' +
                    '<p class="mp-presence"><span class="mp-presence-text">' + presence + '</span></p>' +
                '</div>' +
                (actions.length ? '<div class="mp-actions">' + actions.join('') + '</div>' : '') +
            '</header>' +
            '<dl class="mp-stats" aria-label="Statistics">' + stats + '</dl>' +
            '<div class="mp-body">' +
                '<div class="mp-col mp-col--main">' +
                    (about ? '<section class="mp-card" aria-labelledby="mp-h-about"><div class="mp-card-title" role="heading" aria-level="2" id="mp-h-about">' + icon('circle-info') + ' About</div><dl class="mp-rows">' + about + '</dl></section>' : '') +
                    (d.interestsNodes.length ? '<section class="mp-card" aria-labelledby="mp-h-int"><div class="mp-card-title" role="heading" aria-level="2" id="mp-h-int">' + icon('star') + ' Interests</div><div class="mp-prose" data-slot="interests"></div></section>' : '') +
                    (d.signatureNodes.length ? '<section class="mp-card" aria-labelledby="mp-h-sig"><div class="mp-card-title" role="heading" aria-level="2" id="mp-h-sig">' + icon('signature') + ' Signature</div><div class="mp-prose" data-slot="signature"></div></section>' : '') +
                '</div>' +
                '<div class="mp-col mp-col--side">' +
                    (friendsHtml ? '<section class="mp-card" aria-labelledby="mp-h-fr"><div class="mp-card-title" role="heading" aria-level="2" id="mp-h-fr">' + icon('users') + ' Friends</div>' + friendsHtml + '</section>' : '') +
                '</div>' +
            '</div>';

        // cloned legacy rich content
        var slot;
        if ((slot = root.querySelector('[data-slot="title"]'))) { if (d.titleNodes.length) cloneInto(slot, d.titleNodes); else slot.remove(); }
        if ((slot = root.querySelector('[data-slot="interests"]'))) cloneInto(slot, d.interestsNodes);
        if ((slot = root.querySelector('[data-slot="signature"]'))) cloneInto(slot, d.signatureNodes);
        return root;
    }

    // Friends: names, avatars and online state come from the API in one batched
    // request (ForumApiCache.getUser coalesces the calls).
    function enrichFriends(root, d) {
        d.friends.forEach(function (f) {
            if (!f.mid) return;
            loadUser(f.mid).then(function (fu) {
                var el = root.querySelector('.mp-friend[data-mid="' + f.mid + '"]');
                if (!el) return;
                var holder = el.querySelector('.mp-avatar');
                var nameEl = el.querySelector('.mp-friend-name');
                var hasImg = !!(holder && holder.querySelector('img'));

                if (!fu) {
                    // API unavailable: settle the placeholder with what the page gave us
                    if (holder && holder.classList.contains('mp-avatar--pending')) {
                        holder.outerHTML = avatarHtml('', nameEl ? nameEl.textContent : '', 'mp-avatar--sm', f.mid, 120);
                    }
                    return;
                }

                var friendName = decodeEntities(fu.nickname);
                if (nameEl && friendName) nameEl.textContent = friendName;
                var name = friendName || (nameEl ? nameEl.textContent : '');

                // Avatar: the API image when it has a usable one; otherwise keep the page's
                // image; otherwise the posts-style letter from the REAL nickname (so the
                // colour matches the member's post cards).
                var apiAvatar = (isValidAvatarUrl(fu.avatar) && !isDefaultAvatarUrl(fu.avatar)) ? fu.avatar : '';
                if (holder && (apiAvatar || !hasImg)) {
                    holder.outerHTML = avatarHtml(apiAvatar, name, 'mp-avatar--sm', f.mid, 120);
                }

                el.setAttribute('data-status', fu.status === 'online' ? 'online' : 'offline');
                if (fu.group) el.setAttribute('data-group', groupToken(decodeEntities(fu.group.name), fu.group.class));
                if (fu.status === 'online') el.setAttribute('title', name + ' \u2014 online');
            });
        });
    }

    // =========================================================================
    // INTERACTION — click through to the legacy controls
    // =========================================================================
    function attachBridges(root, legacy) {
        root.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-mp-bridge]');
            if (!btn) return;
            e.preventDefault();
            var kind = btn.getAttribute('data-mp-bridge');
            var target = null;
            if (kind === 'friend') {
                var form = document.forms['addmem'] || legacy.querySelector('form[name="addmem"]');
                if (form) { form.submit(); return; }
            } else if (kind === 'reactions-received') {
                target = legacy.querySelector('.st-emoji-profile-received a');
            } else if (kind === 'reactions-sent') {
                target = legacy.querySelector('.st-emoji-profile-sent a');
            }
            if (target) target.click();
            else console.warn('[ProfileModule] Legacy control not found for', kind);
        });
    }

    // =========================================================================
    // MOUNT
    // =========================================================================
    function mount(el, legacyRoot) {
        var slot = document.getElementById(SLOT_ID);
        if (!slot) {
            var wrapper = document.getElementById('modern-forum-wrapper');
            if (wrapper) {
                slot = document.createElement('div');
                slot.id = SLOT_ID;
                slot.className = 'modern-profile';
                wrapper.appendChild(slot);
            }
        }
        if (slot) {
            slot.textContent = '';
            slot.appendChild(el);
            return;
        }
        var legacyWrap = legacyRoot.closest('[class*="box_"]') || legacyRoot;
        legacyWrap.parentNode.insertBefore(el, legacyWrap);
    }

    // =========================================================================
    // BUILD / LIFECYCLE
    // =========================================================================
    async function build() {
        if (built) return;
        var legacyRoot = document.querySelector('body#profile .profile');
        if (!legacyRoot) return;
        built = true;

        try {
            var data = readLegacy(legacyRoot);
            var user = await loadUser(data.mid);
            var card = render(data, user);
            mount(card, legacyRoot);
            attachBridges(card, legacyRoot);
            enrichFriends(card, data);

            // legacy twemoji pass for titles / signatures containing Unicode emoji
            try {
                if (window.emojiReplacer && typeof window.emojiReplacer.replaceSync === 'function') {
                    window.emojiReplacer.replaceSync(card);
                }
            } catch (e) { /* the observer path still covers it */ }

            if (typeof ForumEventBus !== 'undefined' && ForumEventBus.trigger) {
                try { ForumEventBus.trigger('profile:rendered', { mid: data.mid }); } catch (e) { /* ignore */ }
            }
            console.log('[ProfileModule] Profile rendered for MID', data.mid);
        } catch (err) {
            // Never leave the page empty: show the legacy block again.
            built = false;
            console.error('[ProfileModule] Render failed, showing legacy profile:', err);
            document.documentElement.classList.add('mp-fallback');
        }
    }

    function initialize() {
        if (!document.body || document.body.id !== 'profile') return;
        build();
        if (!built && globalThis.forumObserver && typeof globalThis.forumObserver.register === 'function') {
            try {
                globalThis.forumObserver.register({
                    id: 'profile-module',
                    selector: '.profile',
                    priority: 'high',
                    callback: build
                });
            } catch (e) { /* observer may already have this id */ }
        }

        if (typeof performance !== 'undefined' && performance.mark) {
            performance.mark('profile-ready');
            try { performance.measure('profile-load-time', 'profile-start', 'profile-ready'); } catch (e) { /* ignore */ }
        }
    }

    return {
        initialize: initialize,
        name: 'profile',
        dependencies: ['domUtils'],
        _internals: {
            parseCount: parseCount, parseSigned: parseSigned, relativeTime: relativeTime,
            postsPerDay: postsPerDay, groupToken: groupToken, avatarData: avatarData, colorFromNickname: colorFromNickname, fmtSigned: fmtSigned,
            decodeEntities: decodeEntities, formatBirthday: formatBirthday, parseBirthday: parseBirthday,
            flagFile: flagFile, languageName: languageName, fmtNumber: fmtNumber
        }
    };

})(typeof ForumDOMUtils !== 'undefined' ? ForumDOMUtils : window.ForumDOMUtils);

if (typeof window !== 'undefined') {
    window.ProfileModule = ProfileModule;
    window.dispatchEvent(new CustomEvent('profile-module-ready'));
}
