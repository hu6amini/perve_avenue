// Forum Modernizer - Posts Module v2.8
//   + paragraphization: legacy content wrapped in <p>, top-level <br> removed
//   + metadata <br> cleanup (bottomborder adjacency ordering fixed)
//   + trailing-<br> / whitespace net
// v2.5: lite embeds now backed by the self-hosted lite-embed.js module.
//       transformLiteEmbeds and hydrateLiteEmbeds unchanged — they operate
//       on the wrapper / marker level, not the custom element internals.
// v2.7: read-receipt posts are restructured. Two independent signals
//       are required — the ".mback .mtitle" header starting with
//       "Read Receipt:" and the post body ending with a lone <b>
//       containing "<name> has read this message" — before the
//       transform fires. Either alone produces false positives; both
//       together are unambiguous. On match, the original message is
//       wrapped in .modern-quote.long-quote.read-receipt-original
//       (so long originals collapse exactly like any other quote)
//       and the "has read" line becomes a .read-receipt-notice
//       banner. The article picks up .is-read-receipt so the styles
//       stay scoped. Disagreements between the two signals log a
//       warning and skip the transform — user prose that happens to
//       end with "has read this message" no longer restructures.
// v2.8: the modern edit button now proxies through the legacy
//       ".fastedit_button" so in-place editing is available without
//       leaving the topic page. If .fastedit appears within the
//       CONFIG.FAST_EDIT_TIMEOUT window, the future editor module
//       mounts TipTap over the textarea; the header button itself
//       is unchanged. If .fastedit doesn't appear — blocked script,
//       silent error, forum maintenance — the handler navigates to
//       the full-page editor (CODE=08) as a fallback, matching the
//       prior behaviour. getAvailableActions now treats
//       .fastedit_button OR CODE=08 as evidence that edit is
//       available, so the button renders when only fast edit
//       survives a maintenance pass. The reply `<a>` fix and the
//       confirm dialog from v2.7.1 are preserved.
// v2.9: delete-post handling rewritten.
//       - handleDelete suppresses delete_post()'s internal confirm()
//         for the duration of the call so the modern dialog is the
//         only prompt the user sees (fixes the double-confirm bug).
//       - The corresponding modern card is removed the moment the
//         legacy AJAX detaches the .post element, via the shared
//         forumObserver.watchForRemoval API, with a local MutationObserver
//         safety net that also catches the "hidden via display:none" case.
//       - The delete-link fallback selector now also matches
//         href="javascript:delete_post(...)" (previously only
//         onclick was covered).
// v3.0: post-build hash navigation. A fresh page load with
//       #entry<postId>, #lastpost, or #newpost in the URL lands on
//       the hidden legacy anchor — the browser's first-paint
//       fragment scroll fires before the modern cards exist. Once
//       conversion completes, scrollToHashAfterBuild retargets the
//       scroll to the correct modern card. A hashchange listener
//       handles in-page hash changes for the same three anchors.
// v3.1: #entry<postId> retargeting fixed. Two elements carried the
//       same id — the legacy <a id="entry<postId>"> inside .anchor
//       and the modern card — and getElementById returned the legacy
//       anchor (first in document order), which sat inside the
//       rebuilt container, so the contains() fallback never fired
//       and no scroll movement was visible. scrollToHashAfterBuild
//       now resolves every case via data-post-id, and
//       stripLegacyEntryAnchors removes the duplicate id from the
//       legacy anchor so the modern card is the sole canonical
//       fragment target (same shape as the send-page summary cards).
//       The hashchange listener was also fixed: it looked for
//       #modern-posts-container, which getPostsContainer never
//       creates — the real id is #posts-container — so in-page hash
//       changes were a silent no-op.
// v3.2: canonical anchor element inside the modern card. The v3.1
//       fix relied on the <article> itself carrying the id, which
//       coupled scroll-target semantics to the visual container and
//       meant scroll-margin/sticky-header offset had to be applied
//       to the whole card. Instead, the modern card now contains its
//       own <div class="anchor"><a id="entry<postId>"></a></div> as
//       the first child — mirroring the legacy markup exactly. This
//       gives a dedicated zero-size scroll target, lets scroll-
//       margin-top be scoped to .anchor, restores native fragment
//       navigation for #entry<postId> (since the id now resolves to
//       the modern anchor, not the legacy one), and lets
//       scrollToHashAfterBuild go back to a plain getElementById.
//       The broken aria-labelledby="post-title-<id>" (which pointed
//       at nothing) is removed. scrollToHashAfterBuild also gains a
//       post-image-settle correction pass so late lazy-load layout
//       shifts don't strand the smooth scroll mid-flight.
// v3.3: fast edit is now owned entirely by EditorModule. handleEdit
//       hands off via EditorModule.startFastEdit(postEl), which
//       fetches ?act=Post&CODE=08 to get BBCode + hidden fields and
//       POSTs CODE=09 to save — no .fastedit, .fastedit_button,
//       .fastedit_text, .fastedit_send, or .fastedit_canc. The
//       focusFastEditEditor helper (a MutationObserver waiting for
//       the legacy textarea) is gone; EditorModule focuses the
//       ProseMirror surface directly via mode:'fastedit' onCreate.
//       getAvailableActions checks only the CODE=08 link — the
//       .fastedit_button signal is no longer needed. The
//       CODE=08→full-editor fallback survives only for the case
//       where EditorModule failed to load.
// v3.5: correctness, security, performance, and deduplication pass.
//       - Single-pass inert <template> content transform pipeline + allowlist
//         HTML/URL/style sanitizer (fixes live-div parsing and XSS gaps).
//       - Event handler registration is now idempotent and cleanly torn down
//         on reset() via AbortController.
//       - Fixed reaction counts (honors r.count), dead poll Refresh button,
//         nested quotes/spoilers preservation, PM trailing <br> removal,
//         blog user batching + userTitle, dead Twemoji CDN fallback,
//         applyTip() delay forwarding, and confirm-dialog Enter handling.
//       - Capped LightGallery polling, removed eager full-res image probes,
//         batched/deduped @mention user fetches, parallelized viewer context
//         with topic fetch, tightened MutationObservers, and wired up
//         resolveGroupBadge() + shared template/pipeline helpers.
'use strict';

