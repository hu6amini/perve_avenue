/**
 * EditorModule - Modern Tiptap-based WYSIWYG Editor for ForumCommunity / ForumFree
 * Handles full post/topic creation, inline fast-edit, fast-reply, quote interception,
 * bidirectional legacy HTML/BBCode synchronization, media uploads, link previews,
 * mentions, spoilers, NSFW tags, and Twemoji integration.
 */
const EditorModule = (function (ForumUtils, ForumEventBus) {
    'use strict';

    const CONFIG = {
        uploadWorkerUrl: 'https://ff-image-upload.workers.dev/upload',
        ogWorkerUrl: 'https://ff-og-preview.workers.dev/?url=',
        twemojiBase: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/',
        maxUploadBytes: 32 * 1024 * 1024, // 32 MB
        maxMessageLength: 65000,
        ogFetchTimeout: 6000,
        syncDebounceMs: 250,
        previewDebounceMs: 400
    };

    const UPLOAD_WORKER_URL = CONFIG.uploadWorkerUrl;
    const OG_WORKER_URL = CONFIG.ogWorkerUrl;
    const TWEMOJI_BASE = CONFIG.twemojiBase;
    const MAX_UPLOAD_BYTES = CONFIG.maxUploadBytes;
    const MAX_MESSAGE_LENGTH = CONFIG.maxMessageLength;
    const OG_FETCH_TIMEOUT = CONFIG.ogFetchTimeout;

    const ASCII_EMOTICON_MAP = {
        ':)': '1f642', ':-)': '1f642',
        ':(': '1f641', ':-(': '1f641',
        ':D': '1f600', ':-D': '1f600',
        ';)': '1f609', ';-)': '1f609',
        ':P': '1f61b', ':-P': '1f61b', ':p': '1f61b', ':-p': '1f61b',
        ':O': '1f62e', ':-O': '1f62e', ':o': '1f62e', ':-o': '1f62e',
        ':*': '1f618', ':-*': '1f618',
        '<3': '2764', '</3': '1f494',
        ':/': '1f615', ':-/': '1f615',
        ':|': '1f610', ':-|': '1f610',
        ':\'(': '1f622', 'B)': '1f60e', 'B-)': '1f60e',
        'XD': '1f606', 'xD': '1f606',
        '>:(': '1f620', '>:-(': '1f620'
    };

    const EMOJI_NAME_MAP = {
        smile: '😊', grin: '😁', joy: '😂', rofl: '🤣', wink: '😉',
        blush: '😊', heart_eyes: '😍', kissing_heart: '😘', thinking: '🤔',
        neutral_face: '😐', expressionless: '😑', unamused: '😒', sweat_smile: '😅',
        pensive: '😔', confused: '😕', confounded: '😖', disappointed: '😞',
        worried: '😟', angry: '😠', rage: '😡', cry: '😢', sob: '😭',
        scream: '😱', astonished: '😲', flushed: '😳', sleeping: '😴',
        mask: '😷', sunglasses: '😎', nerd: '🤓', smirk: '😏',
        thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎',
        clap: '👏', wave: '👋', ok_hand: '👌', pray: '🙏', muscle: '💪',
        heart: '❤️', broken_heart: '💔', fire: '🔥', star: '⭐', sparkles: '✨',
        tada: '🎉', check: '✅', x: '❌', warning: '⚠️', question: '❓',
        exclamation: '❗', eyes: '👀', hundred: '💯', rocket: '🚀', poop: '💩'
    };

    const EMOJI_CATEGORIES = [
        { id: 'recent', icon: 'fa-clock', label: 'Recent', emojis: [] },
        { id: 'smileys', icon: 'fa-face-smile', label: 'Smileys', emojis: ['😀','😁','😂','🤣','😃','😄','😅','😆','😉','😊','😋','😎','😍','😘','🥰','😗','😙','😚','🙂','🤗','🤩','🤔','🤨','😐','😑','😶','🙄','😏','😣','😥','😮','🤐','😯','😪','😫','🥱','😴','😌','😛','😜','😝','🤤','😒','😓','😔','😕','🙃','🤑','😲','☹️','🙁','😖','😞','😟','😤','😢','😭','😦','😧','😨','😩','🤯','😬','😰','😱','🥵','🥶','😳','🤪','😵','🥴','😠','😡','🤬','😷','🤒','🤕','🤢','🤮','🤧','😇','🥳','🥺','🤠','🤡','🤥','🤫','🤭','🧐','🤓'] },
        { id: 'gestures', icon: 'fa-hands-clapping', label: 'Gestures', emojis: ['👍','👎','👊','✊','🤛','🤜','🤞','✌️','🤟','🤘','👌','🤏','👈','👉','👆','👇','☝️','✋','🤚','🖐️','🖖','👋','🤙','💪','🙏','👏','🙌','👐','🤲','🤝','✍️','💅','🤳'] },
        { id: 'hearts', icon: 'fa-heart', label: 'Symbols & Hearts', emojis: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','🔥','✨','⭐','🌟','💫','💥','💢','💦','💨','🎉','🎊','💯','✅','❌','⚠️','❓','❗','💤','💬','💭'] }
    ];

    let isInitialized = false;
    let _boundHandlers = [];
    let _observerIds = [];
    let _dropdownBackdrop = null;
    let _quoteQueue = Promise.resolve();
    const _activeFastEdits = new Map();
    const _uploadRegistryLocal = new Map();

    // --- Utility Helpers ---

    function addGlobalListener(el, type, handler, opts) {
        el.addEventListener(type, handler, opts);
        _boundHandlers.push({ el, type, handler, opts });
    }

    function escapeHtml(str) {
        if (str == null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function decodeHtmlEntities(str) {
        if (!str || typeof str !== 'string') return '';
        const txt = document.createElement('textarea');
        txt.innerHTML = str;
        return txt.value;
    }

    function formatBytes(bytes) {
        if (!bytes || bytes <= 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    function emojiToCodePoint(emoji) {
        const pts = [];
        for (const ch of emoji) {
            const cp = ch.codePointAt(0);
            if (cp !== 0xfe0f) pts.push(cp.toString(16));
        }
        return pts.join('-');
    }

    function getEmojiRecents() {
        try {
            return JSON.parse(localStorage.getItem('ff_recent_emojis') || '[]');
        } catch (e) {
            return [];
        }
    }

    function pushEmojiRecent(emoji) {
        try {
            let list = getEmojiRecents().filter(e => e !== emoji);
            list.unshift(emoji);
            if (list.length > 24) list = list.slice(0, 24);
            localStorage.setItem('ff_recent_emojis', JSON.stringify(list));
        } catch (e) {}
    }

    function isImageUrl(url) {
        return /\.(jpe?g|png|gif|webp|avif|svg|bmp)(\?.*)?$/i.test(url);
    }

    function parseYouTubeUrl(url) {
        try {
            const u = new URL(url);
            let videoid = null;
            if (u.hostname.includes('youtu.be')) {
                videoid = u.pathname.slice(1).split('/')[0];
            } else if (u.hostname.includes('youtube.com') || u.hostname.includes('youtube-nocookie.com')) {
                if (u.pathname.startsWith('/embed/')) videoid = u.pathname.split('/')[2];
                else if (u.pathname.startsWith('/shorts/')) videoid = u.pathname.split('/')[2];
                else if (u.pathname.startsWith('/v/')) videoid = u.pathname.split('/')[2];
                else videoid = u.searchParams.get('v');
            }
            if (!videoid || !/^[a-zA-Z0-9_-]{11}$/.test(videoid)) return null;
            const start = u.searchParams.get('t') || u.searchParams.get('start') || null;
            const end = u.searchParams.get('end') || null;
            return { videoid, start: start ? parseInt(start, 10) : null, end: end ? parseInt(end, 10) : null };
        } catch (e) {
            return null;
        }
    }

    function parseVimeoUrl(url) {
        try {
            const u = new URL(url);
            if (!u.hostname.includes('vimeo.com')) return null;
            const m = u.pathname.match(/\/(?:video\/)?(\d+)/);
            if (!m) return null;
            let start = null;
            if (u.hash && u.hash.startsWith('#t=')) {
                start = parseInt(u.hash.slice(3), 10) || null;
            }
            return { videoid: m[1], start };
        } catch (e) {
            return null;
        }
    }

    function fetchWithTimeout(url, opts, timeout) {
        const ctrl = new AbortController();
        const id = setTimeout(() => ctrl.abort(), timeout);
        return fetch(url, Object.assign({}, opts, { signal: ctrl.signal }))
            .finally(() => clearTimeout(id));
    }

    async function fetchHtmlDecoded(url, opts) {
        const resp = await fetch(url, opts);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const buf = await resp.arrayBuffer();
        const ct = resp.headers.get('Content-Type') || '';
        const m = ct.match(/charset=([^\s;]+)/i);
        const charset = (m ? m[1] : 'windows-1252').toLowerCase();
        let text;
        try {
            text = new TextDecoder(charset).decode(buf);
        } catch (e) {
            text = new TextDecoder('windows-1252').decode(buf);
        }
        return { text, charset };
    }

    function buildFormBody(pairs, charset) {
        const isUtf8 = charset && charset.includes('utf-8');
        return pairs.map(([k, v]) => {
            if (isUtf8) {
                return encodeURIComponent(k) + '=' + encodeURIComponent(v);
            }
            // Fallback encoding for legacy ISO-8859-1 / Windows-1252 endpoints
            const enc = (str) => encodeURIComponent(str).replace(/%20/g, '+');
            return enc(k) + '=' + enc(v);
        }).join('&');
    }

    function readLocalImageSize(file) {
        return new Promise((resolve) => {
            if (!file || !file.type || !file.type.startsWith('image/')) {
                resolve(null);
                return;
            }
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = function () {
                const w = this.naturalWidth;
                const h = this.naturalHeight;
                URL.revokeObjectURL(url);
                resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
            };
            img.onerror = function () {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    }

    function getInitialFromName(name) {
        const clean = (name || '?').trim();
        return clean ? clean.charAt(0).toUpperCase() : '?';
    }

    function getColorFromNickname(name, id) {
        if (ForumUtils && typeof ForumUtils.getColorFromNickname === 'function') {
            return ForumUtils.getColorFromNickname(name, id);
        }
        const palette = ['10b981', '3b82f6', '8b5cf6', 'ec4899', 'f59e0b', '06b6d4', '6366f1'];
        let hash = 0;
        const seed = String(name || '') + String(id || '');
        for (let i = 0; i < seed.length; i++) {
            hash = seed.charCodeAt(i) + ((hash << 5) - hash);
        }
        return palette[Math.abs(hash) % palette.length];
    }

    function shouldUseInitialAvatar(url) {
        if (!url) return true;
        return /noavatar|default_avatar|blank\.gif|spacer\.gif/i.test(url);
    }

    function optimizeAvatarUrl(url, w, h) {
        if (!url || url.startsWith('data:')) return url;
        return 'https://images.weserv.nl/?url=' + encodeURIComponent(url) + '&w=' + w + '&h=' + h + '&fit=cover&output=webp';
    }

    // --- Legacy <-> Tiptap HTML Conversion ---

    function ensureTrailingParagraphInHtml(html) {
        if (!html || !html.trim()) return '<p></p>';
        const trimmed = html.trim();
        if (/<(div|blockquote|pre|ul|ol|hr|lite-youtube|lite-vimeo)[^>]*>\s*$/i.test(trimmed)) {
            return trimmed + '<p></p>';
        }
        return trimmed;
    }

    function editorContentIsEmpty(html) {
        if (!html) return true;
        const tmp = document.createElement('div');
        tmp.innerHTML = html;
        if (tmp.querySelector('img, lite-youtube, lite-vimeo, hr, span[data-type="link-preview"], .ff-upload-placeholder-marker')) {
            return false;
        }
        return tmp.textContent.replace(/[\s\u200B-\u200D\uFEFF]/g, '') === '';
    }

    function countNonEmptyContainers(doc) {
        let count = 0;
        doc.descendants((node) => {
            if ((node.type.name === 'blockquote' || node.type.name === 'spoiler') && node.textContent.trim().length > 0) {
                count++;
            }
        });
        return count;
    }

    function legacyToHtml(raw) {
        if (!raw || !raw.trim()) return '<p></p>';
        let s = raw;

        // Normalize line endings
        s = s.replace(/\r\n/g, '\n');

        // Convert [QUOTE=author,date,url] or [QUOTE=author] or [QUOTE]
        s = s.replace(/\[QUOTE(?:=([^\]]*))?\]/gi, (_, meta) => {
            if (!meta) return '<blockquote><p>';
            const parts = meta.split(',').map(p => p.trim());
            const author = parts[0] ? ` data-author="${escapeHtml(parts[0])}"` : '';
            const ts = parts[1] ? ` data-timestamp="${escapeHtml(parts[1])}"` : '';
            const url = parts[2] ? ` data-url="${escapeHtml(parts[2])}"` : '';
            return `<blockquote${author}${ts}${url}><p>`;
        });
        s = s.replace(/\[\/QUOTE\]/gi, '</p></blockquote><p>');

        // Convert [SPOILER=title] or [SPOILER]
        s = s.replace(/\[SPOILER(?:=([^\]]*))?\]/gi, (_, title) => {
            const attr = title ? ` data-title="${escapeHtml(title.trim())}"` : '';
            return `<div class="spoiler"${attr}><p>`;
        });
        s = s.replace(/\[\/SPOILER\]/gi, '</p></div><p>');

        // Convert [CODE=lang] or [CODE]
        s = s.replace(/\[CODE(?:=([^\]]*))?\]([\s\S]*?)\[\/CODE\]/gi, (_, lang, code) => {
            const attr = lang ? ` data-language="${escapeHtml(lang.trim())}"` : '';
            return `<pre${attr}><code>${escapeHtml(code.replace(/^\n+|\n+$/g, ''))}</code></pre><p>`;
        });

        // Inline formatting BBCode
        s = s.replace(/\[B\]([\s\S]*?)\[\/B\]/gi, '<strong>$1</strong>');
        s = s.replace(/\[I\]([\s\S]*?)\[\/I\]/gi, '<em>$1</em>');
        s = s.replace(/\[U\]([\s\S]*?)\[\/U\]/gi, '<u>$1</u>');
        s = s.replace(/\[S\]([\s\S]*?)\[\/S\]/gi, '<s>$1</s>');
        s = s.replace(/\[NSFW\]([\s\S]*?)\[\/NSFW\]/gi, '<span class="ff-nsfw">$1</span>');

        // Links & Images
        s = s.replace(/\[URL=([^\]]+)\]([\s\S]*?)\[\/URL\]/gi, '<a href="$1" target="_blank" rel="noopener noreferrer">$2</a>');
        s = s.replace(/\[URL\]([\s\S]*?)\[\/URL\]/gi, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
        s = s.replace(/\[IMG(?:=([^\]]*))?\]([\s\S]*?)\[\/IMG\]/gi, (_, opts, src) => {
            const cleanSrc = src.trim();
            let extra = '';
            if (opts && /nsfw/i.test(opts)) extra += ' data-nsfw="true"';
            return `<img src="${escapeHtml(cleanSrc)}" alt="image" loading="lazy" decoding="async"${extra}>`;
        });

        // Mentions @[username](uid) or [USER=uid]username[/USER]
        s = s.replace(/\[USER=(\d+)\]([\s\S]*?)\[\/USER\]/gi, (_, uid, name) => {
            return `<mark data-uid="${escapeHtml(uid)}" data-username="${escapeHtml(name.trim())}">${escapeHtml(name.trim())}</mark>`;
        });

        // Convert remaining newlines to paragraph breaks if not already HTML blocks
        if (!/<(p|div|blockquote|pre|ul|ol|h[1-6])\b/i.test(s)) {
            s = s.split(/\n{2,}/).map(para => `<p>${para.replace(/\n/g, '<br>')}</p>`).join('');
        } else {
            s = s.replace(/\n/g, '<br>');
        }

        return ensureTrailingParagraphInHtml(s);
    }

    async function legacyToHtmlAsync(raw) {
        return legacyToHtml(raw);
    }

    function htmlToLegacy(html) {
        if (!html) return '';
        const root = document.createElement('div');
        root.innerHTML = html;

        // Clean empty trailing paragraphs
        while (root.lastElementChild && root.lastElementChild.tagName === 'P' && !root.lastElementChild.textContent.trim() && !root.lastElementChild.querySelector('img, lite-youtube, lite-vimeo, span[data-type="link-preview"]')) {
            root.lastElementChild.remove();
        }

        function serializeNode(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                return node.nodeValue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return '';

            const tag = node.tagName.toLowerCase();
            const children = Array.from(node.childNodes).map(serializeNode).join('');

            if (tag === 'br') return '\n';
            if (tag === 'p') return children + '\n\n';
            if (tag === 'strong' || tag === 'b') return `[B]${children}[/B]`;
            if (tag === 'em' || tag === 'i') return `[I]${children}[/I]`;
            if (tag === 'u') return `[U]${children}[/U]`;
            if (tag === 's' || tag === 'del' || tag === 'strike') return `[S]${children}[/S]`;

            if (tag === 'h1') return `[SIZE=6][B]${children}[/B][/SIZE]\n\n`;
            if (tag === 'h2') return `[SIZE=5][B]${children}[/B][/SIZE]\n\n`;
            if (tag === 'h3') return `[SIZE=4][B]${children}[/B][/SIZE]\n\n`;

            if (tag === 'span') {
                if (node.classList.contains('ff-nsfw')) return `[NSFW]${children}[/NSFW]`;
                const color = node.getAttribute('data-color');
                if (color) return `<span class="text-${color}" data-color="${color}">${children}</span>`;
                if (node.getAttribute('data-type') === 'link-preview') {
                    const href = node.getAttribute('data-href');
                    if (node.classList.contains('link-preview-simple')) {
                        return href ? `[URL]${href}[/URL]` : children;
                    }
                    return node.outerHTML;
                }
                return children;
            }

            if (tag === 'mark') {
                const uid = node.getAttribute('data-uid');
                const uname = node.getAttribute('data-username') || children;
                if (uid) return `[USER=${uid}]${uname}[/USER]`;
                return node.outerHTML;
            }

            if (tag === 'a') {
                const href = node.getAttribute('href') || '';
                if (!href) return children;
                if (href === children.trim()) return `[URL]${href}[/URL]`;
                return `[URL=${href}]${children}[/URL]`;
            }

            if (tag === 'img') {
                if (node.classList.contains('twemoji')) {
                    return node.getAttribute('alt') || '';
                }
                const src = node.getAttribute('src') || '';
                if (!src) return '';
                const isNsfw = node.getAttribute('data-nsfw') === 'true';
                const size = node.getAttribute('data-size');
                if (isNsfw || size) {
                    return node.outerHTML;
                }
                return `[IMG]${src}[/IMG]`;
            }

            if (tag === 'blockquote') {
                const author = node.getAttribute('data-author');
                const ts = node.getAttribute('data-timestamp');
                const url = node.getAttribute('data-url');
                const meta = [author, ts, url].filter(Boolean).join(',');
                const open = meta ? `[QUOTE=${meta}]` : '[QUOTE]';
                return `${open}${children.trim()}[/QUOTE]\n\n`;
            }

            if (tag === 'div') {
                if (node.classList.contains('spoiler')) {
                    const title = node.getAttribute('data-title');
                    const open = title ? `[SPOILER=${title}]` : '[SPOILER]';
                    return `${open}${children.trim()}[/SPOILER]\n\n`;
                }
                if (node.classList.contains('lite-embed-wrapper')) {
                    return node.outerHTML + '\n\n';
                }
                return children + '\n';
            }

            if (tag === 'pre') {
                const codeEl = node.querySelector('code');
                const rawCode = codeEl ? codeEl.textContent : node.textContent;
                const lang = node.getAttribute('data-language');
                const open = lang ? `[CODE=${lang}]` : '[CODE]';
                return `${open}\n${rawCode}\n[/CODE]\n\n`;
            }

            if (tag === 'code') {
                return `[FONT=monospace]${children}[/FONT]`;
            }

            if (tag === 'ul') {
                return `[LIST]\n${children}[/LIST]\n\n`;
            }
            if (tag === 'ol') {
                return `[LIST=1]\n${children}[/LIST]\n\n`;
            }
            if (tag === 'li') {
                return `[*]${children.trim()}\n`;
            }

            if (tag === 'hr') {
                return '[HR]\n\n';
            }

            return children;
        }

        let output = Array.from(root.childNodes).map(serializeNode).join('');
        output = output.replace(/\n{3,}/g, '\n\n').trim();

        // Wrap inline hashtags on body#send if needed
        if (document.body && document.body.id === 'send') {
            output = output.replace(/(^|\s)(#[a-zA-Z0-9_]{2,30})(?=$|\s|[.,!?;:])/g, '$1<mark class="ht-entity">$2</mark>');
        }

        return output;
    }

    // --- Mention Search ---

    async function searchMentions(query) {
        const q = (query || '').trim();
        const cached = [];
        // Collect participants already visible in the topic DOM
        document.querySelectorAll('.modern-post-card[data-author-id]').forEach(card => {
            const id = card.getAttribute('data-author-id');
            const name = card.getAttribute('data-author-name');
            const avatar = card.getAttribute('data-author-avatar') || '';
            if (id && name && !cached.some(u => String(u.id) === String(id))) {
                cached.push({ id, name, avatar });
            }
        });

        if (!q) return cached.slice(0, 8);
        const lower = q.toLowerCase();
        const localMatches = cached.filter(u => u.name.toLowerCase().includes(lower));
        if (localMatches.length >= 5) return localMatches.slice(0, 8);

        try {
            const resp = await fetch('/?act=Members&name_box=begins&name=' + encodeURIComponent(q), { credentials: 'include' });
            if (resp.ok) {
                const html = await resp.text();
                const doc = new DOMParser().parseFromString(html, 'text/html');
                doc.querySelectorAll('a[href*="?MID="]').forEach(a => {
                    const m = a.getAttribute('href').match(/MID=(\d+)/);
                    const name = a.textContent.trim();
                    if (m && name && !localMatches.some(u => String(u.id) === m[1])) {
                        localMatches.push({ id: m[1], name, avatar: '' });
                    }
                });
            }
        } catch (e) {}

        return localMatches.slice(0, 8);
    }

    // --- Modals & Popovers ---

    function makeModalShell(maxWidth) {
        const overlay = document.createElement('div');
        overlay.className = 'modern-modal-overlay';
        const box = document.createElement('div');
        box.className = 'modern-modal-box';
        if (maxWidth) box.style.maxWidth = maxWidth + 'px';
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) overlay.remove();
        });
        return { overlay, box };
    }

    function showInputModal(title, placeholder, iconClass, onConfirm, editor) {
        const m = makeModalShell(420);
        m.box.innerHTML =
            `<h3 style="margin:0 0 var(--space-sm) 0;display:flex;align-items:center;gap:8px;">` +
                `<i class="fa-regular ${escapeHtml(iconClass || 'fa-link')}"></i> ${escapeHtml(title)}` +
            `</h3>` +
            `<input type="text" class="modern-input" placeholder="${escapeHtml(placeholder || '')}" style="width:100%;margin-bottom:var(--space-md);">` +
            `<div style="display:flex;gap:var(--space-sm);justify-content:flex-end;">` +
                `<button type="button" class="modern-btn modern-btn-secondary" data-act="cancel">Cancel</button>` +
                `<button type="button" class="modern-btn modern-btn-primary" data-act="ok">Insert</button>` +
            `</div>`;
        const inp = m.box.querySelector('input');
        function close() {
            m.overlay.remove();
            if (editor && !editor.isDestroyed) editor.commands.focus();
        }
        function submit() {
            const val = inp.value.trim();
            if (!val) return;
            close();
            onConfirm(val);
        }
        m.box.querySelector('[data-act="cancel"]').onclick = close;
        m.box.querySelector('[data-act="ok"]').onclick = submit;
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); submit(); }
            if (e.key === 'Escape') { e.preventDefault(); close(); }
        });
        setTimeout(() => inp.focus(), 10);
    }

    function showImageEditModal(currentAlt, currentSize, onSave, editor) {
        const m = makeModalShell(400);
        m.box.innerHTML =
            `<h3 style="margin:0 0 var(--space-sm) 0;"><i class="fa-regular fa-image"></i> Image Settings</h3>` +
            `<label style="display:block;font-size:var(--text-xs);color:var(--text-secondary);margin-bottom:4px;">Alt description</label>` +
            `<input type="text" id="img-alt-inp" class="modern-input" value="${escapeHtml(currentAlt)}" placeholder="Describe image…" style="width:100%;margin-bottom:var(--space-sm);">` +
            `<label style="display:block;font-size:var(--text-xs);color:var(--text-secondary);margin-bottom:4px;">Display size</label>` +
            `<select id="img-size-sel" class="modern-input" style="width:100%;margin-bottom:var(--space-md);">` +
                `<option value="" ${!currentSize ? 'selected' : ''}>Original / Auto</option>` +
                `<option value="small" ${currentSize === 'small' ? 'selected' : ''}>Small (25%)</option>` +
                `<option value="medium" ${currentSize === 'medium' ? 'selected' : ''}>Medium (50%)</option>` +
                `<option value="large" ${currentSize === 'large' ? 'selected' : ''}>Large (75%)</option>` +
                `<option value="full" ${currentSize === 'full' ? 'selected' : ''}>Full width (100%)</option>` +
            `</select>` +
            `<div style="display:flex;gap:var(--space-sm);justify-content:flex-end;">` +
                `<button type="button" class="modern-btn modern-btn-secondary" data-act="cancel">Cancel</button>` +
                `<button type="button" class="modern-btn modern-btn-primary" data-act="save">Apply</button>` +
            `</div>`;
        function close() {
            m.overlay.remove();
            if (editor && !editor.isDestroyed) editor.commands.focus();
        }
        m.box.querySelector('[data-act="cancel"]').onclick = close;
        m.box.querySelector('[data-act="save"]').onclick = () => {
            const alt = m.box.querySelector('#img-alt-inp').value.trim();
            const size = m.box.querySelector('#img-size-sel').value;
            close();
            onSave(alt, size);
        };
    }

    function showSpoilerTitleModal(currentTitle, onSave, editor) {
        const m = makeModalShell(380);
        m.box.innerHTML =
            `<h3 style="margin:0 0 var(--space-sm) 0;"><i class="fa-regular fa-eye-slash"></i> Spoiler Title</h3>` +
            `<input type="text" class="modern-input" value="${escapeHtml(currentTitle)}" placeholder="Spoiler (leave blank for default)" style="width:100%;margin-bottom:var(--space-md);">` +
            `<div style="display:flex;gap:var(--space-sm);justify-content:flex-end;">` +
                `<button type="button" class="modern-btn modern-btn-secondary" data-act="cancel">Cancel</button>` +
                `<button type="button" class="modern-btn modern-btn-primary" data-act="save">Save</button>` +
            `</div>`;
        const inp = m.box.querySelector('input');
        function close() {
            m.overlay.remove();
            if (editor && !editor.isDestroyed) editor.commands.focus();
        }
        function submit() {
            const val = inp.value.trim();
            close();
            onSave(val);
        }
        m.box.querySelector('[data-act="cancel"]').onclick = close;
        m.box.querySelector('[data-act="save"]').onclick = submit;
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); submit(); }
            if (e.key === 'Escape') { e.preventDefault(); close(); }
        });
        setTimeout(() => inp.focus(), 10);
    }

    // --- Topic Meta Section (Title, Subtitle/Description, Auto-Cover Sync) ---

    function buildTopicMetaSection({ legacyForm, mode }) {
        const legacyTitle = legacyForm.querySelector('#TopicTitle');
        const legacyDesc = legacyForm.querySelector('#TopicDesc');

        const wrap = document.createElement('div');
        wrap.className = 'modern-topic-meta';
        wrap.innerHTML =
            `<div class="modern-meta-field">` +
                `<input type="text" class="modern-input modern-topic-title-input" placeholder="Topic title…" maxlength="120" value="${escapeHtml(legacyTitle ? legacyTitle.value : '')}">` +
            `</div>` +
            `<div class="modern-meta-field">` +
                `<input type="text" class="modern-input modern-topic-desc-input" placeholder="Subtitle / Cover image URL (optional)…" maxlength="250" value="${escapeHtml(legacyDesc ? legacyDesc.value : '')}">` +
            `</div>`;

        const titleInp = wrap.querySelector('.modern-topic-title-input');
        const descInp = wrap.querySelector('.modern-topic-desc-input');
        let userEditedDesc = !!(legacyDesc && legacyDesc.value.trim());
        let attachedEditor = null;
        let sendStateUpdater = null;

        titleInp.addEventListener('input', () => {
            if (legacyTitle) legacyTitle.value = titleInp.value;
            if (sendStateUpdater) sendStateUpdater();
        });

        descInp.addEventListener('input', () => {
            userEditedDesc = descInp.value.trim().length > 0;
            if (legacyDesc) legacyDesc.value = descInp.value;
        });

        function syncFirstImageToDesc() {
            if (userEditedDesc || !attachedEditor || attachedEditor.isDestroyed) return;
            let firstImgSrc = '';
            attachedEditor.state.doc.descendants((node) => {
                if (node.type.name === 'image' && node.attrs.src && !node.attrs.nsfw) {
                    firstImgSrc = node.attrs.src;
                    return false;
                }
                return true;
            });
            if (firstImgSrc && descInp.value !== firstImgSrc) {
                descInp.value = firstImgSrc;
                if (legacyDesc) legacyDesc.value = firstImgSrc;
            }
        }

        return {
            element: wrap,
            attachEditor(ed) { attachedEditor = ed; },
            setSendStateUpdater(fn) { sendStateUpdater = fn; },
            onEditorUpdate() { syncFirstImageToDesc(); },
            isReady() { return titleInp.value.trim().length > 0; },
            validate() {
                if (!titleInp.value.trim()) {
                    showToast('Please enter a topic title', 'error');
                    titleInp.focus();
                    return false;
                }
                return true;
            },
            flush() {
                syncFirstImageToDesc();
                if (legacyTitle) legacyTitle.value = titleInp.value.trim();
                if (legacyDesc) legacyDesc.value = descInp.value.trim();
            }
        };
    }

    // --- Tiptap Loader ---

    async function loadTiptapBundle() {
        if (window.__TiptapBundle) return window.__TiptapBundle;
        const [
            core,
            pmState,
            pmView,
            starterKit,
            underline,
            image,
            link,
            blockquote,
            codeBlockLowlight,
            lowlightPkg,
            placeholder,
            characterCount,
            typography,
            mention
        ] = await Promise.all([
            import('https://esm.sh/@tiptap/core@2.11.5'),
            import('https://esm.sh/@tiptap/pm@2.11.5/state'),
            import('https://esm.sh/@tiptap/pm@2.11.5/view'),
            import('https://esm.sh/@tiptap/starter-kit@2.11.5'),
            import('https://esm.sh/@tiptap/extension-underline@2.11.5'),
            import('https://esm.sh/@tiptap/extension-image@2.11.5'),
            import('https://esm.sh/@tiptap/extension-link@2.11.5'),
            import('https://esm.sh/@tiptap/extension-blockquote@2.11.5'),
            import('https://esm.sh/@tiptap/extension-code-block-lowlight@2.11.5'),
            import('https://esm.sh/lowlight@3.1.0'),
            import('https://esm.sh/@tiptap/extension-placeholder@2.11.5'),
            import('https://esm.sh/@tiptap/extension-character-count@2.11.5'),
            import('https://esm.sh/@tiptap/extension-typography@2.11.5'),
            import('https://esm.sh/@tiptap/extension-mention@2.11.5')
        ]);

        const lowlight = lowlightPkg.createLowlight(lowlightPkg.common);
        window.__TiptapBundle = {
            Editor: core.Editor,
            Node: core.Node,
            Mark: core.Mark,
            Extension: core.Extension,
            InputRule: core.InputRule,
            Plugin: pmState.Plugin,
            PluginKey: pmState.PluginKey,
            TextSelection: pmState.TextSelection,
            NodeSelection: pmState.NodeSelection,
            Decoration: pmView.Decoration,
            DecorationSet: pmView.DecorationSet,
            StarterKit: starterKit.default,
            Underline: underline.default,
            BaseImage: image.default,
            Link: link.default,
            Blockquote: blockquote.default,
            CodeBlockLowlight: codeBlockLowlight.default,
            lowlight,
            Placeholder: placeholder.default,
            CharacterCount: characterCount.default,
            Typography: typography.default,
            Mention: mention.default
        };
        return window.__TiptapBundle;
    }

    // --- Core Editor Builder ---

    async function buildEditorInto(host, opts) {
        opts = opts || {};
        const {
            Editor, Node, Mark, Extension, InputRule,
            Plugin, PluginKey, TextSelection, NodeSelection,
            Decoration, DecorationSet,
            StarterKit, Underline, BaseImage, Link, Blockquote,
            CodeBlockLowlight, lowlight, Placeholder, CharacterCount,
            Typography, Mention
        } = await loadTiptapBundle();

        const editorRef = { current: null };
        let _baselineHtml = '';
        let _syncTimer = null;
        let livePreviewTimer = null;
        let _rebuildCount = 0;

        host.innerHTML = '';

        // Header (Author info or Dock bar)
        if (!opts.hideHeader) {
            const headerEl = document.createElement('div');
            headerEl.className = 'modern-editor-header';
            const userNick = (document.querySelector('.m_nick, .nick a')?.textContent || 'Member').trim();
            headerEl.innerHTML =
                `<span class="modern-editor-label">${escapeHtml(opts.headerLabel || 'Posting as:')}</span>` +
                `<span class="modern-editor-author">${escapeHtml(userNick)}</span>`;
            host.appendChild(headerEl);
        }

        // Topic Meta Section (if creating/editing a topic)
        if (opts.metaSection && opts.metaSection.element) {
            host.appendChild(opts.metaSection.element);
        }

        // Toolbar Construction
        const toolbar = document.createElement('div');
        toolbar.className = 'modern-editor-toolbar';
        toolbar.setAttribute('role', 'toolbar');

        function makeBtn(icon, title, extraClass) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'modern-toolbar-btn' + (extraClass ? ' ' + extraClass : '');
            b.title = title;
            b.setAttribute('aria-label', title);
            b.innerHTML = `<i class="fa-regular ${icon}" aria-hidden="true"></i>`;
            toolbar.appendChild(b);
            return b;
        }

        function makeSep() {
            const s = document.createElement('span');
            s.className = 'modern-toolbar-sep';
            toolbar.appendChild(s);
        }

        function makeDropdown(triggerBtn, itemsHtml) {
            const menu = document.createElement('div');
            menu.className = 'modern-toolbar-dropdown';
            menu.style.display = 'none';
            menu.innerHTML = itemsHtml;
            document.body.appendChild(menu);

            triggerBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isOpen = menu.style.display === 'block';
                document.querySelectorAll('.modern-toolbar-dropdown').forEach(d => { d.style.display = 'none'; });
                if (!isOpen) {
                    const r = triggerBtn.getBoundingClientRect();
                    menu.style.left = Math.min(r.left, window.innerWidth - 200) + 'px';
                    menu.style.top = (r.bottom + 4) + 'px';
                    menu.style.display = 'block';
                }
            });

            addGlobalListener(document, 'click', (e) => {
                if (!menu.contains(e.target) && e.target !== triggerBtn) {
                    menu.style.display = 'none';
                }
            });

            return menu;
        }

        function closeMenu(btn, menu) {
            menu.style.display = 'none';
        }

        const undoBtn = makeBtn('fa-rotate-left', 'Undo');
        const redoBtn = makeBtn('fa-rotate-right', 'Redo');
        makeSep();

        const headBtn = makeBtn('fa-heading', 'Headings');
        const headMenu = makeDropdown(headBtn,
            '<button type="button" data-level="1">Heading 1</button>' +
            '<button type="button" data-level="2">Heading 2</button>' +
            '<button type="button" data-level="3">Heading 3</button>' +
            '<button type="button" data-level="0">Normal text</button>'
        );
        headMenu.querySelectorAll('button').forEach(b => {
            b.onclick = () => {
                const lvl = parseInt(b.getAttribute('data-level'), 10);
                exec(() => {
                    if (lvl === 0) editorRef.current.chain().focus().setParagraph().run();
                    else editorRef.current.chain().focus().toggleHeading({ level: lvl }).run();
                });
                closeMenu(headBtn, headMenu);
            };
        });

        const boldBtn = makeBtn('fa-bold', 'Bold (Ctrl+B)');
        const italicBtn = makeBtn('fa-italic', 'Italic (Ctrl+I)');
        const underlineBtn = makeBtn('fa-underline', 'Underline (Ctrl+U)');
        const strikeBtn = makeBtn('fa-strikethrough', 'Strikethrough');

        const colorBtn = makeBtn('fa-palette', 'Text Color');
        const colorMenu = makeDropdown(colorBtn,
            '<button type="button" data-color="primary"><span class="color-dot is-primary"></span> Accent</button>' +
            '<button type="button" data-color="danger"><span class="color-dot is-danger"></span> Red</button>' +
            '<button type="button" data-color="warning"><span class="color-dot is-warning"></span> Amber</button>' +
            '<button type="button" data-color="info"><span class="color-dot is-info"></span> Blue</button>' +
            '<button type="button" data-color=""><span class="color-dot"></span> Default</button>'
        );
        colorMenu.querySelectorAll('button').forEach(b => {
            b.onclick = () => {
                const variant = b.getAttribute('data-color');
                exec(() => {
                    if (!variant) editorRef.current.chain().focus().unsetMark('semanticColor').run();
                    else editorRef.current.chain().focus().setMark('semanticColor', { variant }).run();
                });
                closeMenu(colorBtn, colorMenu);
            };
        });

        makeSep();

        const listBtn = makeBtn('fa-list-ul', 'Lists');
        const listMenu = makeDropdown(listBtn,
            '<button type="button" data-list="bullet"><i class="fa-regular fa-list-ul"></i> Bullet List</button>' +
            '<button type="button" data-list="ordered"><i class="fa-regular fa-list-ol"></i> Numbered List</button>'
        );
        const bulletItem = listMenu.querySelector('[data-list="bullet"]');
        const orderedItem = listMenu.querySelector('[data-list="ordered"]');

        const blockquoteBtn = makeBtn('fa-quote-left', 'Quote');
        const codeBtn = makeBtn('fa-code', 'Inline Code / Code Block');
        const spoilerBtn = makeBtn('fa-eye-slash', 'Spoiler (Ctrl+Shift+S)');
        const nsfwBtn = makeBtn('fa-triangle-exclamation', 'Mark NSFW (Ctrl+Shift+N)');

        makeSep();

        const linkBtn = makeBtn('fa-link', 'Insert Link (Ctrl+K)');
        const imageBtn = makeBtn('fa-image', 'Upload / Insert Image');
        const videoBtn = makeBtn('fa-video', 'Embed YouTube / Vimeo');
        const emojiBtn = makeBtn('fa-face-smile', 'Emoji');

        // Emoji Picker Popover
        const emojiPop = document.createElement('div');
        emojiPop.className = 'modern-emoji-popover';
        emojiPop.style.display = 'none';
        document.body.appendChild(emojiPop);

        function renderEmojiPicker(catId) {
            const cats = EMOJI_CATEGORIES.map(c =>
                c.id === 'recent' ? Object.assign({}, c, { emojis: getEmojiRecents() }) : c
            );
            const active = cats.find(c => c.id === catId) || cats[1];
            const tabsHtml = cats.map(c =>
                `<button type="button" class="emoji-tab${c.id === active.id ? ' is-active' : ''}" data-cat="${c.id}" title="${escapeHtml(c.label)}">` +
                    `<i class="fa-regular ${c.icon}"></i>` +
                `</button>`
            ).join('');
            const gridHtml = active.emojis.length
                ? active.emojis.map(em => {
                    const cp = emojiToCodePoint(em);
                    return `<button type="button" class="emoji-cell" data-emoji="${escapeHtml(em)}">` +
                        `<img src="${TWEMOJI_BASE}${cp}.svg" alt="${escapeHtml(em)}" width="22" height="22" loading="lazy">` +
                    `</button>`;
                }).join('')
                : `<div class="emoji-empty">No recent emojis</div>`;

            emojiPop.innerHTML =
                `<div class="emoji-tabs">${tabsHtml}</div>` +
                `<div class="emoji-grid">${gridHtml}</div>`;

            emojiPop.querySelectorAll('.emoji-tab').forEach(t => {
                t.onclick = (e) => { e.stopPropagation(); renderEmojiPicker(t.getAttribute('data-cat')); };
            });
            emojiPop.querySelectorAll('.emoji-cell').forEach(cell => {
                cell.onclick = (e) => {
                    e.stopPropagation();
                    const em = cell.getAttribute('data-emoji');
                    const cp = emojiToCodePoint(em);
                    exec(() => {
                        editorRef.current.chain().focus().insertContent({
                            type: 'emoji',
                            attrs: { src: TWEMOJI_BASE + cp + '.svg', alt: em, loading: 'lazy', decoding: 'async', width: 24, height: 24 }
                        }).run();
                    });
                    pushEmojiRecent(em);
                    emojiPop.style.display = 'none';
                };
            });
        }

        emojiBtn.onclick = (e) => {
            e.stopPropagation();
            if (emojiPop.style.display === 'block') {
                emojiPop.style.display = 'none';
                return;
            }
            const recents = getEmojiRecents();
            renderEmojiPicker(recents.length ? 'recent' : 'smileys');
            const r = emojiBtn.getBoundingClientRect();
            emojiPop.style.left = Math.min(r.left, window.innerWidth - 290) + 'px';
            emojiPop.style.top = (r.bottom + 4) + 'px';
            emojiPop.style.display = 'block';
        };

        addGlobalListener(document, 'click', (e) => {
            if (!emojiPop.contains(e.target) && e.target !== emojiBtn) {
                emojiPop.style.display = 'none';
            }
        });

        host.appendChild(toolbar);

        // Editor Content Area
        const editorEl = document.createElement('div');
        editorEl.className = 'modern-wysiwyg-wrapper';
        host.appendChild(editorEl);

        // Live Preview Area
        const previewArea = document.createElement('div');
        previewArea.className = 'modern-editor-preview';
        previewArea.style.display = 'none';
        host.appendChild(previewArea);

        // Footer Actions
        const footer = document.createElement('div');
        footer.className = 'modern-editor-footer';

        const leftActions = document.createElement('div');
        leftActions.className = 'modern-footer-left';
        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'modern-btn modern-btn-secondary';
        previewBtn.innerHTML = '<i class="fa-regular fa-eye"></i> Preview';
        leftActions.appendChild(previewBtn);

        const rightActions = document.createElement('div');
        rightActions.className = 'modern-footer-right';

        let cancelBtn = null;
        if (opts.onCancel) {
            cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'modern-btn modern-btn-secondary';
            cancelBtn.textContent = 'Cancel';
            rightActions.appendChild(cancelBtn);
        }

        const submitBtn = document.createElement('button');
        submitBtn.type = 'button';
        submitBtn.className = 'modern-btn modern-btn-primary';
        submitBtn.innerHTML = `<i class="fa-regular fa-paper-plane"></i> ${escapeHtml(opts.submitLabel || 'Submit')}`;
        rightActions.appendChild(submitBtn);

        footer.appendChild(leftActions);
        footer.appendChild(rightActions);
        host.appendChild(footer);

        // --- Helper Actions inside buildEditorInto ---

        function exec(fn) {
            if (!editorRef.current || editorRef.current.isDestroyed) return;
            fn();
        }

        function syncToLegacyNow() {
            if (!editorRef.current || editorRef.current.isDestroyed) return '';
            const legacy = htmlToLegacy(editorRef.current.getHTML());
            if (opts.onSync) {
                try { opts.onSync(legacy); } catch (e) {}
            }
            return legacy;
        }

        function scheduleSync() {
            if (_syncTimer) clearTimeout(_syncTimer);
            _syncTimer = setTimeout(syncToLegacyNow, CONFIG.syncDebounceMs);
        }

        function updateLivePreview() {
            if (!editorRef.current || previewArea.style.display === 'none') return;
            previewArea.innerHTML =
                '<div class="modern-preview-badge">Live Preview</div>' +
                '<div class="post-content">' + editorRef.current.getHTML() + '</div>';
        }

        function scheduleLivePreviewRefresh() {
            if (previewArea.style.display === 'none') return;
            if (livePreviewTimer) clearTimeout(livePreviewTimer);
            livePreviewTimer = setTimeout(updateLivePreview, CONFIG.previewDebounceMs);
        }

        function isDirty() {
            if (!editorRef.current || editorRef.current.isDestroyed) return false;
            return editorRef.current.getHTML() !== _baselineHtml;
        }

        function removeEmptyContainers() {
            const ed = editorRef.current;
            if (!ed || ed.isDestroyed) return;
            const toDelete = [];
            ed.state.doc.descendants((node, pos) => {
                if ((node.type.name === 'blockquote' || node.type.name === 'spoiler') && node.textContent.trim() === '' && node.childCount <= 1) {
                    toDelete.push({ from: pos, to: pos + node.nodeSize });
                }
            });
            if (!toDelete.length) return;
            let tr = ed.state.tr;
            for (let i = toDelete.length - 1; i >= 0; i--) {
                tr = tr.delete(toDelete[i].from, toDelete[i].to);
            }
            ed.view.dispatch(tr);
        }

        function scheduleEditorRebuild() {
            if (_rebuildCount >= 2) return;
            _rebuildCount++;
            const savedHtml = editorRef.current ? editorRef.current.getHTML() : initialHtml;
            setTimeout(() => {
                buildEditorInto(host, Object.assign({}, opts, { initialHtml: savedHtml }));
            }, 50);
        }

        function uploadImageToWorker(file) {
            if (!editorRef.current) return;
            if (file && file.size > MAX_UPLOAD_BYTES) {
                showToast('File exceeds 32 MB limit', 'error');
                return;
            }
            const uid = file ? ('up-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9)) : null;
            if (uid && file) _uploadRegistryLocal.set(uid, { file });

            editorRef.current.chain().focus().insertContent({
                type: 'imageUploadPlaceholder',
                attrs: {
                    uploadId: uid,
                    filename: file ? (file.name || 'image') : '',
                    filesize: file ? (file.size || 0) : 0,
                    progress: 0,
                    status: file ? 'uploading' : 'idle',
                    errorMessage: ''
                }
            }).run();
        }

        function insertLiteEmbed(nodeName, videoid, extraAttrs) {
            if (!editorRef.current) return;
            const attrs = Object.assign({ videoid }, extraAttrs || {});
            editorRef.current.chain().focus().insertContent({ type: nodeName, attrs }).run();
        }

        // Toolbar Button Bindings
        undoBtn.onclick = () => exec(() => editorRef.current.chain().focus().undo().run());
        redoBtn.onclick = () => exec(() => editorRef.current.chain().focus().redo().run());
        boldBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleBold().run());
        italicBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleItalic().run());
        underlineBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleUnderline().run());
        strikeBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleStrike().run());
        bulletItem.onclick = () => { exec(() => editorRef.current.chain().focus().toggleBulletList().run()); closeMenu(listBtn, listMenu); };
        orderedItem.onclick = () => { exec(() => editorRef.current.chain().focus().toggleOrderedList().run()); closeMenu(listBtn, listMenu); };
        blockquoteBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleBlockquote().run());
        codeBtn.onclick = () => exec(() => {
            if (editorRef.current.state.selection.empty) {
                editorRef.current.chain().focus().toggleCodeBlock().run();
            } else {
                editorRef.current.chain().focus().toggleCode().run();
            }
        });
        spoilerBtn.onclick = () => exec(() => {
            if (editorRef.current.isActive('spoiler')) {
                editorRef.current.chain().focus().lift('spoiler').run();
            } else {
                editorRef.current.chain().focus().wrapIn('spoiler').run();
            }
        });
        nsfwBtn.onclick = () => exec(() => editorRef.current.chain().focus().toggleNSFW().run());

        linkBtn.onclick = () => {
            if (!editorRef.current) return;
            if (editorRef.current.isActive('link')) {
                editorRef.current.chain().focus().unsetLink().run();
                return;
            }
            showInputModal('Insert Link', 'https://example.com', 'fa-link', (url) => {
                const href = /^https?:\/\//i.test(url) ? url : 'https://' + url;
                if (editorRef.current.state.selection.empty) {
                    editorRef.current.chain().focus().insertContent(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>`).run();
                } else {
                    editorRef.current.chain().focus().setLink({ href }).run();
                }
            }, editorRef.current);
        };

        imageBtn.onclick = () => uploadImageToWorker(null);

        videoBtn.onclick = () => {
            showInputModal('Embed YouTube or Vimeo Video', 'https://www.youtube.com/watch?v=...', 'fa-video', (url) => {
                const yt = parseYouTubeUrl(url);
                if (yt) {
                    insertLiteEmbed('liteYouTube', yt.videoid, { start: yt.start, end: yt.end });
                    return;
                }
                const vm = parseVimeoUrl(url);
                if (vm) {
                    insertLiteEmbed('liteVimeo', vm.videoid, { start: vm.start });
                    return;
                }
                showToast('Unsupported video URL. Paste a YouTube or Vimeo link.', 'warning');
            }, editorRef.current);
        };

        // --- Custom Tiptap Nodes & Extensions ---

        const CustomBlockquote = Blockquote.extend({
            addAttributes() {
                return {
                    author: {
                        default: null,
                        parseHTML: el => el.getAttribute('data-author') || null,
                        renderHTML: a => a.author ? { 'data-author': a.author } : {},
                    },
                    timestamp: {
                        default: null,
                        parseHTML: el => el.getAttribute('data-timestamp') || null,
                        renderHTML: a => a.timestamp ? { 'data-timestamp': a.timestamp } : {},
                    },
                    url: {
                        default: null,
                        parseHTML: el => el.getAttribute('data-url') || null,
                        renderHTML: a => a.url ? { 'data-url': a.url } : {},
                    },
                };
            },
        });

        const ImageUploadPlaceholder = Node.create({
            name: 'imageUploadPlaceholder',
            group: 'block', atom: true, draggable: false, selectable: true,
            addAttributes() {
                return {
                    uploadId:     { default: null },
                    filename:     { default: '' },
                    filesize:     { default: 0 },
                    progress:     { default: 0 },
                    status:       { default: 'idle' },
                    errorMessage: { default: '' },
                };
            },
            parseHTML() { return []; },
            renderHTML({ node }) {
                return ['span', { class: 'ff-upload-placeholder-marker', 'data-upload-id': node.attrs.uploadId || '' }];
            },
            addNodeView() {
                return ({ node, editor, getPos }) => {
                    const dom = document.createElement('div');
                    dom.className = 'ff-upload-placeholder';
                    dom.setAttribute('contenteditable', 'false');

                    const dropzone = document.createElement('div');
                    dropzone.className = 'ff-upload-dropzone';
                    dropzone.innerHTML =
                        '<div class="ff-upload-dropzone-icon"><i class="fa-regular fa-cloud-arrow-up" aria-hidden="true"></i></div>' +
                        '<div class="ff-upload-dropzone-text">' +
                            '<div class="ff-upload-dropzone-primary"><em>Click to upload</em> or drag and drop</div>' +
                            '<div class="ff-upload-dropzone-secondary">or <button type="button" class="ff-upload-by-url">insert by URL</button></div>' +
                            '<div class="ff-upload-dropzone-hint">Max 32 MB per image</div>' +
                        '</div>' +
                        '<button type="button" class="ff-upload-btn is-danger ff-upload-dismiss-btn" aria-label="Remove"><i class="fa-regular fa-xmark" aria-hidden="true"></i></button>';

                    const progress = document.createElement('div');
                    progress.className = 'ff-upload-progress';
                    progress.innerHTML =
                        '<div class="ff-upload-progress-track"><div class="ff-upload-progress-fill"></div></div>' +
                        '<div class="ff-upload-icon"><i class="fa-regular fa-cloud-arrow-up" aria-hidden="true"></i></div>' +
                        '<div class="ff-upload-info"><div class="ff-upload-filename"></div><div class="ff-upload-meta"></div></div>' +
                        '<div class="ff-upload-actions">' +
                            '<span class="ff-upload-percent">0%</span>' +
                            '<button type="button" class="ff-upload-btn ff-upload-retry-btn" hidden aria-label="Retry upload"><i class="fa-regular fa-arrow-rotate-right" aria-hidden="true"></i></button>' +
                            '<button type="button" class="ff-upload-btn is-danger ff-upload-cancel-btn" aria-label="Cancel upload"><i class="fa-regular fa-xmark" aria-hidden="true"></i></button>' +
                        '</div>';

                    dom.appendChild(dropzone); dom.appendChild(progress);

                    const dismissBtn = dropzone.querySelector('.ff-upload-dismiss-btn');
                    const urlBtn = dropzone.querySelector('.ff-upload-by-url');
                    const filenameEl = progress.querySelector('.ff-upload-filename');
                    const metaEl = progress.querySelector('.ff-upload-meta');
                    const percentEl = progress.querySelector('.ff-upload-percent');
                    const fillEl = progress.querySelector('.ff-upload-progress-fill');
                    const retryBtn = progress.querySelector('.ff-upload-retry-btn');
                    const cancelBtn = progress.querySelector('.ff-upload-cancel-btn');
                    const cancelIcon = cancelBtn.querySelector('i');

                    let currentXhr = null;

                    function findSelf() {
                        const pos = getPos();
                        if (typeof pos !== 'number') return null;
                        const n = editor.state.doc.nodeAt(pos);
                        if (!n || n.type.name !== 'imageUploadPlaceholder') return null;
                        return { pos, node: n };
                    }
                    function patch(p) {
                        const s = findSelf(); if (!s) return;
                        editor.view.dispatch(editor.state.tr.setNodeMarkup(s.pos, undefined, Object.assign({}, s.node.attrs, p)));
                    }
                    function deleteSelf() {
                        const s = findSelf(); if (!s) return;
                        if (s.node.attrs.uploadId) _uploadRegistryLocal.delete(s.node.attrs.uploadId);
                        editor.view.dispatch(editor.state.tr.delete(s.pos, s.pos + s.node.nodeSize));
                    }
                    function replaceWithImage(attrs) {
                        const s = findSelf(); if (!s) return;
                        if (s.node.attrs.uploadId) _uploadRegistryLocal.delete(s.node.attrs.uploadId);
                        const img = editor.schema.nodes.image.create(attrs);
                        const p = editor.schema.nodes.paragraph.create(null, img);
                        const tr = editor.state.tr.replaceWith(s.pos, s.pos + s.node.nodeSize, p);
                        let np = s.pos;
                        while (np > 0) {
                            const prev = tr.doc.resolve(np).nodeBefore;
                            if (prev && prev.type.name === 'paragraph' && prev.content.size === 0) { tr.delete(np - prev.nodeSize, np); np -= prev.nodeSize; }
                            else break;
                        }
                        tr.setSelection(TextSelection.create(tr.doc, np + 2));
                        editor.view.dispatch(tr); editor.view.focus();
                    }

                    function render(n) {
                        const idle = n.attrs.status === 'idle';
                        dropzone.style.display = idle ? '' : 'none';
                        progress.style.display = idle ? 'none' : '';
                        dom.classList.toggle('is-idle', idle);
                        if (idle) return;
                        const failed = n.attrs.status === 'failed';
                        dom.classList.toggle('is-failed', failed);
                        filenameEl.textContent = n.attrs.filename || 'image';
                        metaEl.textContent = failed ? (n.attrs.errorMessage || 'Upload failed') : (formatBytes(n.attrs.filesize) + ' · Uploading…');
                        percentEl.textContent = failed ? '!' : n.attrs.progress + '%';
                        fillEl.style.width = (failed ? 100 : n.attrs.progress) + '%';
                        retryBtn.hidden = !failed || !n.attrs.uploadId;
                        cancelIcon.className = failed ? 'fa-regular fa-trash-can' : 'fa-regular fa-xmark';
                        cancelBtn.title = failed ? 'Remove' : 'Cancel upload';
                        cancelBtn.setAttribute('aria-label', failed ? 'Remove' : 'Cancel upload');
                    }

                    function startUpload() {
                        if (currentXhr) { try { currentXhr.abort(); } catch (e) {} currentXhr = null; }
                        const s = findSelf(); if (!s) return;
                        const uid = s.node.attrs.uploadId; if (!uid) return;
                        const entry = _uploadRegistryLocal.get(uid);
                        if (!entry || !entry.file) { patch({ status: 'failed', errorMessage: 'File no longer available' }); return; }

                        const localDims = readLocalImageSize(entry.file);
                        const xhr = new XMLHttpRequest();
                        currentXhr = xhr;
                        xhr.open('POST', UPLOAD_WORKER_URL);
                        xhr.upload.addEventListener('progress', function (e) {
                            if (!e.lengthComputable) return;
                            patch({ progress: Math.round(e.loaded / e.total * 100) });
                        });
                        xhr.addEventListener('load', function () {
                            currentXhr = null;
                            if (xhr.status < 200 || xhr.status >= 300) { patch({ status: 'failed', errorMessage: 'Server error (' + xhr.status + ')' }); return; }
                            let d;
                            try { d = JSON.parse(xhr.responseText); } catch (e) { patch({ status: 'failed', errorMessage: 'Invalid response' }); return; }
                            if (!d.url) { patch({ status: 'failed', errorMessage: 'No URL in response' }); return; }
                            const serverW = d.width ? parseInt(d.width, 10) : null;
                            const serverH = d.height ? parseInt(d.height, 10) : null;
                            Promise.resolve(localDims).then(function (local) {
                                const haveServer = serverW > 0 && serverH > 0;
                                replaceWithImage({
                                    src: d.url, alt: entry.file.name || 'Uploaded image',
                                    loading: 'lazy', decoding: 'async',
                                    width: haveServer ? serverW : (local ? local.width : null),
                                    height: haveServer ? serverH : (local ? local.height : null)
                                });
                            });
                            showToast('Image uploaded', 'success');
                        });
                        xhr.addEventListener('error', function () { currentXhr = null; patch({ status: 'failed', errorMessage: 'Network error' }); });
                        const fd = new FormData(); fd.append('image', entry.file); xhr.send(fd);
                    }

                    function handleFile(file) {
                        if (file.size > MAX_UPLOAD_BYTES) {
                            patch({ status: 'failed', filename: file.name || 'image', filesize: file.size || 0, progress: 0, errorMessage: 'File exceeds 32 MB limit' });
                            return;
                        }
                        const uid = 'up-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
                        _uploadRegistryLocal.set(uid, { file: file });
                        patch({ uploadId: uid, filename: file.name || 'image', filesize: file.size || 0, progress: 0, status: 'uploading', errorMessage: '' });
                        startUpload();
                    }

                    function openPicker() {
                        const input = document.createElement('input');
                        input.type = 'file'; input.accept = 'image/*';
                        input.onchange = function () { if (input.files && input.files[0]) handleFile(input.files[0]); };
                        input.click();
                    }

                    dropzone.addEventListener('click', function (e) {
                        if (e.target.closest('.ff-upload-by-url')) return;
                        if (e.target.closest('.ff-upload-dismiss-btn')) return;
                        e.preventDefault(); e.stopPropagation(); openPicker();
                    });
                    urlBtn.addEventListener('click', function (e) {
                        e.preventDefault(); e.stopPropagation();
                        showInputModal('Insert image URL', 'https://example.com/image.jpg', 'fa-image', function (url) {
                            const img = new Image();
                            img.onload = function () { replaceWithImage({ src: url, alt: 'image', loading: 'lazy', decoding: 'async', width: this.naturalWidth, height: this.naturalHeight }); };
                            img.onerror = function () { replaceWithImage({ src: url, alt: 'image', loading: 'lazy', decoding: 'async' }); };
                            img.src = url;
                        }, editorRef.current);
                    });
                    dismissBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); deleteSelf(); });
                    dropzone.addEventListener('dragover', function (e) { e.preventDefault(); e.stopPropagation(); dropzone.classList.add('is-dragover'); });
                    dropzone.addEventListener('dragleave', function (e) { e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('is-dragover'); });
                    dropzone.addEventListener('drop', function (e) {
                        e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('is-dragover');
                        const files = e.dataTransfer && e.dataTransfer.files;
                        if (!files || !files.length) return;
                        const f = files[0];
                        if (!f.type || f.type.indexOf('image/') !== 0) return;
                        handleFile(f);
                    });
                    cancelBtn.addEventListener('click', function (e) {
                        e.preventDefault(); e.stopPropagation();
                        if (currentXhr) { try { currentXhr.abort(); } catch (err) {} currentXhr = null; }
                        deleteSelf();
                    });
                    retryBtn.addEventListener('click', function (e) {
                        e.preventDefault(); e.stopPropagation();
                        if (currentXhr) { try { currentXhr.abort(); } catch (err) {} currentXhr = null; }
                        patch({ status: 'uploading', progress: 0, errorMessage: '' }); startUpload();
                    });

                    render(node);
                    if (node.attrs.status === 'uploading') startUpload();

                    return {
                        dom,
                        update(u) { if (u.type.name !== 'imageUploadPlaceholder') return false; render(u); return true; },
                        destroy() {
                            if (currentXhr) { try { currentXhr.abort(); } catch (e) {} currentXhr = null; }
                            const s = findSelf();
                            if (s && s.node.attrs.uploadId) _uploadRegistryLocal.delete(s.node.attrs.uploadId);
                        },
                        stopEvent(e) {
                            const t = e.target;
                            if (!t || !t.closest) return false;
                            return !!t.closest('.ff-upload-dropzone, .ff-upload-progress, .ff-upload-btn, .ff-upload-by-url');
                        },
                        ignoreMutation() { return true; }
                    };
                };
            }
        });

        const Emoji = Node.create({
            name: 'emoji', inline: true, group: 'inline', atom: true, selectable: false,
            addAttributes() { return { src: { default: null }, alt: { default: '' }, loading: { default: 'lazy' }, decoding: { default: 'async' }, width: { default: 24 }, height: { default: 24 } }; },
            parseHTML() { return [{ tag: 'img[src*="twemoji"]' }]; },
            renderHTML({ node, HTMLAttributes }) {
                return ['img', Object.assign({}, HTMLAttributes, {
                    src: node.attrs.src, alt: node.attrs.alt,
                    loading: node.attrs.loading, decoding: node.attrs.decoding,
                    width: node.attrs.width, height: node.attrs.height,
                    class: 'twemoji'
                })];
            }
        });

        const CustomImage = BaseImage.extend({
            inline: true, group: 'inline', draggable: false, selectable: true,
            addAttributes() {
                return Object.assign({}, this.parent && this.parent(), {
                    src: { default: null },
                    alt: { default: 'image' },
                    width: { default: null }, height: { default: null },
                    loading: { default: 'lazy' }, decoding: { default: 'async' },
                    nsfw: {
                        default: false,
                        parseHTML: el => el.getAttribute('data-nsfw') === 'true',
                        renderHTML: a => a.nsfw ? { 'data-nsfw': 'true' } : {}
                    },
                    size: {
                        default: null,
                        parseHTML: el => el.getAttribute('data-size') || null,
                        renderHTML: a => a.size ? { 'data-size': a.size } : {}
                    }
                });
            },
            renderHTML({ node, HTMLAttributes }) {
                return ['img', Object.assign({}, HTMLAttributes, {
                    src: node.attrs.src, alt: node.attrs.alt,
                    loading: node.attrs.loading, decoding: node.attrs.decoding,
                    width: node.attrs.width, height: node.attrs.height,
                    draggable: 'false'
                })];
            }
        });

        const CustomCodeBlock = CodeBlockLowlight.extend({
            addAttributes() {
                return Object.assign({}, this.parent && this.parent(), {
                    language: {
                        default: null,
                        parseHTML: el => el.getAttribute('data-language') || null,
                        renderHTML: a => a.language ? { 'data-language': a.language } : {}
                    }
                });
            }
        }).configure({ lowlight });

        const emoticonPattern = Object.keys(ASCII_EMOTICON_MAP)
            .sort(function (a, b) { return b.length - a.length; })
            .map(function (e) { return e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); })
            .join('|');
        const emoticonRegex = new RegExp('(?:^|\\s)(' + emoticonPattern + ')$');

        const EmoticonRule = Extension.create({
            name: 'emoticonRule',
            addInputRules() {
                return [new InputRule({
                    find: emoticonRegex,
                    handler: function ({ state, range, match }) {
                        const emo = match[1];
                        const cp = ASCII_EMOTICON_MAP[emo];
                        if (!cp) return;
                        const uni = String.fromCodePoint(parseInt(cp, 16));
                        state.tr.replaceWith(range.to - emo.length, range.to, state.schema.nodes.emoji.create({
                            src: TWEMOJI_BASE + cp + '.svg', alt: uni, loading: 'lazy', decoding: 'async', width: 24, height: 24
                        }));
                    }
                })];
            }
        });

        const UnicodeEmojiRule = Extension.create({
            name: 'unicodeEmojiRule',
            addInputRules() {
                return [new InputRule({
                    find: /([\u{1F300}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F000}-\u{1F02F}])$/u,
                    handler: function ({ state, range, match }) {
                        var emoji = match[1];
                        var cp = emojiToCodePoint(emoji);
                        state.tr.replaceWith(
                            range.from + (range.to - range.from - emoji.length),
                            range.to,
                            state.schema.nodes.emoji.create({
                                src: TWEMOJI_BASE + cp + '.svg',
                                alt: emoji,
                                loading: 'lazy',
                                decoding: 'async',
                                width: 24,
                                height: 24
                            })
                        );
                    }
                })];
            }
        });

        const LiteYouTube = Node.create({
            name: 'liteYouTube',
            group: 'block', atom: true, draggable: true, selectable: true,
            addAttributes() {
                return {
                    videoid: {
                        default: null,
                        parseHTML: el => el.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                        renderHTML: attrs => attrs.videoid ? { videoid: attrs.videoid } : {},
                    },
                    title:  { default: '' },
                    author: { default: '' },
                    start: {
                        default: null,
                        parseHTML: el => el.getAttribute('start') || null,
                        renderHTML: attrs => attrs.start ? { start: String(attrs.start) } : {},
                    },
                    end: {
                        default: null,
                        parseHTML: el => el.getAttribute('end') || null,
                        renderHTML: attrs => attrs.end ? { end: String(attrs.end) } : {},
                    },
                };
            },
            parseHTML() {
                return [
                    {
                        tag: 'div.lite-embed-wrapper',
                        getAttrs: el => {
                            const lite = el.querySelector('lite-youtube');
                            if (!lite) return false;
                            return {
                                videoid: lite.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                                title: el.getAttribute('data-title') || '',
                                author: el.getAttribute('data-author') || '',
                                start: el.getAttribute('data-start') || lite.getAttribute('start') || null,
                                end: el.getAttribute('data-end') || lite.getAttribute('end') || null,
                            };
                        },
                    },
                    {
                        tag: 'lite-youtube',
                        getAttrs: el => ({
                            videoid: el.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                            title: el.getAttribute('data-title') || '',
                            author: el.getAttribute('data-author') || '',
                            start: el.getAttribute('start') || null,
                            end: el.getAttribute('end') || null,
                        }),
                    },
                    { tag: 'span.ff-lite-youtube' },
                ];
            },
            renderHTML({ node, HTMLAttributes }) {
                const title = node.attrs.title || '';
                const author = node.attrs.author || '';
                const caption = (title || author)
                    ? ['div', { class: 'lite-embed-caption' },
                        title ? ['span', { class: 'lite-embed-title' }, title] : '',
                        author ? ['span', { class: 'lite-embed-author' }, author] : ''
                      ]
                    : '';
                return [
                    'div',
                    {
                        class: 'lite-embed-wrapper',
                        'data-videoid': node.attrs.videoid || '',
                        'data-title': title || null,
                        'data-author': author || null,
                        'data-start': node.attrs.start != null ? String(node.attrs.start) : null,
                        'data-end':   node.attrs.end   != null ? String(node.attrs.end)   : null,
                    },
                    ['lite-youtube', HTMLAttributes],
                    caption,
                ];
            },
        });

        const LiteVimeo = Node.create({
            name: 'liteVimeo',
            group: 'block', atom: true, draggable: true, selectable: true,
            addAttributes() {
                return {
                    videoid: {
                        default: null,
                        parseHTML: el => el.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                        renderHTML: attrs => attrs.videoid ? { videoid: attrs.videoid } : {},
                    },
                    title:  { default: '' },
                    author: { default: '' },
                    start: {
                        default: null,
                        parseHTML: el => el.getAttribute('start') || null,
                        renderHTML: attrs => attrs.start ? { start: String(attrs.start) } : {},
                    },
                };
            },
            parseHTML() {
                return [
                    {
                        tag: 'div.lite-embed-wrapper',
                        getAttrs: el => {
                            const lite = el.querySelector('lite-vimeo');
                            if (!lite) return false;
                            return {
                                videoid: lite.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                                title: el.getAttribute('data-title') || '',
                                author: el.getAttribute('data-author') || '',
                                start: el.getAttribute('data-start') || lite.getAttribute('start') || null,
                            };
                        },
                    },
                    {
                        tag: 'lite-vimeo',
                        getAttrs: el => ({
                            videoid: el.getAttribute('videoid') || el.getAttribute('data-videoid') || null,
                            title: el.getAttribute('data-title') || '',
                            author: el.getAttribute('data-author') || '',
                            start: el.getAttribute('start') || null,
                        }),
                    },
                    { tag: 'span.ff-lite-vimeo' },
                ];
            },
            renderHTML({ node, HTMLAttributes }) {
                const title = node.attrs.title || '';
                const author = node.attrs.author || '';
                const caption = (title || author)
                    ? ['div', { class: 'lite-embed-caption' },
                        title ? ['span', { class: 'lite-embed-title' }, title] : '',
                        author ? ['span', { class: 'lite-embed-author' }, author] : ''
                      ]
                    : '';
                return [
                    'div',
                    {
                        class: 'lite-embed-wrapper',
                        'data-videoid': node.attrs.videoid || '',
                        'data-title': title || null,
                        'data-author': author || null,
                        'data-start': node.attrs.start != null ? String(node.attrs.start) : null,
                    },
                    ['lite-vimeo', HTMLAttributes],
                    caption,
                ];
            },
        });

        const LinkPreview = Node.create({
            name: 'linkPreview',
            inline: true, group: 'inline', atom: true, draggable: true, selectable: true,
            addAttributes() {
                return {
                    href: {
                        default: '',
                        parseHTML: el => el.getAttribute('data-href') || '',
                        renderHTML: attrs => attrs.href ? { 'data-href': attrs.href } : {},
                    },
                    title: {
                        default: '',
                        parseHTML: el => el.getAttribute('data-title') || '',
                        renderHTML: attrs => attrs.title ? { 'data-title': attrs.title } : {},
                    },
                    description: {
                        default: '',
                        parseHTML: el => el.getAttribute('data-description') || '',
                        renderHTML: attrs => attrs.description ? { 'data-description': attrs.description } : {},
                    },
                    author: {
                        default: '',
                        parseHTML: el => el.getAttribute('data-author') || '',
                        renderHTML: attrs => attrs.author ? { 'data-author': attrs.author } : {},
                    },
                    imageSrc: {
                        default: '',
                        parseHTML: el => el.getAttribute('data-image-src') || '',
                        renderHTML: attrs => attrs.imageSrc ? { 'data-image-src': attrs.imageSrc } : {},
                    },
                    loading: {
                        default: false,
                        parseHTML: el => el.getAttribute('data-loading') === 'true',
                        renderHTML: attrs => attrs.loading ? { 'data-loading': 'true' } : {},
                    },
                };
            },
            parseHTML() {
                return [{ tag: 'span[data-type="link-preview"]' }];
            },
            renderHTML({ node, HTMLAttributes }) {
                var href = node.attrs.href;
                var title = node.attrs.title;
                var description = node.attrs.description;
                var imageSrc = node.attrs.imageSrc;
                var loading = node.attrs.loading;

                var hostname = '';
                try {
                    hostname = new URL(href).hostname.replace(/^www\./, '');
                } catch (e) {
                    hostname = href.replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '');
                }

                if (loading) {
                    return [
                        'span',
                        { class: 'link-preview-card link-preview-card--loading', 'data-type': 'link-preview', ...HTMLAttributes },
                        ['span', { class: 'link-preview-skeleton' },
                            ['span', { class: 'link-preview-skeleton-bar', style: 'width:40%;' }],
                            ['span', { class: 'link-preview-skeleton-bar', style: 'width:80%;' }],
                            ['span', { class: 'link-preview-skeleton-bar', style: 'width:60%;' }]
                        ]
                    ];
                }

                var finalImageUrl = imageSrc;
                if (imageSrc && imageSrc.startsWith('/')) {
                    try { finalImageUrl = new URL(href).origin + imageSrc; }
                    catch (e) { finalImageUrl = imageSrc; }
                }

                var faviconUrl = 'https://www.google.com/s2/favicons?domain=' + hostname + '&sz=32';
                var isRich = finalImageUrl && finalImageUrl.trim() !== '';

                function isGenericTitle(t, h) {
                    if (!t || t === h) return true;
                    var generic = ['just a moment', 'access denied', 'verification required', 'please wait', 'captcha', 'challenge', 'checking your browser'];
                    var lower = t.toLowerCase();
                    return generic.some(function (term) { return lower.indexOf(term) !== -1; });
                }
                function needsProxy(url) {
                    if (!url) return false;
                    var blocked = ['discordapp.com', 'cdn.discordapp.com', 'media.discordapp.net', 'github.com', 'raw.githubusercontent.com', 'redd.it', 'reddit.com', 'twimg.com', 'pbs.twimg.com'];
                    try {
                        var host = new URL(url).hostname;
                        return blocked.some(function (d) { return host.includes(d); });
                    } catch (_) { return false; }
                }

                if (!isRich) {
                    var showTitle = !isGenericTitle(title, href);
                    var titlePart = showTitle ? (' – ' + title) : '';
                    return [
                        'span',
                        { class: 'link-preview-simple', 'data-type': 'link-preview', ...HTMLAttributes },
                        [
                            'a',
                            { href: href, target: '_blank', rel: 'noopener noreferrer', class: 'simple-link' },
                            ['img', { src: faviconUrl, class: 'simple-favicon', alt: '', loading: 'lazy' }],
                            ['span', { class: 'simple-hostname' }, hostname],
                            ['span', { class: 'simple-title' }, titlePart]
                        ]
                    ];
                }

                var proxiedImage = finalImageUrl;
                if (needsProxy(finalImageUrl)) {
                    proxiedImage = 'https://images.weserv.nl/?url=' + encodeURIComponent(finalImageUrl) + '&output=webp&q=85';
                }

                return [
                    'span',
                    { class: 'link-preview-card', 'data-type': 'link-preview', ...HTMLAttributes },
                    [
                        'a',
                        { href: href, target: '_blank', rel: 'noopener noreferrer', class: 'link-preview-link' },
                        [
                            'span',
                            { class: 'link-preview-content' },
                            [
                                'span',
                                { class: 'embedded-link-image' },
                                ['img', { src: proxiedImage, class: 'link-preview-image', loading: 'lazy', alt: '' }]
                            ],
                            [
                                'span',
                                { class: 'link-preview-text' },
                                ['span', { class: 'link-preview-title' }, title || href],
                                node.attrs.author
                                    ? ['span', { class: 'link-preview-author' }, node.attrs.author]
                                    : '',
                                description ? ['span', { class: 'link-preview-description' }, description] : '',
                                [
                                    'span',
                                    { class: 'link-preview-url-wrapper' },
                                    ['img', { src: faviconUrl, class: 'link-preview-favicon', alt: '' }],
                                    ['span', { class: 'link-preview-hostname' }, hostname]
                                ]
                            ]
                        ]
                    ]
                ];
            },
        });

        const Spoiler = Node.create({
            name: 'spoiler', group: 'block', content: 'block+', defining: true,
            addAttributes() {
                return { title: { default: null, parseHTML: el => el.getAttribute('data-title') || null, renderHTML: a => a.title ? { 'data-title': a.title } : {} } };
            },
            parseHTML: () => [{ tag: 'div.spoiler' }],
            renderHTML({ HTMLAttributes }) { return ['div', { class: 'spoiler', ...HTMLAttributes }, 0]; }
        });

        const NSFW = Mark.create({
            name: 'nsfw', inclusive: true,
            parseHTML() { return [{ tag: 'span', getAttrs: el => el.classList.contains('ff-nsfw') ? {} : false }]; },
            renderHTML() { return ['span', { class: 'ff-nsfw' }, 0]; },
            addCommands() {
                return {
                    setNSFW:    () => ({ commands }) => commands.setMark(this.name),
                    toggleNSFW: () => ({ commands }) => commands.toggleMark(this.name),
                    unsetNSFW:  () => ({ commands }) => commands.unsetMark(this.name),
                };
            },
        });

        const CustomMention = Mention.extend({
            addAttributes() {
                return {
                    id: {
                        default: null,
                        parseHTML: function (el) { return el.getAttribute('data-uid'); },
                        renderHTML: function (attrs) {
                            return attrs.id != null ? { 'data-uid': attrs.id } : {};
                        },
                    },
                    label: {
                        default: null,
                        parseHTML: function (el) {
                            var v = el.getAttribute('data-username') || el.textContent || '';
                            return decodeHtmlEntities(v).replace(/^@/, '');
                        },
                        renderHTML: function (attrs) {
                            return attrs.label ? { 'data-username': attrs.label } : {};
                        },
                    },
                };
            },
            renderHTML: function ({ node }) {
                return ['mark', {
                    'data-uid': node.attrs.id,
                    'data-username': node.attrs.label || '',
                }, node.attrs.label || ''];
            },
            parseHTML: function () {
                return [{
                    tag: 'mark[data-uid]',
                    getAttrs: function (el) {
                        var raw = el.getAttribute('data-username') || el.textContent || '';
                        raw = decodeHtmlEntities(raw).replace(/^@/, '');
                        return { id: el.getAttribute('data-uid'), label: raw };
                    },
                }];
            },
        }).configure({
            HTMLAttributes: { class: 'user-tag' },
            renderText: function ({ node }) {
                return '@' + (node.attrs.label || '');
            },
            suggestion: {
                char: '@',
                allowSpaces: false,
                allow: function ({ state, range }) {
                    try {
                        var $from = state.doc.resolve(range.from);
                        return $from.parent.type.name !== 'codeBlock';
                    } catch (e) { return true; }
                },
                items: function ({ query }) { return searchMentions(query); },
                render: function () {
                    var popup = null;
                    var items = [];
                    var selectedIndex = 0;
                    var itemEls = [];
                    var lastProps = null;

                    function updateSelected() {
                        itemEls.forEach(function (el, i) {
                            el.classList.toggle('is-selected', i === selectedIndex);
                        });
                    }
                    function makeInitialAvatar(name, userId) {
                        var initial = getInitialFromName(name);
                        var span = document.createElement('span');
                        span.className = 'mention-suggestion-avatar mention-suggestion-avatar--initial';
                        span.style.backgroundColor = '#' + getColorFromNickname(name, userId);
                        span.textContent = initial;
                        return span;
                    }
                    function buildList(props) {
                        items = props.items || [];
                        var seen = {};
                        items = items.filter(function (u) {
                            var k = String(u.id);
                            if (seen[k]) return false;
                            seen[k] = true;
                            return true;
                        });
                        selectedIndex = 0;
                        itemEls = [];
                        if (!popup) return;
                        popup.innerHTML = '';
                        if (items.length === 0) {
                            var emptyRow = document.createElement('div');
                            emptyRow.style.cssText = 'padding:var(--pad-2) var(--pad-3);color:var(--text-tertiary);font-size:var(--text-xs);font-style:italic;';
                            emptyRow.textContent = 'No users found';
                            popup.appendChild(emptyRow);
                            popup.style.display = 'block';
                            return;
                        }
                        items.forEach(function (user) {
                            var el = document.createElement('button');
                            el.type = 'button';
                            el.className = 'mention-suggestion-item';
                            el.setAttribute('role', 'option');

                            var rawAvatar = (typeof user.avatar === 'string' && user.avatar) ? user.avatar : null;
                            var avatarUrl = (rawAvatar && !shouldUseInitialAvatar(rawAvatar))
                                ? (optimizeAvatarUrl(rawAvatar, 28, 28) || rawAvatar)
                                : null;
                            var userName = decodeHtmlEntities(user.name || '');

                            if (avatarUrl) {
                                var img = document.createElement('img');
                                img.className = 'mention-suggestion-avatar';
                                img.src = avatarUrl;
                                img.alt = '';
                                img.width = 28; img.height = 28; img.loading = 'lazy';
                                img.onerror = function () { this.replaceWith(makeInitialAvatar(userName, user.id)); };
                                img.onload = function () {
                                    if (this.naturalWidth <= 1 || this.naturalHeight <= 1) {
                                        this.replaceWith(makeInitialAvatar(userName, user.id));
                                    }
                                };
                                el.appendChild(img);
                            } else {
                                el.appendChild(makeInitialAvatar(userName, user.id));
                            }

                            var name = document.createElement('span');
                            name.className = 'mention-suggestion-name';
                            name.textContent = userName;
                            el.appendChild(name);

                            el.addEventListener('mousedown', function (e) {
                                e.preventDefault();
                                props.command({ id: String(user.id), label: userName || String(user.id) });
                            });
                            itemEls.push(el);
                            popup.appendChild(el);
                        });
                        popup.style.display = 'block';
                        updateSelected();
                    }
                    function positionPopup(props) {
                        if (!popup) return;
                        var rect = props.clientRect && props.clientRect();
                        if (!rect) return;
                        var scrollX = window.pageXOffset || document.documentElement.scrollLeft;
                        var scrollY = window.pageYOffset || document.documentElement.scrollTop;
                        popup.style.left = (rect.left + scrollX) + 'px';
                        popup.style.top = (rect.bottom + scrollY + 4) + 'px';
                    }
                    function reposition() {
                        if (lastProps && popup) positionPopup(lastProps);
                    }

                    return {
                        onStart: function (props) {
                            lastProps = props;
                            popup = document.createElement('div');
                            popup.className = 'mention-suggestions';
                            popup.setAttribute('role', 'listbox');
                            document.body.appendChild(popup);
                            window.addEventListener('scroll', reposition, true);
                            window.addEventListener('resize', reposition);
                            buildList(props);
                            positionPopup(props);
                        },
                        onUpdate: function (props) {
                            lastProps = props;
                            if (!popup) return;
                            buildList(props);
                            positionPopup(props);
                        },
                        onKeyDown: function (props) {
                            if (!popup || popup.style.display === 'none' || items.length === 0) return false;
                            if (props.event.key === 'ArrowDown') {
                                selectedIndex = (selectedIndex + 1) % items.length;
                                updateSelected();
                                return true;
                            }
                            if (props.event.key === 'ArrowUp') {
                                selectedIndex = (selectedIndex - 1 + items.length) % items.length;
                                updateSelected();
                                return true;
                            }
                            if (props.event.key === 'Enter') {
                                var user = items[selectedIndex];
                                if (user) {
                                    props.command({
                                        id: String(user.id),
                                        label: decodeHtmlEntities(user.name || '') || String(user.id),
                                    });
                                }
                                return true;
                            }
                            if (props.event.key === 'Escape') {
                                if (popup) { popup.remove(); popup = null; }
                                return true;
                            }
                            return false;
                        },
                        onExit: function () {
                            window.removeEventListener('scroll', reposition, true);
                            window.removeEventListener('resize', reposition);
                            if (popup) { popup.remove(); popup = null; }
                            items = [];
                            itemEls = [];
                            lastProps = null;
                        },
                    };
                },
            },
        });

        const SemanticColor = Mark.create({
            name: 'semanticColor',
            addAttributes() { return { variant: { default: 'primary' } }; },
            parseHTML() {
                return [{ tag: 'span[data-color]', getAttrs: el => {
                    var v = el.getAttribute('data-color');
                    if (v === 'success') v = 'primary';
                    return v ? { variant: v } : false;
                }}];
            },
            renderHTML({ HTMLAttributes }) {
                var v = HTMLAttributes.variant || 'primary';
                return ['span', { class: 'text-' + v, 'data-color': v }, 0];
            }
        });

        const linkPreviewPlugin = new Plugin({
            key: new PluginKey('linkPreview'),
            props: {
                handlePaste: function (view, event) {
                    var text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
                    if (!text) return false;
                    var trimmed = text.trim();
                    var urlRegex = /^(https?:\/\/[^\s]+)$/;
                    if (!urlRegex.test(trimmed)) return false;
                    event.preventDefault();

                    var url = trimmed;
                    var state = view.state;
                    var tr = state.tr.replaceWith(
                        state.selection.from, state.selection.to,
                        state.schema.nodes.linkPreview.create({
                            href: url, title: '', description: '', imageSrc: '', loading: true
                        })
                    );
                    view.dispatch(tr);

                    function replaceSkeletonWithText() {
                        var foundPos = -1;
                        view.state.doc.descendants(function (node, pos) {
                            if (node.type.name === 'linkPreview' && node.attrs.href === url && node.attrs.loading) {
                                foundPos = pos;
                                return false;
                            }
                            return true;
                        });
                        if (foundPos === -1) return;
                        view.dispatch(view.state.tr.replaceWith(foundPos, foundPos + 1, view.state.schema.text(url)));
                    }

                    fetchWithTimeout(OG_WORKER_URL + encodeURIComponent(url), {}, OG_FETCH_TIMEOUT)
                        .then(function (res) { return res.json(); })
                        .then(function (data) {
                            var foundPos = -1;
                            view.state.doc.descendants(function (node, pos) {
                                if (node.type.name === 'linkPreview' && node.attrs.href === url && node.attrs.loading) {
                                    foundPos = pos;
                                    return false;
                                }
                                return true;
                            });
                            if (foundPos === -1) return;
                            if (data.error || (!data.imageSrc && (!data.title || data.title === url))) {
                                view.dispatch(view.state.tr.replaceWith(foundPos, foundPos + 1, view.state.schema.text(url)));
                                return;
                            }
                            var newNode = view.state.schema.nodes.linkPreview.create({
                                href: data.href || url,
                                title: data.title || url,
                                description: data.description || '',
                                author: data.author || '',
                                imageSrc: data.imageSrc || '',
                                loading: false,
                            });
                            view.dispatch(view.state.tr.replaceWith(foundPos, foundPos + 1, newNode));
                        })
                        .catch(function (err) {
                            if (err && err.name === 'AbortError') { replaceSkeletonWithText(); return; }
                            replaceSkeletonWithText();
                        });
                    return true;
                },
            },
        });

        const DeleteAdjacentAtom = Extension.create({
            name: 'deleteAdjacentAtom',
            addProseMirrorPlugins() {
                const BLOCK = new Set(['liteYouTube', 'liteVimeo', 'horizontalRule', 'imageUploadPlaceholder']);
                const INLINE = new Set(['image', 'emoji', 'linkPreview']);
                const isBlock = n => n && !n.isText && !n.isInline && BLOCK.has(n.type.name);
                return [new Plugin({
                    key: new PluginKey('deleteAdjacentAtom'),
                    props: {
                        handleKeyDown(view, event) {
                            const key = event.key;
                            if (key !== 'Backspace' && key !== 'Delete') return false;
                            const st = view.state;
                            const sel = st.selection;
                            if (!sel.empty) {
                                let hit = false;
                                st.doc.nodesBetween(sel.from, sel.to, n => {
                                    if (INLINE.has(n.type.name)) { hit = true; return false; }
                                    return true;
                                });
                                if (hit) { view.dispatch(st.tr.deleteSelection()); return true; }
                                return false;
                            }
                            if (sel instanceof NodeSelection) {
                                view.dispatch(st.tr.delete(sel.from, sel.to));
                                return true;
                            }
                            const $f = sel.$from;
                            if (key === 'Backspace') {
                                if ($f.parentOffset > 0) {
                                    const nb = $f.nodeBefore;
                                    if (nb && INLINE.has(nb.type.name)) {
                                        view.dispatch(st.tr.delete($f.pos - nb.nodeSize, $f.pos));
                                        return true;
                                    }
                                }
                                if ($f.parentOffset !== 0 || $f.depth === 0) return false;
                                const bs = $f.before($f.depth);
                                const nbBlock = st.doc.resolve(bs).nodeBefore;
                                if (!isBlock(nbBlock)) return false;
                                view.dispatch(st.tr.delete(bs - nbBlock.nodeSize, bs));
                                return true;
                            }
                            if ($f.parentOffset < $f.parent.content.size) {
                                const na = $f.nodeAfter;
                                if (na && INLINE.has(na.type.name)) {
                                    view.dispatch(st.tr.delete($f.pos, $f.pos + na.nodeSize));
                                    return true;
                                }
                            }
                            if ($f.parentOffset !== $f.parent.content.size) return false;
                            const be = $f.after($f.depth);
                            const naBlock = st.doc.resolve(be).nodeAfter;
                            if (!isBlock(naBlock)) return false;
                            view.dispatch(st.tr.delete(be, be + naBlock.nodeSize));
                            return true;
                        }
                    }
                })];
            }
        });

        const TrailingEmbedParagraph = Extension.create({
            name: 'trailingEmbedParagraph',
            addProseMirrorPlugins() {
                return [new Plugin({
                    key: new PluginKey('trailingEmbedParagraph'),
                    appendTransaction(trs, old, nw) {
                        if (!trs.some(t => t.docChanged)) return null;
                        const last = nw.doc.lastChild;
                        if (!last) return null;
                        const name = last.type.name;
                        if (name !== 'liteYouTube' && name !== 'liteVimeo' && name !== 'imageUploadPlaceholder') return null;
                        const p = nw.schema.nodes.paragraph.create();
                        const tr = nw.tr.insert(nw.doc.content.size, p);
                        tr.setSelection(TextSelection.near(tr.doc.resolve(tr.doc.content.size - 1)));
                        return tr;
                    }
                })];
            }
        });

        const InlineAtomSelectionHighlight = Extension.create({
            name: 'inlineAtomSelectionHighlight',
            addProseMirrorPlugins() {
                return [new Plugin({
                    key: new PluginKey('inlineAtomSelectionHighlight'),
                    props: {
                        decorations(state) {
                            const { from, to, empty } = state.selection;
                            if (empty) return null;

                            const decos = [];
                            state.doc.nodesBetween(from, to, (node, pos) => {
                                if (node.type.name === 'emoji' || node.type.name === 'image') {
                                    decos.push(Decoration.node(pos, pos + node.nodeSize, {
                                        class: 'atom-in-selection'
                                    }));
                                }
                            });
                            return decos.length ? DecorationSet.create(state.doc, decos) : null;
                        }
                    }
                })];
            }
        });

        const ForceImageSelection = Extension.create({
            name: 'forceImageSelection',
            addProseMirrorPlugins() {
                let isDragging = false;
                let anchorPos = null;

                return [new Plugin({
                    key: new PluginKey('forceImageSelection'),
                    props: {
                        handleDOMEvents: {
                            mousedown(view, event) {
                                if (event.button === 0) {
                                    const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
                                    if (coords) {
                                        isDragging = true;
                                        anchorPos = coords.pos;
                                        view.dom.classList.add('is-dragging-text');
                                    }
                                }
                                return false;
                            },
                            mousemove(view, event) {
                                if (!isDragging || anchorPos === null) return false;
                                if (event.buttons !== 1) {
                                    isDragging = false;
                                    anchorPos = null;
                                    view.dom.classList.remove('is-dragging-text');
                                    return false;
                                }

                                const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
                                if (!coords) return false;

                                const headPos = coords.pos;
                                const start = Math.min(anchorPos, headPos);
                                const end = Math.max(anchorPos, headPos);

                                let hasImage = false;
                                view.state.doc.nodesBetween(start, end, (node, pos) => {
                                    if (node.type.name === 'image' || node.type.name === 'emoji') {
                                        const domNode = view.nodeDOM(pos);

                                        if (domNode && domNode.classList) {
                                            if (domNode.classList.contains('ProseMirror-separator')) {
                                                return true;
                                            }
                                            if (domNode.classList.contains('twemoji')) {
                                                return true;
                                            }
                                        }

                                        hasImage = true;
                                        return false;
                                    }
                                });

                                if (hasImage) {
                                    const { selection } = view.state;
                                    if (selection.from !== start || selection.to !== end) {
                                        try {
                                            const $anchor = view.state.doc.resolve(start);
                                            const $head = view.state.doc.resolve(end);

                                            const newSelection = TextSelection.between($anchor, $head);

                                            if (newSelection) {
                                                view.dispatch(view.state.tr.setSelection(newSelection));
                                            }
                                        } catch (err) {
                                            // Silently ignore
                                        }
                                    }
                                }
                                return false;
                            },
                            mouseup(view) {
                                isDragging = false;
                                anchorPos = null;
                                view.dom.classList.remove('is-dragging-text');
                                return false;
                            },
                            mouseleave(view) {
                                isDragging = false;
                                anchorPos = null;
                                view.dom.classList.remove('is-dragging-text');
                                return false;
                            }
                        }
                    }
                })];
            }
        });

        var initialHtml = ensureTrailingParagraphInHtml(opts.initialHtml || '');

        var editor = new Editor({
            element: editorEl,
            extensions: [
                StarterKit.configure({ codeBlock: false, blockquote: false }),
                CustomBlockquote,
                CustomCodeBlock,
                Placeholder.configure({
                    placeholder: ({ node }) => {
                        if (node.type.name === 'heading') return 'Heading…';
                        if (node.type.name === 'codeBlock') return '';
                        return opts.placeholder || 'Write your message…';
                    }
                }),
                Underline, CustomImage, ImageUploadPlaceholder, Emoji,
                Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } }),
                LiteYouTube, LiteVimeo, Spoiler, NSFW, LinkPreview, SemanticColor, CustomMention,
                EmoticonRule, UnicodeEmojiRule,
                TrailingEmbedParagraph, DeleteAdjacentAtom,
                InlineAtomSelectionHighlight,
                ForceImageSelection,
                CharacterCount.configure({ limit: MAX_MESSAGE_LENGTH > 0 ? MAX_MESSAGE_LENGTH : null }),
                Typography
            ],
            content: initialHtml,
            editorProps: {
                attributes: { class: 'modern-wysiwyg-content', 'aria-label': 'Message body' },
                plugins: [linkPreviewPlugin],
                transformPastedHTML: function (html) {
                    if (!html || typeof html !== 'string') return html;
                    if (html.indexOf('&nbsp') === -1 &&
                        html.indexOf('&#160') === -1 &&
                        html.indexOf('\u00a0') === -1) {
                        return html;
                    }
                    return html
                        .replace(/&nbsp;?|&#160;|&#xA0;/gi, ' ')
                        .replace(/\u00a0/g, ' ')
                        .replace(/ {2,}/g, ' ');
                },
                handlePaste: function (view, event) {
                    var files = event.clipboardData ? event.clipboardData.files : null;
                    if (files && files.length) {
                        var imgs = Array.prototype.slice.call(files).filter(function (f) { return f.type && f.type.indexOf('image/') === 0; });
                        if (imgs.length) { event.preventDefault(); imgs.forEach(function (f) { uploadImageToWorker(f); }); return true; }
                    }

                    if (view.state.selection.empty) {
                        var $from = view.state.selection.$from;
                        var codeMarkType = view.state.schema.marks.code;
                        var hasCode = codeMarkType && codeMarkType.isInSet($from.marks());
                        if (hasCode) {
                            var pasteText = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
                            if (pasteText && pasteText.length > 0) {
                                event.preventDefault();
                                var collapsed = pasteText.replace(/\s+/g, ' ').trim();
                                if (collapsed) view.dispatch(view.state.tr.insertText(collapsed));
                                return true;
                            }
                        }
                    }

                    if (event.shiftKey) {
                        var t = event.clipboardData.getData('text/plain');
                        if (t) { event.preventDefault(); view.dispatch(view.state.tr.insertText(t)); return true; }
                    }

                    if (view.state.selection.empty) {
                        var txt = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
                        if (txt) {
                            var url = txt.trim();
                            if (/^https?:\/\/\S+$/.test(url) && isImageUrl(url)) {
                                event.preventDefault();
                                var img = new Image();
                                img.onload = function () {
                                    editorRef.current.chain().focus().insertContent({
                                        type: 'image', attrs: { src: url, alt: 'image', loading: 'lazy', decoding: 'async', width: this.naturalWidth, height: this.naturalHeight }
                                    }).run();
                                };
                                img.onerror = function () {
                                    editorRef.current.chain().focus().insertContent({
                                        type: 'image', attrs: { src: url, alt: 'image', loading: 'lazy', decoding: 'async' }
                                    }).run();
                                };
                                img.src = url;
                                return true;
                            }
                        }
                    }

                    var clipboard = event.clipboardData;
                    if (clipboard) {
                        var htmlData = clipboard.getData('text/html');
                        if (htmlData && htmlData.indexOf('<iframe') !== -1) {
                            var srcMatch = htmlData.match(/<iframe[^>]+src=["']([^"']+)["']/i);
                            var iframeSrc = srcMatch ? srcMatch[1].replace(/&amp;/g, '&') : '';
                            if (iframeSrc) {
                                var ytFromIframe = parseYouTubeUrl(iframeSrc);
                                if (ytFromIframe) {
                                    event.preventDefault();
                                    insertLiteEmbed('liteYouTube', ytFromIframe.videoid, { start: ytFromIframe.start, end: ytFromIframe.end });
                                    return true;
                                }
                                var vmFromIframe = parseVimeoUrl(iframeSrc);
                                if (vmFromIframe) {
                                    event.preventDefault();
                                    insertLiteEmbed('liteVimeo', vmFromIframe.videoid, { start: vmFromIframe.start });
                                    return true;
                                }
                            }
                        }

                        var textData = clipboard.getData('text/plain');
                        if (textData) {
                            var candidate = textData.trim();
                            if (/^https?:\/\/\S+$/.test(candidate)) {
                                var yt = parseYouTubeUrl(candidate);
                                if (yt) {
                                    event.preventDefault();
                                    insertLiteEmbed('liteYouTube', yt.videoid, { start: yt.start, end: yt.end });
                                    return true;
                                }
                                var vm = parseVimeoUrl(candidate);
                                if (vm) {
                                    event.preventDefault();
                                    insertLiteEmbed('liteVimeo', vm.videoid, { start: vm.start });
                                    return true;
                                }
                            }
                        }
                    }

                    return false;
                },
                handleDOMEvents: {
                    keydown: function (view, event) {
                        var mod = event.ctrlKey || event.metaKey;
                        if (mod && event.key === 'Enter') {
                            event.preventDefault();
                            if (submitBtn && !submitBtn.disabled) submitBtn.click();
                            return true;
                        }
                        if (mod && !event.shiftKey && (event.key === 'k' || event.key === 'K')) { event.preventDefault(); linkBtn.click(); return true; }
                        if (mod && !event.shiftKey && (event.key === 'e' || event.key === 'E')) { event.preventDefault(); editor.chain().focus().toggleCode().run(); return true; }
                        if (event.ctrlKey && event.shiftKey && (event.key === 's' || event.key === 'S')) { event.preventDefault(); spoilerBtn.click(); return true; }
                        if (event.ctrlKey && event.shiftKey && (event.key === 'n' || event.key === 'N')) { event.preventDefault(); nsfwBtn.click(); return true; }
                        return false;
                    }
                }
            },
            onCreate: function ({ editor }) {
                (function ensureTrailingParagraph() {
                    var doc = editor.state.doc;
                    var last = doc.lastChild;
                    if (!last) return;
                    var n = last.type.name;
                    if (n !== 'liteYouTube' && n !== 'liteVimeo' && n !== 'imageUploadPlaceholder') return;
                    var p = editor.schema.nodes.paragraph.create();
                    var tr = editor.state.tr.insert(doc.content.size, p);
                    tr.setSelection(TextSelection.near(tr.doc.resolve(tr.doc.content.size - 1)));
                    editor.view.dispatch(tr);
                })();

                if (opts.mode === 'reply') return;

                if (opts.mode === 'fastedit') {
                    setTimeout(function () {
                        if (editor && !editor.isDestroyed && !editor.isFocused) {
                            editor.commands.focus('end');
                        }
                    }, 50);
                    return;
                }

                if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
                var a = document.activeElement;
                if (a && a !== document.body && a !== document.documentElement) return;
                editor.commands.focus('end');
            },
            onUpdate: function ({ editor }) {
                scheduleSync();
                updateSendState();
                scheduleLivePreviewRefresh();
                if (opts.metaSection && typeof opts.metaSection.onEditorUpdate === 'function') {
                    opts.metaSection.onEditorUpdate();
                }
            }
        });

        editorRef.current = editor;
        _baselineHtml = editor.getHTML();

        if (opts.metaSection) {
            if (typeof opts.metaSection.attachEditor === 'function') {
                opts.metaSection.attachEditor(editor);
            }
            if (typeof opts.metaSection.setSendStateUpdater === 'function') {
                opts.metaSection.setSendStateUpdater(updateSendState);
            }
        }

        if (opts.onSync && opts.mode !== 'reply') {
            var _initHtml = editor.getHTML();
            if (!editorContentIsEmpty(_initHtml)) {
                try {
                    opts.onSync(htmlToLegacy(_initHtml));
                } catch (e) {
                    console.warn('[EditorModule] Initial sync to legacy textarea failed:', e);
                }
            }
        }

        var _origViewUpdateState = editor.view.updateState.bind(editor.view);
        editor.view.updateState = function (state) {
            try {
                _origViewUpdateState(state);
            } catch (err) {
                var errMsg = String((err && err.message) || '');
                if (errMsg.indexOf('localsInner') !== -1) {
                    if (!editor.__localsInnerLogged) {
                        console.warn('[EditorModule] Transient rendering glitch (localsInner) — ignoring, no rebuild:', err);
                        editor.__localsInnerLogged = true;
                    }
                    return;
                }
                console.error('[EditorModule] view.updateState crashed — scheduling rebuild:', err);
                scheduleEditorRebuild();
            }
        };

        var _origViewDispatch = editor.view.dispatch.bind(editor.view);
        editor.view.dispatch = function (tr) {
            try {
                var focusMeta = typeof tr.getMeta === 'function' && tr.getMeta('focus');
                if (focusMeta && tr.steps && tr.steps.length === 0) {
                    return;
                }
            } catch (e) {}
            try {
                _origViewDispatch(tr);
            } catch (err) {
                console.error('[EditorModule] view.dispatch crashed — scheduling rebuild:', err);
                scheduleEditorRebuild();
            }
        };

        var _lastNonEmptyCount = countNonEmptyContainers(editor.state.doc);

        editor.on('update', function () {
            var newCount = countNonEmptyContainers(editor.state.doc);
            var oldCount = _lastNonEmptyCount;
            _lastNonEmptyCount = newCount;

            if (newCount < oldCount) {
                setTimeout(function () {
                    if (!editorRef.current || editorRef.current.isDestroyed) return;
                    removeEmptyContainers();
                }, 0);
            }
        });

        var _healPending = false;
        function healViewDesync() {
            if (_healPending) return;
            if (!editor || editor.isDestroyed || !editor.view) return;
            var dom = editor.view.dom;
            if (!dom || !dom.isConnected) return;
            if (dom.childElementCount > 0) return;

            _healPending = true;
            requestAnimationFrame(function () {
                _healPending = false;
                if (!editor || editor.isDestroyed || !editor.view) return;
                var dom2 = editor.view.dom;
                if (!dom2 || !dom2.isConnected) return;
                if (dom2.childElementCount > 0) return;

                var stateHasContent = false;
                editor.state.doc.forEach(function (node) {
                    if (node.textContent.trim()) { stateHasContent = true; return; }
                    var nm = node.type.name;
                    if (nm === 'image' || nm === 'emoji' || nm === 'liteYouTube' || nm === 'liteVimeo' ||
                        nm === 'linkPreview' || nm === 'imageUploadPlaceholder' || nm === 'horizontalRule') {
                        stateHasContent = true;
                    }
                });
                if (!stateHasContent) return;

                console.warn('[EditorModule] View desync detected — scheduling rebuild.');
                scheduleEditorRebuild();
            });
        }
        editor.on('transaction', function (tr) { if (tr.docChanged) healViewDesync(); });
        setTimeout(healViewDesync, 0);

        function updateActive() {
            undoBtn.disabled = !editor.can().undo();
            redoBtn.disabled = !editor.can().redo();
            boldBtn.classList.toggle('active', editor.isActive('bold'));
            italicBtn.classList.toggle('active', editor.isActive('italic'));
            underlineBtn.classList.toggle('active', editor.isActive('underline'));
            strikeBtn.classList.toggle('active', editor.isActive('strike'));
            blockquoteBtn.classList.toggle('active', editor.isActive('blockquote'));
            codeBtn.classList.toggle('active', editor.isActive('code') || editor.isActive('codeBlock'));
            spoilerBtn.classList.toggle('active', editor.isActive('spoiler'));
            nsfwBtn.classList.toggle('active', editor.isActive('nsfw'));
            linkBtn.classList.toggle('active', editor.isActive('link'));
            var hOn = editor.isActive('heading', { level: 1 }) || editor.isActive('heading', { level: 2 }) || editor.isActive('heading', { level: 3 });
            headBtn.style.backgroundColor = hOn ? 'var(--primary-color)' : '';
            headBtn.style.color = hOn ? 'white' : '';
        }
        editor.on('selectionUpdate', updateActive);
        editor.on('transaction', updateActive);
        updateActive();

        var editorRoot = editorEl.querySelector('.ProseMirror');
        if (editorRoot) {
            editorRoot.setAttribute('dropzone', 'copy');
            editorRoot.addEventListener('dragover', function (e) { e.preventDefault(); });
            editorRoot.addEventListener('drop', function (e) {
                e.preventDefault();
                var f = e.dataTransfer.files[0];
                if (f && f.type.startsWith('image/')) uploadImageToWorker(f);
            });
            setupImageToolbar(editorRoot, editor);
            setupSpoilerTitleEdit(editorRoot, editor);
            setupEmoticonAutocomplete(editor, editorRoot);
        }

        function setupImageToolbar(root, ed) {
            var scrollContainer = root.parentNode;

            var toolbarEl = document.createElement('div');
            toolbarEl.className = 'editor-image-toolbar';
            toolbarEl.style.display = 'none';

            var nsfwB = document.createElement('button');
            nsfwB.type = 'button'; nsfwB.className = 'editor-image-toolbar-btn'; nsfwB.title = 'Toggle NSFW blur';
            nsfwB.innerHTML = '<i class="fa-regular fa-eye-slash"></i> <span>NSFW</span>';

            var editB = document.createElement('button');
            editB.type = 'button'; editB.className = 'editor-image-toolbar-btn'; editB.title = 'Alt text & size';
            editB.innerHTML = '<i class="fa-regular fa-pen-to-square"></i> <span>Edit</span>';

            var rmB = document.createElement('button');
            rmB.type = 'button'; rmB.className = 'editor-image-toolbar-btn is-danger'; rmB.title = 'Remove image';
            rmB.innerHTML = '<i class="fa-regular fa-trash"></i>';

            toolbarEl.appendChild(nsfwB); toolbarEl.appendChild(editB); toolbarEl.appendChild(rmB);
            scrollContainer.appendChild(toolbarEl);

            var curImg = null, curPos = null;

            function findPos(img) {
                var p = null;
                ed.state.doc.descendants(function (node, pos) {
                    if (node.type.name === 'image' && node.attrs.src === img.getAttribute('src')) { p = pos; return false; }
                });
                return p;
            }
            function hide() { toolbarEl.style.display = 'none'; curImg = null; curPos = null; }
            function position(img) {
                var cr = scrollContainer.getBoundingClientRect();
                var ir = img.getBoundingClientRect();
                toolbarEl.style.display = 'flex';
                toolbarEl.style.top = (ir.top - cr.top + scrollContainer.scrollTop - toolbarEl.offsetHeight - 6) + 'px';
                var desiredLeft = ir.left - cr.left + scrollContainer.scrollLeft + ir.width / 2 - toolbarEl.offsetWidth / 2;
                var maxLeft = scrollContainer.scrollLeft + scrollContainer.clientWidth - toolbarEl.offsetWidth - 4;
                toolbarEl.style.left = Math.max(scrollContainer.scrollLeft + 4, Math.min(desiredLeft, maxLeft)) + 'px';
            }
            function show(img) {
                var p = findPos(img);
                if (p === null) { hide(); return; }
                curImg = img; curPos = p;
                nsfwB.classList.toggle('is-active', img.getAttribute('data-nsfw') === 'true');
                position(img);
            }
            function isEditable(img) {
                if (!img || img.tagName !== 'IMG') return false;
                if (img.classList.contains('twemoji')) return false;
                if (img.closest('.link-preview-card, .link-preview-simple')) return false;
                return true;
            }

            root.addEventListener('click', function (e) {
                var img = e.target.closest('img');
                if (img && root.contains(img) && isEditable(img)) { show(img); return; }
                hide();
            });
            toolbarEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
            nsfwB.addEventListener('click', function () {
                if (curPos === null) return;
                var n = ed.state.doc.nodeAt(curPos); if (!n || n.type.name !== 'image') return;
                var next = !n.attrs.nsfw;
                ed.view.dispatch(ed.state.tr.setNodeMarkup(curPos, undefined, Object.assign({}, n.attrs, { nsfw: next })));
                nsfwB.classList.toggle('is-active', next);
            });
            editB.addEventListener('click', function () {
                if (curPos === null) return;
                var p = curPos;
                var n = ed.state.doc.nodeAt(p); if (!n || n.type.name !== 'image') return;
                hide();
                showImageEditModal(n.attrs.alt === 'image' ? '' : (n.attrs.alt || ''), n.attrs.size || '', function (alt, size) {
                    var c = ed.state.doc.nodeAt(p); if (!c || c.type.name !== 'image') return;
                    ed.view.dispatch(ed.state.tr.setNodeMarkup(p, undefined, Object.assign({}, c.attrs, { alt: alt || 'image', size: size || null })));
                }, ed);
            });
            rmB.addEventListener('click', function () {
                if (curPos === null) return;
                var n = ed.state.doc.nodeAt(curPos); if (!n || n.type.name !== 'image') return;
                ed.view.dispatch(ed.state.tr.delete(curPos, curPos + n.nodeSize));
                hide(); ed.commands.focus();
            });
            ed.on('transaction', function () {
                if (!curImg || !curImg.isConnected) { hide(); return; }
                var p = findPos(curImg);
                if (p === null) { hide(); return; }
                curPos = p;
                nsfwB.classList.toggle('is-active', curImg.getAttribute('data-nsfw') === 'true');
                position(curImg);
            });
            addGlobalListener(window, 'resize', function () { if (curImg && curImg.isConnected) position(curImg); });
            addGlobalListener(document, 'mousedown', function (e) {
                if (!toolbarEl.contains(e.target) && !root.contains(e.target)) hide();
            });
        }

        function setupSpoilerTitleEdit(root, ed) {
            root.addEventListener('click', function (e) {
                var sp = e.target.closest('div.spoiler');
                if (!sp || !root.contains(sp)) return;
                var r = sp.getBoundingClientRect();
                if (e.clientY - r.top > 36) return;
                e.preventDefault();
                var p = null;
                ed.state.doc.descendants(function (node, pos) {
                    if (node.type.name === 'spoiler' && ed.view.nodeDOM(pos) === sp) { p = pos; return false; }
                });
                if (p === null) return;
                var n = ed.state.doc.nodeAt(p);
                showSpoilerTitleModal((n && n.attrs.title) || '', function (title) {
                    var c = ed.state.doc.nodeAt(p); if (!c || c.type.name !== 'spoiler') return;
                    ed.view.dispatch(ed.state.tr.setNodeMarkup(p, undefined, { title: title || null }));
                }, ed);
            });
        }

        function setupEmoticonAutocomplete(ed, root) {
            var pop = document.createElement('div');
            pop.className = 'modern-emoji-autocomplete';
            pop.setAttribute('role', 'listbox');
            pop.style.display = 'none';
            document.body.appendChild(pop);

            var all = Object.keys(EMOJI_NAME_MAP).map(function (name) { return { name: name, emoji: EMOJI_NAME_MAP[name] }; });
            var cur = null, idx = 0;

            function hide() { pop.style.display = 'none'; cur = null; }
            function show(items, from, to) {
                cur = { items: items, from: from, to: to }; idx = 0;
                pop.innerHTML = items.map(function (item, i) {
                    var cp = emojiToCodePoint(item.emoji);
                    return '<button type="button" class="emoji-ac-item' + (i === 0 ? ' is-selected' : '') + '" role="option" data-index="' + i + '">' +
                        '<img src="' + TWEMOJI_BASE + cp + '.svg" alt="' + escapeHtml(item.emoji) + '" width="20" height="20">' +
                        '<span>:' + escapeHtml(item.name) + ':</span></button>';
                }).join('');
                var sel = window.getSelection();
                if (sel && sel.rangeCount) {
                    var r = sel.getRangeAt(0).getBoundingClientRect();
                    pop.style.left = Math.min(r.left, window.innerWidth - 220) + 'px';
                    pop.style.top = (r.bottom + 4) + 'px';
                }
                pop.style.display = 'block';
                pop.querySelectorAll('.emoji-ac-item').forEach(function (b) {
                    b.onmousedown = function (e) { e.preventDefault(); apply(parseInt(b.getAttribute('data-index'), 10)); };
                });
            }
            function apply(i) {
                if (!cur) return;
                var item = cur.items[i]; if (!item) return;
                var cp = emojiToCodePoint(item.emoji);
                ed.chain().focus()
                    .deleteRange({ from: cur.from, to: cur.to })
                    .insertContent({ type: 'emoji', attrs: { src: TWEMOJI_BASE + cp + '.svg', alt: item.emoji, loading: 'lazy', decoding: 'async', width: 24, height: 24 } })
                    .run();
                pushEmojiRecent(item.emoji);
                hide();
            }

            ed.on('selectionUpdate', function () {
                var sel = ed.state.selection;
                if (!sel.empty) { hide(); return; }
                var $f = sel.$from;
                var text = $f.parent.textBetween(Math.max(0, $f.parentOffset - 24), $f.parentOffset, '\uFFFC');
                var m = text.match(/(?:^|\s):([a-z0-9_]{1,20})$/i);
                if (!m) { hide(); return; }
                var q = m[1].toLowerCase();
                var matches = all.filter(function (e) { return e.name.indexOf(q) === 0; }).slice(0, 6);
                if (!matches.length) { hide(); return; }
                show(matches, sel.from - m[1].length - 1, sel.from);
            });

            root.addEventListener('keydown', function (e) {
                if (!cur) return;
                if (e.key === 'ArrowDown') {
                    e.preventDefault(); idx = (idx + 1) % cur.items.length;
                    pop.querySelectorAll('.emoji-ac-item').forEach(function (el, i) { el.classList.toggle('is-selected', i === idx); });
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault(); idx = (idx - 1 + cur.items.length) % cur.items.length;
                    pop.querySelectorAll('.emoji-ac-item').forEach(function (el, i) { el.classList.toggle('is-selected', i === idx); });
                } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(idx); }
                else if (e.key === 'Escape') { e.preventDefault(); hide(); }
            });
            addGlobalListener(document, 'mousedown', function (e) { if (!pop.contains(e.target) && !root.contains(e.target)) hide(); });
        }

        function updateSendState() {
            if (!submitBtn || !editorRef.current) return;
            var html = editorRef.current.getHTML();
            var contentEmpty = editorContentIsEmpty(html);
            var titleMissing = opts.metaSection && typeof opts.metaSection.isReady === 'function' && !opts.metaSection.isReady();
            submitBtn.disabled = contentEmpty || !!titleMissing;
            if (previewBtn) previewBtn.disabled = contentEmpty;
            if (contentEmpty && previewArea && previewArea.style.display !== 'none') {
                previewArea.style.display = 'none';
                previewBtn.innerHTML = '<i class="fa-regular fa-eye"></i> Preview';
            }
        }
        updateSendState();

        previewBtn.onclick = function () {
            if (!editorRef.current) return;
            var isHidden = previewArea.style.display === 'none';
            if (isHidden) {
                var html = editorRef.current.getHTML();
                if (editorContentIsEmpty(html)) { showToast('Write something before previewing', 'warning'); return; }
                previewArea.style.display = 'block';
                previewBtn.innerHTML = '<i class="fa-regular fa-eye-slash"></i> Hide Preview';
                updateLivePreview();
            } else {
                previewArea.style.display = 'none';
                previewBtn.innerHTML = '<i class="fa-regular fa-eye"></i> Preview';
            }
        };

        submitBtn.onclick = function () {
            if (!editorRef.current) return;
            var html = editorRef.current.getHTML();
            if (editorContentIsEmpty(html)) { showToast('Message cannot be empty', 'error'); return; }
            if (opts.metaSection && typeof opts.metaSection.validate === 'function') {
                if (!opts.metaSection.validate()) return;
            }
            if (opts.metaSection && typeof opts.metaSection.flush === 'function') {
                opts.metaSection.flush();
            }
            if (MAX_MESSAGE_LENGTH > 0 && editorRef.current.storage.characterCount.characters() > MAX_MESSAGE_LENGTH) {
                showToast('Message exceeds maximum length (' + MAX_MESSAGE_LENGTH + ')', 'error');
                return;
            }
            var legacy = syncToLegacyNow();
            if (opts.onSubmit) {
                opts.onSubmit(legacy, submitBtn);
            }
        };

        if (cancelBtn && opts.onCancel) {
            cancelBtn.onclick = function () {
                if (isDirty()) {
                    showDiscardDialog(function () { opts.onCancel(); });
                } else {
                    opts.onCancel();
                }
            };
        }

        host.__editorSync = syncToLegacyNow;

        return {
            editor: editor,
            getLegacy: function () {
                return syncToLegacyNow();
            },
            isDirty: isDirty,
            destroy: function () {
                if (_syncTimer) { clearTimeout(_syncTimer); _syncTimer = null; }
                if (livePreviewTimer) clearTimeout(livePreviewTimer);
                if (host && typeof host.__dockCleanup === 'function') host.__dockCleanup();
                try { editor.destroy(); } catch (e) {}
                host.innerHTML = '';
            }
        };
    }

    function showDiscardDialog(onConfirm) {
        var m = makeModalShell(360);
        m.box.innerHTML =
            '<h3 style="margin:0 0 var(--space-xs) 0;"><i class="fa-regular fa-triangle-exclamation"></i> Discard changes?</h3>' +
            '<p style="margin:0 0 var(--space-md) 0;color:var(--text-secondary);font-size:var(--text-sm);">You have unsaved edits. Closing the editor will discard them.</p>' +
            '<div style="display:flex;gap:var(--space-sm);justify-content:flex-end;">' +
                '<button id="d-keep" class="modern-btn modern-btn-secondary">Keep editing</button>' +
                '<button id="d-discard" class="modern-btn modern-btn-danger">Discard</button>' +
            '</div>';
        function close() { m.overlay.remove(); document.removeEventListener('keydown', onEsc); }
        function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
        document.addEventListener('keydown', onEsc);
        m.box.querySelector('#d-keep').onclick = close;
        m.box.querySelector('#d-discard').onclick = function () { close(); onConfirm(); };
        m.box.querySelector('#d-keep').focus();
    }

    function ensureToastHost() {
        var c = document.getElementById('modern-toast-container');
        if (!c) {
            c = document.createElement('div');
            c.id = 'modern-toast-container';
            document.body.appendChild(c);
        }
        return c;
    }

    function showToast(msg, type, duration) {
        type = type || 'info';
        duration = duration == null ? 3500 : duration;
        var container = ensureToastHost();
        var icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', warning: 'fa-exclamation-triangle', info: 'fa-info-circle' };
        var toast = document.createElement('div');
        toast.className = 'modern-toast modern-toast--' + type;
        toast.setAttribute('role', 'status');
        toast.innerHTML =
            '<span class="modern-toast-icon" aria-hidden="true"><i class="fa-regular ' + (icons[type] || icons.info) + '"></i></span>' +
            '<span class="modern-toast-text">' + escapeHtml(msg) + '</span>';
        container.appendChild(toast);
        setTimeout(function () {
            toast.classList.add('is-leaving');
            setTimeout(function () { toast.remove(); }, 250);
        }, duration);
    }

    function init() {
        if (isInitialized) return;
        isInitialized = true;

        if (document.body.id === 'send') {
            buildFullEditor();
            return;
        }
        if (document.body.id === 'topic') {
            buildFastReplyEditor();
            setupFastEditInterception();
            setupQuoteInterception();
        }
    }

    async function buildFullEditor() {
        var sendWrap = document.querySelector('.send');
        var legacyForm = document.querySelector('form#REPLIER_POST, form[name="REPLIER"]');
        var textarea = legacyForm && legacyForm.querySelector('textarea#Post');
        if (!sendWrap || !legacyForm || !textarea) return;
        if (document.querySelector('.modern-editor-container')) return;

        var rawInitial = textarea.value || '';

        var hasTopicTitle = !!legacyForm.querySelector('#TopicTitle');
        var codeInput = legacyForm.querySelector('input[name="CODE"]');
        var codeVal = codeInput ? codeInput.value : '';
        var isEditMode = (codeVal === '09') || /Editing a post/i.test(sendWrap.textContent);

        var headerLabel, submitLabel, placeholder, metaSection = null;
        if (hasTopicTitle && !isEditMode) {
            headerLabel = 'Posting as:';
            submitLabel = 'Post New Topic';
            placeholder = 'Write your topic…';
            metaSection = buildTopicMetaSection({ legacyForm: legacyForm, mode: 'create' });
        } else if (hasTopicTitle && isEditMode) {
            headerLabel = 'Editing as:';
            submitLabel = 'Save Changes';
            placeholder = 'Edit your topic…';
            metaSection = buildTopicMetaSection({ legacyForm: legacyForm, mode: 'edit' });
        } else if (isEditMode) {
            headerLabel = 'Editing as:';
            submitLabel = 'Save Changes';
            placeholder = 'Edit your post…';
        } else {
            headerLabel = 'Replying as:';
            submitLabel = 'Submit Post';
            placeholder = 'Write your reply…';
        }

        var container = document.createElement('div');
        container.className = 'modern-editor-container';
        sendWrap.parentNode.insertBefore(container, sendWrap.nextSibling);

        var initialHtml = await legacyToHtmlAsync(rawInitial);
        await buildEditorInto(container, {
            mode: 'full',
            initialHtml: initialHtml,
            headerLabel: headerLabel,
            submitLabel: submitLabel,
            placeholder: placeholder,
            metaSection: metaSection,
            onSync: function (legacy) {
                textarea.value = legacy;
                var fMatch = window.location.search.match(/[?&]f=(\d+)/);
                if (fMatch) {
                    try {
                        if (legacy) localStorage.setItem('f' + fMatch[1], legacy.trim());
                        else localStorage.removeItem('f' + fMatch[1]);
                    } catch (e) {}
                }
            },
            onSubmit: function (legacy, submitBtn) {
                textarea.value = legacy;
                var fMatch = window.location.search.match(/[?&]f=(\d+)/);
                if (fMatch) {
                    try { localStorage.removeItem('f' + fMatch[1]); } catch (e) {}
                }
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.innerHTML = '<i class="fa-regular fa-spinner fa-spin"></i> Submitting…';
                }
                var legacySubmitBtn = legacyForm.querySelector('input[name="submit_post"], button[name="submit_post"], input[type="submit"]');
                if (legacySubmitBtn) {
                    legacySubmitBtn.click();
                } else {
                    legacyForm.submit();
                }
            }
        });
    }

    async function buildFastReplyEditor() {
        var fastWrap = document.querySelector('#fast-reply');
        var legacyForm = fastWrap && fastWrap.querySelector('form[name="REPLIER"]');
        var textarea = legacyForm && legacyForm.querySelector('textarea#Post');
        if (!fastWrap || !legacyForm || !textarea) return;
        if (document.querySelector('.modern-editor-container')) return;

        var rawInitial = textarea.value || '';

        var container = document.createElement('div');
        container.className = 'modern-editor-container';
        fastWrap.parentNode.insertBefore(container, fastWrap.nextSibling);

        var initialHtml = await legacyToHtmlAsync(rawInitial);

        var instance = await buildEditorInto(container, {
            mode: 'reply',
            initialHtml: initialHtml,
            headerLabel: 'Replying as:',
            submitLabel: 'Submit Reply',
            placeholder: 'Write your reply…',
            onSync: function (legacy) {
                textarea.value = legacy;
                var tMatch = window.location.search.match(/[?&]t=(\d+)/);
                if (tMatch) {
                    try {
                        if (legacy) localStorage.setItem('t' + tMatch[1], legacy.trim());
                        else localStorage.removeItem('t' + tMatch[1]);
                    } catch (e) {}
                }
            },
            onSubmit: function (legacy, submitBtn) {
                textarea.value = legacy;
                var tMatch = window.location.search.match(/[?&]t=(\d+)/);
                if (tMatch) {
                    try { localStorage.removeItem('t' + tMatch[1]); } catch (e) {}
                }
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.innerHTML = '<i class="fa-regular fa-spinner fa-spin"></i> Submitting…';
                }
                legacyForm.submit();
            }
        });

        container.__editorInstance = instance;
    }

    async function appendQuoteToReplyEditor(quoteLegacyText, triggerBtn) {
        var container = document.querySelector('.modern-editor-container');
        var instance = container && container.__editorInstance;
        var ed = instance && instance.editor;
        if (!ed || ed.isDestroyed) return false;

        var quoteHtml = await legacyToHtmlAsync(quoteLegacyText);
        if (!quoteHtml) return false;

        if (container.classList.contains('is-docked') && container.classList.contains('is-minified')) {
            var dockHeader = container.querySelector('.modern-dock-header');
            if (dockHeader) dockHeader.click();
        }

        if (!container.classList.contains('is-docked')) {
            container.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        var endPos = ed.state.doc.content.size;
        ed.chain()
            .focus()
            .setTextSelection(endPos)
            .insertContent(quoteHtml)
            .run();

        var afterPos = ed.state.doc.content.size;
        var lastChild = ed.state.doc.lastChild;
        if (!lastChild || lastChild.type.name !== 'paragraph' || lastChild.content.size !== 0) {
            ed.chain().focus().insertContentAt(afterPos, { type: 'paragraph' }).run();
        }
        ed.chain().focus('end').run();

        if (typeof container.__editorSync === 'function') container.__editorSync();

        if (triggerBtn) {
            triggerBtn.classList.add('is-quoted');
            var icon = triggerBtn.querySelector('i');
            var origClass = icon ? icon.className : '';
            if (icon) icon.className = 'fa-regular fa-check';
            setTimeout(function () {
                triggerBtn.classList.remove('is-quoted');
                if (icon && origClass) icon.className = origClass;
            }, 1500);
        }

        return true;
    }

    function setupQuoteInterception() {
        var handler = function (e) {
            var link = e.target.closest('a[href*="CODE=02"][href*="qpid="]');
            if (!link) return;
            var href = link.getAttribute('href');
            if (!href) return;

            var container = document.querySelector('.modern-editor-container');
            if (!container || !container.__editorInstance || !container.__editorInstance.editor) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();

            if (link.dataset.quoteLoading === '1') return;
            link.dataset.quoteLoading = '1';
            link.classList.add('is-loading');

            _quoteQueue = _quoteQueue.then(async function () {
                try {
                    var res = await fetchHtmlDecoded(href, { credentials: 'include' });
                    var doc = new DOMParser().parseFromString(res.text, 'text/html');
                    var ta = doc.querySelector('textarea#Post');
                    if (!ta || !ta.value || !ta.value.trim()) {
                        throw new Error('Quote textarea empty');
                    }
                    var ok = await appendQuoteToReplyEditor(ta.value, link);
                    if (!ok) throw new Error('Could not insert quote');
                } catch (err) {
                    console.warn('[EditorModule] Quote interception failed, navigating:', err);
                    window.location.href = href;
                } finally {
                    delete link.dataset.quoteLoading;
                    link.classList.remove('is-loading');
                }
            });
        };

        addGlobalListener(document, 'click', handler, true);
    }

    function getTopicAndForumIds() {
        var mT = window.location.search.match(/[?&]t=(\d+)/);
        var mF = window.location.search.match(/[?&]f=(\d+)/);
        var f = mF ? mF[1] : null;
        if (!f) {
            var bc = document.querySelector('.nav a[href*="?f="]');
            if (bc) {
                var mf2 = bc.getAttribute('href').match(/[?&]f=(\d+)/);
                if (mf2) f = mf2[1];
            }
        }
        if (!f) {
            var fr = document.querySelector('#fast-reply form input[name="f"]');
            if (fr) f = fr.value;
        }
        return { t: mT ? mT[1] : null, f: f };
    }

    function setupFastEditInterception() {
        var handler = function (e) {
            var btn = e.target.closest('a.fast-edit-btn');
            if (!btn) return;
            e.preventDefault(); e.stopPropagation();
            var href = btn.getAttribute('href');
            var m = href && href.match(/[?&]p=(\d+)/);
            var postId = m ? m[1] : null;
            if (!postId) { window.location.href = href; return; }
            var postCard = btn.closest('.modern-post-card[data-post-id="' + postId + '"]');
            if (!postCard) { window.location.href = href; return; }
            if (_activeFastEdits.has(postId)) {
                var ed = _activeFastEdits.get(postId).instance;
                if (ed && ed.editor) ed.editor.commands.focus();
                return;
            }
            startFastEdit(postId, postCard, href);
        };
        addGlobalListener(document, 'click', handler, true);
    }

    async function startFastEdit(postId, postCard, editUrl) {
        var ids = getTopicAndForumIds();
        if (!ids.t || !ids.f) { window.location.href = editUrl; return; }

        var contentEl = postCard.querySelector('.post-content');
        if (!contentEl) { window.location.href = editUrl; return; }

        var loader = document.createElement('div');
        loader.className = 'modern-fastedit-loading';
        loader.innerHTML = '<i class="fa-regular fa-spinner fa-spin"></i> Loading post…';
        contentEl.style.display = 'none';
        contentEl.parentNode.insertBefore(loader, contentEl.nextSibling);

        var session = { postCard: postCard, contentEl: contentEl, loader: loader, container: null, instance: null };
        _activeFastEdits.set(postId, session);

        try {
            var res = await fetchHtmlDecoded(editUrl, { credentials: 'include' });
            var pageCharset = res.charset;
            var doc = new DOMParser().parseFromString(res.text, 'text/html');
            var form = doc.querySelector('form#REPLIER_POST, form[name="REPLIER"]');
            var ta = form && form.querySelector('textarea#Post');
            if (!form || !ta) throw new Error('Edit form not found in response');

            var hiddenPairs = [];
            form.querySelectorAll('input[type="hidden"]').forEach(function (inp) {
                if (inp.name) hiddenPairs.push([inp.name, inp.value]);
            });
            var topicTitleInp = form.querySelector('input[name="TopicTitle"]');
            var topicDescInp = form.querySelector('input[name="TopicDesc"]');
            var enablesigInp = form.querySelector('input[name="enablesig"]');
            var trackTopicInp = form.querySelector('input[name="track_topic"]');
            var modOptionsSel = form.querySelector('select[name="mod_options"]');
            var submitInp = form.querySelector('input[type="submit"]');

            if (topicTitleInp && !topicTitleInp.disabled) {
                loader.remove();
                contentEl.style.display = '';
                _activeFastEdits.delete(postId);
                window.location.href = editUrl;
                return;
            }

            var initialHtml = await legacyToHtmlAsync(ta.value || '');

            loader.remove();

            var container = document.createElement('div');
            container.className = 'modern-editor-container modern-fastedit-container';
            contentEl.parentNode.insertBefore(container, contentEl.nextSibling);
            session.container = container;

            var instance = await buildEditorInto(container, {
                mode: 'fastedit',
                initialHtml: initialHtml,
                hideHeader: true,
                submitLabel: 'Save changes',
                placeholder: 'Edit your post…',
                onCancel: function () { cancelFastEdit(postId); },
                onSubmit: function (legacy, submitBtn) {
                    saveFastEdit(postId, {
                        hiddenPairs: hiddenPairs,
                        topicTitle: topicTitleInp ? topicTitleInp.value : null,
                        topicDesc: topicDescInp ? topicDescInp.value : null,
                        enablesig: enablesigInp ? (enablesigInp.checked ? '1' : '0') : null,
                        trackTopic: trackTopicInp ? (trackTopicInp.checked ? '1' : '0') : null,
                        modOptions: modOptionsSel ? modOptionsSel.value : null,
                        submitName: submitInp ? submitInp.name : 'submit_post',
                        submitValue: submitInp ? submitInp.value : 'Submit Modified Post',
                        postValue: legacy,
                        pageCharset: pageCharset
                    }, submitBtn);
                }
            });
            session.instance = instance;
        } catch (err) {
            console.error('[EditorModule] Fast-edit setup failed:', err);
            cancelFastEdit(postId);
            showToast('Could not open inline editor, opening edit page…', 'warning');
            window.location.href = editUrl;
        }
    }

    function cancelFastEdit(postId) {
        var session = _activeFastEdits.get(postId);
        if (!session) return;
        if (session.instance) session.instance.destroy();
        if (session.loader && session.loader.parentNode) session.loader.remove();
        if (session.container && session.container.parentNode) session.container.remove();
        if (session.contentEl) session.contentEl.style.display = '';
        _activeFastEdits.delete(postId);
    }

    async function saveFastEdit(postId, payload, submitBtn) {
        var session = _activeFastEdits.get(postId);
        if (!session) return;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-regular fa-spinner fa-spin"></i> Saving…';
        }

        var pairs = payload.hiddenPairs.slice();
        if (payload.topicTitle != null) pairs.push(['TopicTitle', payload.topicTitle]);
        if (payload.topicDesc != null) pairs.push(['TopicDesc', payload.topicDesc]);
        pairs.push(['Post', payload.postValue]);
        if (payload.enablesig != null) pairs.push(['enablesig', payload.enablesig]);
        if (payload.trackTopic != null) pairs.push(['track_topic', payload.trackTopic]);
        if (payload.modOptions != null) pairs.push(['mod_options', payload.modOptions]);
        if (payload.submitName) pairs.push([payload.submitName, payload.submitValue]);

        var bodyStr = buildFormBody(pairs, payload.pageCharset);

        try {
            var postResp = await fetch('/', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: bodyStr
            });
            if (!postResp.ok) throw new Error('HTTP ' + postResp.status);

            var ids = getTopicAndForumIds();
            var url = '/?t=' + ids.t + (window.location.search.match(/[?&]st=\d+/) ? '&' + window.location.search.match(/[?&]st=\d+/)[0].slice(1) : '');
            var topicRes = await fetchHtmlDecoded(url, { credentials: 'include' });
            var doc = new DOMParser().parseFromString(topicRes.text, 'text/html');

            var renderedPost = null;
            doc.querySelectorAll('tr[id^="p"]').forEach(function (tr) {
                var idAttr = tr.id.replace(/^p/, '');
                if (idAttr === String(postId)) {
                    renderedPost = tr.querySelector('.color') || tr.querySelector('[id^="post_"]');
                }
            });
            if (!renderedPost) {
                var byId = doc.getElementById('post_' + postId) || doc.getElementById('p' + postId);
                if (byId) renderedPost = byId.querySelector('.color') || byId;
            }

            if (renderedPost) {
                session.contentEl.innerHTML = renderedPost.innerHTML;
                cancelFastEdit(postId);
                if (window.ForumPostsModule && typeof window.ForumPostsModule.refreshPostCard === 'function') {
                    window.ForumPostsModule.refreshPostCard(session.postCard);
                } else {
                    if (window.twemoji) window.twemoji.parse(session.contentEl, { base: TWEMOJI_BASE, ext: '.svg' });
                }
                showToast('Post updated', 'success');
            } else {
                window.location.reload();
            }
        } catch (err) {
            console.error('[EditorModule] Fast-edit save failed:', err);
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<i class="fa-regular fa-floppy-disk"></i> Save changes';
            }
            showToast('Failed to save changes. Please try again.', 'error');
        }
    }

    function destroy() {
        _activeFastEdits.forEach(function (_, postId) { cancelFastEdit(postId); });
        _boundHandlers.forEach(function (b) { b.el.removeEventListener(b.type, b.handler, b.opts); });
        _boundHandlers = [];
        if (_dropdownBackdrop) { _dropdownBackdrop.remove(); _dropdownBackdrop = null; }
        _observerIds.forEach(function (id) {
            if (window.ForumCoreObserver && window.ForumCoreObserver.unregister) {
                window.ForumCoreObserver.unregister(id);
            }
        });
        _observerIds = [];
        isInitialized = false;
    }

    return {
        init: init,
        destroy: destroy,
        buildEditorInto: buildEditorInto,
        legacyToHtml: legacyToHtml,
        legacyToHtmlAsync: legacyToHtmlAsync,
        htmlToLegacy: htmlToLegacy,
        showToast: showToast,
        CONFIG: CONFIG
    };
})(window.ForumUtils || {}, window.ForumEventBus || {});

window.EditorModule = EditorModule;

(function bootstrap() {
    function start() {
        if (document.body.id === 'send' || document.body.id === 'topic') {
            EditorModule.init();
        }
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
