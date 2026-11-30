/* ============================================================
   modern-chat.js — Modern chat overlay for ForumFree HelloBox
   - FAB + slide-over panel (bottom-right)
   - Reads messages from the HelloBox React fiber (no scraping)
   - Composer: TipTap (lazy) or contenteditable fallback → BBCode
   - Send path: native value setter on hidden textarea + click
   - Per-message actions: quote / edit / delete (delegated)
   - Presence chip, unread badge, dark mode, mobile sheet
   - Icons: Font Awesome (Regular where available, Solid for
     bold / italic / underline / strikethrough — FA does not ship
     Regular variants of those four glyphs)
   ============================================================ */
'use strict';

var ModernChat = (function () {
    'use strict';

    // ─── CONFIG ───────────────────────────────────────────────────────────
    var CONFIG = {
        ROOT_SELECTOR: 'hello-box',
        MSG_CONTAINER: '.hb-messages',
        MSG_SELECTOR: '.hb-message',
        TEXTAREA_SELECTOR: '.hb-textarea',
        SEND_BTN_SELECTOR: '.hb-send-btn',
        ONLINE_SELECTOR: '.hb-online-user',
        POLL_MS: 1500,
        MOUNT_TIMEOUT_MS: 12000,
        FIBER_MAX_DEPTH: 30,
        HISTORY_LIMIT: 400,
        STORAGE: {
            LAST_SEEN: 'modern-chat:lastSeen',
            PREFS: 'modern-chat:prefs'
        },
        TIPTAP_VERSION: '2.5.2',
        TIPTAP_TIMEOUT_MS: 8000
    };

    // ─── STATE ────────────────────────────────────────────────────────────
    var state = {
        mounted: false,
        ready: false,
        open: false,
        messages: [],
        dom: new Map(),
        lastSeenAt: 0,
        unread: 0,
        userScrolledUp: false,
        editor: null,
        editorMode: null,
        tipTapDeps: null,
        mutationObserver: null,
        pollTimer: null,
        composeDebounce: null
    };

    // ─── SMALL HELPERS ────────────────────────────────────────────────────
    function escapeHtml(s) {
        if (s == null) return '';
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function debug() {
        if (window.location.search.indexOf('mc-debug') === -1) return;
        var args = Array.prototype.slice.call(arguments);
        console.log.apply(console, ['[ModernChat]'].concat(args));
    }
    function warn() {
        var args = Array.prototype.slice.call(arguments);
        console.warn.apply(console, ['[ModernChat]'].concat(args));
    }
    function toast(msg, kind) {
        try {
            if (window.Commons && Commons.toast && Commons.toast.show) {
                Commons.toast.show({ class: ['cs-toast-' + (kind || 'info')], content: msg, ttl: 3000 });
                return;
            }
        } catch (e) {}
        if (kind === 'error') warn(msg); else debug(msg);
    }
    function throttle(fn, ms) {
        var t = 0, timer = null, lastArgs = null;
        return function () {
            lastArgs = arguments;
            var now = Date.now();
            var remaining = ms - (now - t);
            if (remaining <= 0) {
                t = now;
                fn.apply(null, lastArgs);
            } else if (!timer) {
                timer = setTimeout(function () {
                    t = Date.now();
                    timer = null;
                    fn.apply(null, lastArgs);
                }, remaining);
            }
        };
    }

    // ─── FIBER ACCESS ─────────────────────────────────────────────────────
    function getHelloBoxRoot() {
        return document.querySelector(CONFIG.ROOT_SELECTOR);
    }
    function fiberKeyOf(el) {
        if (!el) return null;
        var ks = Object.keys(el);
        for (var i = 0; i < ks.length; i++) {
            if (ks[i].indexOf('__reactFiber$') === 0) return ks[i];
        }
        return null;
    }
    function readMessageObject(msgEl) {
        if (!msgEl) return null;
        var start = msgEl.querySelector('.hb-time') || msgEl;
        var key = fiberKeyOf(start) || fiberKeyOf(msgEl);
        if (!key) return null;
        var fiber = (msgEl.querySelector('.hb-time') || msgEl)[key];
        var depth = 0;
        while (fiber && depth < CONFIG.FIBER_MAX_DEPTH) {
            var p = fiber.memoizedProps;
            if (p && p.message && p.message.id && typeof p.message.content === 'string') {
                return p.message;
            }
            fiber = fiber.return;
            depth++;
        }
        return null;
    }
    function readAllMessages() {
        var root = getHelloBoxRoot();
        if (!root) return [];
        var container = root.querySelector(CONFIG.MSG_CONTAINER);
        if (!container) return [];

        var firstMsg = container.querySelector(CONFIG.MSG_SELECTOR);
        if (firstMsg) {
            var key = fiberKeyOf(firstMsg);
            if (key) {
                var fiber = firstMsg[key];
                var depth = 0;
                while (fiber && depth < CONFIG.FIBER_MAX_DEPTH) {
                    var p = fiber.memoizedProps;
                    if (p && Array.isArray(p.messages) && p.messages.length > 0) {
                        return p.messages.slice().reverse();
                    }
                    fiber = fiber.return;
                    depth++;
                }
            }
        }

        var nodes = container.querySelectorAll(CONFIG.MSG_SELECTOR);
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var m = readMessageObject(nodes[i]);
            if (m) out.push(m);
        }
        return out.reverse();
    }
    function readOnlineUsers() {
        var root = getHelloBoxRoot();
        if (!root) return [];
        var nodes = root.querySelectorAll(CONFIG.ONLINE_SELECTOR);
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var a = nodes[i].querySelector('a');
            var img = nodes[i].querySelector('img');
            out.push({
                name: a ? a.textContent.trim() : '',
                href: a ? a.getAttribute('href') : null,
                avatar: img ? (img.getAttribute('data-original') || img.getAttribute('src')) : null
            });
        }
        return out;
    }
    function findSourceNodeById(msgId) {
        var root = getHelloBoxRoot();
        if (!root) return null;
        var nodes = root.querySelectorAll(CONFIG.MSG_SELECTOR);
        for (var i = 0; i < nodes.length; i++) {
            var m = readMessageObject(nodes[i]);
            if (m && m.id === msgId) return nodes[i];
        }
        return null;
    }

       // ─── BBCode ↔ HTML ────────────────────────────────────────────────────
    function htmlToBB(html) {
        if (!html) return '';
        var div = document.createElement('div');
        div.innerHTML = html;
        function walk(node) {
            if (node.nodeType === 3) return node.nodeValue;
            if (node.nodeType !== 1) return '';
            var tag = node.tagName.toLowerCase();
            if (tag === 'img') {
                if (node.classList.contains('twemoji')) return node.getAttribute('alt') || '';
                var src = node.getAttribute('src');
                return src ? '[img]' + src + '[/img]' : '';
            }
            if (tag === 'br') return '\n';
            var inner = '';
            for (var i = 0; i < node.childNodes.length; i++) inner += walk(node.childNodes[i]);
            switch (tag) {
                case 'strong': case 'b': return '[b]' + inner + '[/b]';
                case 'em': case 'i': return '[i]' + inner + '[/i]';
                case 'u': return '[u]' + inner + '[/u]';
                case 's': case 'strike': case 'del': return '[s]' + inner + '[/s]';
                case 'code': return '[code]' + inner + '[/code]';
                case 'a': 
                    var href = node.getAttribute('href') || '';
                    if (inner === href || !inner) return '[url]' + href + '[/url]';
                    return '[url=' + href + ']' + inner + '[/url]';
                case 'span':
                    if (node.hasAttribute('data-spoiler')) {
                        return '[SPOILER]' + inner + '[/SPOILER]';
                    }
                    var style = node.getAttribute('style') || '';
                    var colorMatch = style.match(/color:\s*([^;]+)/i);
                    if (colorMatch) {
                        return '[color=' + colorMatch[1].trim() + ']' + inner + '[/color]';
                    }
                    return inner;
                case 'blockquote':
                    var author = node.getAttribute('data-author');
                    var ts = node.getAttribute('data-timestamp');
                    if (author) {
                        var params = author;
                        if (ts) params += ', ' + ts;
                        return '[quote=' + params + ']' + inner + '[/quote]';
                    }
                    return '[quote]' + inner + '[/quote]';
                case 'p': return inner + (node.nextSibling ? '\n' : '');
                case 'div': return inner + (node.nextSibling ? '\n' : '');
                default: return inner;
            }
        }
        var out = '';
        for (var i = 0; i < div.childNodes.length; i++) out += walk(div.childNodes[i]);
        return out.replace(/\n{3,}/g, '\n\n').trim();
    }

    function bbToHTML(bb) {
        if (!bb) return '';
        var html = escapeHtml(bb);
        html = html.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>');
        html = html.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>');
        html = html.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1</u>');
        html = html.replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '<s>$1</s>');
        html = html.replace(/\[code\]([\s\S]*?)\[\/code\]/gi, '<code>$1</code>');
        
        // URL handling (both shorthand and custom names)
        html = html.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, '<a href="$1" target="_blank" rel="noopener">$1</a>');
        html = html.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '<a href="$1" target="_blank" rel="noopener">$2</a>');
        
        // Color and Spoiler
        html = html.replace(/\[color=([^\]]+)\]([\s\S]*?)\[\/color\]/gi, '<span style="color:$1">$2</span>');
        html = html.replace(/\[SPOILER\]([\s\S]*?)\[\/SPOILER\]/gi, '<span data-spoiler="true">$1</span>');
        
        html = html.replace(/\[img\]([\s\S]*?)\[\/img\]/gi, '<img src="$1" alt="" loading="lazy" decoding="async">');
        html = html.replace(/\r?\n/g, '<br>');
        return html;
    }

    // ─── TIME HELPERS ─────────────────────────────────────────────────────
    function relativeTime(date) {
        if (!(date instanceof Date) || isNaN(date.getTime())) return '';
        var diff = date.getTime() - Date.now();
        var absDiff = Math.abs(diff) / 1000;
        var locale = document.documentElement.lang || 'en';
        var rtf;
        try {
            rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
        } catch (e) {
            rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
        }
        if (absDiff < 60)       return rtf.format(Math.round(diff / 1000), 'second');
        if (absDiff < 3600)     return rtf.format(Math.round(diff / 60000), 'minute');
        if (absDiff < 86400)    return rtf.format(Math.round(diff / 3600000), 'hour');
        if (absDiff < 2592000)  return rtf.format(Math.round(diff / 86400000), 'day');
        if (absDiff < 31536000) return rtf.format(Math.round(diff / 2592000000), 'month');
        return rtf.format(Math.round(diff / 31536000000), 'year');
    }
    function formatFullDate(date) {
        if (!(date instanceof Date) || isNaN(date.getTime())) return '';
        return date.toLocaleString(undefined, {
            weekday: 'long', year: 'numeric', month: 'long',
            day: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }
    function formatCompactAbsolute(date) {
        if (!(date instanceof Date) || isNaN(date.getTime())) return '';
        return date.toLocaleString(undefined, {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit'
        });
    }
    function destroyMessageTippy(clone) {
        if (!clone) return;
        var nodes = clone.querySelectorAll('*');
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i]._tippy && typeof nodes[i]._tippy.destroy === 'function') {
                try { nodes[i]._tippy.destroy(); } catch (e) {}
            }
        }
        if (clone._tippy && typeof clone._tippy.destroy === 'function') {
            try { clone._tippy.destroy(); } catch (e) {}
        }
    }

    // ─── STORAGE ──────────────────────────────────────────────────────────
    function getPrefs() {
        try {
            var raw = localStorage.getItem(CONFIG.STORAGE.PREFS);
            var d = raw ? JSON.parse(raw) : {};
            return {
                sound: !!d.sound,
                notifications: !!d.notifications,
                enterToSend: d.enterToSend !== false
            };
        } catch (e) {
            return { sound: false, notifications: false, enterToSend: true };
        }
    }
    function savePrefs(p) {
        try { localStorage.setItem(CONFIG.STORAGE.PREFS, JSON.stringify(p)); } catch (e) {}
    }
    function loadLastSeen() {
        try {
            var v = localStorage.getItem(CONFIG.STORAGE.LAST_SEEN);
            return v ? parseInt(v, 10) || 0 : 0;
        } catch (e) { return 0; }
    }
    function saveLastSeen(ts) {
        try { localStorage.setItem(CONFIG.STORAGE.LAST_SEEN, String(ts)); } catch (e) {}
    }

    // ─── USER DATA (role badges) ──────────────────────────────────────────
    var userDataCache = new Map();
    var USER_FETCH_TIMEOUT = 8000;

       // ─── AVATAR FALLBACKS (from posts.js) ─────────────────────────────────
    var AVATAR_COLORS = [
        '059669', '10B981', '34D399', '6EE7B7', 'A7F3D0',
        '0D9488', '14B8A6', '2DD4BF', '5EEAD4', '99F6E4',
        '3B82F6', '60A5FA', '93C5FD', '2563EB', '1D4ED8',
        '6366F1', '818CF8', 'A5B4FC', '4F46E5', '4338CA',
        '8B5CF6', 'A78BFA', 'C4B5FD', '7C3AED', '6D28D9',
        'D97706', 'F59E0B', 'FBBF24', 'FCD34D', 'B45309',
        '64748B', '94A3B8', 'CBD5E1', '475569', '334155'
    ];

    function getColorFromNickname(nickname, userId) {
        var hash = 0;
        var str = nickname || userId || 'user';
        for (var i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
    }

    function isDefaultAvatar(url) {
        if (!url) return true;
        return url.indexOf('style_images/default_avatar.png') !== -1 ||
               url.indexOf('default_avatar') !== -1;
    }

    // Chat renders every message at once, so the same author used to be fetched
    // once per message (13 identical requests in one burst). Lookups now go
    // through the shared ForumApiCache.getUser(): deduped, cached for 3 minutes
    // and batched into one /api.php?mid=a,b,c request.
    function fetchUserDataLegacy(numericId) {
        return new Promise(function (resolve) {
            var controller = new AbortController();
            var timer = setTimeout(function () { controller.abort(); }, USER_FETCH_TIMEOUT);
            fetch('/api.php?mid=' + encodeURIComponent(numericId), {
                credentials: 'include',
                signal: controller.signal
            })
            .then(function (r) {
                clearTimeout(timer);
                if (!r.ok) return null;
                return r.text();
            })
            .then(function (text) {
                if (!text) return null;
                try {
                    var data = JSON.parse(text);
                    resolve(data['m' + numericId] || data.info || null);
                } catch (e) {
                    resolve(null);
                }
            })
            .catch(function () {
                clearTimeout(timer);
                resolve(null);
            });
        });
    }

    function fetchUserData(mid) {
        if (mid == null) return Promise.resolve(null);
        var numericId = String(mid).replace(/\D/g, '');
        if (!numericId) return Promise.resolve(null);
        if (userDataCache.has(numericId)) return Promise.resolve(userDataCache.get(numericId));

        var cache = globalThis.ForumApiCache;
        var request = (cache && typeof cache.getUser === 'function')
            ? cache.getUser(numericId)
            : fetchUserDataLegacy(numericId);

        var timer;
        var timeout = new Promise(function (resolve) {
            timer = setTimeout(function () { resolve(null); }, USER_FETCH_TIMEOUT);
        });
        return Promise.race([request, timeout]).then(function (user) {
            clearTimeout(timer);
            user = user || null;
            userDataCache.set(numericId, user);
            return user;
        });
    }

    function resolveRole(user) {
        if (!user || !user.group) return null;
        var name = String(user.group.name || '').toLowerCase();
        var cls  = String(user.group.class || '').toLowerCase();
        var body = String(user.group.bodyclass || '').toLowerCase();
        var all  = name + ' ' + cls + ' ' + body;

        if (all.indexOf('founder') !== -1) return { className: 'group-founder', label: 'Founder' };
        if (all.indexOf('administrator') !== -1 || all.indexOf('amministrat') !== -1) return { className: 'group-admin', label: 'Admin' };
        if (all.indexOf('global') !== -1 && all.indexOf('mod') !== -1) return { className: 'group-global-mod', label: 'Global Mod' };
        if (all.indexOf('moderator') !== -1 || /\bmod\b/.test(all)) return { className: 'group-mod', label: 'Mod' };
        if (all.indexOf('developer') !== -1) return { className: 'group-developer', label: 'Developer' };
        if (all.indexOf('game dev') !== -1 || all.indexOf('game_dev') !== -1) return { className: 'group-game-dev', label: 'Game Dev' };
        if (all.indexOf('fan') !== -1) return { className: 'group-fan', label: 'Fan' };
        return null;
    }

    function applyRoleIdentity(nicknameEl, avatarEl, msg) {
        if (!msg.user) return;
        var mid = msg.user.id ? String(msg.user.id) : null;

        function paint(user) {
            var role = resolveRole(user);
            if (!role) return;
            if (nicknameEl && nicknameEl.parentNode && !nicknameEl.parentNode.querySelector('.mc-role-badge')) {
                var badge = document.createElement('span');
                badge.className = 'mc-role-badge ' + role.className;
                badge.textContent = role.label;
                nicknameEl.insertAdjacentElement('afterend', badge);
            }
            // Target both the original image and the new initial div
            var targetAvatar = nicknameEl.closest('.mc-message')?.querySelector('.hb-avatar');
            if (targetAvatar) {
                targetAvatar.setAttribute('data-role', role.className.replace('group-', ''));
            }
        }

        if (msg.user.group) {
            paint(msg.user);
            return;
        }

        if (!mid) return;
        if (userDataCache.has(mid)) {
            paint(userDataCache.get(mid));
            return;
        }
        fetchUserData(mid).then(function (user) {
            if (!nicknameEl || !nicknameEl.isConnected) return;
            paint(user);
        });
    }

    // ─── DOM CONSTRUCTION ─────────────────────────────────────────────────
    var els = {};

    function buildFab() {
        var fab = document.createElement('button');
        fab.type = 'button';
        fab.className = 'mc-fab';
        fab.setAttribute('aria-label', 'Open chat');
        fab.innerHTML =
            '<i class="fa-regular fa-comment-dots" aria-hidden="true"></i>' +
            '<span class="mc-fab-badge" hidden></span>';
        fab.addEventListener('click', toggle);
        return fab;
    }

    function buildPanel() {
        var panel = document.createElement('div');
        panel.className = 'mc-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Modern chat');
        panel.setAttribute('aria-hidden', 'true');
        panel.innerHTML = [
            '<div class="mc-header">',
            '  <div class="mc-header-left">',
            '    <div class="mc-title"><i class="fa-regular fa-terminal" aria-hidden="true"></i> Terminal</div>',
            '    <button type="button" class="mc-presence-chip" aria-label="Online users">',
            '      <span class="mc-presence-dot"></span>',
            '      <span class="mc-presence-count">0 online</span>',
            '    </button>',
            '  </div>',
            '  <div class="mc-header-right">',
            '    <button type="button" class="mc-header-btn mc-btn-settings" aria-label="Settings">',
            '      <i class="fa-regular fa-gear" aria-hidden="true"></i>',
            '    </button>',
            '    <button type="button" class="mc-header-btn mc-btn-close" aria-label="Close">',
            '      <i class="fa-regular fa-xmark" aria-hidden="true"></i>',
            '    </button>',
            '  </div>',
            '</div>',
            '<div class="mc-messages-wrapper">',
            '  <div class="mc-messages" role="log" aria-live="polite"></div>',
            '  <button type="button" class="mc-jump-btn" hidden>',
            '    <i class="fa-regular fa-arrow-down" aria-hidden="true"></i>',
            '    <span class="mc-jump-text">New messages</span>',
            '  </button>',
            '</div>',
            '<div class="mc-presence-list" hidden></div>',
            '<div class="mc-composer">',
            '  <div class="mc-toolbar">',
            '    <button type="button" data-cmd="bold" aria-label="Bold"><i class="fa-regular fa-bold" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="italic" aria-label="Italic"><i class="fa-regular fa-italic" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="underline" aria-label="Underline"><i class="fa-regular fa-underline" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="strike" aria-label="Strikethrough"><i class="fa-regular fa-strikethrough" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="link" aria-label="Insert Link"><i class="fa-regular fa-link" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="color" aria-label="Text Color"><i class="fa-regular fa-palette" aria-hidden="true"></i></button>',
            '    <button type="button" data-cmd="spoiler" aria-label="Spoiler"><i class="fa-regular fa-eye-slash" aria-hidden="true"></i></button>',
            '    <button type="button" class="mc-btn-emoji" style="margin-left: auto;" aria-label="Emoji">',
            '      <i class="fa-regular fa-face-smile" aria-hidden="true"></i>',
            '    </button>',
            '  </div>',
            '  <div class="mc-composer-row">',
            '    <div class="mc-editor-wrap">',
            '      <div class="mc-editor" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="Write a message..."></div>',
            '    </div>',
            '    <button type="button" class="mc-composer-btn mc-btn-send" aria-label="Send" disabled>',
            '      <i class="fa-regular fa-paper-plane" aria-hidden="true"></i>',
            '    </button>',
            '  </div>',
            '  <div class="mc-emoji-picker" hidden></div>',
            '</div>'
        ].join('');

        els.messages = panel.querySelector('.mc-messages');
        els.presenceList = panel.querySelector('.mc-presence-list');
        els.presenceChip = panel.querySelector('.mc-presence-chip');
        els.presenceCount = panel.querySelector('.mc-presence-count');
        els.composer = panel.querySelector('.mc-composer');
        els.toolbar = panel.querySelector('.mc-toolbar');
        els.editorWrap = panel.querySelector('.mc-editor-wrap');
        els.editor = panel.querySelector('.mc-editor');
        els.sendBtn = panel.querySelector('.mc-btn-send');
        els.emojiBtn = panel.querySelector('.mc-btn-emoji');
        els.emojiPicker = panel.querySelector('.mc-emoji-picker');
        els.closeBtn = panel.querySelector('.mc-btn-close');
        els.settingsBtn = panel.querySelector('.mc-btn-settings');
        els.jumpBtn = panel.querySelector('.mc-jump-btn');
        els.jumpText = panel.querySelector('.mc-jump-text');

        els.closeBtn.addEventListener('click', close);
        els.settingsBtn.addEventListener('click', showSettings);
        els.presenceChip.addEventListener('click', togglePresenceList);
        els.emojiBtn.addEventListener('click', toggleEmojiPicker);
        els.sendBtn.addEventListener('click', function () { submitComposer(); });

        els.messages.addEventListener('scroll', function() {
            var nearBottom = isNearBottom();
            state.userScrolledUp = !nearBottom;

            if (els.jumpBtn) {
                els.jumpBtn.hidden = !state.userScrolledUp;
                if (state.userScrolledUp && state.unread === 0 && els.jumpText) {
                    els.jumpText.textContent = 'Jump to bottom';
                }
            }

            if (nearBottom) {
                if (state.unread > 0) {
                    var latest = state.messages[state.messages.length - 1];
                    if (latest) {
                        var ts = latest.date instanceof Date ? latest.date.getTime() : new Date(latest.date).getTime();
                        state.lastSeenAt = ts;
                        state.unread = 0;
                        saveLastSeen(ts);
                        renderUnreadBadge();
                    }
                }
            }
        });

        if (els.jumpBtn) {
            els.jumpBtn.addEventListener('click', function() {
                state.userScrolledUp = false;
                scheduleScrollToBottom(true);
                
                var latest = state.messages[state.messages.length - 1];
                if (latest) {
                    var ts = latest.date instanceof Date ? latest.date.getTime() : new Date(latest.date).getTime();
                    state.lastSeenAt = ts;
                    state.unread = 0;
                    saveLastSeen(ts);
                    renderUnreadBadge();
                }
                els.jumpBtn.hidden = true;
            });
        }

        els.toolbar.addEventListener('click', function (e) {
            var btn = e.target.closest('button[data-cmd]');
            if (!btn) return;
            e.preventDefault();
            applyFormat(btn.dataset.cmd);
        });

        document.addEventListener('click', function (e) {
            if (!state.open) return;
            if (els.emojiPicker.hidden) return;
            if (els.emojiPicker.contains(e.target) || els.emojiBtn.contains(e.target)) return;
            els.emojiPicker.hidden = true;
        });

        return panel;
    }

    function buildEmojiPicker() {
        var groups = [
            { name: 'Faces', items: ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😊','😇','🥰','😍','🤩','😘','😎','🤔','🤨','🙄','😏','😢','😭','😡','🤯','🥳','😴','🤤','🤗','🤫','🙃'] },
            { name: 'Gestures', items: ['👍','👎','👌','✌️','🤞','🤝','👏','🙌','🙏','💪','👋','✋','🖐️','👊','🤛','🤜','🫶','🤟','🤘','🖖'] },
            { name: 'Hearts', items: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❣️','💕','💞','💓','💗','💖','💘','💝'] },
            { name: 'Objects', items: ['🔥','✨','⭐','🌟','💯','🎉','🎊','🎈','🎁','🏆','🥇','💎','👑','🚀','⚡','💡','📌','🔔','🎵','🎶'] }
        ];
        var html = '';
        groups.forEach(function (g) {
            html += '<div class="mc-emoji-group">';
            html += '<div class="mc-emoji-group-title">' + escapeHtml(g.name) + '</div>';
            html += '<div class="mc-emoji-grid">';
            g.items.forEach(function (e) {
                html += '<button type="button" class="mc-emoji-item" data-emoji="' + escapeHtml(e) + '">' + escapeHtml(e) + '</button>';
            });
            html += '</div></div>';
        });
        els.emojiPicker.innerHTML = html;
        els.emojiPicker.addEventListener('click', function (e) {
            var btn = e.target.closest('button[data-emoji]');
            if (!btn) return;
            e.preventDefault();
            insertIntoComposer(btn.dataset.emoji);
        });
    }

    // ─── MESSAGE RENDERING ────────────────────────────────────────────────
    function msgHash(msg) {
        if (!msg) return '';
        return msg.id + '|' + (msg.content || '') + '|' + (msg.date ? new Date(msg.date).getTime() : '') + '|' + (msg.isEditable ? '1' : '0');
    }

    function renderClone(srcNode, msg) {
        if (!srcNode || !msg) return null;
        var clone = srcNode.cloneNode(true);
        clone.classList.add('mc-message');
        clone.setAttribute('data-mc-id', msg.id);
        clone.setAttribute('data-mc-uid', String(msg.user && msg.user.id || clone.getAttribute('data-uid') || ''));

               // ─── NEW: Replace default avatar with initials ───
        var avatarImg = clone.querySelector('.hb-avatar');
        if (avatarImg) {
            var src = avatarImg.getAttribute('src') || avatarImg.getAttribute('data-original') || '';
            if (isDefaultAvatar(src)) {
                var nick = (msg.user && (msg.user.nickname || msg.user.name)) || '?';
                var initial = nick.charAt(0).toUpperCase();
                var bgColor = getColorFromNickname(nick, msg.user?.id);
                
                var initialDiv = document.createElement('div');
                initialDiv.className = 'mc-initial-avatar hb-avatar'; // keep .hb-avatar for CSS layout
                initialDiv.textContent = initial;
                initialDiv.style.backgroundColor = '#' + bgColor;
                
                avatarImg.parentNode.replaceChild(initialDiv, avatarImg);
            }
        }
        // ─────────────────────────────────────────────────

        var nativeActions = clone.querySelector('.hb-actions');
        if (nativeActions) nativeActions.remove();

        var actions = document.createElement('div');
        actions.className = 'mc-message-actions';
        var acts = [];
        if (msg.isQuotable) acts.push({ key: 'quote',  label: 'Quote',  icon: 'fa-regular fa-quote-left' });
        if (msg.isEditable)  acts.push({ key: 'edit',   label: 'Edit',   icon: 'fa-regular fa-pen-to-square' });
        if (msg.isDeletable) acts.push({ key: 'delete', label: 'Delete', icon: 'fa-regular fa-trash-can' });
        acts.forEach(function (a) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'mc-message-action';
            b.setAttribute('data-mc-act', a.key);
            b.setAttribute('aria-label', a.label);
            b.innerHTML = '<i class="' + a.icon + '" aria-hidden="true"></i>';
            actions.appendChild(b);
        });
        if (acts.length) clone.appendChild(actions);

        applyRoleIdentity(
            clone.querySelector('.hb-nickname'),
            clone.querySelector('.hb-avatar'),
            msg
        );

        var timeEl = clone.querySelector('.hb-time');
        if (timeEl) {
            var date = msg.date instanceof Date ? msg.date : new Date(msg.date);

            var timeNode = document.createElement('time');
            timeNode.className = 'hb-time mc-time';
            if (!isNaN(date.getTime())) {
                timeNode.setAttribute('datetime', date.toISOString());
            }
            timeNode.textContent = relativeTime(date);

            var fullDate = formatFullDate(date);

            if (typeof window.tippy === 'function' && !document.body.classList.contains('guest')) {
                var tipHtml =
                    '<div class="tip-info">' +
                        '<div class="tip-info-title">' +
                            '<i class="fa-regular fa-calendar" aria-hidden="true"></i>' +
                            escapeHtml(fullDate) +
                        '</div>' +
                        '<div class="tip-info-text">Posted ' + escapeHtml(relativeTime(date)) + '</div>' +
                    '</div>';
                timeNode.setAttribute('data-tippy-content', tipHtml);
                try {
                    window.tippy(timeNode, {
                        allowHTML: true,
                        theme: 'emerald',
                        animation: 'fade',
                        placement: 'bottom',
                        offset: [0, 8],
                        arrow: true,
                        appendTo: document.body,
                        delay: [200, 80],
                        touch: false
                    });
                } catch (e) { /* fall through to native title */ }
            } else {
                timeNode.setAttribute('title', formatCompactAbsolute(date));
            }

            timeEl.parentNode.replaceChild(timeNode, timeEl);
        }

        clone.querySelectorAll('.hb-quote-ref').forEach(function (ref) {
            ref.addEventListener('click', function (ev) {
                ev.preventDefault();
                var target = ref.getAttribute('data-msg-id');
                if (target) scrollToMessage(target, true);
            });
        });

        clone.querySelectorAll('.hb-spoiler').forEach(function (sp) {
            sp.addEventListener('click', function () {
                sp.classList.toggle('mc-revealed');
            });
        });

               // 1. Wire up spoilers
        clone.querySelectorAll('.hb-spoiler').forEach(function (sp) {
            sp.addEventListener('click', function () {
                sp.classList.toggle('mc-revealed');
            });
        });

        // ─── ADD THIS BLOCK ───
        // Ensure dynamically added messages get parsed for Twemoji
        if (window.twemoji && typeof window.twemoji.parse === 'function') {
            window.twemoji.parse(clone, {
                folder: 'svg',
                ext: '.svg',
                base: 'https://twemoji.maxcdn.com/v/latest/',
                className: 'twemoji'
            });
        }
        // ──────────────────────

        return clone;
    }

    function syncMessages(canonical) {
        if (canonical.length > CONFIG.HISTORY_LIMIT) {
            canonical = canonical.slice(-CONFIG.HISTORY_LIMIT);
        }
        state.messages = canonical;

        var seen = new Set();
        var lastInserted = null;
        var wasAtBottom = isNearBottom();
        var prevScrollTop = els.messages ? els.messages.scrollTop : 0;

        state.dom.forEach(function (entry, id) {
            if (!canonical.some(function (m) { return m.id === id; })) {
                destroyMessageTippy(entry.clone);
                entry.clone.remove();
                state.dom.delete(id);
            }
        });

        canonical.forEach(function (msg, idx) {
            seen.add(msg.id);
            var srcNode = findSourceNodeById(msg.id);
            if (!srcNode) return;
            var hash = msgHash(msg);
            var existing = state.dom.get(msg.id);
            if (existing) {
                if (existing.hash !== hash) {
                    var fresh = renderClone(srcNode, msg);
                    if (fresh) {
                        destroyMessageTippy(existing.clone);
                        existing.clone.replaceWith(fresh);
                        state.dom.set(msg.id, { clone: fresh, srcNode: srcNode, hash: hash });
                        lastInserted = fresh;
                    }
                } else {
                    existing.srcNode = srcNode;
                }
            } else {
                var fresh = renderClone(srcNode, msg);
                if (fresh) {
                    els.messages.appendChild(fresh);
                    state.dom.set(msg.id, { clone: fresh, srcNode: srcNode, hash: hash });
                    lastInserted = fresh;
                }
            }
        });

        if (typeof ForumEventBus !== 'undefined' && state.lastSeenAt > 0) {
            var prevLastSeen = state.lastSeenAt;
            var newlyArrived = canonical.filter(function (m) {
                var ts = m.date instanceof Date ? m.date.getTime() : new Date(m.date).getTime();
                return ts > prevLastSeen;
            });
            if (newlyArrived.length) {
                ForumEventBus.trigger('chat:messages', {
                    messages: newlyArrived,
                    unread: state.unread
                });
            }
        }

        updateUnread(wasAtBottom);
        
        if (!state.userScrolledUp || wasAtBottom) {
            scheduleScrollToBottom(true);
        }
    }

    function isNearBottom() {
        if (!els.messages) return true;
        return els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 80;
    }
   
    function scheduleScrollToBottom(force) {
        if (!els.messages) return;
        
        if (force || !state.userScrolledUp) {
            els.messages.scrollTop = els.messages.scrollHeight;
        }

        requestAnimationFrame(function () {
            if (!els.messages) return;
            if (force || !state.userScrolledUp) {
                els.messages.scrollTop = els.messages.scrollHeight;
            }
        });

        setTimeout(function() {
            if (!els.messages) return;
            if (force || !state.userScrolledUp) {
                els.messages.scrollTop = els.messages.scrollHeight;
            }
        }, 150);
    }
   
    function scrollToMessage(msgId, flash) {
        var entry = state.dom.get(msgId);
        if (!entry) {
            toast('Message not visible (older than history)', 'warning');
            return;
        }
        entry.clone.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (flash) {
            entry.clone.classList.add('mc-flash');
            setTimeout(function () { entry.clone.classList.remove('mc-flash'); }, 1200);
        }
    }

    // ─── UNREAD ───────────────────────────────────────────────────────────
    function updateUnread(wasAtBottom) {
        var latest = state.messages[state.messages.length - 1];
        if (!latest) return;
        var latestTs = latest.date instanceof Date ? latest.date.getTime() : new Date(latest.date).getTime();

        if (state.open && wasAtBottom) {
            state.lastSeenAt = latestTs;
            state.unread = 0;
            saveLastSeen(latestTs);
        } else {
            var newCount = state.messages.filter(function (m) {
                var ts = m.date instanceof Date ? m.date.getTime() : new Date(m.date).getTime();
                return ts > state.lastSeenAt;
            }).length;
            if (newCount > state.unread && state.mounted) {
                maybeNotify(latest);
            }
            state.unread = newCount;
        }
        renderUnreadBadge();

        if (els.jumpBtn && els.jumpText) {
            var shouldShow = state.userScrolledUp;
            els.jumpBtn.hidden = !shouldShow;

            if (shouldShow) {
                if (state.unread > 0) {
                    els.jumpText.textContent = state.unread === 1
                        ? '1 new message'
                        : state.unread + ' new messages';
                } else {
                    els.jumpText.textContent = 'Jump to bottom';
                }
            }
        }
    }

    function renderUnreadBadge() {
        var badge = els.fab && els.fab.querySelector('.mc-fab-badge');
        if (!badge) return;
        if (state.unread > 0 && !state.open) {
            badge.textContent = state.unread > 99 ? '99+' : String(state.unread);
            badge.hidden = false;
        } else {
            badge.hidden = true;
        }
    }
   
    function maybeNotify(msg) {
        var prefs = getPrefs();
        if (!prefs.notifications) return;
        if (document.visibilityState === 'visible' && state.open) return;
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        var nick = (msg.user && (msg.user.nickname || msg.user.name)) || 'Someone';
        try {
            new Notification(nick, { body: msg.content.replace(/\[[^\]]+\]/g, '').slice(0, 120), tag: 'modern-chat-' + msg.id });
        } catch (e) {}
        if (prefs.sound) playPing();
    }
    function playPing() {
        try {
            var ctx = new (window.AudioContext || window.webkitAudioContext)();
            var o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = 880;
            g.gain.value = 0.03;
            o.connect(g); g.connect(ctx.destination);
            o.start();
            o.stop(ctx.currentTime + 0.06);
        } catch (e) {}
    }

    // ─── PRESENCE ─────────────────────────────────────────────────────────
    function syncPresence() {
        var users = readOnlineUsers();
        var n = users.length;
        if (els.presenceCount) {
            els.presenceCount.textContent = n === 1 ? '1 online' : n + ' online';
        }
        if (els.presenceList && !els.presenceList.hidden) {
            renderPresenceList(users);
        }
    }
    function renderPresenceList(users) {
        if (!els.presenceList) return;
        if (!users.length) {
            els.presenceList.innerHTML = '<div class="mc-presence-empty">No users online</div>';
            return;
        }
        els.presenceList.innerHTML = users.map(function (u) {
            return '<a class="mc-presence-user" href="' + escapeHtml(u.href || '#') + '" target="_blank" rel="noopener">' +
                (u.avatar ? '<img src="' + escapeHtml(u.avatar) + '" alt="" loading="lazy" decoding="async">' : '<span class="mc-presence-initial">?</span>') +
                '<span>' + escapeHtml(u.name) + '</span>' +
            '</a>';
        }).join('');
    }
    function togglePresenceList() {
        if (!els.presenceList) return;
        var willShow = els.presenceList.hidden;
        els.presenceList.hidden = !willShow;
        if (willShow) renderPresenceList(readOnlineUsers());
    }

    // ─── COMPOSER ─────────────────────────────────────────────────────────
    async function loadTipTap() {
        if (state.tipTapDeps) return state.tipTapDeps;
        var v = '@' + CONFIG.TIPTAP_VERSION;
        var base = 'https://esm.sh/@tiptap/';
        var timeout = new Promise(function (_, rej) {
            setTimeout(function () { rej(new Error('TipTap load timeout')); }, CONFIG.TIPTAP_TIMEOUT_MS);
        });
        var load = Promise.all([
            import(base + 'core' + v),
            import(base + 'starter-kit' + v),
            import(base + 'extension-placeholder' + v),
            import(base + 'extension-underline' + v),
            import(base + 'extension-link' + v),
            import(base + 'extension-text-style' + v),
            import(base + 'extension-color' + v),
            import(base + 'extension-blockquote' + v) // <-- ADD THIS
        ]).then(function (mods) {
            return {
                Editor: mods[0].Editor || (mods[0].default && mods[0].default.Editor),
                Mark: mods[0].Mark || (mods[0].default && mods[0].default.Mark),
                Node: mods[0].Node || (mods[0].default && mods[0].default.Node), // <-- ADD THIS
                StarterKit: mods[1].StarterKit || mods[1].default,
                Placeholder: mods[2].Placeholder || mods[2].default,
                Underline: mods[3].Underline || mods[3].default,
                Link: mods[4].Link || (mods[4].default && mods[4].default.Link),
                TextStyle: mods[5].TextStyle || (mods[5].default && mods[5].default.TextStyle),
                Color: mods[6].Color || (mods[6].default && mods[6].default.Color),
                Blockquote: mods[7].Blockquote || (mods[7].default && mods[7].default.Blockquote)
            };
        });
        state.tipTapDeps = await Promise.race([load, timeout]);
        return state.tipTapDeps;
    }
    async function initComposer() {
        if (state.editor || state.editorMode) return;
        var wrap = els.editorWrap;
        
        wrap.style.opacity = '0'; 

        try {
            var deps = await loadTipTap();
            els.editor.textContent = '';
            els.editor.contentEditable = 'false';
            var mount = document.createElement('div');
            wrap.innerHTML = '';
            wrap.appendChild(mount);
            var placeholderExt = deps.Placeholder.configure({ placeholder: '> type a message...' });

            // Custom Spoiler Mark for TipTap
            var SpoilerMark = deps.Mark.create({
                name: 'spoiler',
                inclusive: true,
                parseHTML: function() { return [{ tag: 'span[data-spoiler]' }]; },
                renderHTML: function(ref) {
                    return ['span', Object.assign({}, ref.HTMLAttributes, { 'data-spoiler': 'true', class: 'mc-rendered-spoiler' }), 0];
                }
            });

            // Custom Blockquote to preserve author/date attributes
            var CustomBlockquote = deps.Blockquote.extend({
                addAttributes() {
                    return {
                        author: { default: null },
                        timestamp: { default: null }
                    };
                }
            });

            state.editor = new deps.Editor({
                element: mount,
                extensions: [
                    deps.StarterKit.configure({ 
                        heading: false, 
                        codeBlock: false, 
                        bulletList: false, 
                        orderedList: false, 
                        blockquote: false, 
                        horizontalRule: false 
                    }),
                    deps.Underline,
                    placeholderExt,
                    deps.Link.configure({ openOnClick: false }),
                    deps.TextStyle,
                    deps.Color,
                    SpoilerMark,
                    CustomBlockquote
                ],
                content: '',
                editorProps: {
                    attributes: { class: 'mc-tiptap', role: 'textbox', 'aria-multiline': 'true' }
                },
                onUpdate: onComposerUpdate,
                onKeyDown: onComposerKeyDown
            });
            state.editorMode = 'tiptap';
            debug('TipTap composer ready');
        } catch (e) {
            warn('TipTap failed, falling back to contenteditable:', e);
            wrap.innerHTML = '';
            wrap.appendChild(els.editor);
            els.editor.contentEditable = 'true';
            els.editor.addEventListener('input', onComposerUpdate);
            els.editor.addEventListener('keydown', onComposerKeyDown);
            state.editorMode = 'fallback';
        } finally {
            requestAnimationFrame(function() {
                wrap.style.opacity = '1';
                wrap.style.transition = 'opacity 0.15s ease';
            });
        }
    }
    function getComposerHtml() {
        if (state.editorMode === 'tiptap' && state.editor) return state.editor.getHTML();
        if (state.editorMode === 'fallback') return els.editor.innerHTML;
        return '';
    }
    function getComposerText() {
        if (state.editorMode === 'tiptap' && state.editor) return state.editor.getText();
        if (state.editorMode === 'fallback') return els.editor.textContent || '';
        return '';
    }
    function clearComposer() {
        if (state.editorMode === 'tiptap' && state.editor) state.editor.commands.clearContent();
        else if (state.editorMode === 'fallback') els.editor.innerHTML = '';
        updateSendBtn();
    }
    function insertIntoComposer(text) {
        if (state.editorMode === 'tiptap' && state.editor) state.editor.commands.insertContent(text);
        else if (state.editorMode === 'fallback') {
            els.editor.focus();
            document.execCommand('insertText', false, text);
        }
    }
       // ─── MODALS (Link & Color) ────────────────────────────────────────────
    function showLinkModal(initialText, initialHref, callback) {
        var m = document.createElement('div');
        m.className = 'mc-modal-backdrop';
        m.innerHTML =
            '<div class="mc-modal" role="dialog" aria-label="Insert Link">' +
                '<h3><i class="fa-regular fa-link"></i> Insert Link</h3>' +
                '<label class="mc-setting" style="flex-direction:column; align-items:flex-start; gap:4px; padding-bottom:8px;">' +
                    '<span style="font-size:12px; color:var(--text-secondary);">Text to display</span>' +
                    '<input type="text" id="m-link-text" class="mc-modal-input" placeholder="Link text (optional)" value="' + escapeHtml(initialText || '') + '" style="width:100%; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--surface-color); color:var(--text-primary);">' +
                '</label>' +
                '<label class="mc-setting" style="flex-direction:column; align-items:flex-start; gap:4px; padding-bottom:8px;">' +
                    '<span style="font-size:12px; color:var(--text-secondary);">URL</span>' +
                    '<input type="url" id="m-link-url" class="mc-modal-input" placeholder="https://example.com" value="' + escapeHtml(initialHref || '') + '" style="width:100%; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--surface-color); color:var(--text-primary);">' +
                '</label>' +
                '<div class="mc-modal-actions">' +
                    '<button type="button" class="mc-btn-secondary" data-close>Cancel</button>' +
                    '<button type="button" class="mc-btn-secondary" id="m-link-submit" style="background:var(--primary-color); color:#fff; border-color:var(--primary-color);">Insert Link</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(m);

        var textInput = m.querySelector('#m-link-text');
        var urlInput = m.querySelector('#m-link-url');
        urlInput.focus();

        function close() { m.remove(); if (state.editor) state.editor.commands.focus(); }
        
        m.addEventListener('click', function (e) {
            if (e.target === m || e.target.closest('[data-close]')) close();
        });

        m.querySelector('#m-link-submit').onclick = function () {
            var text = textInput.value.trim();
            var url = urlInput.value.trim();
            if (!url) return;
            callback(url, text);
            close();
        };
        
        urlInput.addEventListener('keypress', function (e) {
            if (e.key === 'Enter') m.querySelector('#m-link-submit').click();
        });
    }

    function showColorModal(callback) {
        var colors = [
            { name: 'Default', hex: 'inherit', border: '1px solid var(--border-color)' },
            { name: 'Red', hex: '#ef4444' },
            { name: 'Orange', hex: '#f59e0b' },
            { name: 'Green', hex: '#10b981' },
            { name: 'Blue', hex: '#3b82f6' },
            { name: 'Purple', hex: '#8b5cf6' },
            { name: 'Pink', hex: '#ec4899' },
            { name: 'Gray', hex: '#6b7280' },
            { name: 'White', hex: '#ffffff' }
        ];
        
        var gridHtml = colors.map(function(c) {
            return '<button type="button" class="mc-color-swatch" data-color="' + c.hex + '" title="' + c.name + '" style="background-color:' + c.hex + '; border:' + (c.border || 'none') + ';"></button>';
        }).join('');

        var m = document.createElement('div');
        m.className = 'mc-modal-backdrop';
        m.innerHTML =
            '<div class="mc-modal" role="dialog" aria-label="Text Color" style="max-width:280px;">' +
                '<h3><i class="fa-regular fa-palette"></i> Text Color</h3>' +
                '<div class="mc-color-grid">' + gridHtml + '</div>' +
                '<div class="mc-modal-actions">' +
                    '<button type="button" class="mc-btn-secondary" data-close>Cancel</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(m);

        function close() { m.remove(); if (state.editor) state.editor.commands.focus(); }

        m.addEventListener('click', function (e) {
            if (e.target === m || e.target.closest('[data-close]')) close();
        });

        m.querySelectorAll('.mc-color-swatch').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var color = this.getAttribute('data-color');
                callback(color === 'inherit' ? null : color);
                close();
            });
        });
    }
    function applyFormat(cmd) {
        if (state.editorMode === 'tiptap' && state.editor) {
            var c = state.editor.chain().focus();
            switch (cmd) {
                case 'bold':      c.toggleBold().run(); break;
                case 'italic':    c.toggleItalic().run(); break;
                case 'underline': c.toggleUnderline().run(); break;
                case 'strike':    c.toggleStrike().run(); break;
                case 'spoiler':   c.toggleMark('spoiler').run(); break;
                
                case 'link':      
                    var { from, to } = state.editor.state.selection;
                    var selectedText = state.editor.state.doc.textBetween(from, to, ' ');
                    var currentHref = state.editor.getAttributes('link').href || '';
                    
                    showLinkModal(selectedText, currentHref, function(url, text) {
                        var chain = state.editor.chain().focus();
                        if (text && text !== selectedText) {
                            // If custom text is provided, replace the selection entirely
                            chain.insertContent('<a href="' + url + '" target="_blank">' + text + '</a>').run();
                        } else {
                            // Apply link to existing selection
                            chain.extendMarkRange('link').setLink({ href: url }).run();
                        }
                    });
                    break;
                    
                case 'color':     
                    showColorModal(function(color) {
                        var chain = state.editor.chain().focus();
                        if (color) {
                            chain.setColor(color).run();
                        } else {
                            chain.unsetColor().run();
                        }
                    });
                    break;
            }
        } else if (state.editorMode === 'fallback') {
            var map = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough' };
            if (map[cmd]) {
                document.execCommand(map[cmd]);
            } else if (cmd === 'link') {
                var selectedText = window.getSelection().toString();
                showLinkModal(selectedText, '', function(url, text) {
                    if (text && text !== selectedText) {
                        document.execCommand('insertHTML', false, '<a href="' + url + '">' + text + '</a>');
                    } else {
                        document.execCommand('createLink', false, url);
                    }
                });
            } else if (cmd === 'color') {
                showColorModal(function(color) {
                    if (color) document.execCommand('foreColor', false, color);
                });
            } else if (cmd === 'spoiler') {
                var text = window.getSelection().toString();
                if (text) document.execCommand('insertHTML', false, '<span data-spoiler="true">' + text + '</span>');
            }
        }
    }
    function onComposerUpdate() {
        updateSendBtn();
    }
    function onComposerKeyDown(e) {
        if (e.key !== 'Enter') return;
        var prefs = getPrefs();
        if (e.shiftKey) return;
        if (prefs.enterToSend) {
            e.preventDefault();
            submitComposer();
        } else if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            submitComposer();
        }
    }
    function updateSendBtn() {
        var text = getComposerText();
        els.sendBtn.disabled = !text || !text.trim();
    }
    function toggleEmojiPicker() {
        if (!els.emojiPicker) return;
        if (!els.emojiPicker.innerHTML) buildEmojiPicker();
        els.emojiPicker.hidden = !els.emojiPicker.hidden;
    }

    // ─── SEND ─────────────────────────────────────────────────────────────
    function fillHiddenTextarea(text) {
        var root = getHelloBoxRoot();
        if (!root) return false;
        var ta = root.querySelector(CONFIG.TEXTAREA_SELECTOR);
        if (!ta) return false;

        var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
        if (!nativeSetter || !nativeSetter.set) return false;
        nativeSetter.set.call(ta, text);

        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }
    async function triggerSend() {
        var root = getHelloBoxRoot();
        if (!root) return false;

        await new Promise(function (r) { setTimeout(r, 60); });
        var btn = root.querySelector(CONFIG.SEND_BTN_SELECTOR);
        if (btn && !btn.disabled) {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
        }
        var ta = root.querySelector(CONFIG.TEXTAREA_SELECTOR);
        if (ta) {
            ta.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
            }));
            return true;
        }
        return false;
    }
    async function submitComposer() {
        var html = getComposerHtml();
        var text = getComposerText();
        if (!text || !text.trim()) return;
        var bb = htmlToBB(html);
        if (!bb) { toast('Nothing to send', 'warning'); return; }

        els.sendBtn.disabled = true;
        try {
            var filled = fillHiddenTextarea(bb);
            if (!filled) {
                toast('Cannot reach HelloBox input', 'error');
                return;
            }
            var sent = await triggerSend();
            if (!sent) {
                toast('Send failed', 'error');
                return;
            }
            clearComposer();
            state.userScrolledUp = false; 
            scheduleScrollToBottom(true);
            if (typeof ForumEventBus !== 'undefined') {
                ForumEventBus.trigger('chat:sent', { bbcode: bb });
            }
            debug('sent:', bb);
        } catch (e) {
            warn('Send error:', e);
            toast('Send failed', 'error');
        } finally {
            updateSendBtn();
        }
    }

    // ─── MESSAGE ACTIONS ──────────────────────────────────────────────────
    function triggerHiddenAction(msgId, actionKey) {
        var srcNode = findSourceNodeById(msgId);
        if (!srcNode) return false;
        var labels = {
            quote: /quota|quote/i,
            edit: /modifica|edit/i,
            delete: /elimina|delete/i
        };
        var target = labels[actionKey];
        if (!target) return false;
        var btns = srcNode.querySelectorAll('.hb-action-btn');
        for (var i = 0; i < btns.length; i++) {
            var tip = btns[i].getAttribute('data-tippy-content') || '';
            if (target.test(tip)) {
                btns[i].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                return true;
            }
        }
        warn('No native ' + actionKey + ' button for msg', msgId);
        return false;
    }
    async function doQuote(msgId) {
        var msg = state.messages.find(function (m) { return m.id === msgId; });
        if (!msg) return;
        var nick = (msg.user && (msg.user.nickname || msg.user.name)) || 'user';
        var date = msg.date instanceof Date ? msg.date : new Date(msg.date);
        var timeStr = formatCompactAbsolute(date);

        // 1. Convert raw BBCode into HTML (fixes the raw [url=...] issue)
        var htmlContent = bbToHTML(msg.content);

        // 2. Build the HTML with our custom attributes
        var quoteHtml = '<blockquote data-author="' + escapeHtml(nick) + '" data-timestamp="' + escapeHtml(timeStr) + '"><p>' + htmlContent + '</p></blockquote><p></p>';

        await initComposer();
        
        // 3. Insert into TipTap
        if (state.editorMode === 'tiptap' && state.editor) {
            state.editor.commands.insertContent(quoteHtml);
        } else {
            // Fallback for non-TipTap
            var fallbackText = '[quote=' + nick + ', ' + timeStr + ']' + msg.content + '[/quote]\n';
            insertIntoComposer(fallbackText);
        }
        
        focusComposer();
    }
    async function doEdit(msgId) {
        triggerHiddenAction(msgId, 'edit');
    }
    function doDelete(msgId) {
        if (!confirm('Delete this message?')) return;
        triggerHiddenAction(msgId, 'delete');
    }
    function onMessageActionsClick(e) {
        var btn = e.target.closest('button[data-mc-act]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        var container = btn.closest('.mc-message');
        if (!container) return;
        var msgId = container.getAttribute('data-mc-id');
        var act = btn.getAttribute('data-mc-act');
        if (!msgId || !act) return;
        if (act === 'quote') doQuote(msgId);
        else if (act === 'edit') doEdit(msgId);
        else if (act === 'delete') doDelete(msgId);
    }
    function focusComposer() {
        if (state.editorMode === 'tiptap' && state.editor) state.editor.commands.focus();
        else if (els.editor) els.editor.focus();
    }

    // ─── SETTINGS ─────────────────────────────────────────────────────────
    function showSettings() {
        var prefs = getPrefs();
        var m = document.createElement('div');
        m.className = 'mc-modal-backdrop';
        m.innerHTML =
            '<div class="mc-modal" role="dialog" aria-label="Chat settings">' +
                '<h3>Settings</h3>' +
                '<label class="mc-setting"><input type="checkbox" data-pref="notifications"' + (prefs.notifications ? ' checked' : '') + '> Desktop notifications</label>' +
                '<label class="mc-setting"><input type="checkbox" data-pref="sound"' + (prefs.sound ? ' checked' : '') + '> Play a sound on new message</label>' +
                '<label class="mc-setting"><input type="checkbox" data-pref="enterToSend"' + (prefs.enterToSend ? ' checked' : '') + '> Send on Enter (Shift+Enter for a newline)</label>' +
                '<div class="mc-modal-actions">' +
                    '<button type="button" class="mc-btn-secondary" data-close>Close</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(m);

        m.addEventListener('click', function (e) {
            if (e.target === m || e.target.closest('[data-close]')) {
                m.remove();
            }
        });
        m.querySelectorAll('input[data-pref]').forEach(function (input) {
            input.addEventListener('change', function () {
                var p = getPrefs();
                p[input.dataset.pref] = input.checked;
                savePrefs(p);
                if (input.dataset.pref === 'notifications' && input.checked && 'Notification' in window) {
                    if (Notification.permission === 'default') Notification.requestPermission();
                }
            });
        });
    }

    // ─── LIFECYCLE ────────────────────────────────────────────────────────
    function open() {
        if (state.open || !state.mounted) return;
        state.open = true;
        document.body.setAttribute('data-mc-open', '1');
        els.panel.classList.add('mc-panel-open');
        els.panel.setAttribute('aria-hidden', 'false');
        els.fab.classList.add('mc-fab-hidden');
        requestAnimationFrame(function () {
            state.userScrolledUp = false;
            scheduleScrollToBottom(true);
            initComposer();
            focusComposer();
        });
        var latest = state.messages[state.messages.length - 1];
        if (latest) {
            var ts = latest.date instanceof Date ? latest.date.getTime() : new Date(latest.date).getTime();
            state.lastSeenAt = ts;
            state.unread = 0;
            saveLastSeen(ts);
            renderUnreadBadge();
        }
        if (typeof ForumEventBus !== 'undefined') {
            ForumEventBus.trigger('chat:opened', { unreadCleared: state.unread === 0 });
        }
    }
    function close() {
        if (!state.open) return;
        state.open = false;
        document.body.removeAttribute('data-mc-open');
        els.panel.classList.remove('mc-panel-open');
        els.panel.setAttribute('aria-hidden', 'true');
        els.fab.classList.remove('mc-fab-hidden');
        els.emojiPicker.hidden = true;
        if (typeof ForumEventBus !== 'undefined') {
            ForumEventBus.trigger('chat:closed', {});
        }
    }
    function toggle() { state.open ? close() : open(); }

    // ─── POLLING ──────────────────────────────────────────────────────────
    function syncNow() {
        if (!getHelloBoxRoot()) return;
        var canonical = readAllMessages();
        if (!canonical.length) return;
        syncMessages(canonical);
        syncPresence();
    }
    var syncThrottled = throttle(syncNow, 250);

    function startPolling() {
        if (state.pollTimer) return;
        syncNow();
        state.pollTimer = setInterval(syncNow, CONFIG.POLL_MS);

        var root = getHelloBoxRoot();
        if (root && window.MutationObserver) {
            state.mutationObserver = new MutationObserver(syncThrottled);
            var target = root.querySelector(CONFIG.MSG_CONTAINER) || root;
            state.mutationObserver.observe(target, { childList: true, subtree: true, characterData: true });
        }
    }
    function stopPolling() {
        if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
        if (state.mutationObserver) { state.mutationObserver.disconnect(); state.mutationObserver = null; }
    }

    // ─── MOUNT ────────────────────────────────────────────────────────────
    function mount() {
        if (state.mounted) return true;
        if (!getHelloBoxRoot()) return false;
        if (document.querySelector('.mc-fab')) { state.mounted = true; return true; }

        els.fab = buildFab();
        document.body.appendChild(els.fab);

        els.panel = buildPanel();
        document.body.appendChild(els.panel);

        els.messages.addEventListener('click', onMessageActionsClick);
        els.panel.addEventListener('click', function (e) { e.stopPropagation(); });

        state.lastSeenAt = loadLastSeen();
        state.mounted = true;
        startPolling();

        setTimeout(syncNow, 200);
        debug('mounted');
        return true;
    }

    function boot() {
        var start = Date.now();
        function attempt() {
            if (getHelloBoxRoot()) {
                var ok = mount();
                if (ok) { state.ready = true; return; }
            }
            if (Date.now() - start > CONFIG.MOUNT_TIMEOUT_MS) {
                debug('hello-box not found, chat not mounted');
                return;
            }
            setTimeout(attempt, 400);
        }
        if (document.readyState === 'complete' || document.readyState === 'interactive') {
            setTimeout(attempt, 0);
        } else {
            document.addEventListener('DOMContentLoaded', attempt, { once: true });
        }
    }

    // ─── PUBLIC API ───────────────────────────────────────────────────────
    var API = {
        boot: boot,
        mount: mount,
        open: open,
        close: close,
        toggle: toggle,
        openToMessage: function (id) { open(); setTimeout(function () { scrollToMessage(id, true); }, 250); },
        send: function (text) { return initComposer().then(function () { insertIntoComposer(text); return submitComposer(); }); },
        state: state,
        _debug: {
            readAllMessages: readAllMessages,
            getHelloBoxRoot: getHelloBoxRoot,
            syncNow: syncNow,
            htmlToBB: htmlToBB
        }
    };

    API.initialize = function () {
        if (state.mounted) return Promise.resolve(true);
        boot();
        return Promise.resolve(true);
    };

    API.destroy = function () {
        stopPolling();
        if (state.mutationObserver) {
            state.mutationObserver.disconnect();
            state.mutationObserver = null;
        }
        if (els.fab && els.fab.parentNode) els.fab.parentNode.removeChild(els.fab);
        if (els.panel && els.panel.parentNode) els.panel.parentNode.removeChild(els.panel);
        state.dom.forEach(function (entry) {
            destroyMessageTippy(entry.clone);
        });
        state.mounted = false;
        state.open = false;
        state.messages = [];
        state.dom.clear();
        userDataCache.clear();
    };

    return API;
})();

if (!window.ForumEnhancer) {
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(function () { ModernChat.boot(); }, 0);
    } else {
        document.addEventListener('DOMContentLoaded', function () { ModernChat.boot(); }, { once: true });
    }
}