const ForumPostsModule = (function () {
    console.log('🔥 ForumPostsModule v3.5 loaded');

    // ===== USER TIMING: mark script start =====
    if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('posts-module-start');
    }
    // ==========================================

    // ============================================================================
    // CONFIGURATION
    // ============================================================================
    const CONFIG = Object.freeze({
        POST_SELECTOR: '.post',
        POST_ID_PREFIX: 'ee',
        CONTAINER_ID: 'modern-posts-container',
        REACTION_DELAY: 500,
        AVATAR_SIZE: 60,
        WESERV_CDN: 'https://images.weserv.nl/',
        FALLBACK_CDN: 'https://imagecdn.app/v2/image/',
        CACHE: '1y',
        QUALITY: 80,
        OG_WORKER_URL: 'https://og-worker.nhristakiev.workers.dev/?url=',
        EMOJI_FALLBACK_BASE: 'https://upload.forumfree.net/i/fc11517378/emojis/',
        TWEMOJI_FALLBACK_SVG: 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/svg/1f606.svg',
        LIGHTGALLERY_WAIT_TIMEOUT: 10000,
        LIGHTGALLERY_POLL_INTERVAL: 100
    });

    const OG_WORKER_URL = CONFIG.OG_WORKER_URL;

const AVATAR_COLORS = [
  'B4532A','A8505A','8C3B4E','8E4A8B','7A4B8F','6B4E9B','6D5BB5','5B5F9A','4B63B8','3F6B8F',
  '2F6F9F','1F7A7A','2E7D5B','7A6A2B','87571F','9A4F2F','A0522D','B5483D','5B6B82','4A6A60'
];

    let convertedPostIds = new Set();
    let isInitialized = false;
    const postReactions = new Map();
    let activePopup = null;
    let conversionInProgress = false;
    let conversionPending = false;
    const userDataCache = new Map();
    const userDataInFlight = new Map();
    let currentAbortController = null;
    let _relativeTimeTicker = null;
    let _forceBustOnNextFetch = false;
    let eventsAttached = false;
    let eventHandlersController = null;
    let hashChangeController = null;
    let _lgWaitTimer = null;
    let _lgWaitStartedAt = 0;
    let _lgInitTimer = null;
    let _lgInitStartedAt = 0;
    const _rtfCache = new Map();

    // ============================================================================
    // BASIC HTML ESCAPE
    // ============================================================================
    const escapeHtml = (str) => {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    };

    const decodeHtmlEntities = (str) => {
    if (!str || typeof str !== 'string') return str;
    if (str.indexOf('&') === -1) return str;
    const ta = document.createElement('textarea');
    ta.innerHTML = str;
    return ta.value;
};

    const decodeTextNodesInPlace = (node) => {
    if (!node) return;
    if (node.nodeType === 3) {
        node.nodeValue = decodeHtmlEntities(node.nodeValue || '');
        return;
    }
    if (node.nodeType === 1) {
        Array.from(node.childNodes).forEach(decodeTextNodesInPlace);
    }
};

    // Normalise a YouTube/Vimeo time value into seconds.
// Handles "90", "90s", "1m30s", "1h2m3s".
// Returns null if the input is empty, malformed, or resolves to 0.
function parseTimeString(t) {
    if (t == null) return null;
    const s = String(t).trim().toLowerCase();
    if (!s) return null;
    if (/^\d+$/.test(s)) {
        const n = parseInt(s, 10);
        return n > 0 ? n : null;
    }
    const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (!m || (!m[1] && !m[2] && !m[3])) return null;
    const h  = parseInt(m[1] || '0', 10);
    const mn = parseInt(m[2] || '0', 10);
    const sc = parseInt(m[3] || '0', 10);
    const total = h * 3600 + mn * 60 + sc;
    return total > 0 ? total : null;
}
    // ----------------------------------------------------------------------------
// SYNTAX HIGHLIGHTING
// A deliberately small generic tokenizer. Handles the shapes common to every
// language in the reader-side pipeline — line/block comments, strings,
// numbers, and a curated keyword union. Not a real parser; produces a
// visual hint, not a correctness guarantee. Kept identical to the version
// in the messenger so preview and reader output match.
// ----------------------------------------------------------------------------
const CODE_HIGHLIGHT_KEYWORDS = [
    'abstract','as','assert','async','await','bool','break','case','catch','class','const','continue',
    'def','default','del','delete','do','elif','else','enum','except','export','extends','False','false',
    'final','finally','float','for','from','func','function','global','goto','if','import','in',
    'int','interface','is','lambda','let','match','module','new','None','null','not','or','pass','print',
    'private','protected','public','raise','return','self','static','str','super','switch','this','throw',
    'True','true','try','typeof','var','void','while','with','yield'
].join('|');

const highlightCode = (codeText) => {
    if (codeText == null) return '';
    let html = String(codeText)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const stash = [];
    const keep = (htmlStr) => {
        const key = '\uE000A' + stash.length.toString(36) + 'Z\uE001';
        stash.push(htmlStr);
        return key;
    };

    // Single pass for comments and strings so "//" or "/*" inside strings
    // and quotes inside comments do not clobber one another.
    html = html.replace(
        /(\/\*[\s\S]*?\*\/)|(^|[^:\w])(\/\/[^\n]*)|(^|\n)([ \t]*)(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/g,
        (m, blockCom, linePre, lineCom, hashNl, hashWs, hashCom, str) => {
            if (blockCom) return keep('<span class="code-comment">' + blockCom + '</span>');
            if (lineCom) return linePre + keep('<span class="code-comment">' + lineCom + '</span>');
            if (hashCom) {
                if (/^#[0-9a-fA-F]{3,8}$/.test(hashCom.trim())) return m;
                return hashNl + hashWs + keep('<span class="code-comment">' + hashCom + '</span>');
            }
            if (str) return keep('<span class="code-string">' + str + '</span>');
            return m;
        }
    );

    // Numbers
    html = html.replace(/\b\d+(?:\.\d+)?\b/g, '<span class="code-number">$&</span>');

    // Keywords
    html = html.replace(new RegExp('\\b(' + CODE_HIGHLIGHT_KEYWORDS + ')\\b', 'g'), '<span class="code-keyword">$1</span>');

    // Restore
    html = html.replace(/\uE000A([0-9a-z]+)Z\uE001/g, (m, idx) => stash[parseInt(idx, 36)]);

    return html;
};

    // ============================================================================
    // PARAGRAPHIZATION
    // Converts legacy HTML that relies on <br> for structure into modern
    // block-level HTML wrapped in <p>. Every top-level <br> acts as a
    // paragraph boundary; runs of text between boundaries become <p>
    // elements. Block-level elements (divs from transforms, headings,
    // tables, lists) pass through untouched. Standalone post images are
    // treated as block-level so the CLS wrapper produces a block later.
    // Twemoji images stay inline.
    //
    // Recurses into .quote-content and .spoiler-content-inner, whose
    // bodies are cloned from legacy HTML and may carry their own <br>
    // structure.
    // ============================================================================
    // Parse HTML into an inert DocumentFragment (<template>) so untrusted
    // markup never triggers image loads or inline handlers during transforms.
    function parseInertHTML(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = (html && typeof html === 'string') ? html : '';
        return tpl;
    }

    const PARAGRAPH_BLOCK_TAGS = new Set([
        'H1','H2','H3','H4','H5','H6',
        'DIV','P','UL','OL','LI',
        'BLOCKQUOTE','PRE','TABLE','HR',
        'SECTION','ARTICLE','FIGURE',
        'HEADER','FOOTER','ASIDE','NAV',
        'DL','DT','DD','FORM'
    ]);

    function paragraphizeNode(container) {
        if (!container) return;
        const newChildren = [];
        let inlineBuffer = [];

        function hasVisibleContent(nodes) {
            return nodes.some(n => {
                if (n.nodeType === 3) return n.nodeValue.trim().length > 0;
                if (n.nodeType === 1) return n.tagName !== 'BR';
                return false;
            });
        }

        function flushBuffer() {
            if (!hasVisibleContent(inlineBuffer)) {
                inlineBuffer = [];
                return;
            }
            const p = document.createElement('p');
            inlineBuffer.forEach(n => p.appendChild(n));
            newChildren.push(p);
            inlineBuffer = [];
        }

        Array.from(container.childNodes).forEach(child => {
            if (child.nodeType === 1 && child.tagName === 'BR') {
                flushBuffer();
                return;
            }
            if (child.nodeType === 1 && PARAGRAPH_BLOCK_TAGS.has(child.tagName)) {
                flushBuffer();
                newChildren.push(child);
                return;
            }
            if (child.nodeType === 1 &&
                child.tagName === 'IMG' &&
                !isTwemojiLike(child) &&
                !hasVisibleContent(inlineBuffer)) {
                inlineBuffer = [];
                newChildren.push(child);
                return;
            }
            inlineBuffer.push(child);
        });

        flushBuffer();

        while (container.firstChild) container.removeChild(container.firstChild);
        newChildren.forEach(n => container.appendChild(n));

        // Recurse directly on nested quote/spoiler bodies (no innerHTML re-parse).
        Array.from(container.querySelectorAll('.quote-content, .spoiler-content-inner')).forEach(el => {
            paragraphizeNode(el);
        });
    }

    function paragraphizeHtml(html) {
        if (!html || typeof html !== 'string') return html;
        try {
            const tpl = parseInertHTML(html);
            paragraphizeNode(tpl.content);
            return tpl.innerHTML;
        } catch (e) {
            console.warn('[PostsModule] paragraphizeHtml failed:', e);
            return html;
        }
    }

    // ============================================================================
    // URL & STYLE SAFETY + ALLOWLIST HTML SANITIZER
    // ============================================================================
    const URL_ATTRS = new Set([
        'href', 'src', 'action', 'formaction', 'xlink:href',
        'poster', 'cite', 'background', 'data'
    ]);

    const DROP_WITH_CONTENT_TAGS = new Set([
        'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET',
        'SVG', 'MATH', 'BASE', 'LINK', 'META', 'FORM', 'NOSCRIPT',
        'TEMPLATE', 'FRAME', 'FRAMESET', 'PORTAL', 'HEAD', 'TITLE', 'TEXTAREA'
    ]);

    const ALLOWED_TAGS = new Set([
        'A', 'ABBR', 'ADDRESS', 'ARTICLE', 'ASIDE', 'AUDIO', 'B', 'BDI', 'BDO',
        'BIG', 'BLOCKQUOTE', 'BR', 'BUTTON', 'CAPTION', 'CENTER', 'CITE', 'CODE',
        'COL', 'COLGROUP', 'DD', 'DEL', 'DETAILS', 'DFN', 'DIV', 'DL', 'DT', 'EM',
        'FIGCAPTION', 'FIGURE', 'FONT', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5',
        'H6', 'HEADER', 'HR', 'I', 'IMG', 'INPUT', 'INS', 'KBD', 'LABEL', 'LI',
        'LITE-VIMEO', 'LITE-YOUTUBE', 'MAIN', 'MARK', 'NAV', 'OL', 'P', 'PICTURE',
        'PRE', 'Q', 'RP', 'RT', 'RUBY', 'S', 'SAMP', 'SECTION', 'SMALL', 'SOURCE',
        'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUMMARY', 'SUP', 'TABLE', 'TBODY',
        'TD', 'TFOOT', 'TH', 'THEAD', 'TIME', 'TR', 'TRACK', 'U', 'UL', 'VAR',
        'VIDEO', 'WBR'
    ]);

    function isSafeUrl(url, options) {
        if (url == null) return false;
        const allowDataImage = Boolean(options && options.allowDataImage);
        const allowMailTel = !options || options.allowMailTel !== false;
        // Strip ASCII control chars and surrounding whitespace to defeat
        // obfuscations like "java\nscript:" or "\x00javascript:".
        const cleaned = String(url).replace(/[\u0000-\u0020\u007f]+/g, '');
        if (!cleaned) return false;
        // Relative URLs, fragments, and query strings.
        if (/^(?:\/(?!\/)|\.{1,2}\/|#|\?)/.test(cleaned)) return true;
        // Protocol-relative URLs (//cdn.example.com/...)
        if (/^\/\/[a-z0-9]/i.test(cleaned)) return true;
        // Explicit scheme check.
        const schemeMatch = cleaned.match(/^([a-z][a-z0-9+.-]*):/i);
        if (!schemeMatch) {
            // No scheme present (e.g. "foo/bar.png")
            return true;
        }
        const scheme = schemeMatch[1].toLowerCase();
        if (scheme === 'http' || scheme === 'https') return true;
        if (allowMailTel && (scheme === 'mailto' || scheme === 'tel')) return true;
        if (allowDataImage && scheme === 'data') {
            return /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]+$/i.test(cleaned);
        }
        return false;
    }

    function escapeCssUrl(url) {
        return String(url).replace(/["'\\\n\r()]/g, c => encodeURIComponent(c));
    }

    function sanitizeStyleValue(styleValue) {
        if (!styleValue) return '';
        const cleaned = String(styleValue).replace(/[\u0000-\u001f\u007f]+/g, ' ');
        // Block legacy IE expressions, script schemes, bindings, and @import.
        if (/(?:expression|behavior|-moz-binding|@import|javascript:|vbscript:)/i.test(cleaned)) {
            return '';
        }
        // Validate every url(...) inside the style declaration.
        let unsafe = false;
        cleaned.replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (m, q, inner) => {
            if (!isSafeUrl(inner.trim(), { allowDataImage: true, allowMailTel: false })) {
                unsafe = true;
            }
            return m;
        });
        return unsafe ? '' : cleaned;
    }

    function sanitizeSrcset(value) {
        if (!value) return '';
        const parts = String(value).split(',').map(s => s.trim()).filter(Boolean);
        const safe = [];
        for (const part of parts) {
            const firstWs = part.search(/\s/);
            const urlPart = firstWs === -1 ? part : part.slice(0, firstWs);
            if (isSafeUrl(urlPart, { allowDataImage: false, allowMailTel: false })) {
                safe.push(part);
            }
        }
        return safe.join(', ');
    }

    function sanitizeNode(root) {
        if (!root) return root;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, null);
        const toDrop = [];
        const toUnwrap = [];
        let node;
        while ((node = walker.nextNode())) {
            const tag = node.tagName ? node.tagName.toUpperCase() : '';
            if (DROP_WITH_CONTENT_TAGS.has(tag)) {
                toDrop.push(node);
                continue;
            }
            if (!ALLOWED_TAGS.has(tag)) {
                toUnwrap.push(node);
                continue;
            }
            if (tag === 'INPUT') {
                const inputType = (node.getAttribute('type') || '').toLowerCase();
                if (inputType !== 'radio') {
                    toDrop.push(node);
                    continue;
                }
            }
            const attrs = node.attributes;
            for (let i = attrs.length - 1; i >= 0; i--) {
                const attr = attrs[i];
                const name = attr.name.toLowerCase();
                const val = attr.value;
                if (name.startsWith('on')) {
                    node.removeAttribute(attr.name);
                } else if (name === 'style') {
                    const safeStyle = sanitizeStyleValue(val);
                    if (safeStyle) node.setAttribute(attr.name, safeStyle);
                    else node.removeAttribute(attr.name);
                } else if (name === 'srcset') {
                    const safeSet = sanitizeSrcset(val);
                    if (safeSet) node.setAttribute(attr.name, safeSet);
                    else node.removeAttribute(attr.name);
                } else if (URL_ATTRS.has(name)) {
                    const allowDataImage = (name === 'src' && tag === 'IMG');
                    const allowMailTel = (name === 'href');
                    if (!isSafeUrl(val, { allowDataImage, allowMailTel })) {
                        node.removeAttribute(attr.name);
                    }
                }
            }
        }
        toDrop.forEach(el => { if (el.parentNode) el.remove(); });
        // Unwrap bottom-up so nested unknown elements keep their safe text/children.
        for (let i = toUnwrap.length - 1; i >= 0; i--) {
            const el = toUnwrap[i];
            const parent = el.parentNode;
            if (!parent) continue;
            while (el.firstChild) parent.insertBefore(el.firstChild, el);
            parent.removeChild(el);
        }
        return root;
    }

    const sanitizeHTML = (dirty) => {
        if (!dirty || typeof dirty !== 'string') return '';
        const template = parseInertHTML(dirty);
        sanitizeNode(template.content);
        return template.innerHTML;
    };

    const setSanitizedHTML = (element, htmlString) => {
        element.innerHTML = sanitizeHTML(htmlString);
    };

    const createElementFromHTML = (htmlString) => {
        const template = parseInertHTML(htmlString);
        sanitizeNode(template.content);
        return template.content.firstElementChild;
    };

    // ============================================================================
    // PAGE VALIDATION
    // ============================================================================
    function isValidPage() {
        const bodyId = document.body.id;
        if (bodyId === 'topic' || bodyId === 'send' || bodyId === 'blog' || bodyId === 'msg') return true;
        if (bodyId === 'search') return document.querySelector('.topic.member_posts') !== null;
        return false;
    }

    // ============================================================================
    // RELATIVE TIME & DATE PARSING
    // ============================================================================
function getBodyLanguage() {
    const classList = document.body.className.split(/\s+/);
    const lastClass = classList[classList.length - 1];
    const european = ['it', 'es', 'fr', 'de', 'pt', 'nl', 'sv', 'no', 'da', 'fi', 'pl', 'hu', 'cs', 'ro', 'bg', 'el'];
    if (european.includes(lastClass)) return 'eu';
    if (lastClass === 'en') return 'us';
    return null; // unknown
}

function parseDateFromTitle(title) {
    if (!title) return null;
    title = title.replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?:(\d+)/i, '$1:$2 $3');
    const nums = title.match(/\d+/g);
    if (!nums || nums.length < 3) return null;

    let year, month, day, hour = 0, minute = 0, second = 0;
    const format = getBodyLanguage();

    // Determine date order
    let isUS = false;
    if (format === 'us') isUS = true;
    else if (format === 'eu') isUS = false;
    else {
        // Fallback: AM/PM detection for date order
        const hasMeridiem = /[ap]m/i.test(title);
        isUS = hasMeridiem;
    }

    if (isUS) {
        month = parseInt(nums[0], 10) - 1;
        day = parseInt(nums[1], 10);
        year = parseInt(nums[2], 10);
    } else {
        day = parseInt(nums[0], 10);
        month = parseInt(nums[1], 10) - 1;
        year = parseInt(nums[2], 10);
    }

    // Time parts
    if (nums.length >= 4) {
        hour = parseInt(nums[3], 10);
        minute = parseInt(nums[4] || 0, 10);
        second = parseInt(nums[5] || 0, 10);
    }

    // ---- FIX: ALWAYS adjust for AM/PM if present ----
    const hasMeridiem = /[ap]m/i.test(title);
    if (hasMeridiem) {
        if (/pm/i.test(title) && hour < 12) hour += 12;
        if (/am/i.test(title) && hour === 12) hour = 0;
    }

    return new Date(year, month, day, hour, minute, second);
}

        function getRelativeTimeString(date) {
        if (!date || isNaN(date.getTime())) return 'Unknown';
        const now = new Date();
        const diff = date - now;
        const absDiff = Math.abs(diff) / 1000;
        const locale = document.documentElement.lang || 'en';
        let rtf = _rtfCache.get(locale);
        if (!rtf) {
            rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
            _rtfCache.set(locale, rtf);
        }
        // Math.trunc truncates toward zero: -1.185 → -1. Math.floor on
        // negative values rounds away from zero (-1.185 → -2), inflating
        // every "N hours/minutes ago" by 1 whenever the elapsed count
        // isn't an exact integer. Same fix as boards.js.
        if (absDiff < 60)       return rtf.format(Math.trunc(diff / 1000), 'second');
        if (absDiff < 3600)     return rtf.format(Math.trunc(diff / 60000), 'minute');
        if (absDiff < 86400)    return rtf.format(Math.trunc(diff / 3600000), 'hour');
        if (absDiff < 2592000)  return rtf.format(Math.trunc(diff / 86400000), 'day');
        if (absDiff < 31536000) return rtf.format(Math.trunc(diff / 2592000000), 'month');
        return rtf.format(Math.trunc(diff / 31536000000), 'year');
    }
    
    // ============================================================================
    // API USER DATA FETCHING
    // ============================================================================
    function fetchUserData(mid, signal) {
    if (mid == null) return Promise.resolve(null);
    const key = String(mid);                                  // ← normalize
    if (userDataCache.has(key)) return Promise.resolve(userDataCache.get(key));
    if (!signal && userDataInFlight.has(key)) return userDataInFlight.get(key);

    const request = (async () => {
        try {
            const response = await fetch('/api.php?mid=' + encodeURIComponent(key) + '&_=' + Date.now(), { signal, credentials: 'same-origin', cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            const user = data['m' + key] || data.info;
            if (user && user.id) {
                userDataCache.set(key, user);                 // ← normalized
                return user;
            }
            return null;
        } catch (e) {
            if (e && e.name !== 'AbortError') console.error('[PostsModule] API error for MID', mid, e);
            return null;
        } finally {
            if (!signal) userDataInFlight.delete(key);
        }
    })();

    if (!signal) userDataInFlight.set(key, request);
    return request;
}

    // Authors on a topic page are fetched fresh (cache-busted) but in ONE
    // request — /api.php?mid=a,b,c (the same comma form modals.js uses) — instead
    // of one request per author. Ids the batch does not return are fetched
    // individually, exactly as before.
    async function fetchUserBatch(mids, signal) {
        let leftover = mids;
        try {
            const response = await fetch('/api.php?mid=' + mids.map(encodeURIComponent).join(',') + '&_=' + Date.now(),
                { signal, credentials: 'same-origin', cache: 'no-store' });
            if (response.ok) {
                const data = await response.json();
                leftover = [];
                mids.forEach(function (mid) {
                    const user = data && data['m' + mid];
                    if (user && user.id) userDataCache.set(mid, user);
                    else leftover.push(mid);
                });
            }
        } catch (e) {
            if (e && e.name === 'AbortError') return;
        }
        if (leftover.length) await Promise.all(leftover.map(mid => fetchUserData(mid, signal)));
    }

    async function fetchMultipleUsers(midList, options) {
        const abortPrevious = !options || options.abortPrevious !== false;
        const uniqueMids = [...new Set(midList.filter(Boolean).map(String))]
            .filter(mid => !userDataCache.has(mid) && !userDataInFlight.has(mid));
        if (uniqueMids.length === 0) {
            // Wait for any already-in-flight requests for the requested ids.
            const pending = [...new Set(midList.filter(Boolean).map(String))]
                .map(mid => userDataInFlight.get(mid))
                .filter(Boolean);
            if (pending.length) await Promise.all(pending);
            return;
        }
        let signal;
        if (abortPrevious) {
            currentAbortController?.abort();
            currentAbortController = new AbortController();
            signal = currentAbortController.signal;
        }
        try {
            if (uniqueMids.length === 1) {
                await fetchUserData(uniqueMids[0], signal);
                return;
            }
            const BATCH_MAX = 20;
            const jobs = [];
            for (let i = 0; i < uniqueMids.length; i += BATCH_MAX) {
                jobs.push(fetchUserBatch(uniqueMids.slice(i, i + BATCH_MAX), signal));
            }
            await Promise.all(jobs);
        } catch (e) {}
    }

    // ============================================================================
    // AVATAR HANDLING
    // ============================================================================
    function isValidAvatarUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const trimmed = url.trim();
        if (!/^(https?:)?\/\//i.test(trimmed)) return false;
        if (trimmed === 'http' || trimmed === 'https' || trimmed === '//') return false;
        return true;
    }

    function getColorFromNickname(nickname, userId) {
        let hash = 0;
        const str = nickname || userId || 'user';
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        const colorIndex = Math.abs(hash) % AVATAR_COLORS.length;
        return AVATAR_COLORS[colorIndex];
    }

    function isProxyUrl(src) {
    return !!src && /^https?:\/\/([^\/]+\.)?(weserv\.nl|wsrv\.nl|imagecdn\.app)\//i.test(src);
}

function getOriginalImageUrl(img) {
    const saved = img.getAttribute('data-original');
    if (saved) return saved;
    try {
        const url = new URL(img.src);
        if (url.hostname === 'imagecdn.app') {
            return decodeURIComponent(url.pathname.replace('/v2/image/', ''));
        }
        return url.searchParams.get('url');
    } catch (e) {
        return null;
    }
}

function buildImageCdnUrl(originalSrc, weservSrc) {
    let out = CONFIG.FALLBACK_CDN + encodeURIComponent(originalSrc) + '?format=webp';
    try {
        // keep avatar sizing
        const params = new URL(weservSrc).searchParams;
        if (params.get('w') && params.get('h')) {
            out += '&width=' + params.get('w') + '&height=' + params.get('h') + '&fit=cover';
        }
    } catch (e) {}
    return out;
}

// Moves one step: weserv -> ImageCDN -> original
function advanceImageFallback(img) {
    const src = img.src;
    if (!isProxyUrl(src)) return false;
    const original = getOriginalImageUrl(img);
    if (!original) return false;
    img.setAttribute('data-original', original);

    if (src.indexOf('imagecdn.app') === -1) {
        img.setAttribute('data-optimized', 'fallback');
        img.src = buildImageCdnUrl(original, src);
    } else {
        img.setAttribute('data-optimized', 'failed');
        img.src = original;
    }
    return true;
}

    function optimizeImageUrl(url, width, height) {
        if (!isValidAvatarUrl(url)) return null;
        const lowerUrl = url.toLowerCase();
        if (isProxyUrl(url) || lowerUrl.indexOf('data:') === 0) return url;
        const targetWidth = width || CONFIG.AVATAR_SIZE;
        const targetHeight = height || CONFIG.AVATAR_SIZE;
        const isGif = (lowerUrl.indexOf('.gif') !== -1 || /\.gif($|\?|#)/i.test(lowerUrl));
        const outputFormat = 'webp';
        const quality = CONFIG.QUALITY;
        const encodedUrl = encodeURIComponent(url);
        let optimizedUrl = CONFIG.WESERV_CDN + '?url=' + encodedUrl +
            '&output=' + outputFormat +
            '&maxage=' + CONFIG.CACHE +
            '&q=' + quality +
            '&w=' + targetWidth +
            '&h=' + targetHeight +
            '&fit=cover' +
            '&a=attention' +
            '&il';
        if (isGif) optimizedUrl += '&n=-1&lossless=true';
        return optimizedUrl;
    }

    function getUserAvatarData(user, username, userId) {
        function isDefaultAvatarUrl(url) {
            if (!url) return false;
            return url.includes('style_images/default_avatar.png');
        }
        if (user?.avatar && isValidAvatarUrl(user.avatar) && !isDefaultAvatarUrl(user.avatar)) {
            let avatarUrl = user.avatar;
            if (avatarUrl.startsWith('//')) avatarUrl = 'https:' + avatarUrl;
            if (avatarUrl.startsWith('http://') && window.location.protocol === 'https:') {
                avatarUrl = avatarUrl.replace('http://', 'https://');
            }
            const optimized = optimizeImageUrl(avatarUrl, CONFIG.AVATAR_SIZE, CONFIG.AVATAR_SIZE);
            if (optimized) return { type: 'img', url: optimized };
        }
        const initial = username ? username.charAt(0).toUpperCase() : '?';
        const safeInitial = (/[A-Z0-9]/i.test(initial)) ? initial : '?';
        const bgColor = getColorFromNickname(username, userId);
        return { type: 'initial', initial: safeInitial, bgColor: bgColor };
    }

    // ============================================================================
    // HELPERS
    // ============================================================================
    function getPostsContainer() {
    // The enhancer pre-creates the wrapper and its slots. If we're
    // somehow running outside that flow (defensive), fall back to
    // a minimal wrapper so the module doesn't crash.
    var wrapper = document.getElementById('modern-forum-wrapper');
    if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.id = 'modern-forum-wrapper';
        wrapper.className = 'modern-forum-wrapper';
        var carousel = document.querySelector('.carousel-wrapper');
        if (carousel && carousel.parentNode) {
            carousel.parentNode.insertBefore(wrapper, carousel.nextSibling);
        } else {
            document.body.insertBefore(wrapper, document.body.firstChild);
        }
    }

    var container = document.getElementById(CONFIG.CONTAINER_ID);
    if (container) return container;

    // Slot missing (older enhancer build) — create it at the correct
    // position within the wrapper: after topic-header if present,
    // else at the top.
    container = document.createElement('div');
    container.id = CONFIG.CONTAINER_ID;
    container.className = 'modern-posts-container';
    var header = wrapper.querySelector('#modern-topic-header');
    if (header) {
        header.parentNode.insertBefore(container, header.nextSibling);
    } else {
        wrapper.appendChild(container);
    }
    return container;
}

    function isValidPost(postEl) {
        if (!postEl) return false;
        const id = postEl.getAttribute('id');
        if (id && id.startsWith(CONFIG.POST_ID_PREFIX)) return true;
        if (document.body.id === 'msg') return getMsidFromPost(postEl) !== null;
        return false;
    }

    function getPostId($post) {
        const fullId = $post.getAttribute('id');
        if (fullId && fullId.startsWith(CONFIG.POST_ID_PREFIX)) return fullId.replace(CONFIG.POST_ID_PREFIX, '');
        if (document.body.id === 'msg') return getMsidFromPost($post);
        return null;
    }

    function getMsidFromPost($post) {
        const deleteLink = $post.querySelector('a[onclick*="CODE=05"]');
        if (deleteLink) {
            const match = deleteLink.getAttribute('onclick').match(/MSID=(\d+)/);
            if (match) return match[1];
        }
        const replyLink = $post.querySelector('a[href*="CODE=04"]');
        if (replyLink) {
            const match = replyLink.href.match(/MSID=(\d+)/);
            if (match) return match[1];
        }
        return null;
    }

    function getMidFromPost($post) {
        const nickLink = $post.querySelector('.nick a');
        if (nickLink) {
            const match = nickLink.href.match(/MID=(\d+)/);
            if (match) return match[1];
        }
        const avatarLink = $post.querySelector('.avatar a');
        if (avatarLink) {
            const match = avatarLink.href.match(/MID=(\d+)/);
            if (match) return match[1];
        }
        return null;
    }

    // ============================================================================
    // DATA EXTRACTION (topics)
    // ============================================================================
    function getUsername($post) {
        const nickLink = $post.querySelector('.nick a');
        return nickLink ? nickLink.textContent.trim() : 'Unknown';
    }

    function getGroupText($post) {
        const groupDd = $post.querySelector('.u_group dd');
        return groupDd ? groupDd.textContent.trim() : '';
    }

    function getPostCount($post) {
        const postsLink = $post.querySelector('.u_posts dd a');
        return postsLink ? postsLink.textContent.trim() : '0';
    }

    function getReputation($post) {
        const repLink = $post.querySelector('.u_reputation dd a');
        if (!repLink) return '0';
        return repLink.textContent.trim().replace('+', '');
    }

    function getIsOnline($post) {
        const statusTitle = $post.querySelector('.u_status');
        if (!statusTitle) return false;
        const title = statusTitle.getAttribute('title') || '';
        return title.toLowerCase().includes('online');
    }

    function getUserTitleAndIcon($post) {
        const uRankSpan = $post.querySelector('.u_rank');
        if (!uRankSpan) return { title: 'Member', iconClass: 'fa-medal fa-regular' };
        const icon = uRankSpan.querySelector('i');
        let iconClass = '';
        if (icon) {
            let classAttr = icon.getAttribute('class') || '';
            if (classAttr.includes('fa-solid')) classAttr = classAttr.replace('fa-solid', 'fa-regular');
            iconClass = classAttr;
        } else {
            iconClass = 'fa-medal fa-regular';
        }
        const rankSpan = uRankSpan.querySelector('span');
        let title = rankSpan ? rankSpan.textContent.trim() : uRankSpan.textContent.trim();
        if (title === 'Member') {
            const stars = $post.querySelectorAll('.u_rank i.fa-star').length;
            if (stars === 3) title = 'Famous';
            else if (stars === 2) title = 'Senior';
            else if (stars === 1) title = 'Junior';
        }
        return { title: title || 'Member', iconClass: iconClass };
    }

    function stripPrecedingBrs(el) {
        if (!el) return;
        let prev = el.previousSibling;
        while (prev && prev.nodeType === Node.ELEMENT_NODE && prev.tagName === 'BR') {
            const toRemove = prev;
            prev = prev.previousSibling;
            toRemove.remove();
        }
    }

    function stripLegacyMetadataNodes(root, options) {
        const opts = options || {};
        if (opts.stripReactionWidget) {
            root.querySelectorAll('.st-emoji-widget').forEach(w => {
                stripPrecedingBrs(w);
                w.remove();
            });
        }
        if (opts.stripEdit !== false) {
            root.querySelectorAll('.edit').forEach(edit => {
                stripPrecedingBrs(edit);
                edit.remove();
            });
        }
        if (opts.stripSignature !== false) {
            root.querySelectorAll('.signature').forEach(el => el.remove());
        }
        if (opts.stripBottomBorder !== false) {
            // Strip <br>s adjacent to .bottomborder BEFORE removing it.
            root.querySelectorAll('br').forEach(br => {
                const prev = br.previousElementSibling;
                const next = br.nextElementSibling;
                if (next?.classList?.contains('bottomborder') ||
                    prev?.classList?.contains('bottomborder')) {
                    br.remove();
                }
            });
            root.querySelectorAll('.bottomborder').forEach(el => el.remove());
        }
        if (opts.stripTrailingNoise !== false) {
            let last = root.lastChild;
            while (last) {
                if (last.nodeType === Node.TEXT_NODE && !last.nodeValue.trim()) {
                    root.removeChild(last);
                } else if (last.nodeType === Node.ELEMENT_NODE && last.tagName === 'BR') {
                    root.removeChild(last);
                } else {
                    break;
                }
                last = root.lastChild;
            }
        }
    }

    function removeEmptyParagraphsNode(root) {
        root.querySelectorAll('p').forEach(p => {
            if (!p.textContent.trim() && !p.querySelector('img, video, audio, iframe, lite-youtube, lite-vimeo, br, hr, input')) {
                p.remove();
            }
        });
    }

    // Single-pass inert DOM transformation pipeline. Parses raw HTML once
    // into a <template> DocumentFragment, runs every legacy transform directly
    // on DOM nodes, paragraphizes, and sanitizes before serializing once.
    function transformContentPipeline(source, options) {
        const opts = options || {};
        const tpl = document.createElement('template');
        const root = tpl.content;

        if (typeof source === 'string') {
            if (!source) return '';
            tpl.innerHTML = source;
        } else if (source && source.nodeType) {
            const clone = source.cloneNode(true);
            while (clone.firstChild) root.appendChild(clone.firstChild);
        } else {
            return '';
        }

        if (opts.beforeStrip) opts.beforeStrip(root);
        stripLegacyMetadataNodes(root, opts);
        if (opts.removeEmptyParagraphs) removeEmptyParagraphsNode(root);

        transformEmbeddedLinksNode(root);
        transformLegacyVideosNode(root);
        transformLegacyQuotesAndSpoilersNode(root);
        transformLegacyAttachmentsNode(root);
        transformLegacyCodeBlocksNode(root);
        transformLegacyIframesNode(root);
        transformLiteEmbedsNode(root);
        transformLegacySocialEmbedsNode(root);
        transformUserTagsNode(root);
        transformNSFWTagsNode(root);
        paragraphizeNode(root);
        sanitizeNode(root);

        return tpl.innerHTML.trim();
    }

    function getCleanContent($post) {
        let contentTable = $post.querySelector('.right.Item table.color');
        if (!contentTable) contentTable = $post.querySelector('td.Item table.color');
        if (!contentTable) return '';
        return transformContentPipeline(contentTable, { removeEmptyParagraphs: true });
    }

    function transformContentHtmlString(html) {
        if (!html || typeof html !== 'string') return '';
        return transformContentPipeline(html);
    }

function postProcessPreviewContent(el) {
    if (!el) return Promise.resolve();

    fixMissingImageDimensions(el);
    applyFaviconsToMessageLinks(el);
    wrapImagesWithDimensions(el);

    // Collapsed previews clip content to height 0, which prevents
    // loading="lazy" images from ever entering the viewport — and
    // therefore from ever firing `load`. Force eager loading so the
    // settle promise below actually settles.
    el.querySelectorAll('img[loading="lazy"]').forEach(img => {
        img.loading = 'eager';
    });

    return new Promise(resolve => {
        const imgs = el.querySelectorAll('img');
        let pending = 0;
        const settle = () => {
            if (pending > 0) return;
            initQuotesAndSpoilers();
            try { hydrateSocialEmbeds(el); } catch (e) {}
            try { hydrateLiteEmbeds(el);   } catch (e) {}
            whenTippyReady(() => autoTippyFromTitle(el));
            resolve();
        };
        imgs.forEach(img => {
            if (img.classList.contains('twemoji')) return;
            if (img.complete && img.naturalWidth > 0) return;
            pending++;
            img.addEventListener('load',  () => { pending--; settle(); }, { once: true });
            img.addEventListener('error', () => { pending--; settle(); }, { once: true });
        });
        if (pending === 0) settle();
    });
}

    function getSignatureHtml($post) {
        const signature = $post.querySelector('.signature');
        if (!signature) return '';
        return paragraphizeHtml(signature.innerHTML);
    }

    function getEditInfo($post) {
        const editSpan = $post.querySelector('.edit');
        if (!editSpan) return null;
        const fullText = editSpan.textContent.trim();
        const parts = fullText.split(' - ');
        if (parts.length < 2) return null;
        const editorPart = parts.slice(0, -1).join(' - ');
        const dateStr = parts[parts.length - 1].trim();
        const date = parseDateFromTitle(dateStr);
        if (!date || isNaN(date.getTime())) return null;
        return { editor: editorPart, relative: getRelativeTimeString(date), rawDate: date };
    }

    function getLikes($post) {
        const pointsPos = $post.querySelector('.points .points_pos');
        return pointsPos ? parseInt(pointsPos.textContent) || 0 : 0;
    }

    function getReactionData($post) {
        let hasReactions = false, reactionCount = 0, reactions = [];
        const allContainers = $post.querySelectorAll('.st-emoji-container');
        allContainers.forEach(container => {
            const counters = container.querySelectorAll('.st-emoji-counter');
            counters.forEach(counter => {
                const count = parseInt(counter.getAttribute('data-count') || counter.textContent || 0);
                if (count > 0) { hasReactions = true; reactionCount += count; }
            });
        });
        let widgetContainer = null;
        const widget = $post.querySelector('.st-emoji-widget');
        if (widget) widgetContainer = widget.querySelector('.st-emoji-container');
        if (widgetContainer) {
            const items = widgetContainer.querySelectorAll('.st-emoji-info');
            items.forEach(item => {
                const counterEl = item.querySelector('.st-emoji-counter');
                if (!counterEl) return;
                const count = parseInt(counterEl.getAttribute('data-count') || counterEl.textContent || 0);
                if (count <= 0) return;
                const contentEl = item.querySelector('.st-emoji-content');
                if (!contentEl) return;
                const img = contentEl.querySelector('img');
                if (!img) return;
                const src = img.getAttribute('src') || '';
                const alt = img.getAttribute('alt') || '';
                if (src) reactions.push({ name: alt.replace(/:/g, ''), alt, src, rid: contentEl.getAttribute('data-rid'), count });
            });
        } else {
            const previewContainer = $post.querySelector('.st-emoji-container');
            if (previewContainer) {
                const previewDiv = previewContainer.querySelector('.st-emoji-preview');
                if (previewDiv) {
                    const images = previewDiv.querySelectorAll('img');
                    images.forEach(img => {
                        const src = img.getAttribute('src') || '';
                        const alt = img.getAttribute('alt') || '';
                        if (src) reactions.push({ name: alt.replace(/:/g, ''), alt, src, count: reactionCount });
                    });
                }
            }
        }
        return { hasReactions, reactionCount, reactions };
    }

    // Staff-only IP (the server only includes it for admins and moderators).
    // Returns { ip, href } or null. href is the forum's own lookup link when it
    // has one, otherwise a RIPE lookup for the address.
    function getPostIpInfo($post) {
        const link = $post.querySelector('.ip_address dd a');
        if (!link) return null;
        const ip = link.textContent.trim();
        // IPv4 or IPv6 only; anything else is not an address and is not shown
        if (!/^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+:[0-9a-f:.]*)$/i.test(ip)) return null;
        let href = link.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(href)) href = 'https://apps.db.ripe.net/db-web-ui/#/query?searchtext=' + encodeURIComponent(ip);
        return { ip: ip, href: href };
    }

    // The address itself is not in the card until the button is pressed.
    function buildPostIpHtml(info) {
        if (!info) return '';
        return '<div class="post-ip">' +
            '<button type="button" class="post-ip-toggle" aria-expanded="false" aria-label="Show IP address"' +
            ' data-ip="' + escapeHtml(info.ip) + '" data-ip-href="' + escapeHtml(info.href) + '">' +
            '<i class="fa-regular fa-eye" aria-hidden="true"></i> IP</button></div>';
    }

    const IP_TIP_HTML = '<div class="tip-info"><div class="tip-info-title">IP address</div><div class="tip-info-text">Visible to staff only. Click to show or hide.</div></div>';

    function toggleIp(btn) {
        const box = btn.closest('.post-ip');
        if (!box) return;
        let detail = box.querySelector('.post-ip-detail');
        if (btn.getAttribute('aria-expanded') === 'true') {
            if (detail) detail.hidden = true;
            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('aria-label', 'Show IP address');
            return;
        }
        if (!detail) {
            detail = document.createElement('span');
            detail.className = 'post-ip-detail';
            const val = document.createElement('span');
            val.className = 'post-ip-value';
            val.textContent = btn.getAttribute('data-ip') || '';
            const a = document.createElement('a');
            a.className = 'post-ip-lookup';
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = 'Look up';
            const href = btn.getAttribute('data-ip-href') || '';
            a.href = /^https?:\/\//i.test(href) ? href
                : 'https://apps.db.ripe.net/db-web-ui/#/query?searchtext=' + encodeURIComponent(val.textContent);
            detail.appendChild(val);
            detail.appendChild(a);
            box.appendChild(detail);
        }
        detail.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        btn.setAttribute('aria-label', 'Hide IP address');
    }

    function getAvailableActions($post, postId) {
        const actions = { quote: false, edit: false, delete: false, report: Boolean(window.ModernReport?.openReportDialog), share: true };
        if ($post.querySelector('a[href*="CODE=02"]')) actions.quote = true;
        // Fast edit is owned by EditorModule (v3.3+), which fetches and saves
        // via CODE=08/CODE=09. Only the CODE=08 link is needed as proof that
        // editing is permitted.
        if ($post.querySelector('a[href*="CODE=08"]')) {
            actions.edit = true;
        }
        if ($post.querySelector('a[onclick*="delete_post"], a[href*="delete_post"], .deletepost, a[href*="CODE=09"]')) actions.delete = true;
        return actions;
    }

    function getMemberPostLinks($post) {
        const rtSub = $post.querySelector('.rt.Sub');
        if (!rtSub) return { topicLink: null, topicTitle: null, forumLink: null, forumName: null };
        const links = rtSub.querySelectorAll('a');
        let topicLink = null, forumLink = null, topicTitle = '', forumName = '';
        if (links.length >= 1) { topicLink = links[0].getAttribute('href'); topicTitle = links[0].textContent.trim(); }
        if (links.length >= 2) { forumLink = links[1].getAttribute('href'); forumName = links[1].textContent.trim(); }
        return { topicLink, topicTitle, forumLink, forumName };
    }

    // ============================================================================
    // MESSAGE DATA EXTRACTION
    // ============================================================================
    function getMessageUsername($post) {
        const nickLink = $post.querySelector('.nick a');
        return nickLink ? nickLink.textContent.trim() : 'Unknown';
    }
    function getMessageGroup($post) {
        const groupDd = $post.querySelector('.u_group dd');
        return groupDd ? groupDd.textContent.trim() : 'Member';
    }
    function getMessagePostCount($post) {
        const dd = $post.querySelector('.u_posts dd');
        if (!dd) return '0';
        const text = dd.textContent.trim();
        return text.replace(/[^0-9]/g, '') || '0';
    }
    function getMessageJoinDate($post) {
        const dd = $post.querySelector('.u_joined dd');
        return dd ? dd.textContent.trim() : 'Unknown';
    }

    // ------------------------------------------------------------------------
    // READ RECEIPT DETECTION
    //
    // Two independent signals combine to identify a read receipt:
    //
    //   1. Structural — the .mback .mtitle header immediately preceding
    //      the message body starts with "Read Receipt:". The title is a
    //      sibling of the post's ancestor chain (both under .skin_tbl),
    //      so it isn't reachable from $post.querySelector; it needs to
    //      be located via $post.closest('.skin_tbl').
    //
    //   2. Content — the post body's last block is a lone <b> element
    //      (or <strong>, depending on forum version) whose text matches
    //      "<name> has read this message". The <b> marker is where the
    //      original message ends and the system notification begins,
    //      so it defines the split point.
    //
    // Both must be present. Either alone produces false positives:
    //   - Title alone can't tell us where to split the body.
    //   - Body alone matches user prose that happens to end with the
    //     same sentence.
    // The decision matrix and skip+warn behaviour for disagreements
    // live in extractReceipt below.
    // ------------------------------------------------------------------------

    var RECEIPT_LINE_RE = /^(.+?)\s+has read (?:this|the|your)?\s*message\.?\s*$/i;
    var RECEIPT_TITLE_RE = /^Read Receipt:/i;

    function detectReceiptTitle($post) {
        if (!$post) return null;
        // Title sits under .skin_tbl, alongside the .mainbg that wraps
        // the post. Fall back to parentElement if .skin_tbl is missing
        // (defensive against future markup shifts).
        var scope = $post.closest('.skin_tbl') || $post.parentElement;
        if (!scope) return null;
        var titleEl = scope.querySelector('.mback .mtitle');
        if (!titleEl) return null;
        var text = (titleEl.textContent || '').trim();
        if (!RECEIPT_TITLE_RE.test(text)) return null;
        return { titleText: text };
    }

    function detectReceiptBody(html) {
        if (!html || typeof html !== 'string') {
            return { bodyMatch: null };
        }
        var tempDiv = parseInertHTML(html).content;

        var lastP = tempDiv.lastElementChild;
        if (!lastP || lastP.tagName !== 'P') {
            return { bodyMatch: null };
        }

        // The last paragraph must contain exactly one element child (a
        // <b> or <strong>) and nothing else meaningful — no surrounding
        // text, no inline siblings. This rejects replies whose body is
        // just a quote of a receipt: the "has read" line lives inside
        // the .modern-quote wrapper, so the outer message's last <p>
        // is the reply text, not the marker.
        var meaningful = Array.from(lastP.childNodes).filter(function (n) {
            if (n.nodeType === 1) return true;
            if (n.nodeType === 3 && n.nodeValue.trim()) return true;
            return false;
        });
        if (meaningful.length !== 1) return { bodyMatch: null };

        var firstEl = meaningful[0];
        if (firstEl.nodeType !== 1) return { bodyMatch: null };
        if (firstEl.tagName !== 'B' && firstEl.tagName !== 'STRONG') {
            return { bodyMatch: null };
        }

        var boldText = firstEl.textContent.trim();
        var m = boldText.match(RECEIPT_LINE_RE);
        if (!m) return { bodyMatch: null };

        return {
            bodyMatch: {
                readerName: m[1].trim(),
                lastP: lastP
            }
        };
    }

    function extractReceipt(html, $post) {
        var titleSignal = detectReceiptTitle($post);
        var bodySignal = detectReceiptBody(html);
        var titleMatches = titleSignal !== null;
        var bodyMatch = bodySignal.bodyMatch;
        var bodyMatches = bodyMatch !== null;

        // Neither — the common case. Skip silently.
        if (!titleMatches && !bodyMatches) {
            return { html: html, isReadReceipt: false };
        }

        // Title says receipt, body doesn't match. Two explanations:
        // (a) user edited the receipt and removed the bold line, or
        // (b) the forum changed its body marker format. We can't
        //     split reliably, so skip. Log so the maintainer sees it.
        if (titleMatches && !bodyMatches) {
            console.warn(
                '[PostsModule] Read Receipt title found but body marker missing — ' +
                'skipping transform. Title:', titleSignal.titleText
            );
            return { html: html, isReadReceipt: false };
        }

        // Body says receipt, title doesn't. Most likely a user wrote
        // "Alice has read this message" in a normal post. Skip rather
        // than restructure unrelated content. Log so we notice if the
        // title format ever changes.
        if (!titleMatches && bodyMatches) {
            console.warn(
                '[PostsModule] Receipt body marker found but no Read Receipt title — ' +
                'assuming user prose, skipping transform. Reader name was:',
                bodyMatch.readerName
            );
            return { html: html, isReadReceipt: false };
        }

        // Both matched — build the quote + notice structure.
        try {
            var tpl = parseInertHTML(html);
            var tempDiv = tpl.content;
            var lastP = tempDiv.lastElementChild;
            if (!lastP || lastP.tagName !== 'P') {
                return { html: html, isReadReceipt: false };
            }

            // Move everything before the receipt line into the quote.
            var quote = document.createElement('div');
            quote.className = 'modern-quote long-quote read-receipt-original';
            quote.innerHTML =
                '<div class="quote-header">' +
                    '<div class="quote-meta">' +
                        '<div class="quote-icon"><i class="fa-regular fa-message" aria-hidden="true"></i></div>' +
                        '<div class="quote-info"><span class="quote-author">Original message</span></div>' +
                    '</div>' +
                '</div>';

            var content = document.createElement('div');
            content.className = 'quote-content';
            while (tempDiv.firstElementChild && tempDiv.firstElementChild !== lastP) {
                content.appendChild(tempDiv.firstElementChild);
            }

            // Empty original — happens when the receipt was generated
            // against a body that was already empty, or when the user
            // opens a receipt whose original they've since deleted.
            // Skip the quote entirely and render only the notice.
            var hasContent = Array.from(content.childNodes).some(function (n) {
                if (n.nodeType === 1) return true;
                if (n.nodeType === 3 && n.nodeValue.trim()) return true;
                return false;
            });

            if (hasContent) {
                quote.appendChild(content);
                quote.insertAdjacentHTML(
                    'beforeend',
                    '<button class="quote-expand-btn" type="button" aria-expanded="false" aria-label="Show full quote">' +
                        '<i class="fa-regular fa-angle-down" aria-hidden="true"></i> <span class="expand-text">Show more</span>' +
                    '</button>'
                );
            }

            var notice = document.createElement('p');
            notice.className = 'read-receipt-notice';
            notice.innerHTML =
                '<i class="fa-regular fa-circle-check" aria-hidden="true"></i>' +
                '<span><strong>' + escapeHtml(bodyMatch.readerName) + '</strong> has read this message</span>';

            while (tempDiv.firstChild) tempDiv.removeChild(tempDiv.firstChild);
            if (hasContent) tempDiv.appendChild(quote);
            tempDiv.appendChild(notice);

            return { html: tpl.innerHTML, isReadReceipt: true };
        } catch (e) {
            console.warn('[PostsModule] Receipt transform failed:', e);
            return { html: html, isReadReceipt: false };
        }
    }

    function getMessageContent($post) {
        const contentTable = $post.querySelector('td.right.Item table.color');
        if (!contentTable) return { html: '', isReadReceipt: false };
        const html = transformContentPipeline(contentTable, {
            stripEdit: false,
            stripSignature: false,
            stripBottomBorder: false,
            stripTrailingNoise: false,
            beforeStrip: (root) => {
                const allBolds = root.querySelectorAll('b');
                for (const bold of allBolds) {
                    if (bold.textContent.includes('Original message sent on')) {
                        // Read nextElementSibling BEFORE detaching bold.
                        const nextBr = bold.nextElementSibling;
                        bold.remove();
                        if (nextBr && nextBr.tagName === 'BR') nextBr.remove();
                        break;
                    }
                }
            }
        });
        return extractReceipt(html, $post);
    }
    function getMessagePostDate($post) {
        const whenSpan = $post.querySelector('.when');
        if (!whenSpan) return null;
        let dateText = whenSpan.textContent.trim();
        dateText = dateText.replace(/^Sent\s+on\s*/i, '');
        return parseDateFromTitle(dateText);
    }

    // ============================================================================
    // BLOG DATA EXTRACTION
    // ============================================================================
    function getBlogArticleData(articleLi) {
        const postId = getPostId(articleLi);
        let mid = null;
        const userLink = articleLi.querySelector('.who a[href*="MID="]');
        if (userLink) {
            const match = userLink.href.match(/MID=(\d+)/);
            if (match) mid = match[1];
        }
        const username = userLink ? userLink.textContent.trim() : 'Unknown';
        const titleLink = articleLi.querySelector('.btitle a');
        const title = titleLink ? titleLink.textContent.trim() : '';
        const permalink = titleLink ? titleLink.getAttribute('href') : '';
        const whenSpan = articleLi.querySelector('.when');
        const rawDate = whenSpan ? whenSpan.getAttribute('title') : null;
        const postDate = parseDateFromTitle(rawDate);
        const absoluteDate = postDate ? postDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Unknown';
        const editInfo = getEditInfo(articleLi);
        const contentDiv = articleLi.querySelector('.center .color');
        const contentHtml = contentDiv
            ? transformContentPipeline(contentDiv, {
                stripReactionWidget: true,
                stripSignature: false,
                stripBottomBorder: false
            })
            : '';
        const pointsPos = articleLi.querySelector('.points_pos');
        const likes = pointsPos ? parseInt(pointsPos.textContent.replace(/[^0-9]/g, '')) || 0 : 0;
        const reactionData = getReactionData(articleLi);
        const commentsEm = articleLi.querySelector('.replies em');
        const commentsCount = commentsEm ? parseInt(commentsEm.textContent) || 0 : 0;
        const viewsEm = articleLi.querySelector('.views em');
        const viewsCount = viewsEm ? parseInt(viewsEm.textContent) || 0 : 0;
        const userTitleData = getUserTitleAndIcon(articleLi);
        const availableActions = getAvailableActions(articleLi, postId);
        return {
            postId, mid, username, title, permalink, postDate, absoluteDate,
            userTitle: userTitleData.title,
            rankIconClass: userTitleData.iconClass,
            contentHtml, editInfo, likes,
            hasReactions: reactionData.hasReactions,
            reactionCount: reactionData.reactionCount,
            reactions: reactionData.reactions,
            commentsCount, viewsCount, availableActions,
            originalPost: articleLi
        };
    }

    // ============================================================================
    // GENERATE MODERN BLOG CARD
    // ============================================================================
    function buildAvatarHtml(avatarData, profileUrl, username, statusClass, statusText) {
        const safeProfile = escapeHtml(profileUrl);
        const safeUser = escapeHtml(username);
        const dot = '<span class="status-dot ' + statusClass + '" role="img" data-status="' + statusText + '" aria-label="User is ' + statusText + '"></span>';
        if (avatarData.type === 'img') {
            return '<div class="post-avatar-wrapper"><a href="' + safeProfile + '" class="avatar-link" aria-label="Profile of ' + safeUser + '"><img class="avatar-circle" src="' + escapeHtml(avatarData.url) + '" alt="Avatar of ' + safeUser + '" width="' + CONFIG.AVATAR_SIZE + '" height="' + CONFIG.AVATAR_SIZE + '" loading="lazy"></a>' + dot + '</div>';
        }
        return '<div class="post-avatar-wrapper"><a href="' + safeProfile + '" class="avatar-link" aria-label="Profile of ' + safeUser + '"><div class="initial-avatar" style="background-color: #' + escapeHtml(avatarData.bgColor) + ';" data-initial="' + escapeHtml(avatarData.initial) + '">' + escapeHtml(avatarData.initial) + '</div></a>' + dot + '</div>';
    }

    function buildEditHtml(editInfo) {
        if (!editInfo?.relative) return '';
        const editDate = editInfo.rawDate;
        const isoEdit = editDate ? editDate.toISOString() : '';
        const titleEdit = editDate ? editDate.toLocaleString() : '';
        return '<div class="post-edit-info"><i class="fa-regular fa-pen-to-square" aria-hidden="true"></i> Edited <time datetime="' + escapeHtml(isoEdit) + '" title="' + escapeHtml(titleEdit) + '">' + escapeHtml(editInfo.relative) + '</time></div>';
    }

    function buildLikeButtonHtml(postId, likes) {
        const safePid = escapeHtml(postId);
        let html = '<button class="reaction-btn like-btn" aria-label="Like this post" data-pid="' + safePid + '"><i class="fa-regular fa-thumbs-up like-icon" aria-hidden="true"></i>';
        if (likes > 0) html += '<span class="like-count like-count-display">' + escapeHtml(likes) + '</span>';
        return html + '</button>';
    }

    function generateBlogPost(data, apiUser) {
        const user = apiUser || {};
        const username = data.username;
        const userId = data.mid;
        const safePid = escapeHtml(data.postId);
        const isOnline = (user.status === 'online');
        const statusClass = isOnline ? 'online' : 'offline';
        const statusText = isOnline ? 'Online' : 'Offline';
        const profileUrl = userId ? '/?act=Profile&MID=' + encodeURIComponent(userId) : '#';
        const avatarData = getUserAvatarData(user, username, userId);
        const avatarHtml = buildAvatarHtml(avatarData, profileUrl, username, statusClass, statusText);

        const { roleClass, groupName } = resolveGroupBadge(user, null);
        const groupCssClass = 'group-' + sanitizeGroupName(groupName);

        const postCount = (user.messages !== undefined) ? user.messages : 0;
        const reputation = (user.reputation !== undefined) ? user.reputation : 0;
        let joinDateFormatted = 'Unknown join date';
        if (user.registration) {
            const joinDate = new Date(user.registration);
            joinDateFormatted = joinDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        }

        const editHtml = buildEditHtml(data.editInfo);
        const likeButton = buildLikeButtonHtml(data.postId, data.likes);
        const reactionsHtml = generateReactionButtons({ postId: data.postId, hasReactions: data.hasReactions, reactionCount: data.reactionCount, reactions: data.reactions });

        let actionsHtml = '';
        if (data.availableActions.quote) actionsHtml += '<button class="action-icon" title="Quote" aria-label="Quote this post" data-action="quote" data-pid="' + safePid + '"><i class="fa-regular fa-quote-left"></i></button>';
        if (data.availableActions.edit) actionsHtml += '<button class="action-icon" title="Edit" aria-label="Edit this post" data-action="edit" data-pid="' + safePid + '"><i class="fa-regular fa-pen-to-square"></i></button>';
        if (data.availableActions.share) actionsHtml += '<button class="action-icon" title="Share" aria-label="Share this post" data-action="share" data-pid="' + safePid + '"><i class="fa-regular fa-share-nodes"></i></button>';
        if (data.availableActions.delete) actionsHtml += '<button class="action-icon delete-action" title="Delete" aria-label="Delete this post" data-action="delete" data-pid="' + safePid + '"><i class="fa-regular fa-trash-can"></i></button>';

        const safePermalink = isSafeUrl(data.permalink) ? escapeHtml(data.permalink) : '#';
        return '<article class="post-card post-card--blog ' + groupCssClass + '" data-original-id="' + CONFIG.POST_ID_PREFIX + safePid + '" data-post-id="' + safePid + '">' +
            '<div class="anchor"><a id="entry' + safePid + '"></a></div>' +
            '<header class="blog-card-header"><h1 class="blog-title"><a href="' + safePermalink + '">' + escapeHtml(data.title) + '</a></h1><div class="blog-meta"><span class="blog-date">' + escapeHtml(data.absoluteDate) + '</span>' + (actionsHtml ? '<div class="blog-actions top-actions">' + actionsHtml + '</div>' : '') + '</div></header>' +
            '<div class="post-card-body"><div class="avatar-modern">' + avatarHtml + '</div>' +
            '<div class="post-user-info"><div class="user-name"><a href="' + escapeHtml(profileUrl) + '" class="user-profile-link">' + escapeHtml(username) + '</a></div>' +
            '<div class="user-group"><span class="' + roleClass + '">' + escapeHtml(groupName) + '</span></div>' +
            '<div class="user-stats"><div class="user-rank"><i class="' + escapeHtml(data.rankIconClass || 'fa-regular fa-medal') + '"></i> ' + escapeHtml(data.userTitle || 'Member') + '</div>' +
            '<div class="user-posts"><i class="fa-regular fa-message"></i> ' + formatNumber(postCount) + ' posts</div>' +
            '<div class="user-reputation"><i class="fa-regular fa-thumbs-up"></i> ' + formatNumber(reputation) + ' rep</div>' +
            '<div class="user-joined"><i class="fa-regular fa-user-plus"></i> ' + escapeHtml(joinDateFormatted) + '</div></div>' +
            '</div></div>' +
            '<div class="post-content"><div class="post-message">' + data.contentHtml + editHtml + '</div></div>' +
            '<footer class="post-footer"><div class="post-reactions">' + likeButton + reactionsHtml + '</div></footer></article>';
    }

    // ============================================================================
    // EMBEDDED LINK TRANSFORMATION
    // ============================================================================
    function transformEmbeddedLinksNode(root) {
        if (!root) return;
        const embedContainers = root.querySelectorAll('.ffb_embedlink');
        for (const container of embedContainers) {
            const modernEmbed = convertToModernEmbed(container);
            if (modernEmbed && container.parentNode) container.parentNode.replaceChild(modernEmbed, container);
        }
    }

    function transformEmbeddedLinks(htmlContent) {
        if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
        const tpl = parseInertHTML(htmlContent);
        transformEmbeddedLinksNode(tpl.content);
        return tpl.innerHTML;
    }

    function convertToModernEmbed(originalContainer) {
        try {
            const hiddenDiv = originalContainer.querySelector('div[style="display:none"]');
            let faviconUrl = null;
            if (hiddenDiv) {
                const favImg = hiddenDiv.querySelector('img');
                if (favImg) faviconUrl = favImg.getAttribute('src');
            }
            const visiblePart = originalContainer.children[1];
            if (!visiblePart) return null;
            const contentDiv = visiblePart.children[1] || visiblePart.children[0];
            if (!contentDiv) return null;
            const previewDiv = visiblePart.children[0];
            let imageUrl = null;
            if (previewDiv) {
                const previewImg = previewDiv.querySelector('img');
                if (previewImg) imageUrl = previewImg.getAttribute('src');
            }
            const titleLink = contentDiv.querySelector('a');
            const title = titleLink ? titleLink.textContent.trim() : '';
            const rawMainUrl = titleLink ? (titleLink.getAttribute('href') || '') : '';
            const mainUrl = isSafeUrl(rawMainUrl) ? rawMainUrl : '#';
            const clone = contentDiv.cloneNode(true);
            clone.querySelectorAll('a').forEach(a => a.remove());
            let rawDescription = clone.textContent.trim()
                .replace(/\s*Leggi altro su\s*/gi, '')
                .replace(/\s*[>›]\s*$/, '')
                .trim();
            const allLinksInContent = contentDiv.querySelectorAll('a');
            const domainLink = allLinksInContent.length >= 2 ? allLinksInContent[allLinksInContent.length - 1] : null;
            let domainText = '';
            if (domainLink) {
                domainText = domainLink.textContent.trim();
                if (!domainText) domainText = extractDomain(domainLink.getAttribute('href') || '');
            } else {
                domainText = extractDomain(mainUrl);
            }
            if (!faviconUrl || !isSafeUrl(faviconUrl, { allowDataImage: true, allowMailTel: false })) {
                const fallbackDomain = domainLink ? extractDomain(domainLink.getAttribute('href') || '') : extractDomain(mainUrl);
                faviconUrl = fallbackDomain ? 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(fallbackDomain) + '&sz=32' : '';
            }
            const siteName = domainText.replace(/^www\./i, '').split('.')[0];

            // Build with DOM APIs so titles, URLs, and CSS url() can never inject HTML/CSS.
            const outer = document.createElement('div');
            outer.className = 'modern-embedded-link';

            const link = document.createElement('a');
            link.href = mainUrl;
            link.className = 'embedded-link-container';
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.title = title;

            if (imageUrl && isSafeUrl(imageUrl, { allowDataImage: false, allowMailTel: false })) {
                const imgWrap = document.createElement('div');
                imgWrap.className = 'embedded-link-image';
                const img = document.createElement('img');
                img.src = imageUrl;
                img.alt = title;
                img.loading = 'lazy';
                img.decoding = 'async';
                img.style.maxWidth = '100%';
                img.style.objectFit = 'cover';
                img.style.display = 'block';
                imgWrap.appendChild(img);
                link.appendChild(imgWrap);
            }

            const body = document.createElement('div');
            body.className = 'embedded-link-content';

            const h3 = document.createElement('h3');
            h3.className = 'embedded-link-title';
            h3.textContent = title;
            body.appendChild(h3);

            if (rawDescription) {
                const desc = document.createElement('p');
                desc.className = 'embedded-link-description';
                desc.textContent = rawDescription;
                body.appendChild(desc);
            }

            const meta = document.createElement('div');
            meta.className = 'embedded-link-meta';
            const readMore = document.createElement('span');
            readMore.className = 'embedded-link-read-more';
            if (faviconUrl) {
                readMore.style.backgroundImage = 'url("' + escapeCssUrl(faviconUrl) + '")';
            }
            readMore.style.backgroundRepeat = 'no-repeat';
            readMore.style.backgroundPosition = 'left center';
            readMore.style.backgroundSize = '16px 16px';
            readMore.style.paddingLeft = '22px';
            readMore.style.display = 'inline';
            readMore.textContent = siteName;
            meta.appendChild(readMore);
            body.appendChild(meta);

            link.appendChild(body);
            outer.appendChild(link);
            return outer;
        } catch (e) { return null; }
    }

    const SHORTENER_MAP = {
    // --- Social Media & Platform Shorteners ---
    't.co': 'twitter.com',
    'pic.twitter.com': 'twitter.com',
    'youtu.be': 'youtube.com',
    'amzn.to': 'amazon.com',        // Amazon short links
    'dis.gd': 'discord.com',        // Discord marketing links
    'fb.me': 'facebook.com',        // Facebook short links
    'l.facebook.com': 'facebook.com', // Facebook link tracking
    'lm.facebook.com': 'facebook.com', // Facebook link tracking
    'm.me': 'messenger.com',        // Facebook Messenger
    'ig.me': 'instagram.com',       // Instagram DM links
    'tiktok.com': 'tiktok.com',     // Standard, but useful for consistency
    'vmn.to': 'vimeo.com',          // Vimeo short links

    // --- Major General Shorteners ---
    'bit.ly': 'bitly.com',
    'goo.gl': 'google.com',
    'tinyurl.com': 'tinyurl.com',
    'tiny.cc': 'tiny.cc',
    'is.gd': 'is.gd',
    'v.gd': 'v.gd',
    'ow.ly': 'hootsuite.com',
    'buff.ly': 'buffer.com',
    'rebrand.ly': 'rebrandly.com',
    'cutt.ly': 'cutt.ly',
    'shorte.st': 'shorte.st',
    'adf.ly': 'adf.ly',
    's.id': 's.id',
    'bl.ink': 'bl.ink',
    'po.st': 'po.st',
    'qrco.de': 'qrco.de',
    't.ly': 't.ly',
    'trib.al': 'trib.al',           // Used by major news outlets
    'geni.us': 'geniuslink.com',    // Used for affiliate links

    // --- Email Marketing (Often seen in forum notifications) ---
    'eepurl.com': 'mailchimp.com',
    'mailchi.mp': 'mailchimp.com',
    'sgiz.mobi': 'surveymonkey.com',
    'sgiz.eu': 'surveymonkey.com'
};

    const MULTI_TENANT_DOMAINS = [
    'forumcommunity.net',
    'forumfree.it',
    'blogfree.net',
    'tapatalk.com',
    'altervista.org',
    'blogspot.com',
    'wordpress.com',
    'github.io',
    'netlify.app',
    'vercel.app'
];

function extractDomain(url) {
    try {
        const a = document.createElement('a');
        a.href = url;
        let hostname = a.hostname;
        if (SHORTENER_MAP[hostname]) {
            hostname = SHORTENER_MAP[hostname];
        }
        if (hostname.startsWith('www.')) hostname = hostname.substring(4);
        return hostname;
    } catch (e) { 
        return url.split('/')[2] || url; 
    }
}

    // ============================================================================
    // USER TAG TRANSFORMATION (replaces legacy <mark data-uid>)
    // ============================================================================
    function transformUserTagsNode(root) {
        if (!root) return;
        const marks = root.querySelectorAll('mark[data-uid]');
        marks.forEach(mark => {
            const uid = (mark.getAttribute('data-uid') || '').trim();
            if (!uid || !/^\d+$/.test(uid)) return;
            const username = mark.textContent.trim();
            if (!username) return;

            const a = document.createElement('a');
            a.className = 'user-tag';
            a.href = '/?act=Profile&MID=' + uid;
            a.setAttribute('data-uid', uid);
            a.setAttribute('data-username', username);
            a.textContent = '@' + username;
            mark.parentNode.replaceChild(a, mark);
        });
    }

    function transformUserTags(htmlContent) {
        if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
        if (htmlContent.indexOf('<mark') === -1) return htmlContent;
        const tpl = parseInertHTML(htmlContent);
        transformUserTagsNode(tpl.content);
        return tpl.innerHTML;
    }

function transformNSFWTagsNode(root) {
    if (!root) return;
    const tags = root.querySelectorAll('span.ff-nsfw');
    tags.forEach(tag => {
        const images = Array.from(tag.querySelectorAll('img'));
        const extracted = [];
        images.forEach(img => {
            if (img.classList.contains('twemoji')) return;
            const alt = img.getAttribute('alt') || '';
            if (alt.startsWith(':') && alt.endsWith(':')) return;
            img.setAttribute('data-nsfw', 'true');
            extracted.push(img);
        });

        let insertAfter = tag;
        extracted.forEach(img => {
            if (img.parentNode) img.parentNode.removeChild(img);
            insertAfter.parentNode.insertBefore(img, insertAfter.nextSibling);
            insertAfter = img;
        });

        const replacement = document.createElement('span');
        replacement.className = 'nsfw-tag';
        replacement.setAttribute('role', 'button');
        replacement.setAttribute('tabindex', '0');
        replacement.setAttribute('aria-pressed', 'false');
        replacement.setAttribute('aria-label', 'Hidden content, click to reveal');
        while (tag.firstChild) replacement.appendChild(tag.firstChild);
        decodeTextNodesInPlace(replacement);
        tag.parentNode.replaceChild(replacement, tag);
    });
}

function transformNSFWTags(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    if (htmlContent.indexOf('ff-nsfw') === -1) return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformNSFWTagsNode(tpl.content);
    return tpl.innerHTML;
}

    // ============================================================================
// LITE EMBED TRANSFORMATION
// The messenger serialises TipTap's liteYouTube / liteVimeo nodes as
// <span class="ff-lite-youtube" data-videoid data-title data-author>. This
// reverses that on the reader side, building the same wrapper structure
// the composer's renderHTML produces so the caption and facade styling in
// the stylesheet applies. The custom element itself is upgraded by the
// self-hosted lite-embed.js module loaded in Phase C.
// ============================================================================
// ---------------------------------------------------------------------------
// Videos
//   1. Existing <video> tags are normalised: preload="none" (nothing is fetched
//      until play is pressed), class "forum-video" (theme sizing), controls and
//      playsinline present, width/height dropped so the CSS sizes the player.
//   2. A direct link to a video file that sits on a line of its own becomes the
//      same player. Links inside a sentence, links with their own label, and
//      links inside quotes stay as links.
// Runs right after transformEmbeddedLinks in every chain, as a string-to-string
// step, so the markup is normalised before any later step parses it.
// ---------------------------------------------------------------------------
function transformLegacyVideosNode(root) {
    if (!root) return;
    const VIDEO_URL_RE = /^https?:\/\/[^\s"'<>]+\.(?:mp4|m4v|webm|mov|ogv)(?:[?#][^\s"'<>]*)?$/i;
    const BLOCKISH = /^(?:BR|DIV|P|BLOCKQUOTE|UL|OL|LI|PRE|TABLE|HR|H[1-6])$/;

    // 1. normalise existing players directly on DOM nodes
    root.querySelectorAll('video').forEach(function (v) {
        v.removeAttribute('width');
        v.removeAttribute('height');
        v.classList.add('forum-video');
        if (!v.hasAttribute('controls') && !v.hasAttribute('autoplay')) v.setAttribute('controls', '');
        if (!v.hasAttribute('playsinline')) v.setAttribute('playsinline', '');
        v.setAttribute('preload', 'none');
    });

    // 2. bare links to video files, alone on their line
    function standsAlone(a, dir) {
        let n = a[dir];
        while (n) {
            if (n.nodeType === 3) {
                if (n.textContent.trim()) return false;
            } else if (n.nodeType === 1) {
                return BLOCKISH.test(n.tagName);
            }
            n = n[dir];
        }
        const p = a.parentNode;
        return !p || p === root || (p.nodeType === 1 && /^(?:DIV|P|LI|BLOCKQUOTE)$/.test(p.tagName));
    }

    root.querySelectorAll('a[href]').forEach(function (a) {
        const href = a.getAttribute('href') || '';
        if (!VIDEO_URL_RE.test(href)) return;
        if (a.closest('video, blockquote, [class*="quote"], .lite-embed-wrapper, .modern-embedded-link')) return;
        if (a.querySelector('img')) return;
        const label = a.textContent.trim();
        if (label && !/^https?:\/\//i.test(label)) return;
        if (!standsAlone(a, 'previousSibling') || !standsAlone(a, 'nextSibling')) return;

        const v = document.createElement('video');
        v.className = 'forum-video';
        v.setAttribute('controls', '');
        v.setAttribute('preload', 'none');
        v.setAttribute('playsinline', '');
        v.setAttribute('src', href);
        a.replaceWith(v);
    });
}

function transformLegacyVideos(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    if (!/<video\b/i.test(htmlContent) && !/<a\b[^>]*href\s*=\s*["']https?:[^"']*\.(?:mp4|m4v|webm|mov|ogv)/i.test(htmlContent)) {
        return htmlContent;
    }
    const tpl = parseInertHTML(htmlContent);
    transformLegacyVideosNode(tpl.content);
    return tpl.innerHTML;
}

function transformLiteEmbedsNode(root) {
    if (!root) return;

    function buildWrapper(kind, marker) {
        const videoid = marker.getAttribute('data-videoid') || '';
        if (!videoid) { marker.remove(); return; }
        const title  = marker.getAttribute('data-title')  || '';
        const author = marker.getAttribute('data-author') || '';
        const start  = marker.getAttribute('data-start')  || '';
        const end    = marker.getAttribute('data-end')    || '';

        const wrapper = document.createElement('div');
        wrapper.className = 'lite-embed-wrapper';
        wrapper.setAttribute('data-videoid', videoid);
        if (title)  wrapper.setAttribute('data-title', title);
        if (author) wrapper.setAttribute('data-author', author);
        if (start)  wrapper.setAttribute('data-start', start);
        if (end)    wrapper.setAttribute('data-end', end);

        const lite = document.createElement(kind === 'youtube' ? 'lite-youtube' : 'lite-vimeo');
        lite.setAttribute('videoid', videoid);
        if (title) lite.setAttribute('data-title', title);
        if (start) lite.setAttribute('start', start);
        if (end)   lite.setAttribute('end', end);
        wrapper.appendChild(lite);

        if (title || author) {
            const caption = document.createElement('div');
            caption.className = 'lite-embed-caption';
            if (title) {
                const t = document.createElement('span');
                t.className = 'lite-embed-title';
                t.textContent = title;
                caption.appendChild(t);
            }
            if (author) {
                const a = document.createElement('span');
                a.className = 'lite-embed-author';
                a.textContent = author;
                caption.appendChild(a);
            }
            wrapper.appendChild(caption);
        }

        marker.parentNode.replaceChild(wrapper, marker);
    }

    root.querySelectorAll('span.ff-lite-youtube').forEach(span => buildWrapper('youtube', span));
    root.querySelectorAll('span.ff-lite-vimeo').forEach(span => buildWrapper('vimeo', span));
}

function transformLiteEmbeds(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    if (htmlContent.indexOf('ff-lite-') === -1) return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLiteEmbedsNode(tpl.content);
    return tpl.innerHTML;
}

    // ============================================================================
    // LEGACY QUOTE & SPOILER CONVERSION (FIXED AUTHOR EXTRACTION)
    // ============================================================================
function getDomDepth(el) {
    let depth = 0;
    let cur = el.parentNode;
    while (cur) { depth++; cur = cur.parentNode; }
    return depth;
}

function transformLegacyQuotesAndSpoilersNode(root) {
    if (!root) return;

    // Extract spoiler title markers before converting spoilers.
    root.querySelectorAll('.ff-spoiler-title').forEach(marker => {
        let next = marker.nextElementSibling;
        while (next && next.tagName === 'BR') next = next.nextElementSibling;
        if (next && next.classList && next.classList.contains('spoiler')) {
            const title = (marker.textContent || '').trim();
            if (title) next.setAttribute('data-title', title);
        }
        marker.remove();
    });

    // Process quotes and spoilers together, deepest-first (bottom-up), so
    // nested quotes, spoilers, and quote-in-spoiler combinations are converted
    // cleanly before their outer container wraps them.
    const items = [];
    root.querySelectorAll('div[align="center"]:has(> .quote_top)').forEach(el => {
        items.push({ kind: 'quote', el, depth: getDomDepth(el) });
    });
    root.querySelectorAll('div.spoiler[align="center"]').forEach(el => {
        items.push({ kind: 'spoiler', el, depth: getDomDepth(el) });
    });
    items.sort((a, b) => b.depth - a.depth);

    for (const item of items) {
        const wrapper = item.el;
        if (!wrapper.parentNode) continue;
        if (item.kind === 'quote') {
            const quoteTop = wrapper.querySelector(':scope > .quote_top') || wrapper.querySelector('.quote_top');
            const quoteBody = wrapper.querySelector(':scope > .quote') || wrapper.querySelector('.quote');
            if (!quoteTop || !quoteBody) continue;
            const modernQuote = convertLegacyQuote(quoteTop, quoteBody);
            if (modernQuote) wrapper.parentNode.replaceChild(modernQuote, wrapper);
        } else {
            const codeTop = wrapper.querySelector(':scope > .code_top') || wrapper.querySelector('.code_top');
            const codeBody = wrapper.querySelector(':scope > .code') || wrapper.querySelector('.code');
            if (!codeTop || !codeBody) continue;
            const title = wrapper.getAttribute('data-title') || 'Spoiler';
            const modernSpoiler = convertLegacySpoiler(codeTop, codeBody, title);
            if (modernSpoiler) wrapper.parentNode.replaceChild(modernSpoiler, wrapper);
        }
    }
}

function transformLegacyQuotesAndSpoilers(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLegacyQuotesAndSpoilersNode(tpl.content);
    return tpl.innerHTML;
}

    function convertLegacyQuote(quoteTopElem, quoteBodyElem) {
    try {
        const fullText = quoteTopElem.textContent || '';
        const strippedText = fullText.replace(/^QUOTE\s*/i, '').trim();

        let author = null;
        if (strippedText) {
            const match = fullText.match(/\(([^@]+?)@/);
            if (match && match[1]) {
                author = match[1].trim();
            } else {
                const fallbackMatch = fullText.match(/QUOTE\s*\(([^)]+)/i);
                if (fallbackMatch && fallbackMatch[1]) {
                    author = fallbackMatch[1].trim();
                } else {
                    const simpleMatch = fullText.match(/^QUOTE\s+(.+?)(?:\s+@|\s+said:|$)/i);
                    if (simpleMatch && simpleMatch[1]) {
                        author = simpleMatch[1].trim();
                    }
                }
            }
            if (author) {
                author = author.replace(/^QUOTE\s*/i, '').trim();
                if (author === '') author = null;
            }
        }

        const jumpLink   = quoteTopElem.querySelector('a');
        const rawTargetUrl = jumpLink ? (jumpLink.getAttribute('href') || '') : '';
        const targetUrl  = isSafeUrl(rawTargetUrl) ? rawTargetUrl : '';
        let   anchorId   = '';
        if (targetUrl) {
            const m = targetUrl.match(/#entry(\d+)/);
            if (m) anchorId = m[1];
        }

        const quote = document.createElement('div');
        quote.className = 'modern-quote long-quote';

        const header = document.createElement('div');
        header.className = 'quote-header';
        const meta = document.createElement('div');
        meta.className = 'quote-meta';
        const iconWrap = document.createElement('div');
        iconWrap.className = 'quote-icon';
        iconWrap.innerHTML = '<i class="fa-regular fa-quote-left"></i>';
        const info = document.createElement('div');
        info.className = 'quote-info';
        const authorSpan = document.createElement('span');
        authorSpan.className = 'quote-author';
        if (author) {
            authorSpan.textContent = author + ' ';
            const saidSpan = document.createElement('span');
            saidSpan.className = 'quote-said';
            saidSpan.textContent = 'said:';
            authorSpan.appendChild(saidSpan);
        } else {
            authorSpan.textContent = 'Quote';
        }
        info.appendChild(authorSpan);
        meta.appendChild(iconWrap);
        meta.appendChild(info);
        header.appendChild(meta);

        if (targetUrl && anchorId) {
            const jumpBtn = document.createElement('button');
            jumpBtn.className = 'quote-jump-btn';
            jumpBtn.type = 'button';
            jumpBtn.setAttribute('data-anchor-id', anchorId);
            jumpBtn.setAttribute('data-is-cross-page', 'false');
            jumpBtn.setAttribute('data-target-url', targetUrl);
            jumpBtn.title = 'Jump to quoted post';
            jumpBtn.setAttribute('aria-label', 'Jump to quoted post');
            jumpBtn.innerHTML = '<i class="fa-regular fa-angle-up"></i>';
            header.appendChild(jumpBtn);
        }

        const content = document.createElement('div');
        content.className = 'quote-content';
        // Preserve already-converted nested quotes/spoilers and centered content.
        while (quoteBodyElem.firstChild) content.appendChild(quoteBodyElem.firstChild);

        const expandBtn = document.createElement('button');
        expandBtn.className = 'quote-expand-btn';
        expandBtn.type = 'button';
        expandBtn.setAttribute('aria-expanded', 'false');
        expandBtn.setAttribute('aria-label', 'Show full quote');
        expandBtn.innerHTML = '<i class="fa-regular fa-angle-down"></i> <span class="expand-text">Show more</span>';

        quote.appendChild(header);
        quote.appendChild(content);
        quote.appendChild(expandBtn);
        return quote;
    } catch (e) { return null; }
}

function convertLegacySpoiler(codeTopElem, codeBodyElem, title) {
    try {
        const spoilerTitle = decodeHtmlEntities(title) || 'Spoiler';
        const spoilerId = 'spoiler-' + Date.now() + '-' + Math.floor(Math.random() * 10000);

        const spoiler = document.createElement('div');
        spoiler.className = 'modern-spoiler';

        const header = document.createElement('div');
        header.className = 'spoiler-header';
        header.setAttribute('role', 'button');
        header.setAttribute('tabindex', '0');
        header.setAttribute('aria-expanded', 'false');

        const iconWrap = document.createElement('div');
        iconWrap.className = 'spoiler-icon';
        iconWrap.innerHTML = '<i class="fa-regular fa-square-caret-down"></i>';

        const info = document.createElement('div');
        info.className = 'spoiler-info';
        const titleSpan = document.createElement('span');
        titleSpan.className = 'spoiler-title';
        titleSpan.textContent = spoilerTitle;
        info.appendChild(titleSpan);

        const toggleBtn = document.createElement('button');
        toggleBtn.className = 'spoiler-toggle';
        toggleBtn.type = 'button';
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.setAttribute('aria-controls', spoilerId);
        toggleBtn.innerHTML = '<i class="fa-regular fa-angle-down"></i>';

        header.appendChild(iconWrap);
        header.appendChild(info);
        header.appendChild(toggleBtn);

        const content = document.createElement('div');
        content.id = spoilerId;
        content.className = 'spoiler-content';
        content.setAttribute('aria-hidden', 'true');

        const inner = document.createElement('div');
        inner.className = 'spoiler-content-inner';
        // Preserve already-converted nested spoilers and nested code blocks.
        while (codeBodyElem.firstChild) inner.appendChild(codeBodyElem.firstChild);
        content.appendChild(inner);

        spoiler.appendChild(header);
        spoiler.appendChild(content);
        return spoiler;
    } catch (e) { return null; }
}

    // ============================================================================
    // POST-PROCESSING: remove expand button if content fits (image-aware)
    // ============================================================================
    function initQuotesAndSpoilers() {
        const quotes = document.querySelectorAll('.modern-quote.long-quote');

        const checkQuote = (quote) => {
            const content = quote.querySelector('.quote-content');
            const expandBtn = quote.querySelector('.quote-expand-btn');
            if (!content || !expandBtn) return;

            const maxHeight = parseFloat(getComputedStyle(content).maxHeight);
            if (isNaN(maxHeight)) return;

            const actualHeight = content.getBoundingClientRect().height;
            let anyImageTall = false;
            const images = content.querySelectorAll('img');
            images.forEach(img => {
                const imgHeight = img.getBoundingClientRect().height;
                if (imgHeight > maxHeight + 2) anyImageTall = true;
            });

            const overflows = (content.scrollHeight > maxHeight + 2) || (actualHeight > maxHeight + 2) || anyImageTall;

            if (!overflows) {
                expandBtn.remove();
                quote.classList.remove('long-quote');
            } else {
                let icon = expandBtn.querySelector('i');
                if (!icon) {
                    icon = document.createElement('i');
                    icon.className = 'fa-regular fa-angle-down';
                    expandBtn.prepend(icon);
                }
                let textSpan = expandBtn.querySelector('.expand-text');
                if (!textSpan) {
                    textSpan = document.createElement('span');
                    textSpan.className = 'expand-text';
                    expandBtn.appendChild(textSpan);
                }
                textSpan.textContent = 'Show more';

                if (quote.classList.contains('expanded')) {
                    quote.classList.remove('expanded');
                    expandBtn.setAttribute('aria-expanded', 'false');
                }
            }
        };

        quotes.forEach(quote => {
            const content = quote.querySelector('.quote-content');
            if (!content) return;

            const images = content.querySelectorAll('img');
            if (images.length === 0) {
                checkQuote(quote);
            } else {
                let pending = images.length;
                const onLoadOrError = () => {
                    pending--;
                    if (pending === 0) {
                        requestAnimationFrame(() => {
                            setTimeout(() => checkQuote(quote), 50);
                        });
                    }
                };
                images.forEach(img => {
                    if (img.complete && img.naturalHeight !== 0) {
                        onLoadOrError();
                    } else {
                        img.addEventListener('load', onLoadOrError);
                        img.addEventListener('error', onLoadOrError);
                    }
                });
            }
        });

        // Code blocks: measure after layout and strip the collapse UI
        // when the content fits inside the collapsed max-height.
        requestAnimationFrame(() => {
            document.querySelectorAll('.modern-code').forEach(codeBlock => {
                const content = codeBlock.querySelector('.code-content.collapsible-content');
                const expandBtn = codeBlock.querySelector('.code-expand-btn');
                if (!content || !expandBtn) return;

                const maxHeight = parseFloat(getComputedStyle(content).maxHeight);
                if (isNaN(maxHeight)) return;

                const actualHeight = content.scrollHeight;
                if (actualHeight <= maxHeight + 2) {
                    content.classList.remove('collapsible-content');
                    expandBtn.remove();
                }
            });
        });
    }

    // ============================================================================
    // FIX MISSING IMAGE DIMENSIONS
    // ============================================================================
    function fixMissingImageDimensions(container) {
        if (!container) return;
        const images = container.querySelectorAll('img:not([width]):not([height])');
        images.forEach(img => {
            if (img.complete && img.naturalWidth) {
                img.setAttribute('width', img.naturalWidth);
                img.setAttribute('height', img.naturalHeight);
                img.style.aspectRatio = img.naturalWidth + '/' + img.naturalHeight;
            } else {
                img.addEventListener('load', () => {
                    img.setAttribute('width', img.naturalWidth);
                    img.setAttribute('height', img.naturalHeight);
                    img.style.aspectRatio = img.naturalWidth + '/' + img.naturalHeight;
                }, { once: true });
            }
        });
    }

    // ============================================================================
    // WRAP IMAGES WITH DIMENSIONS TO PREVENT CLS + BROKEN IMAGE FALLBACK
    // ============================================================================
function wrapImagesWithDimensions(container) {
    if (!container) return;
    const images = container.querySelectorAll('.post-message img, .post-signature img, .attachment-preview img');
    images.forEach(img => attemptWrapImage(img));
}

function isTwemojiLike(img) {
    if (!img || img.tagName !== 'IMG') return false;

    if (img.classList.contains('twemoji')) return true;

    const alt = img.getAttribute('alt') || '';
// Colon-wrapped shortcode: :smile:
if (/^:[a-z0-9_]+:$/i.test(alt)) return true;
// ASCII smiley: :), ;), :(, :D, :P, :O, :3, :/, :\, :|, :-
if (/^[:;=]-?[)(DPpOo3\/\\|]$/.test(alt)) return true;
// Heart
if (alt === '<3') return true;

    // src may be weserv-proxied (encoded) — data-original is the real URL.
    // Check both, lowercased, so host/path matching is uniform.
    const urls = [
        img.getAttribute('src') || '',
        img.getAttribute('data-original') || ''
    ].join(' ').toLowerCase();

    return /twemoji\.maxcdn\.com|twemoji\.jsdelivr\.net|twemoji\.jdecked\.com|cdn\.jsdelivr\.net\/(?:gh\/jdecked\/twemoji|emojione)|forumfree\.net\/(?:html\/emoticons|i\/[^/]*\/emojis)\//.test(urls);
}

function attemptWrapImage(img) {
    if (!img || !img.parentNode) return;

    // Skip if already wrapped or inside an embed / wrapper
    if (img.closest('.modern-embedded-link, .image-wrapper, .nsfw-image')) return;
    if (isTwemojiLike(img)) return;

    const isNSFW = img.getAttribute('data-nsfw') === 'true';
    const dataSize = img.getAttribute('data-size');

    const width = img.getAttribute('width');
    const height = img.getAttribute('height');
    const hasDimensions = width && height && !isNaN(width) && !isNaN(height) && parseInt(width) > 0 && parseInt(height) > 0;

    // NSFW images without dimensions still need to be hidden — wrap
    // them in a bare .nsfw-image span immediately. Hiding takes
    // priority over CLS prevention for hidden content, so no deferral.
    if (isNSFW && !hasDimensions) {
        const wrapper = document.createElement('span');
        wrapper.className = 'nsfw-image';
        wrapper.setAttribute('role', 'button');
        wrapper.setAttribute('tabindex', '0');
        wrapper.setAttribute('aria-pressed', 'false');
        wrapper.setAttribute('aria-label', 'Hidden image, click to reveal');
        if (dataSize === 'small') wrapper.style.maxWidth = '25%';
        else if (dataSize === 'medium') wrapper.style.maxWidth = '50%';
        else if (dataSize === 'large') wrapper.style.maxWidth = '75%';
        img.parentNode.insertBefore(wrapper, img);
        wrapper.appendChild(img);
        return;
    }

    // No dimensions yet. The image is probably still loading. Defer
    // the wrap to a load listener; fixMissingImageDimensions registers
    // its listener first, so its callback fires before ours and sets
    // width/height on the element.
    if (!hasDimensions) {
        if (img.complete && img.naturalWidth > 0) {
            // Already loaded but dimensions never landed on the element.
            // Set them synchronously and retry.
            img.setAttribute('width', img.naturalWidth);
            img.setAttribute('height', img.naturalHeight);
            img.style.aspectRatio = img.naturalWidth + '/' + img.naturalHeight;
            return attemptWrapImage(img);
        }
        // Guard against stacking listeners if attemptWrapImage is
        // called more than once for the same image.
        if (!img._wrapPending) {
            img._wrapPending = true;
            img.addEventListener('load', function onLoad() {
                img.removeEventListener('load', onLoad);
                img._wrapPending = false;
                attemptWrapImage(img);
            }, { once: true });
        }
        return;
    }

    // --- Dimensions present. Proceed with the wrap. ---

    if (isProxyUrl(img.src) && img.complete && img.naturalWidth === 0) {
    img.addEventListener('load', () => attemptWrapImage(img), { once: true });
    if (typeof img.onerror !== 'function') advanceImageFallback(img);
    return;
}

    // --- Wrap in a div for CLS prevention ---
    const wrapper = document.createElement('div');
    wrapper.className = 'image-wrapper' + (isNSFW ? ' nsfw-image' : '');
    if (isNSFW) {
        wrapper.setAttribute('role', 'button');
        wrapper.setAttribute('tabindex', '0');
        wrapper.setAttribute('aria-pressed', 'false');
        wrapper.setAttribute('aria-label', 'Hidden image, click to reveal');
    }
    wrapper.style.width = width + 'px';
    wrapper.style.aspectRatio = width + '/' + height;
    wrapper.style.maxWidth = '100%';
    if (dataSize === 'small') wrapper.style.maxWidth = '25%';
    else if (dataSize === 'medium') wrapper.style.maxWidth = '50%';
    else if (dataSize === 'large') wrapper.style.maxWidth = '75%';
    wrapper.style.position = 'relative';
    wrapper.style.overflow = 'hidden';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'contain';
    img.parentNode.insertBefore(wrapper, img);
    wrapper.appendChild(img);
}

    // ============================================================================
    // GLOBAL BROKEN IMAGE FIXER (runs after page load)
    // ============================================================================
    function fixBrokenWeservImages() {
    document.querySelectorAll('img').forEach(img => {
        if (typeof img.onerror === 'function') return; // media-optimizer owns it
        if (img.complete && img.naturalWidth === 0) advanceImageFallback(img);
    });
}

function setupGlobalImageErrorHandler() {
    document.addEventListener('error', function (e) {
        const img = e.target;
        if (img.tagName !== 'IMG' || typeof img.onerror === 'function') return;
        advanceImageFallback(img);
    }, true);
}

    // ============================================================================
    // TOOLTIPS (data-tippy-content + polling + mutation observer + auto title conversion)
    // ============================================================================
    function isGuest() {
        return document.body.classList.contains('guest');
    }

    function isTippyAvailable() {
        return typeof window.tippy === 'function';
    }

    let tippyReadyCallbacks = [];
    let tippyPollTimer = null;
    function whenTippyReady(cb) {
        if (isGuest()) return;
        if (isTippyAvailable()) { cb(); return; }
        tippyReadyCallbacks.push(cb);
        if (tippyPollTimer) return;
        const start = Date.now();
        tippyPollTimer = setInterval(function () {
            if (isTippyAvailable()) {
                clearInterval(tippyPollTimer);
                tippyPollTimer = null;
                const cbs = tippyReadyCallbacks.slice();
                tippyReadyCallbacks = [];
                cbs.forEach(function (fn) { try { fn(); } catch (e) {} });
            } else if (Date.now() - start > 8000) {
                clearInterval(tippyPollTimer);
                tippyPollTimer = null;
                tippyReadyCallbacks = [];
            }
        }, 50);
    }

    function initTippyOn(el, opts) {
        if (!el || el._tippy || !isTippyAvailable()) return;
        try {
            window.tippy(el, Object.assign({
                allowHTML: true,
                theme: 'emerald',
                animation: 'fade',
                placement: 'top',
                offset: [0, 8],
                arrow: true,
                appendTo: document.body,
                delay: [200, 80],
                touch: false
            }, opts || {}));
        } catch (e) { /* silent */ }
    }

    function autoTippyFromTitle(root) {
    if (isGuest() || !isTippyAvailable()) return;
    const scope = root || document.body;
    const els = scope.querySelectorAll('[title]');
    els.forEach(function (el) {
        if (el.closest('.tippy-box')) return;
        if (el.tagName === 'HTML' || el.tagName === 'BODY' || el.tagName === 'IFRAME') return;

        const text = (el.getAttribute('title') || '').trim();
        if (!text) return;

        const tipHtml = '<div class="tip-plain">' + escapeHtml(text) + '</div>';

        // Element already carries tippy content — most likely a tooltip
        // was initialised earlier from a different title, then another
        // module (EditorModule, etc.) updated the title attribute. The
        // title is the fresher label, so sync tippy to match and drop
        // the competing attribute so browsers don't also show a native
        // tooltip underneath.
        if (el.hasAttribute('data-tippy-content')) {
    if (el.getAttribute('data-tippy-content') !== tipHtml) {
        el.setAttribute('data-tippy-content', tipHtml);
        if (el._tippy && typeof el._tippy.setContent === 'function') {
            el._tippy.setContent(tipHtml);
        }
    }
    if (!el._tippy) initTippyOn(el);   // ← fallback attach
    el.removeAttribute('title');
    return;
}

        if (el._tippy) return;

        el.setAttribute('data-tippy-content', tipHtml);
        el.removeAttribute('title');
        initTippyOn(el);
    });
}

    function initAllTippys(root) {
        if (isGuest() || !isTippyAvailable()) return;
        (root || document).querySelectorAll('[data-tippy-content]').forEach(function (el) {
            initTippyOn(el);
        });
        autoTippyFromTitle(root);
    }

    function applyTip(el, htmlContent, options) {
        if (!el || el._tippy) return;
        options = options || {};

        if (isGuest() || !htmlContent) {
            if (!el.hasAttribute('title')) {
                const text = String(htmlContent || '')
                    .replace(/<[^>]*>/g, ' ')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (text) el.setAttribute('title', text);
            }
            return;
        }

        el.setAttribute('data-tippy-content', htmlContent);
        if (options.placement) el.setAttribute('data-tippy-placement', options.placement);
        if (options.interactive) el.setAttribute('data-tippy-interactive', 'true');
        if (options.maxWidth) el.setAttribute('data-tippy-maxwidth', String(options.maxWidth));
        if (options.hideOnClick === false) el.setAttribute('data-tippy-hideonclick', 'false');

        const tipOpts = {
            placement: el.getAttribute('data-tippy-placement') || 'top',
            interactive: el.getAttribute('data-tippy-interactive') === 'true',
            maxWidth: el.getAttribute('data-tippy-maxwidth') ? parseInt(el.getAttribute('data-tippy-maxwidth'), 10) : 320,
            hideOnClick: el.getAttribute('data-tippy-hideonclick') !== 'false'
        };
        if (options.delay !== undefined) {
            tipOpts.delay = options.delay;
        }

        if (isTippyAvailable()) {
            initTippyOn(el, tipOpts);
        } else {
            whenTippyReady(function () {
                initTippyOn(el, tipOpts);
            });
        }
    }

    function syncTippyTitleOnElement(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE || !isTippyAvailable()) return;
        if (el.closest('.tippy-box')) return;
        if (el.tagName === 'HTML' || el.tagName === 'BODY' || el.tagName === 'IFRAME') return;

        const text = (el.getAttribute('title') || '').trim();
        if (!text) return;

        const tipHtml = '<div class="tip-plain">' + escapeHtml(text) + '</div>';
        if (el.hasAttribute('data-tippy-content')) {
            if (el.getAttribute('data-tippy-content') !== tipHtml) {
                el.setAttribute('data-tippy-content', tipHtml);
                if (el._tippy && typeof el._tippy.setContent === 'function') {
                    el._tippy.setContent(tipHtml);
                }
            }
            if (!el._tippy) initTippyOn(el);
            el.removeAttribute('title');
            return;
        }
        if (el._tippy) return;
        el.setAttribute('data-tippy-content', tipHtml);
        el.removeAttribute('title');
        initTippyOn(el);
    }

    let tooltipObserver = null;
function setupTooltipObserver() {
    if (isGuest()) return;
    if (tooltipObserver) return;

    const pendingNodes = new Set();
    let flushScheduled = false;

    function flushPending() {
        flushScheduled = false;
        if (!isTippyAvailable()) { pendingNodes.clear(); return; }
        pendingNodes.forEach(function (node) {
            pendingNodes.delete(node);
            if (!node.isConnected) return;
            if (node.hasAttribute('data-tippy-content')) initTippyOn(node);
            if (node.hasAttribute('title')) syncTippyTitleOnElement(node);
            if (node.querySelectorAll) {
                node.querySelectorAll('[data-tippy-content]').forEach(function (el) {
                    initTippyOn(el);
                });
                node.querySelectorAll('[title]').forEach(syncTippyTitleOnElement);
            }
        });
    }

    tooltipObserver = new MutationObserver(function (mutations) {
        if (!isTippyAvailable()) return;

        mutations.forEach(function (mutation) {
            if (mutation.type === 'attributes' && mutation.attributeName === 'title') {
                const current = (mutation.target.getAttribute('title') || '').trim();
                if (!current) return;
                syncTippyTitleOnElement(mutation.target);
                return;
            }
            mutation.addedNodes.forEach(function (node) {
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                pendingNodes.add(node);
            });
        });

        if (pendingNodes.size > 0 && !flushScheduled) {
            flushScheduled = true;
            queueMicrotask(flushPending);
        }
    });

    tooltipObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['title']
    });
}

    const ROLE_DESCRIPTIONS = {
        'founder': 'The site founder',
        'administrator': 'Full site administration',
        'moderator': 'Moderates content and members',
        'global moderator': 'Moderates across all forums',
        'developer': 'Develops and maintains the site',
        'game dev': 'Works on game development',
        'fan': 'Enthusiastic community member',
        'member': 'Regular forum member'
    };

    function getRoleDescription(role) {
        const key = (role || '').toLowerCase();
        return ROLE_DESCRIPTIONS[key] || ('Member of the ' + role + ' group');
    }

    function buildProfileHovercardHtml(data) {
        const user = data.apiUser || {};
        const avatarData = getUserAvatarData(user, data.username, data.mid);
        const profileUrl = data.mid ? '/?act=Profile&MID=' + data.mid : '#';

        let avatarHtml = '';
        if (avatarData.type === 'img') {
            avatarHtml = '<img class="tip-avatar-img" src="' + escapeHtml(avatarData.url) + '" alt="" width="56" height="56" loading="lazy">';
        } else {
            avatarHtml = '<div class="tip-avatar-initial" style="background-color:#' + escapeHtml(avatarData.bgColor) + '">' + escapeHtml(avatarData.initial) + '</div>';
        }

        let groupName = data.groupText || user?.group?.name || 'Member';
        const isFounder = user?.group && ((user.group.class?.includes('founder')) || (user.group.bodyclass?.includes('founder')));
        if (isFounder) groupName = 'Founder';

        const postCount = user?.messages ?? data.postCount ?? 0;
        const reputation = user?.reputation ?? data.reputation ?? 0;

        let joinDate = 'Unknown';
        if (user?.registration) {
            joinDate = new Date(user.registration).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        } else if (data.joinDate) {
            joinDate = data.joinDate;
        }

        const isOnline = (user?.status === 'online') || data.isOnline;
        const groupClass = 'group-' + sanitizeGroupName(groupName);

        return '<div class="tip-profile ' + groupClass + '">' +
            '<div class="tip-profile-header">' +
                '<div class="tip-profile-avatar">' + avatarHtml + '</div>' +
                '<div class="tip-profile-names">' +
                    '<a class="tip-profile-username" href="' + escapeHtml(profileUrl) + '">' + escapeHtml(data.username) + '</a>' +
                    '<span class="tip-profile-group">' + escapeHtml(groupName) + '</span>' +
                '</div>' +
                '<span class="tip-profile-status ' + (isOnline ? 'online' : 'offline') + '"></span>' +
            '</div>' +
            '<div class="tip-profile-stats">' +
                '<div class="tip-profile-stat"><i class="fa-regular fa-message"></i><span class="tip-profile-stat-value">' + formatNumber(postCount) + '</span><span class="tip-profile-stat-label">posts</span></div>' +
                '<div class="tip-profile-stat"><i class="fa-regular fa-thumbs-up"></i><span class="tip-profile-stat-value">' + formatNumber(reputation) + '</span><span class="tip-profile-stat-label">rep</span></div>' +
                '<div class="tip-profile-stat"><i class="fa-regular fa-user-plus"></i><span class="tip-profile-stat-value">' + escapeHtml(joinDate) + '</span><span class="tip-profile-stat-label">joined</span></div>' +
            '</div>' +
            '<div class="tip-profile-footer"><a class="tip-profile-link" href="' + escapeHtml(profileUrl) + '">View Profile <i class="fa-regular fa-angle-right"></i></a></div>' +
        '</div>';
    }

    function attachTips(card, data) {
        if (!card || !data) return;

        const hovercardHtml = buildProfileHovercardHtml(data);
        const profileFallback = 'View profile of ' + data.username;
        [card.querySelector('.avatar-link'), card.querySelector('.user-profile-link')].forEach(el => {
            if (!el) return;
            applyTip(el, hovercardHtml || profileFallback, {
                placement: 'right-start',
                interactive: true,
                maxWidth: 300,
                delay: [250, 80],
                hideOnClick: false
            });
        });

        const postNumberEl = card.querySelector('.post-number');
        if (postNumberEl) {
            const num = data.postNumber;
            applyTip(postNumberEl,
                '<div class="tip-info"><div class="tip-info-title"><i class="fa-regular fa-hashtag"></i>Post #' + num + '</div><div class="tip-info-text">Use the share button in the post header to copy a direct link.</div></div>',
                { placement: 'bottom' });
        }

        const timeEl = card.querySelector('.post-time time');
        if (timeEl && data.postDate) {
            const abs = data.postDate.toLocaleString(undefined, {
                weekday: 'long', year: 'numeric', month: 'long',
                day: 'numeric', hour: '2-digit', minute: '2-digit'
            });
            applyTip(timeEl,
                '<div class="tip-info"><div class="tip-info-title"><i class="fa-regular fa-calendar"></i>' + escapeHtml(abs) + '</div><div class="tip-info-text">Posted ' + escapeHtml(data.relativeTime || '') + '</div></div>',
                { placement: 'bottom' });
        }

        const blogDateEl = card.querySelector('.blog-date');
        if (blogDateEl && data.absoluteDate) {
            applyTip(blogDateEl,
                '<div class="tip-info"><div class="tip-info-title"><i class="fa-regular fa-calendar"></i>' + escapeHtml(data.absoluteDate) + '</div><div class="tip-info-text">Publication date</div></div>',
                { placement: 'bottom' });
        }

        const roleBadge = card.querySelector('.role-badge');
        if (roleBadge) {
            const roleText = roleBadge.textContent.trim();
            const desc = getRoleDescription(roleText);
            applyTip(roleBadge,
                '<div class="tip-info"><div class="tip-info-title">' + escapeHtml(roleText) + '</div><div class="tip-info-text">' + escapeHtml(desc) + '</div></div>',
                { placement: 'top' });
        }

        const rankEl = card.querySelector('.user-rank');
        if (rankEl) {
            applyTip(rankEl,
                '<div class="tip-info"><div class="tip-info-title">Rank</div><div class="tip-info-text">Based on activity and post count.</div></div>',
                { placement: 'top' });
        }

        const editEl = card.querySelector('.post-edit-info');
        if (editEl && data.editInfo) {
            const editor = data.editInfo.editor || 'someone';
            const rawDate = data.editInfo.rawDate;
            const abs = rawDate ? rawDate.toLocaleString() : '';
            applyTip(editEl,
                '<div class="tip-info"><div class="tip-info-title"><i class="fa-regular fa-pen-to-square"></i>Edited by ' + escapeHtml(editor) + '</div><div class="tip-info-text">' + escapeHtml(abs) + '</div></div>',
                { placement: 'top' });
        }

        const ipBtn = card.querySelector('.post-ip-toggle');
        if (ipBtn && data.ipInfo) {
            applyTip(ipBtn, IP_TIP_HTML, { placement: 'top' });
        }

        const userTags = Array.from(card.querySelectorAll('.user-tag')).filter(tag => {
            return !tag._tippy && !tag.hasAttribute('data-tippy-content') && tag.getAttribute('data-uid');
        });
        if (!userTags.length) return;

        if (isGuest()) {
            userTags.forEach(tag => {
                const username = tag.getAttribute('data-username') || tag.textContent.trim().replace(/^@/, '');
                tag.setAttribute('title', 'View profile of ' + username);
            });
            return;
        }

        const attachMentionTip = (tag, uid, username, user) => {
            if (!tag.isConnected) return;
            const tagData = {
                mid: uid,
                username: username,
                apiUser: user,
                groupText: user?.group?.name || 'Member',
                postCount: user?.messages ?? 0,
                reputation: user?.reputation ?? 0,
                isOnline: user?.status === 'online'
            };
            applyTip(tag, buildProfileHovercardHtml(tagData), {
                placement: 'top',
                interactive: true,
                maxWidth: 300,
                delay: [250, 80],
                hideOnClick: false
            });
        };

        const mentionUids = [...new Set(userTags.map(tag => String(tag.getAttribute('data-uid'))))];
        fetchMultipleUsers(mentionUids, { abortPrevious: false }).then(() => {
            userTags.forEach(tag => {
                const uid = String(tag.getAttribute('data-uid'));
                const username = tag.getAttribute('data-username') || tag.textContent.trim().replace(/^@/, '');
                attachMentionTip(tag, uid, username, userDataCache.get(uid) || null);
            });
        }).catch(() => {
            userTags.forEach(tag => {
                const username = tag.getAttribute('data-username') || tag.textContent.trim().replace(/^@/, '');
                tag.setAttribute('title', 'View profile of ' + username);
            });
        });
    }

    // ============================================================================
    // LIGHTGALLERY INITIALIZATION
    // ============================================================================
    function initModernLightGallery() {
        if (typeof lightGallery === 'undefined') {
            if (!_lgInitStartedAt) _lgInitStartedAt = Date.now();
            if (Date.now() - _lgInitStartedAt < CONFIG.LIGHTGALLERY_WAIT_TIMEOUT) {
                clearTimeout(_lgInitTimer);
                _lgInitTimer = setTimeout(initModernLightGallery, CONFIG.LIGHTGALLERY_POLL_INTERVAL);
            } else {
                _lgInitStartedAt = 0;
            }
            return;
        }
        _lgInitStartedAt = 0;

        const validPages = ['topic', 'send', 'blog', 'search'];
        if (!validPages.includes(document.body.id)) return;

        const cards = document.querySelectorAll(
            '#' + CONFIG.CONTAINER_ID + ' .post-card, #modern-summary-container .post-card'
        );

        cards.forEach(card => {
            if (card.dataset.lgInit === 'true') return;

            const images = card.querySelectorAll(
                '.post-message img[src], .quote-content img[src], .spoiler-content img[src]'
            );

            let hasValidImages = false;
            const initTime = Date.now();
            let idx = 0;

            images.forEach(img => {
                if (img.getAttribute('data-nsfw') === 'true') return;
                if (isTwemojiLike(img)) return;
                if (img.closest('.modern-embedded-link')) return;
                if (img.dataset.src) return;

                const link = img.closest('a');
                if (link) {
                    const href = link.getAttribute('href') || '';
                    if (img.src.startsWith('https://www.google.com/s2/favicons')) return;
                    if (href && href !== img.src) return;
                }

                let fullSizeSrc = isProxyUrl(img.src) ? getOriginalImageUrl(img) : img.getAttribute('data-original');
                if (!fullSizeSrc) fullSizeSrc = img.src;
                if (!isSafeUrl(fullSizeSrc, { allowDataImage: false, allowMailTel: false })) return;

                img.dataset.src = fullSizeSrc;
                img.dataset.thumb = img.src;
                if (!img.dataset.lgId) img.dataset.lgId = `lg-${initTime}-${idx++}`;

                // Derive size lazily from the element itself so loading="lazy"
                // and proxy bandwidth optimizations are not defeated by eager
                // full-resolution Image() probes.
                if (img.naturalWidth && img.naturalHeight) {
                    img.dataset.lgSize = `${img.naturalWidth}-${img.naturalHeight}`;
                } else {
                    const w = img.getAttribute('width');
                    const h = img.getAttribute('height');
                    if (w && h && !isNaN(w) && !isNaN(h)) {
                        img.dataset.lgSize = `${w}-${h}`;
                    }
                    img.addEventListener('load', () => {
                        if (img.naturalWidth && img.naturalHeight) {
                            img.dataset.lgSize = `${img.naturalWidth}-${img.naturalHeight}`;
                        }
                    }, { once: true });
                }

                hasValidImages = true;
            });

            if (!hasValidImages) return;

            try {
                lightGallery(card, {
                    selector: 'img[data-src]',
                    plugins: [lgZoom, lgThumbnail, lgFullscreen, lgAutoplay, lgHash, lgShare],
                    speed: 300,
                    download: true,
                    counter: true,
                    enableDrag: true,
                    enableSwipe: true,
                    hash: true,
                    autoplay: true,
                    autoplayControls: true,
                    thumbnail: true,
                    animateThumb: true,
                    showThumbByDefault: true,
                    toggleThumb: true,
                    exThumbImage: 'data-thumb',
                    hideBarsDelay: 2000,
                    hideControlOnEnd: false,
                    addClass: 'lg-custom',
                    dynamic: false,
                    debug: false,
                    allowMediaOverlap: true,
                    mousewheel: true,
                    closable: true,
                    closeOnTap: true,
                    showCloseIcon: true,
                    escKey: true,
                    preload: 2,
                    loop: true,
                    slideEndAnimation: true,
                    hideScrollbar: true,
                    resetScrollPosition: true,
                    actualSize: true,
                    alignThumbnails: 'middle',
                    enableThumbDrag: true,
                    enableThumbSwipe: true,
                    progressBar: true,
                    slideShowInterval: 3820,
                    mobileSettings: {
                        controls: true,
                        showCloseIcon: true,
                        download: true
                    }
                });
                card.dataset.lgInit = 'true';
            } catch (e) {
                console.error('[PostsModule] lightGallery init failed:', e);
            }
        });
    }

    function waitForLightGallery() {
        if (
            typeof lightGallery !== 'undefined' &&
            typeof lgZoom !== 'undefined' &&
            typeof lgThumbnail !== 'undefined' &&
            typeof lgFullscreen !== 'undefined' &&
            typeof lgAutoplay !== 'undefined' &&
            typeof lgHash !== 'undefined' &&
            typeof lgShare !== 'undefined'
        ) {
            _lgWaitStartedAt = 0;
            clearTimeout(_lgWaitTimer);
            const run = () => setTimeout(initModernLightGallery, 300);
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(run);
            } else {
                run();
            }
        } else {
            if (!_lgWaitStartedAt) _lgWaitStartedAt = Date.now();
            if (Date.now() - _lgWaitStartedAt < CONFIG.LIGHTGALLERY_WAIT_TIMEOUT) {
                clearTimeout(_lgWaitTimer);
                _lgWaitTimer = setTimeout(waitForLightGallery, CONFIG.LIGHTGALLERY_POLL_INTERVAL);
            } else {
                _lgWaitStartedAt = 0;
            }
        }
    }

    // ============================================================================
    // REACTION POPUP — legacy trigger + modern popup
    //   CSS-driven visuals (see .custom-reaction-popup in modern-forum.css)
    //   Anchored to the clicked button via positionReactionPopup; popup
    //   is absolute-positioned, coordinates converted from viewport to
    //   document space so it scrolls with the button.
    //   The picked reaction carries .is-picked (from the legacy
    //   st-emoji-on class) and renders with an accent ring + dot.
    // ============================================================================

    function getDefaultEmojis() {
        return [
            { name: 'kekw', alt: ':kekw:', src: '', rid: '10' },
            { name: 'rofl', alt: ':rofl:', src: '', rid: '1' }
        ];
    }

    // Anchors the popup to the button and clamps to the viewport.
// Must be called AFTER the popup is in the DOM — getBoundingClientRect
// returns zeros for detached nodes.
function positionReactionPopup(popup, anchorEl) {
    const anchorRect = anchorEl.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const sx = window.scrollX || window.pageXOffset;
    const sy = window.scrollY || window.pageYOffset;

    // Preferred: below the anchor, left-aligned — all in viewport coords
    let vLeft = anchorRect.left;
    let vTop = anchorRect.bottom + gap;

    // Horizontal clamp
    if (vLeft + popupRect.width > vw - margin) {
        vLeft = vw - popupRect.width - margin;
    }
    if (vLeft < margin) vLeft = margin;

    // Vertical: below if it fits; flip above if it doesn't; clamp as last resort
    if (vTop + popupRect.height > vh - margin) {
        const above = anchorRect.top - popupRect.height - gap;
        vTop = (above >= margin) ? above : Math.max(margin, vh - popupRect.height - margin);
    }

    // Convert viewport coords to document coords before assigning
    popup.style.left = (vLeft + sx) + 'px';
    popup.style.top = (vTop + sy) + 'px';
}
    
    function createCustomReactionPopup(buttonElement, postId) {
    if (activePopup) {
        activePopup.remove();
        activePopup = null;
        document.removeEventListener('click', activePopupClickHandler);
    }

    // Trigger the legacy widget so it reveals its emoji list for us to read
    const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + postId);
    if (originalPost) {
        const emojiContainer = originalPost.querySelector('.st-emoji-container');
        if (emojiContainer) {
            const previewTrigger = emojiContainer.querySelector('.st-emoji-preview');
            if (previewTrigger) {
                previewTrigger.style.display = 'block';
                previewTrigger.click();
                previewTrigger.style.display = '';
            }
        }
    }

    // Loading state — CSS provides the visuals, JS only sets position
    const loadingPopup = document.createElement('div');
    loadingPopup.className = 'custom-reaction-popup loading';
    loadingPopup.textContent = 'Loading reactions…';
    document.body.appendChild(loadingPopup);
    positionReactionPopup(loadingPopup, buttonElement);

    setTimeout(() => {
        const originalPopup = document.querySelector('.st-emoji-pop');
        let emojis = [];
        if (originalPopup) {
            originalPopup.querySelectorAll('.st-emoji-content').forEach(el => {
                const dataFui = el.getAttribute('data-fui');
                const img = el.querySelector('img');
                const imgSrc = img ? img.getAttribute('src') : '';
                const imgAlt = img ? img.getAttribute('alt') : '';
                let name = dataFui ? dataFui.replace(/:/g, '') : '';
                if (!name && imgAlt) name = imgAlt.replace(/:/g, '');
                    emojis.push({
                    name,
                    alt: dataFui || imgAlt,
                    src: imgSrc,
                    rid: el.getAttribute('data-rid'),
                    isOn: el.classList.contains('st-emoji-on')
                });
            });
        }
        loadingPopup.remove();
        if (emojis.length === 0) emojis = getDefaultEmojis();

        const popup = document.createElement('div');
        popup.className = 'custom-reaction-popup';
        popup.setAttribute('role', 'menu');
        popup.setAttribute('aria-label', 'Reactions');

        const emojiGrid = document.createElement('div');
        emojiGrid.className = 'custom-emoji-grid';

        emojis.forEach(emoji => {
            const emojiItem = document.createElement('div');
emojiItem.className = 'custom-emoji-item' + (emoji.isOn ? ' is-picked' : '');
emojiItem.setAttribute('role', 'menuitemcheckbox');
emojiItem.setAttribute('aria-checked', emoji.isOn ? 'true' : 'false');
emojiItem.setAttribute('tabindex', '0');
emojiItem.setAttribute('title', emoji.alt || ':' + emoji.name + ':');
emojiItem.setAttribute('aria-label', emoji.alt || emoji.name);

            const img = document.createElement('img');
            img.src = (emoji.src && isSafeUrl(emoji.src, { allowDataImage: true, allowMailTel: false }))
                ? emoji.src
                : (CONFIG.WESERV_CDN + '?url=' + encodeURIComponent(CONFIG.EMOJI_FALLBACK_BASE + encodeURIComponent(emoji.name) + '.png') + '&output=webp&maxage=' + CONFIG.CACHE + '&q=90&il&af&l=9');
            img.alt = emoji.alt || ':' + emoji.name + ':';
            img.loading = 'lazy';
            img.width = 32;
            img.height = 32;
            img.onerror = function () {
                if (advanceImageFallback(this)) return;
                if (this.src !== CONFIG.TWEMOJI_FALLBACK_SVG) {
                    this.src = CONFIG.TWEMOJI_FALLBACK_SVG;
                }
            };
            emojiItem.appendChild(img);

            const activate = function (e) {
                if (e) { e.preventDefault(); e.stopPropagation(); }
                const livePopup = document.querySelector('.st-emoji-pop');
                if (livePopup) {
                    const reactionElements = livePopup.querySelectorAll('.st-emoji-content');
                    let found = false;
                    for (const el of reactionElements) {
                        const dataFui = el.getAttribute('data-fui');
                        const imgEl = el.querySelector('img');
                        const imgAlt = imgEl ? imgEl.getAttribute('alt') : '';
                        if (dataFui === emoji.alt || imgAlt === emoji.alt ||
                            dataFui === ':' + emoji.name + ':' ||
                            (emoji.rid && el.getAttribute('data-rid') === emoji.rid)) {
                            el.click();
                            found = true;
                            break;
                        }
                    }
                    if (!found && reactionElements.length > 0) reactionElements[0].click();
                }
                popup.remove();
                activePopup = null;
                document.removeEventListener('click', activePopupClickHandler);
                setTimeout(() => refreshReactionDisplay(postId), CONFIG.REACTION_DELAY);
            };

            emojiItem.addEventListener('click', activate);
            emojiItem.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                    activate(e);
                }
            });

            emojiGrid.appendChild(emojiItem);
        });

        popup.appendChild(emojiGrid);
        document.body.appendChild(popup);
        positionReactionPopup(popup, buttonElement);
        activePopup = popup;
        document.addEventListener('click', activePopupClickHandler);
    }, 200);
}
    
    function activePopupClickHandler(e) {
        if (activePopup && !activePopup.contains(e.target) && !e.target.closest('.reaction-btn')) {
            activePopup.remove();
            activePopup = null;
            document.removeEventListener('click', activePopupClickHandler);
        }
    }

    function handleReactionCountClick(pid) {
        const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + pid);
        if (!originalPost) return;
        const emojiContainer = originalPost.querySelector('.st-emoji-container');
        if (!emojiContainer) return;
        const counter = emojiContainer.querySelector('.st-emoji-counter');
        if (!counter) return;
        counter.style.visibility = 'visible';
        counter.style.opacity = '1';
        counter.style.position = 'relative';
        counter.style.zIndex = '9999';
        counter.click();
        setTimeout(() => {
            counter.style.visibility = '';
            counter.style.opacity = '';
            counter.style.position = '';
        }, 500);
    }

    function generateReactionButtons(data) {
        const safePid = escapeHtml(data.postId);
        if (!data.hasReactions || data.reactionCount === 0) {
            return '<button class="reaction-btn reaction-add-btn" aria-label="Add a reaction" data-pid="' + safePid + '"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>';
        }
        const reactionMap = new Map();
        for (const r of data.reactions) {
            if (!r || !r.src || !isSafeUrl(r.src, { allowDataImage: true, allowMailTel: false })) continue;
            const parsedCount = Number(r.count);
            const amt = (Number.isFinite(parsedCount) && parsedCount > 0) ? parsedCount : 1;
            if (reactionMap.has(r.src)) {
                reactionMap.get(r.src).count += amt;
            } else {
                reactionMap.set(r.src, { src: r.src, alt: r.alt, name: r.name, count: amt });
            }
        }
        if (reactionMap.size === 0) {
            return '<button class="reaction-btn reaction-add-btn" aria-label="Add a reaction" data-pid="' + safePid + '"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>';
        }
        let html = '<div class="reactions-container" data-pid="' + safePid + '">';
        reactionMap.forEach(r => {
            html += '<button class="reaction-btn reaction-with-image" title="' + escapeHtml(r.name || 'Reaction') + '" data-pid="' + safePid + '"><img src="' + escapeHtml(r.src) + '" alt="' + escapeHtml(r.alt || 'reaction') + '" width="18" height="18" loading="lazy"><span class="reaction-count">' + r.count + '</span></button>';
        });
        html += '</div>';
        return html;
    }

    function sanitizeGroupName(groupName) {
        if (!groupName) return 'unknown';
        return groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }

    function formatNumber(num) {
        return (num || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function resolveGroupBadge(user, fallbackName) {
        const groupNameRaw = fallbackName || user?.group?.name || 'Member';
        const isFounder = user?.group && (
            user.group.class?.includes('founder') ||
            user.group.bodyclass?.includes('founder')
        );
        if (isFounder) {
            return { roleClass: 'role-badge founder', groupName: 'Founder' };
        }
        const key = groupNameRaw.toLowerCase();
        const classMap = {
            'administrator':    'admin',
            'global moderator': 'global-moderator',
            'moderator':        'moderator',
            'developer':        'developer',
            'game dev':         'game-dev',
            'fan':              'fan'
        };
        return {
            roleClass: 'role-badge ' + (classMap[key] || 'member'),
            groupName: groupNameRaw
        };
    }

    // ============================================================================
    // GENERATE MODERN CARD
    //
    // The card carries a dedicated <div class="anchor"><a id="entry<postId>">
    // as its first child, mirroring the legacy markup. That makes the
    // anchor the canonical fragment target for #entry<postId> — the
    // article itself no longer holds the id, so scroll-margin-top on
    // .anchor handles sticky-header offset without touching card layout,
    // and native fragment navigation lands on a zero-size element right
    // at the top of the card. stripLegacyEntryAnchors ensures no legacy
    // <a> competes for the same id.
    //
    // aria-labelledby was previously set to "post-title-<postId>", which
    // pointed at nothing (the id was never emitted anywhere). Removed.
    // ============================================================================
    function generateModernPost(data) {
        if (!data) return '';
        const user = data.apiUser;
        const username = data.username;
        const userId = data.mid;
        const isOnline = (user?.status === 'online') || data.isOnline;
        const statusClass = isOnline ? 'online' : 'offline';
        const statusText = isOnline ? 'Online' : 'Offline';
        const safePid = escapeHtml(data.postId);
        const safePrefix = escapeHtml(data.originalIdPrefix || CONFIG.POST_ID_PREFIX);
        const profileUrl = userId ? '/?act=Profile&MID=' + encodeURIComponent(userId) : '#';
        const avatarData = getUserAvatarData(user, username, userId);
        const avatarHtml = buildAvatarHtml(avatarData, profileUrl, username, statusClass, statusText);

        const { roleClass, groupName } = resolveGroupBadge(user, data.groupText);
        const groupCssClass = 'group-' + sanitizeGroupName(groupName);

        const postCount = user?.messages ?? data.postCount;
        const reputation = user?.reputation ?? data.reputation;
        let joinDateFormatted = 'Unknown join date';
        if (user?.registration) {
            const date = new Date(user.registration);
            joinDateFormatted = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        } else if (data.joinDate) {
            joinDateFormatted = data.joinDate;
        }

        const likeButton = (!data.hideFooter && !data.isMessage)
            ? buildLikeButtonHtml(data.postId, data.likes)
            : '';

        let reactionsHtml = '';
        if (!data.isMemberPostsPage && !data.hideFooter && !data.isMessage) {
            reactionsHtml = generateReactionButtons({
                postId: data.postId,
                hasReactions: data.hasReactions,
                reactionCount: data.reactionCount,
                reactions: data.reactions
            });
        }

        const editHtml = buildEditHtml(data.editInfo);
        const signatureHtml = data.signatureHtml ? '<div class="post-signature">' + data.signatureHtml + '</div>' : '';
        const ipHtml = buildPostIpHtml(data.ipInfo);
        const postTimeHtml = '<div class="post-time"><time datetime="' + escapeHtml(data.postDate ? data.postDate.toISOString() : '') + '">' + escapeHtml(data.relativeTime) + '</time></div>';

        let actionsHtml = '';
        if (!data.hideActions && !data.isMemberPostsPage) {
            if (data.availableActions?.quote) actionsHtml += '<button class="action-icon" title="Quote" aria-label="Quote this post" data-action="quote" data-pid="' + safePid + '"><i class="fa-regular fa-quote-left"></i></button>';
            if (data.availableActions?.edit) actionsHtml += '<button class="action-icon" title="Edit" aria-label="Edit this post" data-action="edit" data-pid="' + safePid + '"><i class="fa-regular fa-pen-to-square"></i></button>';
            if (data.availableActions?.share) actionsHtml += '<button class="action-icon" title="Share" aria-label="Share this post" data-action="share" data-pid="' + safePid + '"><i class="fa-regular fa-share-nodes"></i></button>';
            if (data.availableActions?.report) actionsHtml += '<button class="action-icon report-action" title="Report" aria-label="Report this post" data-action="report" data-pid="' + safePid + '"><i class="fa-regular fa-circle-exclamation"></i></button>';
            if (data.isMessage && data.availableActions?.reply && data.replyHref && isSafeUrl(data.replyHref)) {
                actionsHtml += '<a href="' + escapeHtml(data.replyHref) + '" class="action-icon" title="Reply" aria-label="Reply"><i class="fa-regular fa-reply"></i></a>';
            }
            if (data.availableActions?.delete) actionsHtml += '<button class="action-icon delete-action" title="Delete" aria-label="Delete this post" data-action="delete" data-pid="' + safePid + '"><i class="fa-regular fa-trash-can"></i></button>';
        }

        let memberActionsHtml = '';
        if (data.isMemberPostsPage && (data.topicLink || data.forumLink)) {
            memberActionsHtml = '<div class="post-member-actions">';
            if (data.topicLink) memberActionsHtml += '<button class="action-icon member-topic-link" title="Go to topic" aria-label="Go to topic" data-topic-url="' + escapeHtml(data.topicLink) + '"><i class="fa-regular fa-message" aria-hidden="true"></i></button>';
            if (data.forumLink) memberActionsHtml += '<button class="action-icon member-forum-link" title="Go to forum" aria-label="Go to forum" data-forum-url="' + escapeHtml(data.forumLink) + '"><i class="fa-regular fa-folder" aria-hidden="true"></i></button>';
            memberActionsHtml += '</div>';
        }

        const statsHtml = '<div class="user-rank"><i class="' + escapeHtml(data.rankIconClass || 'fa-medal fa-regular') + '" aria-hidden="true"></i> ' + escapeHtml(data.userTitle || 'Member') + '</div>' +
            '<div class="user-posts"><i class="fa-regular fa-message"></i> ' + formatNumber(postCount) + ' posts</div>' +
            (!data.isMemberPostsPage && !data.isMessage ? '<div class="user-reputation"><i class="fa-regular fa-thumbs-up"></i> ' + formatNumber(reputation) + ' rep</div>' : '') +
            '<div class="user-joined"><i class="fa-regular fa-user-plus"></i> ' + escapeHtml(joinDateFormatted) + '</div>';

        const headerActionsHtml = actionsHtml ? '<div class="post-actions">' + actionsHtml + '</div>' : '';

        let footerHtml = '';
        if (!data.hideFooter) {
            let messageActionsHtml = '';
            if (data.isMessage && (data.availableActions?.friend || data.availableActions?.block)) {
                messageActionsHtml = '<div class="post-message-actions">';
                if (data.availableActions.friend) messageActionsHtml += '<button class="action-icon" title="Add as friend" aria-label="Add as Friend" data-action="friend" data-pid="' + safePid + '"><i class="fa-regular fa-user-plus"></i></button>';
                if (data.availableActions.block) messageActionsHtml += '<button class="action-icon" title="Block user" aria-label="Block User" data-action="block" data-pid="' + safePid + '"><i class="fa-regular fa-ban"></i></button>';
                messageActionsHtml += '</div>';
            }
            footerHtml = '<footer class="post-footer"><div class="post-reactions">' + likeButton + reactionsHtml + '</div>' + memberActionsHtml + messageActionsHtml + ipHtml + '</footer>';
        }

        const receiptClass = data.isReadReceipt ? ' is-read-receipt' : '';
        return '<article class="post-card ' + groupCssClass + receiptClass + '"' +
            ' data-original-id="' + safePrefix + safePid + '"' +
            ' data-post-id="' + safePid + '">' +
            '<div class="anchor"><a id="entry' + safePid + '"></a></div>' +
            '<header class="post-card-header"><div class="post-meta"><div class="post-number"><i class="fa-regular fa-hashtag" aria-hidden="true"></i> ' + escapeHtml(data.postNumber) + '</div>' + postTimeHtml + '</div>' + headerActionsHtml + '</header>' +
            '<div class="post-card-body"><div class="avatar-modern">' + avatarHtml + '</div>' +
            '<div class="post-user-info"><div class="user-name"><a href="' + escapeHtml(profileUrl) + '" class="user-profile-link">' + escapeHtml(username) + '</a></div>' +
            '<div class="user-group"><span class="' + roleClass + '">' + escapeHtml(groupName) + '</span></div>' +
            '<div class="user-stats">' + statsHtml + '</div></div></div>' +
            '<div class="post-content"><div class="post-message">' + data.contentHtml + editHtml + '</div>' + signatureHtml + '</div>' +
            footerHtml + '</article>';
    }

    // ============================================================================
    // FAVICON INJECTION
    // ============================================================================
    const faviconCache = new Map();

function resolveFaviconUrl(domain) {
    if (faviconCache.has(domain)) return faviconCache.get(domain);

    const promise = new Promise((resolve) => {
        // Check if it's a multi-tenant subdomain (e.g., patestt.forumcommunity.net)
        let rootDomain = null;
        for (const root of MULTI_TENANT_DOMAINS) {
            if (domain !== root && domain.endsWith('.' + root)) {
                rootDomain = root;
                break;
            }
        }

        // If it's not a subdomain, just use Google's API directly
        if (!rootDomain) {
            return resolve(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`);
        }

        // It IS a subdomain. Let's probe the subdomain's direct /favicon.ico
        const probe = new Image();
        probe.src = `https://${domain}/favicon.ico`;
        
        probe.onload = () => {
            // Success! The subdomain has its own custom favicon.
            // (We check naturalWidth to ignore empty 0x0 responses)
            if (probe.naturalWidth > 0) {
                resolve(`https://${domain}/favicon.ico`);
            } else {
                resolve(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(rootDomain)}&sz=32`);
            }
        };
        
        probe.onerror = () => {
            // Failed (404). Fallback to the root domain's Google favicon.
            resolve(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(rootDomain)}&sz=32`);
        };
    });

    faviconCache.set(domain, promise);
    return promise;
}
    
    function applyFaviconsToMessageLinks(container) {
    if (!container) return;
    
    const links = container.querySelectorAll('.post-message a[href]');
    
    for (const link of links) {
        if (link.closest('.attachment-actions')) continue;
        if (link.classList.contains('attachment-download-btn') || link.classList.contains('attachment-view-btn')) continue;
        if (link.querySelector('img')) continue;
        if (link.classList.contains('user-tag')) continue;
        if (link.classList.contains('link-preview-link')) continue; 
        
        try {
            let domain = extractDomain(link.href);
            const text = link.textContent.trim();
            const textDomainMatch = text.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/i);
            
            if (textDomainMatch && textDomainMatch[1]) {
                const textDomain = textDomainMatch[1].toLowerCase();
                const urlObj = new URL(link.href);
                const SHORTENERS = ['t.co', 'bit.ly', 'goo.gl', 'tinyurl.com', 'ow.ly', 'is.gd', 'buff.ly'];
                
                if (SHORTENERS.includes(urlObj.hostname) || textDomain !== domain) {
                    domain = textDomain;
                    if (SHORTENER_MAP[domain]) domain = SHORTENER_MAP[domain];
                }
            }

            // --- NEW: Resolve the favicon asynchronously ---
            resolveFaviconUrl(domain).then(faviconUrl => {
                // Ensure the link is still in the DOM before applying (in case of rapid navigation)
                if (!link.isConnected) return;
                
                if (!isSafeUrl(faviconUrl, { allowDataImage: true, allowMailTel: false })) return;
                link.style.backgroundImage = 'url("' + escapeCssUrl(faviconUrl) + '")';
                link.style.backgroundRepeat = 'no-repeat';
                link.style.backgroundPosition = 'left center';
                link.style.backgroundSize = '16px 16px';
                link.style.paddingLeft = '22px';
                link.style.display = 'inline';
                link.classList.add('has-favicon');
            });
            
        } catch (e) {}
    }
}
    // ============================================================================
    // REFRESH FUNCTIONS
    // ============================================================================
    function refreshLikeDisplay(postId) {
        const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + postId);
        if (!originalPost) return;
        const pointsPos = originalPost.querySelector('.points .points_pos');
        const newLikeCount = pointsPos ? parseInt(pointsPos.textContent) || 0 : 0;
        const modernCard = document.querySelector('.post-card[data-original-id="' + CONFIG.POST_ID_PREFIX + postId + '"]');
        if (!modernCard) return;
        const likeBtn = modernCard.querySelector('.like-btn');
        if (!likeBtn) return;
        const likeCountSpan = likeBtn.querySelector('.like-count-display');
        if (newLikeCount > 0) {
            if (likeCountSpan) {
                likeCountSpan.textContent = newLikeCount;
            } else {
                const newSpan = document.createElement('span');
                newSpan.className = 'like-count like-count-display';
                newSpan.textContent = newLikeCount;
                likeBtn.appendChild(newSpan);
            }
        } else if (likeCountSpan) {
            likeCountSpan.remove();
        }
    }

    function refreshReactionDisplay(postId) {
        const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + postId);
        if (!originalPost) return;
        const reactionData = getReactionData(originalPost);
        const modernCard = document.querySelector('.post-card[data-original-id="' + CONFIG.POST_ID_PREFIX + postId + '"]');
        if (!modernCard) return;
        const postReactionsDiv = modernCard.querySelector('.post-reactions');
        if (!postReactionsDiv) return;
        if (reactionData.reactions.length > 0) postReactions.set(postId, reactionData.reactions);
        // Update only the reaction buttons so the existing .like-btn element
        // (and its focus/tooltip state) stays intact.
        postReactionsDiv.querySelectorAll('.reactions-container, .reaction-add-btn').forEach(el => el.remove());
        const newReactionsHtml = generateReactionButtons({
            postId,
            hasReactions: reactionData.hasReactions,
            reactionCount: reactionData.reactionCount,
            reactions: reactionData.reactions
        });
        const newNode = createElementFromHTML(newReactionsHtml);
        if (newNode) postReactionsDiv.appendChild(newNode);
    }

    // ============================================================================
    // EVENT HANDLERS
    // ============================================================================
        function handleQuote(pid) {
        const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + pid);
        if (!originalPost) return;

        const EM = window.EditorModule;
        if (!EM || typeof EM.startQuote !== 'function') {
            console.warn(
                '[PostsModule] EditorModule.startQuote unavailable — falling back to full editor. ' +
                'keys:', EM ? Object.keys(EM) : null
            );
            const quoteLink = originalPost.querySelector('a[href*="CODE=02"]');
            if (quoteLink) window.location.href = quoteLink.getAttribute('href');
            return;
        }

        EM.startQuote(originalPost);
    }

        // Edit handler — hands off to EditorModule.startFastEdit, which owns
    // the entire load / save protocol directly (GET CODE=08 → parse →
    // BBCode; POST CODE=09 → swap .color). No dependency on .fastedit,
    // .fastedit_button, .fastedit_text, .fastedit_send, or .fastedit_canc.
    //
    // If EditorModule isn't loaded (or hasn't yet installed its API),
    // fall back to the full-page editor (CODE=08) so the button is
    // never a dead end.
    function handleEdit(pid) {
    const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + pid);
    if (!originalPost) return;

    // ── OP routing ────────────────────────────────────────────────
    // The very first post of a topic — the OP — uses a different
    // legacy editor (CODE=08) that carries topic metadata: TopicTitle,
    // TopicDesc, thumbnail, poll fields. The fast-edit pipeline is a
    // reply-edit pipeline; opening the OP in it would submit those
    // topic fields through the reply-save path and silently drop them.
    //
    // Route the OP to the full-page editor instead. A future
    // EditorModule extension will absorb topic-edit fields natively;
    // until then, punting to the full page is the correct behaviour.
    //
    // Detection: the OP lives on page 1 of the topic (URL has no
    // `st` param, or `st=0`), and within that page it's the first
    // .post in document order. On any `st>0` page the first post is
    // a normal reply and must keep the fast-edit path.
    if (document.body.id === 'topic') {
        const stParam = new URLSearchParams(window.location.search).get('st');
        const st = stParam == null ? 0 : parseInt(stParam, 10);
        const isFirstPage = !Number.isFinite(st) || st <= 0;
        if (isFirstPage) {
            const firstPostEl = Array.from(document.querySelectorAll(CONFIG.POST_SELECTOR))
                .find(p => isValidPost(p));
            if (firstPostEl && firstPostEl.id === CONFIG.POST_ID_PREFIX + pid) {
                const editLink = originalPost.querySelector('a[href*="CODE=08"]');
                if (editLink) {
                    window.location.href = editLink.getAttribute('href');
                    return;
                }
            }
        }
    }

    // ── existing fast-edit routing, unchanged ─────────────────────
    const EM = window.EditorModule;
    if (!EM || typeof EM.startFastEdit !== 'function') {
        const editLink = originalPost.querySelector('a[href*="CODE=08"]');
        if (editLink) window.location.href = editLink.getAttribute('href');
        return;
    }

    if (typeof EM.isFastEditActive === 'function' && EM.isFastEditActive(originalPost)) {
        if (typeof EM.focusFastEdit === 'function') EM.focusFastEdit(originalPost);
        return;
    }

    EM.startFastEdit(originalPost);
}

    function showConfirmDialog(opts) {
    var overlay = document.createElement('div');
    overlay.className = 'modern-modal-overlay';

    var box = document.createElement('div');
    box.className = 'modern-modal-box modern-confirm-dialog';

    var iconHtml = opts.icon
        ? '<i class="' + escapeHtml(opts.icon) + ' modern-confirm-icon" aria-hidden="true"></i>'
        : '';

    box.innerHTML =
        '<h3 class="modern-confirm-title">' + iconHtml + '<span>' + escapeHtml(opts.title || 'Confirm') + '</span></h3>' +
        '<p class="modern-confirm-message">' + escapeHtml(opts.message || '') + '</p>' +
        '<div class="modern-confirm-actions">' +
            '<button type="button" class="modern-btn modern-btn-secondary" data-action="cancel">' +
                escapeHtml(opts.cancelText || 'Cancel') +
            '</button>' +
            '<button type="button" class="modern-btn modern-btn-danger" data-action="confirm">' +
                escapeHtml(opts.confirmText || 'Confirm') +
            '</button>' +
        '</div>';

    overlay.appendChild(box);
    document.body.appendChild(overlay);

    var prevFocus = document.activeElement;
    var confirmBtn = box.querySelector('[data-action="confirm"]');
    confirmBtn.focus();

    function close() {
        overlay.remove();
        document.removeEventListener('keydown', onKey);
        if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    }
    function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'Enter') {
            // Let focused buttons handle Enter natively so pressing Enter on
            // Cancel does not accidentally confirm deletion.
            if (document.activeElement && document.activeElement.tagName === 'BUTTON' && box.contains(document.activeElement)) {
                return;
            }
            e.preventDefault();
            close();
            if (opts.onConfirm) opts.onConfirm();
        }
    }

    document.addEventListener('keydown', onKey);
    box.querySelector('[data-action="cancel"]').onclick = close;
    confirmBtn.onclick = function() { close(); if (opts.onConfirm) opts.onConfirm(); };
    overlay.addEventListener('click', function(e) { if (e.target === overlay) close(); });
}
    function handleDelete(pid) {
    if (document.body.id === 'msg') {
        handleMessageDelete(pid);
        return;
    }
    showConfirmDialog({
        title: 'Delete post?',
        message: 'This post will be permanently deleted. This action cannot be undone.',
        confirmText: 'Delete',
        icon: 'fa-regular fa-trash-can',
        onConfirm: function() {
            const legacyPost = document.getElementById(CONFIG.POST_ID_PREFIX + pid);
            const modernCard = document.querySelector('.post-card[data-original-id="' + CONFIG.POST_ID_PREFIX + pid + '"]');

            if (legacyPost && modernCard) {
                let done = false;
                let obs = null;
                let timer = null;
                const finish = () => {
                    if (done) return;
                    done = true;
                    if (obs) { obs.disconnect(); obs = null; }
                    if (timer) { clearTimeout(timer); timer = null; }
                    if (modernCard.parentNode) modernCard.remove();
                };
                const check = (mutations) => {
                    if (done) return;
                    if (!document.body.contains(legacyPost)) { finish(); return; }
                    const attrChanged = !mutations || mutations.some(m => m.type === 'attributes');
                    if (attrChanged && (legacyPost.classList.contains('hidden') || window.getComputedStyle(legacyPost).display === 'none')) {
                        finish();
                    }
                };

                if (globalThis.forumObserver && typeof globalThis.forumObserver.watchForRemoval === 'function') {
                    globalThis.forumObserver.watchForRemoval(legacyPost, finish, { timeout: 5000 });
                }
                obs = new MutationObserver(check);
                obs.observe(legacyPost, { attributes: true, attributeFilter: ['style', 'class'] });
                const watchParent = legacyPost.parentNode || document.body;
                obs.observe(watchParent, { childList: true, subtree: !legacyPost.parentNode });
                timer = setTimeout(function() {
                    check(null);
                    if (obs) { obs.disconnect(); obs = null; }
                    timer = null;
                }, 5000);
            }

            // Suppress delete_post's internal confirm — the modern dialog
            // has already asked. Restored in finally so an exception can't
            // leave window.confirm permanently overridden.
            const originalConfirm = window.confirm;
            window.confirm = function() { return true; };
            try {
                if (typeof window.delete_post === 'function') {
                    window.delete_post(pid);
                } else if (legacyPost) {
                    const deleteLink = legacyPost.querySelector(
                        'a[onclick*="delete_post"], a[href*="delete_post"], .deletepost, a[href*="CODE=09"]'
                    );
                    if (deleteLink) deleteLink.click();
                }
            } catch (e) {
                console.error('[PostsModule] Delete failed:', e);
            } finally {
                window.confirm = originalConfirm;
            }
        }
    });
}

    function handleShare(pid, buttonElement) {
        const url = window.location.href.split('#')[0] + '#entry' + pid;
        navigator.clipboard.writeText(url).then(() => {
            const originalHtml = buttonElement.innerHTML;
            buttonElement.innerHTML = '<i class="fa-regular fa-check" aria-hidden="true"></i>';
            setTimeout(() => { buttonElement.innerHTML = originalHtml; }, 1500);
        }).catch(err => console.error('Copy failed:', err));
    }
    function handleReport(pid) {
    if (window.ModernReport?.openReportDialog) {
        window.ModernReport.openReportDialog(pid);
        return;
    }

    // ModernReport not loaded. The legacy .report_button opens
    // .ff-modal.modal.report-modal, which critical CSS (§6) hides
    // with visibility:hidden. Clicking it is a visible no-op.
    // Tell the user rather than leave them guessing.
    if (window.Commons?.toast?.show) {
        window.Commons.toast.show({
            title: 'Reporting unavailable',
            content: 'Please refresh the page and try again.',
            class: ['cs-toast-error'],
            ttl: 5000
        });
    }
}
    function handleLike(pid, isCountClick) {
        const originalPost = document.getElementById(CONFIG.POST_ID_PREFIX + pid);
        if (!originalPost) return;
        const pointsContainer = originalPost.querySelector('.points');
        if (!pointsContainer) return;
        if (isCountClick) {
            const pointsPos = pointsContainer.querySelector('.points_pos');
            if (pointsPos) {
                const overlayLink = pointsPos.closest('a[rel="#overlay"]');
                if (overlayLink) {
                    if (typeof $ !== 'undefined' && $.fn.overlay) {
                        if (!overlayLink.hasAttribute('data-overlay-init')) {
                            $(overlayLink).overlay({
                                onBeforeLoad: function() {
                                    var wrap = this.getOverlay();
                                    var content = wrap.find('div');
                                    content.html('<p><img src="https://img.forumfree.net/index_file/loads3.gif"></p>').load(overlayLink.getAttribute('href') + '&popup=1');
                                }
                            });
                            overlayLink.setAttribute('data-overlay-init', 'true');
                        }
                        $(overlayLink).trigger('click');
                        return;
                    } else {
                        overlayLink.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                        setTimeout(() => overlayLink.dispatchEvent(new MouseEvent('click', { bubbles: true })), 50);
                        return;
                    }
                }
            }
            pointsContainer.querySelector('.points_pos')?.click();
            return;
        }
        const undoButton = pointsContainer.querySelector('.bullet_delete');
        if (undoButton) {
            undoButton.click();
        } else {
            const likeBtn = pointsContainer.querySelector('.points_up');
            if (likeBtn) {
                likeBtn.click();
            } else {
                const pointsUpLink = pointsContainer.querySelector('a[href*="points_up"], a[onclick*="points_up"]');
                if (pointsUpLink) pointsUpLink.click();
            }
        }
        setTimeout(() => { refreshLikeDisplay(pid); refreshReactionDisplay(pid); }, CONFIG.REACTION_DELAY);
    }
    function handleReact(pid, buttonElement) {
        createCustomReactionPopup(buttonElement, pid);
    }
        function handleMessageDelete(msid) {
    showConfirmDialog({
        title: 'Delete message?',
        message: 'This message will be permanently deleted. This action cannot be undone.',
        confirmText: 'Delete',
        icon: 'fa-regular fa-trash-can',
        onConfirm: function() {
            const originalPost = findOriginalMessagePost(msid);
            if (!originalPost) return;
            const deleteLink = originalPost.querySelector('a[onclick*="CODE=05"]');
            if (deleteLink) {
                const onclick = deleteLink.getAttribute('onclick');
                const match = onclick.match(/window\.location='([^']+)'/);
                if (match) window.location.href = match[1];
                else deleteLink.click();
            }
        }
    });
}
    function handleMessageFriend(msid) {
        const originalPost = findOriginalMessagePost(msid);
        if (!originalPost) return;
        const form = originalPost.querySelector('form[name="addmem"]');
        if (form) {
            const bInput = form.querySelector('input[name="b"]');
            if (bInput) bInput.value = '0';
            form.submit();
        }
    }
    function handleMessageBlock(msid) {
        const originalPost = findOriginalMessagePost(msid);
        if (!originalPost) return;
        const form = originalPost.querySelector('form[name="addmem"]');
        if (form) {
            const bInput = form.querySelector('input[name="b"]');
            if (bInput) bInput.value = '1';
            form.submit();
        }
    }
    function findOriginalMessagePost(msid) {
        const linkWithMsid = document.querySelector(`a[href*="MSID=${msid}"], a[onclick*="MSID=${msid}"]`);
        if (linkWithMsid) return linkWithMsid.closest('.post');
        return null;
    }
    function toggleCollapsibleSection(btn, containerSelector, contentSelector) {
        const container = btn.closest(containerSelector);
        if (!container) return;
        const content = container.querySelector(contentSelector);
        if (!content) return;

        const isExpanded = container.classList.contains('expanded');

        if (isExpanded) {
            content.style.maxHeight = content.scrollHeight + 'px';
            void content.offsetHeight;
            content.style.maxHeight = '';
            container.classList.remove('expanded');
        } else {
            content.style.maxHeight = content.scrollHeight + 'px';
            container.classList.add('expanded');

            const cleanup = function (e) {
                if (e.propertyName !== 'max-height') return;
                content.removeEventListener('transitionend', cleanup);
                if (container.classList.contains('expanded')) {
                    content.style.maxHeight = '';
                }
            };
            content.addEventListener('transitionend', cleanup);
        }

        btn.setAttribute('aria-expanded', String(!isExpanded));
        const textSpan = btn.querySelector('.expand-text');
        if (textSpan) {
            textSpan.textContent = isExpanded ? 'Show more' : 'Show less';
        }
    }

    function handleQuoteExpand(btn) {
        toggleCollapsibleSection(btn, '.modern-quote', '.quote-content');
    }

    function handleCodeExpand(btn) {
        toggleCollapsibleSection(btn, '.modern-code', '.code-content');
    }

    function handleQuoteJump(btn) {
        const targetUrl = btn.getAttribute('data-target-url');
        if (targetUrl) window.location.href = targetUrl;
    }

    function handleSpoilerToggle(trigger) {
        const header = trigger.closest('.spoiler-header');
        if (!header) return;
        const spoiler = header.closest('.modern-spoiler');
        if (!spoiler) return;
        const content = spoiler.querySelector('.spoiler-content');
        const toggleBtn = header.querySelector('.spoiler-toggle');
        if (!content) return;

        const isExpanded = spoiler.classList.contains('expanded');

        if (isExpanded) {
            content.style.maxHeight = content.scrollHeight + 'px';
            void content.offsetHeight;
            content.style.maxHeight = '0';
            spoiler.classList.remove('expanded');
        } else {
            const targetHeight = content.scrollHeight;
            if (targetHeight <= 0) return;
            content.style.maxHeight = targetHeight + 'px';
            spoiler.classList.add('expanded');
        }

        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(!isExpanded));
        header.setAttribute('aria-expanded', String(!isExpanded));
        content.setAttribute('aria-hidden', String(isExpanded));
    }

    function handleCodeCopy(btn) {
        const codeBlock = btn.closest('.modern-code');
        if (!codeBlock) return;
        const codeContent = codeBlock.querySelector('.code-content code');
        if (!codeContent) return;
        const text = codeContent.textContent;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                const icon = btn.querySelector('i');
                if (icon) {
                    const originalClass = icon.className;
                    icon.className = 'fa-regular fa-check';
                    setTimeout(() => { icon.className = originalClass; }, 1500);
                }
            }).catch(err => console.error('Copy failed:', err));
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            document.body.appendChild(textarea);
            textarea.select();
            try {
                document.execCommand('copy');
                const icon = btn.querySelector('i');
                if (icon) {
                    const originalClass = icon.className;
                    icon.className = 'fa-regular fa-check';
                    setTimeout(() => { icon.className = originalClass; }, 1500);
                }
            } catch (e) {
                console.error('Copy failed:', e);
            }
            document.body.removeChild(textarea);
        }
    }

    function attachEventHandlers() {
        if (eventsAttached) return;
        eventsAttached = true;
        eventHandlersController = new AbortController();
        const opts = { signal: eventHandlersController.signal };

        const toggleReveal = (el, e) => {
            e.preventDefault();
            e.stopPropagation();
            const isRevealed = el.classList.toggle('revealed');
            el.setAttribute('aria-pressed', String(isRevealed));
        };

        document.addEventListener('click', function (e) {
            const target = e.target;
            if (!target || !target.closest) return;

            const ipBtn = target.closest('.post-ip-toggle');
            if (ipBtn) { e.preventDefault(); toggleIp(ipBtn); return; }

            const actionBtn = target.closest('.action-icon[data-action]');
            if (actionBtn) {
                const action = actionBtn.getAttribute('data-action');
                const pid = actionBtn.getAttribute('data-pid');
                if (action === 'quote')  { e.preventDefault(); handleQuote(pid); return; }
                if (action === 'edit')   { e.preventDefault(); handleEdit(pid); return; }
                if (action === 'delete') { e.preventDefault(); handleDelete(pid); return; }
                if (action === 'share')  { e.preventDefault(); handleShare(pid, actionBtn); return; }
                if (action === 'report') { e.preventDefault(); handleReport(pid); return; }
                if (action === 'friend') { e.preventDefault(); handleMessageFriend(pid); return; }
                if (action === 'block')  { e.preventDefault(); handleMessageBlock(pid); return; }
            }

            const topicBtn = target.closest('.member-topic-link');
            if (topicBtn) {
                e.preventDefault();
                const url = topicBtn.getAttribute('data-topic-url');
                if (url && isSafeUrl(url)) window.location.href = url;
                return;
            }
            const forumBtn = target.closest('.member-forum-link');
            if (forumBtn) {
                e.preventDefault();
                const url = forumBtn.getAttribute('data-forum-url');
                if (url && isSafeUrl(url)) window.location.href = url;
                return;
            }

            const nsfw = target.closest('.nsfw-tag, .nsfw-image');
            if (nsfw) { toggleReveal(nsfw, e); return; }

            const likeBtn = target.closest('.like-btn');
            if (likeBtn) {
                e.preventDefault();
                const pid = likeBtn.getAttribute('data-pid');
                const isCountClick = target.classList.contains('like-count-display');
                if (isCountClick && window.ModalsModule && typeof window.ModalsModule.openLikesModal === 'function') {
                    window.ModalsModule.openLikesModal(pid, likeBtn);
                    return;
                }
                handleLike(pid, isCountClick);
                return;
            }

            const reactionCount = target.closest('.reaction-count');
            if (reactionCount) {
                e.preventDefault();
                e.stopPropagation();
                const reactionBtn = reactionCount.closest('.reaction-btn');
                if (reactionBtn) handleReactionCountClick(reactionBtn.getAttribute('data-pid'));
                return;
            }

            const reactionBtn = target.closest('.reaction-btn:not(.like-btn)');
            if (reactionBtn) {
                e.preventDefault();
                e.stopPropagation();
                handleReact(reactionBtn.getAttribute('data-pid'), reactionBtn);
                return;
            }

            const quoteExpandBtn = target.closest('.quote-expand-btn');
            if (quoteExpandBtn) { e.preventDefault(); handleQuoteExpand(quoteExpandBtn); return; }

            const codeExpandBtn = target.closest('.code-expand-btn');
            if (codeExpandBtn) { e.preventDefault(); handleCodeExpand(codeExpandBtn); return; }

            const jumpBtn = target.closest('.quote-jump-btn');
            if (jumpBtn) { e.preventDefault(); handleQuoteJump(jumpBtn); return; }

            const spoilerHeader = target.closest('.spoiler-header');
            if (spoilerHeader) { e.preventDefault(); handleSpoilerToggle(spoilerHeader); return; }

            const copyBtn = target.closest('.code-copy-btn');
            if (copyBtn) { e.preventDefault(); handleCodeCopy(copyBtn); }
        }, opts);

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && activePopup) {
                activePopup.remove();
                activePopup = null;
                document.removeEventListener('click', activePopupClickHandler);
                return;
            }
            if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
            const target = e.target;
            if (!target || !target.closest) return;
            const nsfw = target.closest('.nsfw-tag, .nsfw-image');
            if (nsfw) { toggleReveal(nsfw, e); return; }
            const spoilerHeader = target.closest('.spoiler-header');
            if (spoilerHeader && target === spoilerHeader) {
                e.preventDefault();
                handleSpoilerToggle(spoilerHeader);
            }
        }, opts);
    }

    // ============================================================================
    // CODE BLOCK CONVERSION
    // ============================================================================

function transformLegacyCodeBlocksNode(root) {
    if (!root) return;

    root.querySelectorAll('.ff-code-lang').forEach(marker => {
        let next = marker.nextElementSibling;
        while (next && next.tagName === 'BR') next = next.nextElementSibling;

        let codeTop = null;
        if (next && next.classList && next.classList.contains('code_top')) {
            codeTop = next;
        } else if (next && next.querySelector) {
            codeTop = next.querySelector('.code_top');
        }

        if (codeTop) {
            const lang = decodeHtmlEntities((marker.textContent || '').trim());
            if (lang) codeTop.setAttribute('data-ff-lang', lang);
        }
        marker.remove();
    });

    root.querySelectorAll('.code_top').forEach(codeTop => {
        let codeBody = codeTop.nextElementSibling;
        while (codeBody && !codeBody.classList.contains('code')) {
            codeBody = codeBody.nextElementSibling;
        }
        if (!codeBody) return;

        const titleTag = codeTop.querySelector('b');
        const defaultTitle = titleTag ? titleTag.textContent.trim() : 'CODE';
        const title = codeTop.getAttribute('data-ff-lang') || defaultTitle;
        const codeContent = highlightCode(codeBody.textContent || '');

        const modernNode = document.createElement('div');
        modernNode.className = 'modern-code';

        const header = document.createElement('div');
        header.className = 'code-header';
        header.style.cursor = 'default';
        header.innerHTML =
            '<div class="code-icon"><i class="fa-regular fa-code" aria-hidden="true"></i></div>' +
            '<div class="code-info"><span class="code-title"></span></div>' +
            '<button class="code-copy-btn" type="button" aria-label="Copy code" tabindex="0"><i class="fa-regular fa-copy" aria-hidden="true"></i></button>';
        header.querySelector('.code-title').textContent = title;

        const content = document.createElement('div');
        content.className = 'code-content collapsible-content';
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.innerHTML = codeContent;
        pre.appendChild(code);
        content.appendChild(pre);

        const expandBtn = document.createElement('button');
        expandBtn.className = 'code-expand-btn';
        expandBtn.type = 'button';
        expandBtn.setAttribute('aria-expanded', 'false');
        expandBtn.setAttribute('aria-label', 'Show full code');
        expandBtn.innerHTML = '<i class="fa-regular fa-angle-down" aria-hidden="true"></i> <span class="expand-text">Show more</span>';

        modernNode.appendChild(header);
        modernNode.appendChild(content);
        modernNode.appendChild(expandBtn);

        const parent = codeTop.parentNode;
        const wrapper = (parent && parent.tagName === 'DIV' && parent.getAttribute('align') === 'center') ? parent : null;
        const target = wrapper || codeTop;
        if (!target.parentNode) return;
        target.parentNode.insertBefore(modernNode, target);
        target.remove();
        if (!wrapper && codeBody.parentNode) codeBody.remove();

        let nextSibling = modernNode.nextSibling;
        while (nextSibling && nextSibling.tagName === 'BR') {
            const toRemove = nextSibling;
            nextSibling = nextSibling.nextSibling;
            toRemove.remove();
        }
    });
}

function transformLegacyCodeBlocks(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLegacyCodeBlocksNode(tpl.content);
    return tpl.innerHTML;
}

    // ============================================================================
// EMBEDS — synchronous transforms + async post-insertion hydration
// ============================================================================
function transformLegacySocialEmbedsNode(root) {
    if (!root) return;
    const blockquotes = root.querySelectorAll(
        'blockquote.twitter-tweet, blockquote.instagram-media'
    );

    blockquotes.forEach(bq => {
        const links = bq.querySelectorAll('a[href]');
        let url = '';
        for (let i = links.length - 1; i >= 0; i--) {
            const href = links[i].getAttribute('href') || '';
            if (/twitter\.com|x\.com|instagram\.com/i.test(href)) { url = href; break; }
        }
        if (!url && links.length) url = links[links.length - 1].getAttribute('href') || '';
        if (!url || !isSafeUrl(url, { allowDataImage: false, allowMailTel: false })) { bq.remove(); return; }

        const skeleton = document.createElement('span');
        skeleton.className = 'link-preview-card link-preview-card--loading';
        skeleton.setAttribute('data-type', 'link-preview');
        skeleton.setAttribute('data-social-hydrate', url);

        const hostname = (() => {
            try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
        })();

        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'link-preview-link';

        const content = document.createElement('span');
        content.className = 'link-preview-content';

        const text = document.createElement('span');
        text.className = 'link-preview-text';

        const title = document.createElement('span');
        title.className = 'link-preview-title';
        title.textContent = hostname;

        const urlWrap = document.createElement('span');
        urlWrap.className = 'link-preview-url-wrapper';
        const host = document.createElement('span');
        host.className = 'link-preview-hostname';
        host.textContent = hostname;
        urlWrap.appendChild(host);

        text.appendChild(title);
        text.appendChild(urlWrap);
        content.appendChild(text);
        link.appendChild(content);
        skeleton.appendChild(link);

        bq.parentNode.replaceChild(skeleton, bq);
    });
}

function transformLegacySocialEmbeds(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    if (htmlContent.indexOf('<blockquote') === -1) return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLegacySocialEmbedsNode(tpl.content);
    return tpl.innerHTML;
}

const _socialHydrationCache = new Map();
const _liteEmbedCache = new Map();

function hydrateLiteEmbeds(root) {
    if (!root) return;
    const wrappers = root.querySelectorAll('.lite-embed-wrapper[data-videoid]');
    wrappers.forEach(wrapper => {
        if (wrapper.querySelector('.lite-embed-caption')) return;
        const videoid = wrapper.getAttribute('data-videoid');
        if (!videoid) return;
        const lite = wrapper.querySelector('lite-youtube, lite-vimeo');
        if (!lite) return;

        const kind = lite.tagName.toLowerCase() === 'lite-youtube' ? 'youtube' : 'vimeo';
        const cacheKey = kind + ':' + videoid;

        let promise = _liteEmbedCache.get(cacheKey);
        if (!promise) {
            const url = kind === 'youtube'
                ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoid)
                : 'https://vimeo.com/' + encodeURIComponent(videoid);
            promise = fetch(OG_WORKER_URL + encodeURIComponent(url))
                .then(r => r.ok ? r.json() : null)
                .catch(() => null);
            _liteEmbedCache.set(cacheKey, promise);
        }

        promise.then(data => {
            if (!wrapper.parentNode) return;
            if (!data || data.error || !data.title) return;
            lite.setAttribute('data-title', data.title);
            const caption = document.createElement('div');
            caption.className = 'lite-embed-caption';

            const titleEl = document.createElement('span');
            titleEl.className = 'lite-embed-title';
            titleEl.textContent = data.title;
            caption.appendChild(titleEl);

            if (data.author) {
                const authorEl = document.createElement('span');
                authorEl.className = 'lite-embed-author';
                authorEl.textContent = data.author;
                caption.appendChild(authorEl);
            }

            wrapper.appendChild(caption);
        });
    });
}

function hydrateSocialEmbeds(root) {
    if (!root) return;
    const skeletons = root.querySelectorAll('[data-social-hydrate]');
    if (!skeletons.length) return;

    skeletons.forEach(skeleton => {
        const url = skeleton.getAttribute('data-social-hydrate');
        if (!url) return;

        let promise = _socialHydrationCache.get(url);
        if (!promise) {
            promise = fetch(OG_WORKER_URL + encodeURIComponent(url))
                .then(r => r.ok ? r.json() : null)
                .catch(() => null);
            _socialHydrationCache.set(url, promise);
        }

        promise.then(data => {
            if (!skeleton.parentNode) return;

            if (!data || data.error || !data.title) {
                skeleton.classList.remove('link-preview-card--loading');
                return;
            }

            const link = skeleton.querySelector('.link-preview-link');
            const text = skeleton.querySelector('.link-preview-text');
            if (!link || !text) return;

            const titleEl = text.querySelector('.link-preview-title');
            if (titleEl) titleEl.textContent = data.title || url;

            const urlRow = text.querySelector('.link-preview-url-wrapper');

            if (data.author) {
                const author = document.createElement('span');
                author.className = 'link-preview-author';
                author.textContent = data.author;
                text.insertBefore(author, urlRow);
            }

            if (data.description) {
                const desc = document.createElement('span');
                desc.className = 'link-preview-description';
                desc.textContent = data.description;
                text.insertBefore(desc, urlRow);
            }

            if (data.imageSrc && isSafeUrl(data.imageSrc, { allowDataImage: false, allowMailTel: false })) {
                const finalImageUrl = data.imageSrc;
                const proxied = finalImageUrl;
                const imageWrap = document.createElement('span');
                imageWrap.className = 'embedded-link-image';
                const img = document.createElement('img');
                img.className = 'link-preview-image';
                img.loading = 'lazy';
                img.alt = '';
                img.src = proxied;
                imageWrap.appendChild(img);
                const contentWrap = skeleton.querySelector('.link-preview-content');
                if (contentWrap) contentWrap.insertBefore(imageWrap, text);
            }

            skeleton.classList.remove('link-preview-card--loading');
        });
    });
}

function transformLegacyIframesNode(root) {
    if (!root) return;
    const iframes = root.querySelectorAll('iframe[src]');
    iframes.forEach(iframe => {
        const src = iframe.getAttribute('src') || '';
        const parsed = parseLegacyIframeProvider(src);
        if (!parsed) return;

        const wrapper = document.createElement('div');
        wrapper.className = 'lite-embed-wrapper';
        wrapper.setAttribute('data-videoid', parsed.videoid);
        if (parsed.start != null) wrapper.setAttribute('data-start', String(parsed.start));
        if (parsed.end   != null) wrapper.setAttribute('data-end',   String(parsed.end));

        const lite = document.createElement(
            parsed.kind === 'youtube' ? 'lite-youtube' : 'lite-vimeo'
        );
        lite.setAttribute('videoid', parsed.videoid);
        if (parsed.start != null) lite.setAttribute('start', String(parsed.start));
        if (parsed.end   != null) lite.setAttribute('end',   String(parsed.end));
        wrapper.appendChild(lite);

        const parent = iframe.parentNode;
        const target = (
            parent && parent.tagName === 'DIV' &&
            parent.getAttribute('align') === 'center' &&
            parent.children.length === 1
        ) ? parent : iframe;

        target.parentNode.replaceChild(wrapper, target);
    });
}

function transformLegacyIframes(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    if (htmlContent.indexOf('<iframe') === -1) return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLegacyIframesNode(tpl.content);
    return tpl.innerHTML;
}

function parseLegacyIframeProvider(src) {
    if (!src) return null;

    let m = src.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (m) {
        const result = { kind: 'youtube', videoid: m[1], start: null, end: null };
        try {
            const qIndex = src.indexOf('?');
            if (qIndex >= 0) {
                const hashIndex = src.indexOf('#', qIndex);
                const queryStr = src.slice(qIndex + 1, hashIndex >= 0 ? hashIndex : undefined);
                const params = new URLSearchParams(queryStr);
                const start = params.get('start');
                const end   = params.get('end');
                if (start) {
                    const parsed = parseTimeString(start);
                    if (parsed != null) result.start = parsed;
                }
                if (end) {
                    const parsed = parseInt(end, 10);
                    if (!isNaN(parsed) && parsed > 0) result.end = parsed;
                }
            }
        } catch (e) {}
        return result;
    }

    m = src.match(/player\.vimeo\.com\/video\/(\d+)/);
    if (m) {
        const result = { kind: 'vimeo', videoid: m[1], start: null };
        try {
            const hashIndex = src.indexOf('#');
            if (hashIndex >= 0) {
                const frag = src.slice(hashIndex + 1);
                const fragMatch = frag.match(/^t=(.+)$/);
                if (fragMatch) {
                    const parsed = parseTimeString(fragMatch[1]);
                    if (parsed != null) result.start = parsed;
                }
            }
        } catch (e) {}
        return result;
    }

    return null;
}

    // ============================================================================
    // ATTACHMENT CONVERSION
    // ============================================================================

    function getFileIcon(extension) {
        const ext = extension.toLowerCase();
        const map = {
            'zip': 'fa-file-zipper',
            'rar': 'fa-file-zipper',
            '7z': 'fa-file-zipper',
            'gz': 'fa-file-zipper',
            'tar': 'fa-file-zipper',
            'pdf': 'fa-file-pdf',
            'doc': 'fa-file-word',
            'docx': 'fa-file-word',
            'odt': 'fa-file-word',
            'rtf': 'fa-file-word',
            'xls': 'fa-file-excel',
            'xlsx': 'fa-file-excel',
            'ods': 'fa-file-excel',
            'csv': 'fa-file-excel',
            'ppt': 'fa-file-powerpoint',
            'pptx': 'fa-file-powerpoint',
            'odp': 'fa-file-powerpoint',
            'jpg': 'fa-file-image',
            'jpeg': 'fa-file-image',
            'png': 'fa-file-image',
            'gif': 'fa-file-image',
            'svg': 'fa-file-image',
            'webp': 'fa-file-image',
            'txt': 'fa-file-lines',
            'log': 'fa-file-lines',
            'js': 'fa-file-code',
            'css': 'fa-file-code',
            'html': 'fa-file-code',
            'xml': 'fa-file-code',
            'json': 'fa-file-code',
            'mp3': 'fa-file-audio',
            'wav': 'fa-file-audio',
            'flac': 'fa-file-audio',
            'mp4': 'fa-file-video',
            'avi': 'fa-file-video',
            'mkv': 'fa-file-video',
            'default': 'fa-file'
        };
        return map[ext] || map['default'];
    }

    function buildModernImageAttachment(imageUrl, alt, width, height, previewSrc) {
        let filename = alt || 'image';
        try {
            const urlObj = new URL(imageUrl);
            const pathname = urlObj.pathname;
            const parts = pathname.split('/');
            const lastPart = parts[parts.length - 1];
            if (lastPart && lastPart.includes('.')) {
                filename = lastPart;
            } else {
                filename = alt || 'image';
            }
        } catch (e) {
            filename = alt || 'image';
        }

        const safeImageUrl = isSafeUrl(imageUrl, { allowDataImage: false, allowMailTel: false }) ? imageUrl : '#';
        const safePreviewSrc = (previewSrc && isSafeUrl(previewSrc, { allowDataImage: false, allowMailTel: false })) ? previewSrc : '';
        const title = 'Attached Image';
        const details = filename + ' • IMAGE FILE';
        const previewHtml = safePreviewSrc ? `<div class="attachment-preview"><a href="${escapeHtml(safeImageUrl)}" class="attachment-image-link" title="${escapeHtml(title)}" target="_blank" rel="nofollow"><img src="${escapeHtml(safePreviewSrc)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" style="max-width:100%;display:block;"${width ? ` width="${escapeHtml(width)}"` : ''}${height ? ` height="${escapeHtml(height)}"` : ''}></a></div>` : '';

        return `<div class="modern-attachment image-attachment">
            <div class="attachment-header">
                <div class="attachment-icon"><i class="fa-regular fa-image" aria-hidden="true"></i></div>
                <div class="attachment-info">
                    <span class="attachment-title">${escapeHtml(title)}</span>
                    <span class="attachment-details">${escapeHtml(details)}</span>
                </div>
                <div class="attachment-actions">
                    <a href="${escapeHtml(safeImageUrl)}" class="attachment-download-btn" download="${escapeHtml(filename)}" title="Download image" target="_blank" rel="nofollow"><i class="fa-regular fa-download" aria-hidden="true"></i></a>
                    <a href="${escapeHtml(safeImageUrl)}" class="attachment-view-btn" title="View full size" target="_blank" rel="nofollow"><i class="fa-regular fa-expand" aria-hidden="true"></i></a>
                </div>
            </div>
            ${previewHtml}
        </div>`;
    }

    function buildModernFileAttachment(filename, downloadUrl, downloads, fileType) {
        const safeDownloadUrl = isSafeUrl(downloadUrl, { allowDataImage: false, allowMailTel: false }) ? downloadUrl : '#';
        const title = 'Attached File';
        const details = filename + ' • ' + fileType;
        const downloadsLabel = downloads === 1 ? '1 download' : `${downloads} downloads`;

        const extension = filename.split('.').pop() || '';
        const iconClass = 'fa-regular ' + getFileIcon(extension);
        const iconHtml = `<i class="${iconClass}" aria-hidden="true"></i>`;

        return `<div class="modern-attachment file-attachment">
            <div class="attachment-header">
                <div class="attachment-icon">${iconHtml}</div>
                <div class="attachment-info">
                    <span class="attachment-title">${escapeHtml(title)}</span>
                    <span class="attachment-details">${escapeHtml(details)}</span>
                </div>
                <div class="attachment-actions">
                    <a href="${escapeHtml(safeDownloadUrl)}" class="attachment-download-btn" download="${escapeHtml(filename)}" title="Download file" target="_blank" rel="nofollow"><i class="fa-regular fa-download" aria-hidden="true"></i></a>
                </div>
            </div>
            <div class="attachment-stats">
                <div class="stat-item"><i class="fa-regular fa-download" aria-hidden="true"></i><span>${downloadsLabel}</span></div>
                <div class="stat-item"><i class="fa-regular fa-file" aria-hidden="true"></i><span>${escapeHtml(fileType)}</span></div>
            </div>
        </div>`;
    }

    // ─────────────────────────────────────────────────────────────────────────
// Resolve the "download attachment" anchor inside a legacy .fancyborder
// container, regardless of which state posts.js's tooltip pass has left
// it in.
//
// The forum emits <a title="Download attachment">filename.ext</a>, but
// autoTippyFromTitle (running from whenTippyReady / the tooltip observer)
// rewrites that to data-tippy-content and strips the title. Depending on
// whether tooltip init lands before or after the attachment scan, the
// anchor carries either attribute — which is why conversion "sometimes"
// works. Match both, plus a filename-text fallback for translated
// tooltips (e.g. "Scarica allegato").
// ─────────────────────────────────────────────────────────────────────────
function findDownloadAttachmentLink(container) {
    if (!container) return null;

    // 1. Original state — title attribute intact.
    const byTitle = container.querySelector('a[title="Download attachment"]');
    if (byTitle) return byTitle;

    // 2. Tooltip-converted state — data-tippy-content holds the tooltip
    //    text either as plain text or as inner HTML like
    //    <div class="tip-plain">Download attachment</div>.
    const tipLinks = container.querySelectorAll('a[data-tippy-content]');
    for (let i = 0; i < tipLinks.length; i++) {
        const tip = tipLinks[i].getAttribute('data-tippy-content') || '';
        if (tip.indexOf('Download attachment') !== -1 ||
            tip.indexOf('Scarica allegato') !== -1) {
            return tipLinks[i];
        }
    }

    // 3. Fallback — an <a> whose text looks like a filename (has an
    //    extension) and does not wrap an <img>. Catches locale variants
    //    of the tooltip that the string check above wouldn't.
    const allLinks = container.querySelectorAll('a');
    for (let j = 0; j < allLinks.length; j++) {
        const a = allLinks[j];
        if (a.querySelector('img')) continue;
        const text = (a.textContent || '').trim();
        if (text && /\.\w{1,8}$/.test(text)) return a;
    }

    return null;
}

function transformLegacyAttachmentsNode(root) {
    if (!root) return;
    const fancyTops = root.querySelectorAll('.fancytop');
    fancyTops.forEach(fancyTop => {
        let container = null;
        let isImage = false;
        let next = fancyTop.nextElementSibling;

        // Image attachment: .fancytop → div[align="center"] > a.fancyborder > img
        if (next && next.tagName === 'DIV' && next.hasAttribute('align') && next.getAttribute('align') === 'center') {
            const link = next.querySelector('a.fancyborder');
            if (link && link.querySelector('img')) {
                container = next;
                isImage = true;
            }
        }
        // File attachment: .fancytop → div.fancyborder
        // Tolerant lookup — survives the tooltip pass rewriting
        // title → data-tippy-content.
        if (!container && next && next.classList && next.classList.contains('fancyborder')) {
            if (findDownloadAttachmentLink(next)) {
                container = next;
                isImage = false;
            }
        }
        if (!container) return;

        let modernHtml = '';
        if (isImage) {
            const link = container.querySelector('a.fancyborder');
            const img = link ? link.querySelector('img') : null;
            if (!link || !img) return;
            const imageUrl = link.getAttribute('href');
            const previewSrc = img.getAttribute('src') || imageUrl;
            const alt = img.getAttribute('alt') || '';
            const width = img.getAttribute('width') || '';
            const height = img.getAttribute('height') || '';
            modernHtml = buildModernImageAttachment(imageUrl, alt, width, height, previewSrc);
        } else {
            const fileLink = findDownloadAttachmentLink(container);
            if (!fileLink) return;
            const filename = fileLink.textContent.trim();
            const downloadUrl = fileLink.getAttribute('href') || '#';
            const small = container.querySelector('small');
            let downloads = 0;
            if (small) {
                const match = small.textContent.match(/\(Number of downloads:\s*(\d+)\)/i);
                if (match) downloads = parseInt(match[1], 10) || 0;
            }
            const extension = filename.split('.').pop().toLowerCase();
            const fileType = extension.toUpperCase() + ' FILE';
            modernHtml = buildModernFileAttachment(filename, downloadUrl, downloads, fileType);
        }

        if (modernHtml) {
            const parent = fancyTop.parentNode;
            const modernNode = createElementFromHTML(modernHtml);
            if (modernNode) {
                parent.insertBefore(modernNode, fancyTop);
                fancyTop.remove();
                container.remove();

                let nextSibling = modernNode.nextSibling;
                while (nextSibling && nextSibling.tagName === 'BR') {
                    const toRemove = nextSibling;
                    nextSibling = nextSibling.nextSibling;
                    toRemove.remove();
                }
            }
        }
    });
}

function transformLegacyAttachments(htmlContent) {
    if (!htmlContent || typeof htmlContent !== 'string') return htmlContent;
    const tpl = parseInertHTML(htmlContent);
    transformLegacyAttachmentsNode(tpl.content);
    return tpl.innerHTML;
}

    // ============================================================================
    // POLL CONVERSION
    // ============================================================================

        function convertPoll() {
        if (document.body.id !== 'topic') return;
        const legacyPoll = document.querySelector('div.poll');
        if (!legacyPoll) return;

        // Self-consistent idempotency check: skip only if a modern poll
        // already exists in the container. When the container is wiped
        // by a re-conversion (setSanitizedHTML(container, '')), the
        // modern poll goes with it, so this correctly triggers a fresh
        // conversion on the next pass. Replaces the old dataset.converted
        // marker, which outlived the container wipe and caused the poll
        // to vanish after any observer-driven re-conversion.
        const container = getPostsContainer();
        if (container.querySelector('.modern-poll')) return;

        const pollData = parseLegacyPoll(legacyPoll);
        if (!pollData) return;

        const modernHtml = buildModernPoll(pollData);
        const modernPoll = createElementFromHTML(modernHtml);
        if (!modernPoll) return;

        const firstPost = container.querySelector('.post-card');
        if (firstPost) {
            container.insertBefore(modernPoll, firstPost);
        } else {
            container.prepend(modernPoll);
        }

        attachPollHandlers(modernPoll, legacyPoll, pollData);
    }

    function parseLegacyPoll(legacyPoll) {
        try {
            const titleEl = legacyPoll.querySelector('.sunbar.top.Item');
            const title = titleEl ? titleEl.textContent.trim() : 'Poll';

            const hasRadio = legacyPoll.querySelector('input[name="poll_vote"]') !== null;
            const hasBar = legacyPoll.querySelector('.bar') !== null;
            const hasDelVote = legacyPoll.querySelector('input[name="delvote"]') !== null;
            const hasNullVote = legacyPoll.querySelector('input[name="nullvote"]') !== null;
            const hasYouVoted = legacyPoll.textContent.includes('You have voted');

            let state = 'vote';
            if (hasYouVoted && hasDelVote) {
                state = 'voted';
            } else if (hasBar && !hasRadio) {
                state = 'results';
            } else if (hasRadio && !hasBar) {
                state = 'vote';
            } else if (hasBar && hasRadio) {
                if (hasDelVote) state = 'voted';
                else state = 'results';
            }

            let choices = [];
            let totalVotes = 0;
            let userVoteIndex = -1;

            if (state === 'vote') {
                const items = legacyPoll.querySelectorAll('li.Item');
                for (const li of items) {
                    const label = li.querySelector('label');
                    if (label) {
                        const text = label.textContent.trim();
                        const input = label.querySelector('input');
                        let choiceText = text;
                        if (input) {
                            choiceText = text.replace(input.value || '', '').trim();
                        }
                        choices.push({ label: choiceText, votes: 0, percentage: 0 });
                    }
                }
                totalVotes = 0;
            } else {
                const items = legacyPoll.querySelectorAll('li');
                for (const li of items) {
                    const left = li.querySelector('.left.Sub.Item');
                    const center = li.querySelector('.center.Sub.Item .bar');
                    const right = li.querySelector('.right.Sub.Item');
                    if (!left || !center || !right) continue;
                    let label = left.textContent.trim();
                    const strong = left.querySelector('strong');
                    if (strong) label = strong.textContent.trim();

                    const barSpan = center.querySelector('span');
                    let percentage = 0;
                    if (barSpan) {
                        const percText = barSpan.textContent.trim().replace('%', '');
                        percentage = parseFloat(percText) || 0;
                    }
                    let votesText = right.textContent.trim();
                    votesText = votesText.replace(/[^0-9]/g, '');
                    const votes = parseInt(votesText, 10) || 0;

                    choices.push({ label, votes, percentage });
                    totalVotes += votes;
                }

                if (state === 'voted') {
                    const itemsWithMax = legacyPoll.querySelectorAll('li.max');
                    if (itemsWithMax.length === 1) {
                        const li = itemsWithMax[0];
                        const left = li.querySelector('.left.Sub.Item');
                        if (left) {
                            const strong = left.querySelector('strong');
                            if (strong) {
                                const label = strong.textContent.trim();
                                for (let i = 0; i < choices.length; i++) {
                                    if (choices[i].label === label) {
                                        userVoteIndex = i;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }

                if (totalVotes > 0) {
                    for (let c of choices) {
                        c.percentage = (c.votes / totalVotes) * 100;
                    }
                }
            }

            let voters = 0;
            const votersMatch = legacyPoll.textContent.match(/\(Voters:\s*(\d+)\)/);
            if (votersMatch) voters = parseInt(votersMatch[1], 10);

            const form = legacyPoll.closest('form');

            return {
                title,
                choices,
                totalVotes,
                voters,
                state,
                userVoteIndex,
                form
            };
        } catch (e) {
            console.warn('[PostsModule] Failed to parse poll:', e);
            return null;
        }
    }

function buildModernPoll(data) {
    const { title, choices, totalVotes, voters, state, userVoteIndex } = data;

    let pollState = state;
    let headerStats = '';
    let footerMessage = '';
    let actionsHtml = '';

    if (pollState === 'vote') {
        headerStats = '';
        footerMessage = 'Select your choice and click Vote';
        actionsHtml = `
            <button type="button" class="poll-btn vote-btn"><i class="fa-regular fa-check" aria-hidden="true"></i>Vote</button>
            <button type="button" class="poll-btn secondary view-results-btn"><i class="fa-regular fa-chart-bar" aria-hidden="true"></i>View Results</button>
        `;
    } else if (pollState === 'results') {
        headerStats = `<i class="fa-regular fa-users" aria-hidden="true"></i><span>${voters} ${voters === 1 ? 'voter' : 'voters'}</span>`;
        footerMessage = `Poll results • ${voters} ${voters === 1 ? 'voter' : 'voters'}`;
        actionsHtml = `
            <button type="button" class="poll-btn secondary refresh-poll-btn"><i class="fa-regular fa-rotate" aria-hidden="true"></i>Refresh</button>
        `;
    } else if (pollState === 'voted') {
        headerStats = `<i class="fa-regular fa-users" aria-hidden="true"></i><span>${voters} ${voters === 1 ? 'voter' : 'voters'}</span>`;
        if (userVoteIndex >= 0 && userVoteIndex < choices.length) {
            footerMessage = `You voted for option&nbsp;<strong>${userVoteIndex + 1}</strong>&nbsp;: <span class="poll-choice-name">${escapeHtml(choices[userVoteIndex].label)}</span>`;
        } else {
            footerMessage = 'You have voted in this poll';
        }
        actionsHtml = `
            <button type="button" class="poll-btn delete cancel-vote-btn"><i class="fa-regular fa-xmark" aria-hidden="true"></i>Cancel vote</button>
        `;
    }

    let choicesHtml = '';
    const maxVotes = choices.length ? Math.max(...choices.map(c => c.votes)) : 0;

    for (let i = 0; i < choices.length; i++) {
        const choice = choices[i];
        const isMax = pollState !== 'vote' && choice.votes === maxVotes && maxVotes > 0;
        const isSelected = (pollState === 'vote' && false) || (pollState === 'voted' && i === userVoteIndex);
        const choiceClasses = ['poll-choice'];
        if (isMax) choiceClasses.push('max');
        if (isSelected) choiceClasses.push('selected');

        let radioHtml = '';
        if (pollState === 'vote') {
            radioHtml = `<input type="radio" class="choice-radio" id="modern_poll_vote${i}" name="poll_vote" value="${i}" aria-label="${escapeHtml(String(choice.label).replace(/<[^>]*>/g, ''))}">`;
        } else if (pollState === 'voted' && isSelected) {
            radioHtml = `<input type="radio" class="choice-radio" checked disabled aria-label="${escapeHtml(String(choice.label).replace(/<[^>]*>/g, ''))}">`;
        }

        let labelHtml = sanitizeHTML(choice.label);
        if (pollState === 'voted' && isSelected) {
            labelHtml += '&nbsp;<strong>(Your vote)</strong>';
        }

        const percentageDisplay = choice.percentage.toFixed(2);
        const votesDisplay = choice.votes + (choice.votes === 1 ? ' vote' : ' votes');

        let statsHtml = '';
        if (pollState !== 'vote') {
            statsHtml = `
                <div class="choice-stats">
                    <div class="choice-bar"><div class="choice-fill" style="width: ${percentageDisplay}%;"></div></div>
                    <span class="choice-percentage">${percentageDisplay}%</span>
                    <span class="choice-votes">${votesDisplay}</span>
                </div>
            `;
        }

        choicesHtml += `
            <div class="${choiceClasses.join(' ')}" data-choice-index="${i}">
                ${radioHtml}
                <span class="choice-label">${labelHtml}</span>
                ${statsHtml}
            </div>
        `;
    }

    return `
        <div class="modern-poll" data-poll-state="${pollState}">
            <div class="poll-header">
                <div class="poll-icon"><i class="fa-regular fa-chart-bar" aria-hidden="true"></i></div>
                <div class="poll-title" role="heading" aria-level="2">${escapeHtml(title)}</div>
                <div class="poll-stats">${headerStats}</div>
            </div>
            <div class="poll-choices">${choicesHtml}</div>
            <div class="poll-footer">
                <p class="poll-message">${footerMessage}</p>
                <div class="poll-actions">${actionsHtml}</div>
            </div>
        </div>
    `;
}

function attachPollHandlers(modernPoll, legacyPoll, pollData) {
    const form = pollData.form;
    if (!form) return;

    function clickOriginalButton(name) {
        const btn = form.querySelector(`input[type="submit"][name="${name}"]`);
        if (btn) {
            btn.click();
        } else {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = name;
            form.appendChild(input);
            form.submit();
        }
    }

    const voteBtn = modernPoll.querySelector('.vote-btn');
    if (voteBtn) {
        voteBtn.addEventListener('click', function(e) {
            e.preventDefault();
            const selectedRadio = modernPoll.querySelector('input[name="poll_vote"]:checked');
            if (selectedRadio) {
                const value = selectedRadio.value;
                const originalRadio = form.querySelector(`input[name="poll_vote"][value="${value}"]`);
                if (originalRadio) originalRadio.checked = true;
            }
            clickOriginalButton('submit');
        });
    }

    const viewResultsBtn = modernPoll.querySelector('.view-results-btn');
    if (viewResultsBtn) {
        viewResultsBtn.addEventListener('click', function(e) {
            e.preventDefault();
            clickOriginalButton('nullvote');
        });
    }

    const refreshBtn = modernPoll.querySelector('.refresh-poll-btn');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', function(e) {
            e.preventDefault();
            window.location.reload();
        });
    }

    const cancelVoteBtn = modernPoll.querySelector('.cancel-vote-btn');
    if (cancelVoteBtn) {
        cancelVoteBtn.addEventListener('click', function(e) {
            e.preventDefault();
            clickOriginalButton('delvote');
        });
    }

    modernPoll.querySelectorAll('input.choice-radio').forEach(radio => {
        radio.addEventListener('click', function(e) {
            e.stopPropagation();
        });
    });

    const choiceRows = modernPoll.querySelectorAll('.poll-choice');
    choiceRows.forEach(row => {
        row.addEventListener('click', function(e) {
            if (e.target.closest('input, label')) return;
            const radio = this.querySelector('input[type="radio"]');
            if (radio && !radio.disabled) {
                radio.checked = true;
                choiceRows.forEach(r => r.classList.remove('selected'));
                this.classList.add('selected');
            }
        });
    });

    modernPoll.querySelectorAll('.choice-label').forEach(label => {
        label.addEventListener('click', function(e) {
            const row = this.closest('.poll-choice');
            if (!row) return;
            const radio = row.querySelector('input[type="radio"]');
            if (radio && !radio.disabled) {
                radio.checked = true;
                choiceRows.forEach(r => r.classList.remove('selected'));
                row.classList.add('selected');
            }
        });
    });
}

    // ============================================================================
    // POST-BUILD HASH NAVIGATION
    //
    // A fresh page load with #entry<postId>, #lastpost, or #newpost in
    // the URL lands on the hidden legacy anchor — the browser's
    // first-paint fragment scroll fires before the modern cards exist.
    // Once conversion completes, scrollToHashAfterBuild retargets the
    // scroll to the correct modern anchor.
    //
    // The modern card carries its own dedicated anchor:
    //
    //     <div class="anchor"><a id="entry<postId>"></a></div>
    //
    // as the first child, mirroring the legacy markup. That makes
    // getElementById('entry<postId>') resolve to the modern anchor
    // once conversion is done — no data-post-id workaround needed.
    // stripLegacyEntryAnchors (below) removes any legacy anchor that
    // happens to carry the same id (older forum versions did; the
    // current version does not) so there's never a duplicate.
    //
    // #lastpost / #newpost still resolve via the surviving legacy
    // anchor, which continues to be the source of truth for those
    // special fragment names.
    //
    // Two scroll passes:
    //   1. setTimeout(0) — after the current task, once layout is
    //      settled for the card just inserted.
    //   2. 600ms later — corrects for late lazy-image layout shifts
    //      above the target. Guarded so it only fires when the card
    //      is still roughly on screen (won't fight a manual scroll).
    // ============================================================================
    function scrollToHashAfterBuild(container) {
        if (!container) return;
        var hash = window.location.hash;
        if (!hash || hash === '#') return;
        var id = hash.slice(1);

        var target = null;

        if (/^entry\d+$/.test(id)) {
            target = document.getElementById(id);
        } else if (id === 'lastpost' || id === 'newpost') {
            var legacyAnchor = document.querySelector('.post .anchor a[id="' + id + '"]');
            if (!legacyAnchor) return;
            var legacyPost = legacyAnchor.closest('.post');
            if (!legacyPost) return;
            var postId = (legacyPost.id || '').replace(/^ee/, '');
            if (!postId) return;
            target = document.getElementById('entry' + postId);
        } else {
            return;
        }

        if (!target || !container.contains(target)) return;

        function jump() {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }

        setTimeout(jump, 0);

        setTimeout(function () {
            var rect = target.getBoundingClientRect();
            var onTarget = rect.top >= -50 && rect.top <= 200;
            if (onTarget) jump();
        }, 600);
    }

    // The modern card carries id="entry<postId>" on its inner <a>.
    // Legacy markup *also* carries <a id="entry<postId>"> inside
    // .anchor on older forum versions (not on the current one — this
    // topic dump shows all legacy .anchor > a elements are empty).
    // stripLegacyEntryAnchors removes any such duplicates so
    // getElementById is unambiguous. Idempotent, harmless when there
    // is nothing to strip.
    //
    // #lastpost / #newpost anchors are left alone: scrollToHashAfterBuild
    // still needs them as the source of truth.
    function stripLegacyEntryAnchors() {
    document.querySelectorAll('.post .anchor a[id^="entry"], .blog .article .anchor a[id^="entry"], .blog .article a.anchor[id^="entry"]').forEach(function (a) {
        a.removeAttribute('id');
    });
}

    // ============================================================================
    // CONVERSION FUNCTIONS
    // ============================================================================
    function postProcessCard(card, data, options) {
        if (!card) return;
        const opts = options || {};
        if (opts.applyEmoji) applyEmojiNow(card);
        fixMissingImageDimensions(card);
        applyFaviconsToMessageLinks(card);
        wrapImagesWithDimensions(card);
        attachTips(card, data);
        try {
            hydrateSocialEmbeds(card);
        } catch (e) {
            console.warn('[PostsModule] Social embed hydration skipped' + (opts.label ? ' (' + opts.label + ')' : '') + ':', e);
        }
        try {
            hydrateLiteEmbeds(card);
        } catch (e) {
            console.warn('[PostsModule] Lite embed hydration skipped' + (opts.label ? ' (' + opts.label + ')' : '') + ':', e);
        }
    }

    async function convertMessages() {
        if (conversionInProgress) { conversionPending = true; return; }
        conversionInProgress = true;
        conversionPending = false;
        try {
            const container = getPostsContainer();
            setSanitizedHTML(container, '');
            convertedPostIds.clear();
            const posts = document.querySelectorAll(CONFIG.POST_SELECTOR);
            const validPosts = Array.from(posts).filter(isValidPost);
            if (validPosts.length === 0) return;
            const mids = [];
            const postsData = [];
            for (let i = 0; i < validPosts.length; i++) {
                const $post = validPosts[i];
                const msid = getMsidFromPost($post);
                if (!msid || convertedPostIds.has(msid)) continue;
                const mid = getMidFromPost($post);
                mids.push(mid);
                const postDate = getMessagePostDate($post);
                const relativeTime = postDate ? getRelativeTimeString(postDate) : 'Recently';
                const contentResult = getMessageContent($post);
                const replyLink = $post.querySelector('a[href*="CODE=04"]');
                const replyHref = replyLink ? replyLink.getAttribute('href') : null;
                postsData.push({
                    postId: msid, mid, originalPost: $post, username: getMessageUsername($post),
                    groupText: getMessageGroup($post), postCount: getMessagePostCount($post),
                    joinDate: getMessageJoinDate($post),
                    contentHtml: contentResult.html,
                    isReadReceipt: contentResult.isReadReceipt,
                    replyHref,
                    relativeTime, postDate, isMessage: true, hideFooter: false, hideActions: false,
                    availableActions: { reply: true, delete: true, friend: true, block: true },
                    postNumber: i + 1
                });
                convertedPostIds.add(msid);
            }
            await fetchMultipleUsers(mids);
            for (const data of postsData) {
                const apiUser = data.mid ? userDataCache.get(data.mid) : null;
                const completeData = { ...data, apiUser, originalIdPrefix: '' };
                const cardHtml = generateModernPost(completeData);
                const card = createElementFromHTML(cardHtml);
                if (!card) continue;
                container.appendChild(card);
                postProcessCard(card, completeData);
            }
            attachEventHandlers();
            initQuotesAndSpoilers();
            whenTippyReady(function () { autoTippyFromTitle(container); });
            waitForLightGallery();
            setTimeout(fixBrokenWeservImages, 300);
            stripLegacyEntryAnchors();
            setTimeout(function () { scrollToHashAfterBuild(container); }, 100);
            console.log('[PostsModule] Messages ready - ' + postsData.length + ' messages converted');
        } catch (err) { console.error('[PostsModule] Messages conversion error:', err); }
        finally { conversionInProgress = false; if (conversionPending) convertMessages(); }
    }

    // ============================================================================
// API-SOURCED CONVERSION (v3.4)
// ============================================================================
// Uses /api.php?t= and /api.php?mid= to build modern cards without waiting
// for the legacy .post DOM to become interactive. Falls back to the legacy
// scrape path if either endpoint fails or returns an unexpected shape.
//
// Feature flag ENABLE_API_CONVERSION toggles the whole path. When false,
// behaviour is byte-for-byte identical to v3.3 — this is the safe rollback.
//
// What the API serves fully (no DOM dependency):
//   content, author, group, avatar, status, stats, post date, likes,
//   edit info, poll, rank title/icon, action availability.
//
// What still needs the legacy DOM (lazily, after card render):
//   reactions, IP address, poll voter count / viewer vote,
//   action hrefs (CODE=02 / CODE=08 / delete — resolved at click time).
// ============================================================================

const ENABLE_API_CONVERSION = true;

let _viewerContextPromise = null;

function resolveViewerContext() {
    if (_viewerContextPromise) return _viewerContextPromise;
    _viewerContextPromise = (async () => {
        let viewerMid = null;
        const panelSelectors = [
            '#user_panel a[href*="act=Profile&MID="]',
            '.user-header a[href*="act=Profile&MID="]',
            '.loggedin a[href*="act=Profile&MID="]',
            'a[href*="act=Profile&MID="][class*="user"]'
        ].join(', ');
        const panelLink = document.querySelector(panelSelectors);
        if (panelLink) {
            const m = panelLink.href.match(/MID=(\d+)/);
            if (m) viewerMid = m[1];
        }
                if (!viewerMid) return { mid: null, permission: null };
        try {
            // Viewer permissions change rarely — go through the shared cache
            // (top-menu.js requests the same endpoint). Author stats elsewhere
            // stay cache-busted on purpose.
            let me = null;
            if (globalThis.ForumApiCache) {
                const raw = await globalThis.ForumApiCache.get('/api.php?mid=' + encodeURIComponent(viewerMid));
                me = raw && (raw['m' + viewerMid] || raw.info) || null;
            }
            if (!me) me = await fetchUserData(viewerMid);
            return { mid: viewerMid, permission: me?.permission || null };
        } catch (e) {
            return { mid: viewerMid, permission: null };
        }
    })();
    return _viewerContextPromise;
}

function deriveRankFromTitles(titles, postCount) {
    if (!Array.isArray(titles) || !titles.length) return null;
    let match = titles[0];
    for (const t of titles) {
        const threshold = parseInt(t.posts, 10);
        if (Number.isFinite(threshold) && postCount >= threshold) match = t;
        else break;
    }
    const tmp = parseInertHTML(match.pips || '').content;
    const iconEl = tmp.querySelector('i');
    const labelEl = tmp.querySelector('span');
    const iconClass = iconEl
        ? (iconEl.className || '').replace(/\bfa-solid\b/g, 'fa-regular')
        : 'fa-medal fa-regular';
    const title = labelEl ? labelEl.textContent.trim() : 'Member';
    return { title, iconClass };
}

function extractEditInfoFromContent(html) {
    if (!html || typeof html !== 'string') return null;
    const tmp = parseInertHTML(html).content;
    const editSpan = tmp.querySelector('.edit');
    if (!editSpan) return null;

    const fullText = editSpan.textContent.trim();
    const parts = fullText.split(' - ');
    if (parts.length < 2) return null;

    const editorPart = parts.slice(0, -1).join(' - ').replace(/^Edited by\s*/i, '').trim();
    const dateStr = parts[parts.length - 1].trim();
    const date = parseDateFromTitle(dateStr);
    if (!date || isNaN(date.getTime())) return null;

    return {
        editor: editorPart,
        relative: getRelativeTimeString(date),
        rawDate: date
    };
}

function deriveAvailableActions({ message, info, viewerMid, viewerPerm }) {
    const isOpen = info?.open_topic === 1 && info?.read_only === 0;
    const isSelf = viewerMid != null && String(message.user?.id) === String(viewerMid);

    const perm = viewerPerm || {};
    const isGlobalStaff = perm.founder === 1 || perm.admin === 1 || perm.global_mod === 1;

    const modsList = Array.isArray(info?.mods) ? info.mods : [];
    const isSectionMod = viewerMid != null &&
        modsList.some(m => String(m) === String(viewerMid));

    const isPossibleSectionMod = perm.mod_sez === 1 || perm.admin_sez === 1;
    const needsDomSync = viewerMid == null ||
        (isPossibleSectionMod && !isSectionMod);

    const canMutate = isOpen && (isSelf || isGlobalStaff || isSectionMod);

    return {
        quote:  isOpen && viewerMid != null,
        edit:   canMutate,
        delete: canMutate,
        report: Boolean(window.ModernReport?.openReportDialog),
        share:  true,
        _needsDomSync: needsDomSync
    };
}

function renderApiAttachment(att) {
    if (!att || !att.url) return '';
    const name = att.name || 'attachment';
    const ext = (name.includes('.') ? name.split('.').pop() : '').toLowerCase();
    // API reports a generic MIME type (a .zip comes back as text/plain), so go by extension.
    const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg'].includes(ext);
    if (isImage) return buildModernImageAttachment(att.url, name, null, null, att.url);
    return buildModernFileAttachment(name, att.url, parseInt(att.hits, 10) || 0, ext ? ext.toUpperCase() : 'FILE');
}

// ─── Hashtag scan (keep in sync with the copy in breadcrumbs.js / posts.js) ───
// Reads hashtags out of a post's HTML. If the markup already carries the
// plugin's <mark class="ht-entity"> elements they are used as-is; otherwise
// plain "#word" tokens in text are matched (not inside links, code or
// quotes, not digits-only like "#12", not URL fragments like page#section).
// With strip=true the tags are removed from the returned HTML.
function hashtagScan(html, strip) {
    const result = { tags: [], html: html };
    if (!html || typeof html !== 'string' || html.indexOf('#') === -1 && html.indexOf('ht-entity') === -1) return result;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const root = tpl.content;
    const seen = new Set();
    const push = function (t) {
        const tag = t.charAt(0) === '#' ? t : '#' + t;
        const key = tag.toLowerCase();
        if (!seen.has(key)) { seen.add(key); result.tags.push(tag); }
    };
    const pruneEmptyParents = function (el) {
        while (el && el !== root && el.parentNode) {
            if (el.textContent.trim() || el.querySelector('img, iframe, video, audio, svg')) break;
            const parent = el.parentNode;
            parent.removeChild(el);
            el = parent;
        }
    };

    root.querySelectorAll('mark.ht-entity').forEach(function (el) {
        const t = el.textContent.trim();
        if (t) push(t);
        if (strip) { const parent = el.parentNode; el.remove(); pruneEmptyParents(parent); }
    });

    const SKIP = 'a, code, pre, blockquote, kbd, script, style, mark, [class*="quote"], [class*="code"], [class*="spoiler"]';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const re = /(^|[\s(\[{>,;:!?"'«])#([\p{L}\p{N}_]{2,64})(?![\p{L}\p{N}_])/gu;
    nodes.forEach(function (node) {
        const host = node.parentElement;
        if (host && host.closest(SKIP)) return;
        const text = node.nodeValue;
        let changed = false;
        const out = text.replace(re, function (m, lead, word) {
            if (!/\p{L}/u.test(word)) return m;      // "#123" is a number, not a tag
            push('#' + word);
            changed = true;
            return strip ? lead : m;
        });
        if (strip && changed) {
            const cleaned = out.replace(/[ \t]{2,}/g, ' ');
            if (cleaned.trim()) node.nodeValue = cleaned;
            else { const parent = node.parentNode; node.remove(); pruneEmptyParents(parent); }
        }
    });

    if (strip) result.html = tpl.innerHTML;
    return result;
}

function normalizeApiSignatureHtml(rawSig, info, viewerContext) {
    if (viewerContext && viewerContext.enableSign === '0') return '';
    if (info && String(info.use_sig) === '0') return '';
    if (!rawSig || typeof rawSig !== 'string') return '';
    const cleaned = sanitizeHTML(rawSig).trim();
    if (!cleaned) return '';
    return paragraphizeHtml(cleaned);
}

function buildPostDataFromApi({ message, topicData, apiUser, viewerContext, postNumber, topicSignatureMap }) {
    const user = message.user || {};
    const info = message.info || {};
    const points = info.points || {};

    // Topic pages show the first post's hashtags in the header (breadcrumbs.js),
    // so they are removed from the first post's card here.
    let rawContent = message.content || '';
    if (postNumber === 1 && document.body.id === 'topic') {
        try { rawContent = hashtagScan(rawContent, true).html; } catch (e) {}
    }
    let contentHtml = transformContentHtmlString(rawContent);
    contentHtml = contentHtml.replace(/<p>\s*<\/p>/g, '');
    // Attachments come as a separate field in the API, not inside content
    contentHtml += renderApiAttachment(message.attachment);

    const rank = deriveRankFromTitles(topicData.titles, apiUser?.messages ?? 0);
    const customTitle = user.title ? sanitizeHTML(user.title) : '';
    const userTitle = customTitle || rank?.title || 'Member';
    const rankIconClass = rank?.iconClass || 'fa-medal fa-regular';

    const postDate = info.date ? new Date(info.date) : null;
    const relativeTime = postDate ? getRelativeTimeString(postDate) : 'Recently';

    const likes = parseInt(points.points, 10) || 0;

        const isBlogOp = document.body.id === 'blog'
        && Array.isArray(topicData.messages)
        && topicData.messages[0]
        && message.id === topicData.messages[0].id;

const userId = user.id != null ? String(user.id) : null;
    let rawSignature = typeof user.signature === 'string' ? user.signature : '';

    if (rawSignature.trim() && userId && topicSignatureMap) {
        topicSignatureMap.set(userId, rawSignature);
    } else if (!rawSignature.trim() && userId && topicSignatureMap && String(info.use_sig) !== '0') {
        rawSignature = topicSignatureMap.get(userId) || '';
    }

    const signatureHtml = normalizeApiSignatureHtml(rawSignature, info, viewerContext);

    const data = {
        postId: String(message.id),
        mid: user.id != null ? String(user.id) : null,
        originalPost: null,
        // the API sends entity-encoded text ("Mormont&trade;"); decode once here so the
        // card, the letter avatar and its colour all work from the real name
        username: decodeHtmlEntities(user.nickname) || 'Unknown',
        groupText: decodeHtmlEntities(user.group?.name) || 'Member',
        postCount: apiUser?.messages ?? 0,
        reputation: apiUser?.reputation ?? 0,
        isOnline: user.status === 'online',
        userTitle,
        rankIconClass,
        contentHtml,
        signatureHtml: signatureHtml,
        editInfo: extractEditInfoFromContent(message.content || ''),
        likes,
        hasReactions: false,
        reactionCount: 0,
        reactions: [],
        ipInfo: null,
        relativeTime,
        postDate,
        availableActions: deriveAvailableActions({
            message,
            info: topicData.info,
            viewerMid: viewerContext.mid,
            viewerPerm: viewerContext.permission
        }),
        isMemberPostsPage: false,
        hideActions: false,
        hideFooter: false,
        apiUser,
        postNumber
    };

    // Blog article pages: messages[0] is the article itself; everything
    // after is a comment. Populate the fields generateBlogPost reads so
    // the OP card can render as a blog article rather than a post card.
    // The presence of data.title doubles as the discriminator in the
    // render loop — regular post cards never get this field.
    if (isBlogOp) {
        data.title = decodeHtmlEntities(topicData.info.title || '');
        data.permalink = '/?t=' + topicData.info.id;
        data.absoluteDate = postDate
            ? postDate.toLocaleDateString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric'
              })
            : 'Unknown';
        data.commentsCount = topicData.info.replies || 0;
        data.viewsCount = topicData.info.views || 0;
    }

    return data;
}

async function fetchTopicPage(topicId, st) {
    const params = new URLSearchParams({ t: String(topicId), cookie: '1' });
    if (st && st > 0) params.set('st', String(st));
    if (_forceBustOnNextFetch) {
        params.set('_t', String(Date.now()));
        _forceBustOnNextFetch = false;
    }
    const url = '/api.php?' + params.toString();
    try {
        // Join the request media-optimizer / breadcrumbs already started for this
        // exact endpoint (page-lifetime, never for cache-busted fetches).
        let data = null;
        const prefetched = (!params.has('_t') && globalThis.ForumApiPrefetch)
            ? globalThis.ForumApiPrefetch.start(url) : null;
        if (prefetched) data = await prefetched;
        if (!data) {
            // Just posted / edited in this session (e.g. first-post edit on the
            // send page): the plain URL may still be served stale, so bust it.
            const dirty = globalThis.ForumApiPrefetch && globalThis.ForumApiPrefetch.isDirty
                && globalThis.ForumApiPrefetch.isDirty();
            const fetchUrl = (dirty && !params.has('_t')) ? url + '&_t=' + Date.now() : url;
            const r = await fetch(fetchUrl, {
                credentials: 'same-origin',
                cache: 'no-store'
            });
            if (!r.ok) {
                console.warn('[PostsModule] API topic fetch failed:', r.status, r.statusText);
                return null;
            }
            data = await r.json();
        }
        if (!data || !Array.isArray(data.messages) || data.messages.length === 0) {
            console.warn('[PostsModule] API topic fetch returned no messages');
            return null;
        }
        return data;
    } catch (e) {
        console.warn('[PostsModule] API topic fetch error:', e);
        return null;
    }
}

function parseApiPoll(topicData) {
    const poll = topicData && topicData.poll;
    if (!poll || !Array.isArray(poll.choices) || poll.choices.length === 0) {
        return null;
    }

    const totalVotes = Number(poll.total_votes) || 0;
    const myVotes = new Set(
        Array.isArray(poll.my_votes) ? poll.my_votes.map(v => String(v)) : []
    );
    const isClosed = Boolean(poll.closed) || String(poll.state || '').toLowerCase() === 'closed';
    const maxVotes = Number(poll.max_votes) || 0;
    const isMulti = maxVotes > 1;

    const choices = poll.choices.map((item, idx) => {
        const id = item.id !== undefined ? String(item.id) : String(idx);
        const votes = Number(item.votes) || 0;
        const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 1000) / 10 : 0;
        return {
            id,
            label: String(item.choice ?? ''),
            votes,
            pct,
            selected: myVotes.has(id)
        };
    });

    return {
        title: String(poll.title || 'Poll'),
        choices,
        totalVotes,
        isClosed,
        isMulti,
        maxVotes,
        canDeleteVote: Boolean(poll.del) && myVotes.size > 0,
        hasVoted: myVotes.size > 0,
        isPublic: Boolean(poll.public)
    };
}

function buildModernPollHtml(pollData) {
    const inputType = pollData.isMulti ? 'checkbox' : 'radio';
    const canVote = !pollData.isClosed && !pollData.hasVoted;

    const rowsHtml = pollData.choices.map(c => {
        const inputHtml = canVote
            ? `<label class="poll-choice-label">
                   <input type="${inputType}" name="poll_vote" value="${escapeHtml(c.id)}">
                   <span>${escapeHtml(c.label)}</span>
               </label>`
            : `<div class="poll-choice-row${c.selected ? ' is-selected' : ''}">
                   <span class="poll-choice-label">${escapeHtml(c.label)}${c.selected ? ' ✓' : ''}</span>
                   <span class="poll-choice-meta">${c.votes} (${c.pct}%)</span>
               </div>`;

        return `
            <li class="poll-choice" data-choice-id="${escapeHtml(c.id)}">
                ${inputHtml}
                <div class="poll-bar"><div class="poll-bar-fill" style="width:${c.pct}%"></div></div>
            </li>
        `;
    }).join('');

    const actions = [];
    if (canVote) {
        actions.push('<button type="button" class="poll-btn poll-btn-vote" data-poll-action="vote">Vote</button>');
        actions.push('<button type="button" class="poll-btn poll-btn-null" data-poll-action="nullvote">View results (null vote)</button>');
    }
    if (pollData.canDeleteVote) {
        actions.push('<button type="button" class="poll-btn poll-btn-del" data-poll-action="delvote">Remove vote</button>');
    }

    return `
        <section class="modern-poll" data-poll-state="${pollData.isClosed ? 'closed' : 'open'}">
            <header class="poll-header">
                <h3 class="poll-title">${escapeHtml(pollData.title)}</h3>
                <span class="poll-total">${pollData.totalVotes} vote${pollData.totalVotes === 1 ? '' : 's'}</span>
            </header>
            <ul class="poll-choices">${rowsHtml}</ul>
            ${actions.length ? `<div class="poll-actions">${actions.join('')}</div>` : ''}
        </section>
    `;
}

function renderApiPollIntoContainer(container, apiPoll, legacyForm) {
    if (!container || !apiPoll || container.querySelector('.modern-poll')) return false;

    const html = buildModernPollHtml(apiPoll);
    const pollEl = createElementFromHTML(html);
    if (!pollEl) return false;

    const firstPost = container.querySelector('.post-card');
    if (firstPost) {
        container.insertBefore(pollEl, firstPost);
    } else {
        container.prepend(pollEl);
    }

    if (legacyForm) {
        // Adapt the API poll shape to the fields attachPollHandlers reads
        // (form, plus submit/nullvote/delvote forwarding).
        attachPollHandlers(pollEl, legacyForm.querySelector('div.poll') || legacyForm, {
            form: legacyForm,
            state: apiPoll.isClosed ? 'results' : (apiPoll.hasVoted ? 'voted' : 'vote')
        });
    }

    return true;
}

function syncActionVisibilityFromLegacy(modernCard, postId) {
    const legacyPost = document.getElementById(CONFIG.POST_ID_PREFIX + postId);
    if (!legacyPost) return false;
    const legacy = getAvailableActions(legacyPost, postId);
    ['quote', 'edit', 'delete', 'report', 'share'].forEach(action => {
        const btn = modernCard.querySelector('[data-action="' + action + '"]');
        if (!btn) return;
        btn.style.display = legacy[action] ? '' : 'none';
    });
    return true;
}

function hydrateReactionsFromLegacy(postIds) {
    postIds.forEach(id => {
        try { refreshReactionDisplay(id); } catch (e) {}
    });
}

function hydrateIpFromLegacy(postsData, container) {
    postsData.forEach(data => {
        if (!data.postId) return;
        const legacyPost = document.getElementById(CONFIG.POST_ID_PREFIX + data.postId);
        if (!legacyPost) return;
        const info = getPostIpInfo(legacyPost);
        if (!info) return;
        const card = container.querySelector('.post-card[data-original-id="' + CONFIG.POST_ID_PREFIX + data.postId + '"]');
        if (!card) return;
        const footer = card.querySelector('.post-footer');
        if (!footer || footer.querySelector('.post-ip')) return;
        const ipEl = createElementFromHTML(buildPostIpHtml(info));
        if (!ipEl) return;
        footer.appendChild(ipEl);
        applyTip(ipEl.querySelector('.post-ip-toggle'), IP_TIP_HTML, { placement: 'top' });
    });
}

    // ─────────────────────────────────────────────────────────────
    // Pagination offset resolver — maps st=lastpost / st=firstpost
    // to real numeric offsets. Placed before convertAllPostsViaApi
    // because that function calls it.
    // ─────────────────────────────────────────────────────────────
    async function resolveStOffset(topicId, st) {
        if (!st) return 0;
        if (/^\d+$/.test(st)) {
            const n = parseInt(st, 10);
            return n > 0 ? n : 0;
        }
        if (st === 'lastpost' || st === 'last') {
            const probe = await fetchTopicPage(topicId, 0);
            const pages = probe && probe.info && probe.info.pages;
            const perPage = (probe && probe.info && probe.info.per_page) || (probe && probe.messages && probe.messages.length) || 15;
            if (pages && pages > 1) return (pages - 1) * perPage;
            return 0;
        }
        return 0; // firstpost, or unknown → page 1
    }

  function applyEmojiNow(node) {
    try {
        if (window.emojiReplacer && typeof window.emojiReplacer.replaceSync === 'function') {
            window.emojiReplacer.replaceSync(node);
        }
    } catch (e) { /* observer path will still handle it */ }
}

function isTopicDataStale(topicData) {
    const legacy = document.querySelectorAll('.post[id^="ee"]');
    if (legacy.length === 0 || !topicData || !Array.isArray(topicData.messages)) return false;

    const norm = function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); };
    const apiIds = new Set(topicData.messages.map(function (m) { return String(m.id); }));
    const legacyIds = new Set();
    legacy.forEach(function (el) { legacyIds.add(el.id.slice(2)); });

    // A post the page has but the API doesn't (new), or the reverse (deleted).
    for (const id of legacyIds) if (!apiIds.has(id)) return true;
    for (const id of apiIds) if (!legacyIds.has(id)) return true;

    // Same posts, but edited since the API copy was made.
    for (const msg of topicData.messages) {
        const el = document.getElementById('ee' + msg.id);
        const legacyEdit = el && el.querySelector('.edit');
        if (!legacyEdit) continue;
        const m = String(msg.content || '').match(/<span class="edit">([\s\S]*?)<\/span>/);
        const apiEdit = m ? norm(m[1].replace(/<[^>]*>/g, '')) : '';
        if (norm(legacyEdit.textContent) !== apiEdit) return true;
    }
    return false;
}

async function convertAllPostsViaApi() {
    if (document.body.id !== 'topic' && document.body.id !== 'blog') return null;
    const urlParams = new URLSearchParams(window.location.search);
    const topicId = urlParams.get('t');
    if (!topicId) return null;

const rawSt = urlParams.get('st') || '0';
const postStartOffset = await resolveStOffset(topicId, rawSt);

// Fetch viewer permissions in parallel with the topic payload instead of
// serializing an extra round-trip after stale checks.
const viewerContextPromise = resolveViewerContext();

let topicData = await fetchTopicPage(topicId, postStartOffset);
    if (!topicData) return null;

    if (isTopicDataStale(topicData)) {
        console.warn('[PostsModule] API data is behind the page — refetching fresh');
        try { if (globalThis.ForumApiPrefetch && globalThis.ForumApiPrefetch.markDirty) globalThis.ForumApiPrefetch.markDirty(); } catch (e) {}
        _forceBustOnNextFetch = true;
        const fresh = await fetchTopicPage(topicId, postStartOffset);
        if (fresh) topicData = fresh;
    }

    const mids = [...new Set(
        topicData.messages
            .map(m => m.user?.id)
            .filter(id => id != null)
            .map(String)
    )];
    const [viewerContext] = await Promise.all([viewerContextPromise, fetchMultipleUsers(mids)]);

    const container = getPostsContainer();
    const legacyPollEl = document.querySelector('div.poll');
    const legacyPollForm = legacyPollEl ? legacyPollEl.closest('form') : null;
    setSanitizedHTML(container, '');
    convertedPostIds.clear();
    postReactions.clear();

    try { convertPoll(); } catch (e) { console.warn('[PostsModule] Poll convert failed:', e); }

    const postsData = [];
    const cardsByPostId = new Map();
    const topicSignatureMap = new Map();

    for (let i = 0; i < topicData.messages.length; i++) {
        const message = topicData.messages[i];
        const apiUser = message.user?.id ? userDataCache.get(String(message.user.id)) : null;
        const data = buildPostDataFromApi({
            message, topicData, apiUser, viewerContext,
            postNumber: postStartOffset + i + 1,
            topicSignatureMap
        });
        postsData.push(data);
        convertedPostIds.add(data.postId);

        const cardHtml = data.title
            ? generateBlogPost(data, apiUser)
            : generateModernPost(data);
        const card = createElementFromHTML(cardHtml);
        if (!card) continue;
        container.appendChild(card);
        cardsByPostId.set(data.postId, card);

        postProcessCard(card, data, { applyEmoji: true });
    }

    try {
        const apiPoll = parseApiPoll(topicData);
        const renderedApiPoll = apiPoll
            ? renderApiPollIntoContainer(container, apiPoll, legacyPollForm)
            : false;
        if (!renderedApiPoll) {
            convertPoll();
        }
    } catch (e) {
        console.warn('[PostsModule] Poll convert failed:', e);
    }

    attachEventHandlers();
    initQuotesAndSpoilers();
    whenTippyReady(function () { autoTippyFromTitle(container); });
    waitForLightGallery();
    setTimeout(fixBrokenWeservImages, 300);
    stripLegacyEntryAnchors();

    if (postsData.some(d => d.availableActions._needsDomSync)) {
        const needsSync = new Map();
        postsData.forEach(d => {
            if (d.availableActions._needsDomSync) {
                const card = cardsByPostId.get(d.postId);
                if (card) needsSync.set(d.postId, card);
            }
        });

        // Prime: legacy posts already in the DOM get their buttons
        // resolved immediately. Any that fail stay in needsSync.
        Array.from(needsSync.entries()).forEach(([pid, card]) => {
            if (syncActionVisibilityFromLegacy(card, pid)) needsSync.delete(pid);
        });

        // Defer: any cards whose legacy post hasn't painted yet get
        // synced when the shared observer delivers the corresponding
        // .post element. Prevents silent permanent failure if the forum
        // ever switches to lazy-loaded posts.
        if (needsSync.size > 0 && globalThis.forumObserver) {
            globalThis.forumObserver.register({
                id: 'posts-module-actions-sync',
                selector: CONFIG.POST_SELECTOR,
                priority: 'low',
                callback: (node) => {
                    const pid = getPostId(node);
                    if (!pid || !needsSync.has(pid)) return;
                    if (syncActionVisibilityFromLegacy(needsSync.get(pid), pid)) {
                        needsSync.delete(pid);
                    }
                }
            });
        }
    }

    setTimeout(() => hydrateReactionsFromLegacy(postsData.map(d => d.postId)), 0);
    setTimeout(() => hydrateIpFromLegacy(postsData, container), 0);
    setTimeout(() => scrollToHashAfterBuild(container), 100);

    return { count: postsData.length, source: 'api' };
}

        async function convertAllPosts() {
        if (conversionInProgress) { conversionPending = true; return; }
        conversionInProgress = true;
        conversionPending = false;
        try {
            if (ENABLE_API_CONVERSION) {
                const apiResult = await convertAllPostsViaApi();
                if (apiResult) {
                    console.log('[PostsModule] API path ready - ' + apiResult.count + ' posts converted');
                    return;
                }
            }
            await convertAllPostsLegacy();
        } catch (err) {
            console.error('[PostsModule] Conversion error:', err);
        } finally {
            conversionInProgress = false;
            if (conversionPending) convertAllPosts();
        }
    }

    async function convertAllPostsLegacy() {
        try {
            const container = getPostsContainer();
            setSanitizedHTML(container, '');
            convertedPostIds.clear();
            postReactions.clear();

            // Continue post numbering across paginated pages. `st` is the
// forum's "start at" offset (count of posts on previous pages);
// absent or 0 on page 1.
const postStartOffset = (() => {
    const n = parseInt(
        new URLSearchParams(window.location.search).get('st') || '0',
        10
    );
    return Number.isFinite(n) && n > 0 ? n : 0;
})();

            convertPoll();

                        // Blog list pages: .when has no title attribute on the current
            // markup, so parseDateFromTitle(null) returns null and the card
            // renders "Unknown". Pre-fetch ?f=<sectionId> for exact ISO
            // dates per article.
            //
            // Blog sections return articles[] — regular sections return
            // threads[]. Both carry info.start.date; only the array key
            // differs. Handle both so one branch works everywhere.
            let blogDateMap = null;
            if (document.body.id === 'blog') {
                const blogTopicId = new URLSearchParams(window.location.search).get('t');
                if (!blogTopicId) {
                    let blogSectionId = new URLSearchParams(window.location.search).get('f');
                    if (!blogSectionId) {
                        const m = (document.body.className || '').match(/\bf(\d+)\b/);
                        if (m) blogSectionId = m[1];
                    }
                    if (blogSectionId) {
                        try {
                            const r = await fetch(
                                '/api.php?f=' + blogSectionId + '&cookie=1',
                                { credentials: 'same-origin', cache: 'no-store' }
                            );
                            if (r.ok) {
                                const d = await r.json();
                                const list = Array.isArray(d.articles) ? d.articles
                                           : Array.isArray(d.threads)  ? d.threads
                                           : [];
                                if (list.length) {
                                    blogDateMap = new Map();
                                    list.forEach(t => {
                                        const iso = t.info?.start?.date;
                                        if (t.id && iso) blogDateMap.set(String(t.id), iso);
                                    });
                                    console.log('[PostsModule] Blog date map: ' +
                                        blogDateMap.size + ' dates from ' + list.length + ' articles');
                                }
                            } else {
                                console.warn('[PostsModule] ?f= returned ' + r.status);
                            }
                        } catch (e) {
                            console.warn('[PostsModule] Blog date map fetch failed:', e);
                        }
                    }
                }
            }

            const blogArticles = document.querySelectorAll('.blog .article');
            const blogItems = [];
            const allMids = [];
            for (const articleLi of blogArticles) {
                const blogData = getBlogArticleData(articleLi);
                if (blogDateMap) {
                    const clsMatch = (articleLi.className || '').match(/\ba(\d+)\b/);
                    const topicId = clsMatch && clsMatch[1];
                    if (topicId && blogDateMap.has(topicId)) {
                        const isoDate = blogDateMap.get(topicId);
                        const exact = new Date(isoDate);
                        if (!isNaN(exact.getTime())) {
                            blogData.postDate = exact;
                            blogData.absoluteDate = exact.toLocaleDateString('en-US', {
                                month: 'short', day: 'numeric', year: 'numeric'
                            });
                        }
                    }
                }
                if (blogData.postId && convertedPostIds.has(blogData.postId)) continue;
                if (blogData.mid) allMids.push(blogData.mid);
                blogItems.push(blogData);
            }
            if (allMids.length) await fetchMultipleUsers(allMids);
            let blogCount = 0;
            for (const blogData of blogItems) {
                const apiUser = blogData.mid ? userDataCache.get(blogData.mid) : null;
                const blogCardHtml = generateBlogPost(blogData, apiUser);
                const blogCard = createElementFromHTML(blogCardHtml);
                if (!blogCard) continue;
                container.appendChild(blogCard);
                postProcessCard(blogCard, { ...blogData, apiUser }, { label: 'blog' });
                if (blogData.postId) convertedPostIds.add(blogData.postId);
                blogCount++;
            }

            const posts = document.querySelectorAll(CONFIG.POST_SELECTOR);
            const validPosts = Array.from(posts).filter(isValidPost);
            let globalMid = null, globalUsername = null, isMemberPostsPage = false;
            const memberPostsHeader = document.querySelector('.topic.member_posts .mtitle b');
            if (memberPostsHeader) {
                isMemberPostsPage = true;
                const match = memberPostsHeader.className.match(/user(\d+)/);
                if (match) globalMid = match[1];
                else {
                    const onclickAttr = memberPostsHeader.getAttribute('onclick');
                    if (onclickAttr) {
                        const midMatch = onclickAttr.match(/MID=(\d+)/);
                        if (midMatch) globalMid = midMatch[1];
                    }
                }
                globalUsername = memberPostsHeader.textContent.trim();
            }
            const mids = [];
            const postsData = [];
            for (const $post of validPosts) {
                const postId = getPostId($post);
                if (!postId || convertedPostIds.has(postId)) continue;
                let mid = getMidFromPost($post) || globalMid;
                mids.push(mid);
                const reactionData = getReactionData($post);
                const userTitleData = getUserTitleAndIcon($post);
                if (reactionData.hasReactions) postReactions.set(postId, reactionData.reactions);
                const whenSpan = $post.querySelector('.when');
                let postDate = null;
                if (whenSpan) {
                    const title = whenSpan.getAttribute('title') || whenSpan.textContent.replace(/^Posted:\s*/i, '');
                    postDate = parseDateFromTitle(title);
                }
                const relativeTime = postDate ? getRelativeTimeString(postDate) : 'Recently';
                const editInfo = getEditInfo($post);
                let availableActions = getAvailableActions($post, postId);
                if (isMemberPostsPage) availableActions = { quote: false, edit: false, delete: false, report: false, share: false };
                const memberLinks = isMemberPostsPage ? getMemberPostLinks($post) : {};
                const username = getUsername($post) === 'Unknown' ? globalUsername : getUsername($post);
                postsData.push({
                    postId, mid, originalPost: $post, username, groupText: getGroupText($post),
                    postCount: getPostCount($post), reputation: getReputation($post),
                    isOnline: getIsOnline($post), userTitle: userTitleData.title,
                    rankIconClass: userTitleData.iconClass, contentHtml: getCleanContent($post),
                    signatureHtml: getSignatureHtml($post), editInfo, likes: getLikes($post),
                    hasReactions: reactionData.hasReactions, reactionCount: reactionData.reactionCount,
                    reactions: reactionData.reactions, ipInfo: getPostIpInfo($post),
                    relativeTime, postDate, availableActions, isMemberPostsPage,
                    topicLink: memberLinks.topicLink, topicTitle: memberLinks.topicTitle,
                    forumLink: memberLinks.forumLink, forumName: memberLinks.forumName,
                    hideActions: false, hideFooter: false
                });
                convertedPostIds.add(postId);
            }
            await fetchMultipleUsers(mids);
            for (let i = 0; i < postsData.length; i++) {
                const data = postsData[i];
                const apiUser = data.mid ? userDataCache.get(data.mid) : null;
                const completeData = { ...data, apiUser, postNumber: postStartOffset + i + 1 + blogCount };
                const cardHtml = generateModernPost(completeData);
                const card = createElementFromHTML(cardHtml);
                if (!card) continue;
                container.appendChild(card);
                postProcessCard(card, completeData);
            }
            attachEventHandlers();
            initQuotesAndSpoilers();
            whenTippyReady(function () { autoTippyFromTitle(container); });
            waitForLightGallery();
            setTimeout(fixBrokenWeservImages, 300);
            stripLegacyEntryAnchors();
            setTimeout(function () { scrollToHashAfterBuild(container); }, 100);
                        console.log('[PostsModule] Ready - ' + (postsData.length + blogCount) + ' posts converted');
        } catch (err) {
            console.error('[PostsModule] Legacy conversion error:', err);
        }
    }

    async function convertSummaryPosts() {
        if (document.body.id !== 'send') return;
        const summaryEl = document.querySelector('.summary');
        if (!summaryEl) return;
        let container = document.getElementById('modern-summary-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'modern-summary-container';
            container.className = 'modern-posts-container';
            const wrapper = document.getElementById('modern-forum-wrapper') || document.body;
            wrapper.appendChild(container);
        } else setSanitizedHTML(container, '');
        const header = document.createElement('div');
        header.className = 'summary-header modern-section-header';
        setSanitizedHTML(header, '<div class="summary-header-content"><i class="fa-regular fa-clock" aria-hidden="true"></i><h3>Latest posts <span class="summary-subtitle">(last 10, newest first)</span></h3></div>');
        container.appendChild(header);
        const listItems = summaryEl.querySelectorAll('.list > li');
        if (!listItems.length) return;
        const mids = [], postsData = [];
        for (let i = 0; i < listItems.length; i++) {
            const li = listItems[i];
            const nickLink = li.querySelector('.nick a');
            if (!nickLink) continue;
            const username = nickLink.textContent.trim();
            const midMatch = nickLink.href.match(/MID=(\d+)/);
            const mid = midMatch ? midMatch[1] : null;
            mids.push(mid);
            let groupName = 'Member';
            if (li.className.includes('box_founder')) groupName = 'Founder';
            else if (li.className.includes('box_amministratore')) groupName = 'Administrator';
            else if (li.className.includes('box_moderatore')) groupName = 'Moderator';
            const whenSpan = li.querySelector('.when');
            let postDate = null;
            if (whenSpan) {
                const title = whenSpan.getAttribute('title') || whenSpan.textContent.replace(/^Posted\s*/i, '');
                postDate = parseDateFromTitle(title);
            }
            const relativeTime = postDate ? getRelativeTimeString(postDate) : 'Recently';
            const contentDiv = li.querySelector('.color.Item');
            const contentHtml = contentDiv
                ? transformContentPipeline(contentDiv, { removeEmptyParagraphs: true })
                : '';
            postsData.push({
                postId: 'summary_' + i, mid, username, groupText: groupName, contentHtml,
                relativeTime, postDate, isSummary: true, hideActions: true, hideFooter: true,
                postNumber: i + 1, postCount: '0', reputation: '0', isOnline: false,
                userTitle: 'Member', rankIconClass: 'fa-medal fa-regular',
                likes: 0, hasReactions: false, reactionCount: 0, reactions: [], availableActions: {}
            });
        }
        if (!mids.length) return;
        await fetchMultipleUsers(mids);
        for (const data of postsData) {
            const apiUser = data.mid ? userDataCache.get(data.mid) : null;
            const completeData = { ...data, apiUser };
            const cardHtml = generateModernPost(completeData);
            const card = createElementFromHTML(cardHtml);
            if (!card) continue;
            container.appendChild(card);
            postProcessCard(card, completeData);
        }
        initQuotesAndSpoilers();
        whenTippyReady(function () { autoTippyFromTitle(container); });
        waitForLightGallery();
        setTimeout(fixBrokenWeservImages, 300);
        console.log('[PostsModule] Summary conversion ready - ' + postsData.length + ' posts');
    }

    // ============================================================================
    // INITIALIZE
    // ============================================================================
    function initialize() {
        if (isInitialized) return Promise.resolve();
        const depsReady = new Promise(resolve => {
            let readyUtils = false, readyBus = false;
            function check() { if (readyUtils && readyBus) resolve(); }
            if (typeof ForumDOMUtils !== 'undefined') readyUtils = true;
            else window.addEventListener('dom-utils-ready', () => { readyUtils = true; check(); });
            if (typeof ForumEventBus !== 'undefined') readyBus = true;
            else window.addEventListener('event-bus-ready', () => { readyBus = true; check(); });
            check();
            setTimeout(resolve, 5000);
        });
        return depsReady.then(() => {
            if (isInitialized) return;
            isInitialized = true;

            setupGlobalImageErrorHandler();

            setupTooltipObserver();
            whenTippyReady(function () {
                initAllTippys(document);
            });

            waitForLightGallery();

            if (!isValidPage()) {
                if (document.body.id === 'send' && document.querySelector('.summary')) convertSummaryPosts().catch(err => console.error('[PostsModule] Summary conversion error', err));
                return;
            }
            if (document.body.id === 'msg') convertMessages().catch(err => console.error('[PostsModule] Messages conversion error', err));
            else if (document.body.id === 'send' && document.querySelector('.summary')) convertSummaryPosts().catch(err => console.error('[PostsModule] Summary conversion error', err));
            else convertAllPosts().catch(err => console.error('[PostsModule] Init error', err));
            if (typeof globalThis.forumObserver !== 'undefined' && globalThis.forumObserver) {
                globalThis.forumObserver.register({
                    id: 'posts-module', selector: CONFIG.POST_SELECTOR, priority: 'high',
                    callback: (node) => {
                        if (!isValidPost(node)) return;
                        const postId = getPostId(node);
                        if (!postId || convertedPostIds.has(postId)) return;
                        if (document.body.id === 'msg') convertMessages();
                        else convertAllPosts();
                    }
                });
                globalThis.forumObserver.register({
                    id: 'posts-module-reactions', selector: '.st-emoji-container', priority: 'medium',
                    callback: (node) => {
                        const postEl = node.closest('.post');
                        if (postEl && isValidPost(postEl)) {
                            const postId = getPostId(postEl);
                            if (postId) setTimeout(() => refreshReactionDisplay(postId), 100);
                            return;
                        }
                        const articleEl = node.closest('.article');
                        if (articleEl) {
                            const pid = getPostId(articleEl);
                            if (pid) setTimeout(() => refreshReactionDisplay(pid), 100);
                        }
                    }
                });
                globalThis.forumObserver.register({
                    id: 'posts-module-reaction-images', selector: '.st-emoji-preview img', priority: 'low',
                    callback: (node) => {
                        const postEl = node.closest('.post');
                        if (postEl && isValidPost(postEl)) {
                            const postId = getPostId(postEl);
                            if (postId) refreshReactionDisplay(postId);
                        }
                    }
                });
            }

            // React to in-page hash changes so pasting #entry<postId>,
            // #lastpost, or #newpost into an already-loaded tab also
            // retargets the scroll. The fresh-load case is handled by
            // scrollToHashAfterBuild inside convertAllPosts / convertMessages.
            //
            // Note: getPostsContainer resolves CONFIG.CONTAINER_ID
            // (#modern-posts-container), creating it if needed.
            if (hashChangeController) hashChangeController.abort();
            hashChangeController = new AbortController();
            window.addEventListener('hashchange', function () {
                var container = getPostsContainer();
                if (container) scrollToHashAfterBuild(container);
            }, { signal: hashChangeController.signal });

            // Keep relative timestamps fresh ("2 minutes ago" stays honest
            // as time passes). 60s tick is imperceptible for anything older
            // than an hour; newest posts stay accurate.
            if (!_relativeTimeTicker) {
                _relativeTimeTicker = setInterval(function () {
                    if (document.hidden) return;
                    document.querySelectorAll('.post-time time[datetime]').forEach(function (t) {
                        const d = new Date(t.getAttribute('datetime'));
                        if (isNaN(d.getTime())) return;
                        const fresh = getRelativeTimeString(d);
                        if (t.textContent !== fresh) t.textContent = fresh;
                    });
                }, 60 * 1000);
            }
        }).catch(err => console.error('[PostsModule] Dependency wait failed:', err));
    }

    // ============================================================================
    // PUBLIC API
    // ============================================================================
        return {
        initialize,
    refreshReactionDisplay,
    refreshLikeDisplay,
    getPostsContainer,
    isValidPost,
    fixBrokenWeservImages,
    transformContentHtml: transformContentHtmlString,
    postProcessPreviewContent,
        attachProfileTip: function (element, data) {
            if (!element || !data) return;
            var hovercardHtml = buildProfileHovercardHtml(data);
            var fallback = 'View profile of ' + (data.username || 'this user');
            applyTip(element, hovercardHtml || fallback, {
                placement: 'right-start',
                interactive: true,
                maxWidth: 300,
                hideOnClick: false
            });
        },
            forceCacheBust: function () {
    _forceBustOnNextFetch = true;
},
        reset: function () {
            convertedPostIds.clear();
            postReactions.clear();
            userDataCache.clear();
            userDataInFlight.clear();
            faviconCache.clear();
            _socialHydrationCache.clear();
            _liteEmbedCache.clear();
            _viewerContextPromise = null;
            currentAbortController?.abort();
            currentAbortController = null;
            conversionInProgress = false;
            conversionPending = false;
            _forceBustOnNextFetch = false;
            isInitialized = false;
            if (eventHandlersController) {
                eventHandlersController.abort();
                eventHandlersController = null;
            }
            if (hashChangeController) {
                hashChangeController.abort();
                hashChangeController = null;
            }
            eventsAttached = false;
            if (tooltipObserver) {
                tooltipObserver.disconnect();
                tooltipObserver = null;
            }
            if (tippyPollTimer) {
                clearInterval(tippyPollTimer);
                tippyPollTimer = null;
                tippyReadyCallbacks = [];
            }
            if (_lgWaitTimer) {
                clearTimeout(_lgWaitTimer);
                _lgWaitTimer = null;
                _lgWaitStartedAt = 0;
            }
            if (_lgInitTimer) {
                clearTimeout(_lgInitTimer);
                _lgInitTimer = null;
                _lgInitStartedAt = 0;
            }
            if (activePopup) {
                activePopup.remove();
                activePopup = null;
                document.removeEventListener('click', activePopupClickHandler);
            }
            if (_relativeTimeTicker) {
                clearInterval(_relativeTimeTicker);
                _relativeTimeTicker = null;
            }
        },
        CONFIG
    };
})();

if (typeof window !== 'undefined') {
    window.ForumPostsModule = ForumPostsModule;
    window.dispatchEvent(new CustomEvent('posts-module-ready'));
    if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('posts-module-ready');
        try { performance.measure('posts-module-load-time', 'posts-module-start', 'posts-module-ready'); } catch (e) {}
    }
}

// ---- Global fix after page load and also when DOM is ready ----
(function() {
    function runFix() {
        if (window.ForumPostsModule && typeof window.ForumPostsModule.fixBrokenWeservImages === 'function') {
            setTimeout(window.ForumPostsModule.fixBrokenWeservImages, 100);
        }
    }
    if (document.readyState === 'complete') {
        runFix();
    } else {
        window.addEventListener('load', runFix);
    }
})()
