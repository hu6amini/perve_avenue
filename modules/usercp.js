// modules/usercp.js
/**
 * User control panel (body#user, act=UserCP) — modern settings UI.
 *
 * The legacy forms stay in the DOM and stay the source of truth: field names,
 * ids, hidden inputs (act, c, CODE, s) and the page's own inline scripts all keep
 * working. This module only adds classes, labels, helpers and previews around them.
 * Layout and look live in modern-forum.css (section 35) and apply from first paint;
 * everything here is an enhancement on top of that.
 *
 * Pages (taken from the current tab's CODE):
 *   01 Profile   02 Email & notifications   04 Forum settings
 *   22 Signature 24 Avatar                  28 Password
 */
var UserCPModule = (function (Utils) {
    'use strict';

    var NAME = 'UserCPModule';
    var initialized = false;

    var NAV = {
        '01': { icon: 'fa-user',           short: 'Profile' },
        '24': { icon: 'fa-image-portrait', short: 'Avatar' },
        '22': { icon: 'fa-signature',      short: 'Signature' },
        '04': { icon: 'fa-sliders',        short: 'Settings' },
        '02': { icon: 'fa-bell',           short: 'Email' },
        '28': { icon: 'fa-key',            short: 'Password' }
    };

    // ------------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------------
    function qs(sel, root) { return (root || document).querySelector(sel); }
    function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    function codeOf(href) { var m = /[?&]CODE=(\d+)/.exec(href || ''); return m ? m[1] : ''; }
    function el(tag, className, text) {
        var n = document.createElement(tag);
        if (className) n.className = className;
        if (text != null) n.textContent = text;
        return n;
    }
    function debounce(fn, ms) {
        var t;
        return function () {
            var args = arguments, self = this;
            clearTimeout(t);
            t = setTimeout(function () { fn.apply(self, args); }, ms);
        };
    }
    function isControl(n) {
        if (!n || !n.tagName) return false;
        var t = n.tagName.toLowerCase();
        if (t === 'select' || t === 'textarea') return true;
        if (t !== 'input') return false;
        var type = (n.getAttribute('type') || 'text').toLowerCase();
        return ['hidden', 'button', 'submit', 'image', 'reset'].indexOf(type) === -1;
    }

    // ------------------------------------------------------------------------
    // sanitiser for the live previews (member title, interests)
    // Builds new nodes from a whitelist, so scripts, event handlers, javascript:
    // links and anything unknown never reach the page.
    // ------------------------------------------------------------------------
    var SAFE_TAGS = { a: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, del: 1, sup: 1, sub: 1, small: 1, span: 1, br: 1, img: 1 };
    var DROP_TAGS = { script: 1, style: 1, iframe: 1, object: 1, embed: 1, link: 1, meta: 1, form: 1, input: 1, button: 1,
                      textarea: 1, select: 1, svg: 1, math: 1, video: 1, audio: 1, template: 1, noscript: 1, base: 1 };

    function safeUrl(u) {
        u = (u || '').trim();
        return /^https?:\/\//i.test(u) ? u : '';
    }
    function safeClass(c) {
        c = (c || '').trim();
        return /^[\w\- ]{1,100}$/.test(c) ? c : '';
    }
    function safeStyle(s) {
        var out = [];
        (s || '').split(';').forEach(function (decl) {
            var i = decl.indexOf(':');
            if (i < 0) return;
            var p = decl.slice(0, i).trim().toLowerCase();
            var v = decl.slice(i + 1).trim();
            if ((p === 'color' || p === 'font-size' || p === 'font-weight') &&
                /^[#a-z0-9 .,()%-]{1,40}$/i.test(v) && !/url|expression|var\(/i.test(v)) {
                out.push(p + ':' + v);
            }
        });
        return out.join(';');
    }
    function sizeAttr(v) {
        var n = parseInt(v, 10);
        return n > 0 && n <= 400 ? String(n) : '';
    }

    function cleanInto(source, target) {
        Array.prototype.forEach.call(source.childNodes, function (child) {
            if (child.nodeType === 3) { target.appendChild(document.createTextNode(child.nodeValue)); return; }
            if (child.nodeType !== 1) return;
            var tag = child.tagName.toLowerCase();
            if (DROP_TAGS[tag]) return;
            if (!SAFE_TAGS[tag]) { cleanInto(child, target); return; }   // unknown tag: keep its text, drop the tag

            var out;
            if (tag === 'a') {
                var href = safeUrl(child.getAttribute('href'));
                if (!href) { cleanInto(child, target); return; }
                out = document.createElement('a');
                out.setAttribute('href', href);
                out.setAttribute('target', '_blank');
                out.setAttribute('rel', 'noopener noreferrer nofollow');
            } else if (tag === 'img') {
                var src = safeUrl(child.getAttribute('src'));
                if (!src) return;
                out = document.createElement('img');
                out.setAttribute('src', src);
                out.setAttribute('alt', child.getAttribute('alt') || '');
                out.setAttribute('loading', 'lazy');
                out.setAttribute('decoding', 'async');
                out.setAttribute('referrerpolicy', 'no-referrer');
                var w = sizeAttr(child.getAttribute('width')), h = sizeAttr(child.getAttribute('height'));
                if (w) out.setAttribute('width', w);
                if (h) out.setAttribute('height', h);
            } else {
                out = document.createElement(tag);
            }
            var cls = safeClass(child.getAttribute('class'));
            if (cls) out.setAttribute('class', cls);
            if (tag !== 'img') {
                var st = safeStyle(child.getAttribute('style'));
                if (st) out.setAttribute('style', st);
            }
            cleanInto(child, out);
            target.appendChild(out);
        });
    }

    function sanitizeHtml(html) {
        var frag = document.createDocumentFragment();
        var parsed = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
        cleanInto(parsed.body, frag);
        return frag;
    }

    // ------------------------------------------------------------------------
    // navigation (the legacy ul.tabs)
    // ------------------------------------------------------------------------
    function enhanceNav(root) {
        var nav = qs('ul.tabs', root);
        if (!nav) return '';
        var current = '';
        nav.setAttribute('aria-label', 'Account settings');
        qsa('li', nav).forEach(function (li) {
            var a = qs('a', li);
            if (!a) return;
            var code = codeOf(a.getAttribute('href'));
            if (li.classList.contains('current')) { current = code; a.setAttribute('aria-current', 'page'); }
            var meta = NAV[code];
            if (!meta || qs('.ucp-nav-icon', a)) return;
            var full = a.textContent.trim();
            a.textContent = '';
            var icon = el('i', 'fa-regular ' + meta.icon + ' ucp-nav-icon');
            icon.setAttribute('aria-hidden', 'true');
            a.appendChild(icon);
            a.appendChild(el('span', 'ucp-nav-full', full));
            var shortEl = el('span', 'ucp-nav-short', meta.short);
            shortEl.setAttribute('aria-hidden', 'true');
            a.appendChild(shortEl);
        });
        var cur = qs('li.current', nav);
        if (cur && nav.scrollWidth > nav.clientWidth) {
            nav.scrollLeft = Math.max(0, cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2);
        }
        return current;
    }

    // ------------------------------------------------------------------------
    // rows and controls
    // ------------------------------------------------------------------------
    var uid = 0;
    function enhanceRows(root) {
        qsa('.main_list .list > li', root).forEach(function (li) {
            var cells = Array.prototype.filter.call(li.children, function (c) {
                return c.classList && c.classList.contains('Sub') && c.classList.contains('Item');
            });
            if (cells.length < 2) {
                if (!qs('input:not([type=hidden]), select, textarea', li)) li.classList.add('is-note');
                return;
            }
            var first = cells[0], last = cells[cells.length - 1];
            var controls = qsa('input, select, textarea', last).filter(isControl);
            var firstControls = qsa('input', first).filter(isControl);
            if (!controls.length && !firstControls.length) { li.classList.add('is-note'); return; }

            if (firstControls.length === 1 && /^(checkbox|radio)$/i.test(firstControls[0].type)) {
                li.classList.add(firstControls[0].type === 'radio' ? 'is-choice' : 'is-toggle');
                return;
            }
            if (controls.length >= 1) li.classList.add('is-field');
            if (controls.length === 1 && controls[0].tagName === 'SELECT' && qs('label img, label i', last)) last.classList.add('ucp-icon-field');
            if (controls.length === 1 && controls[0].tagName === 'TEXTAREA') li.classList.add('is-tall');
            if (first.textContent.trim().length > 40) li.classList.add('is-wide-label');
            // a lone checkbox in the last cell: label on the left, switch on the right
            if (controls.length === 1 && controls[0].type === 'checkbox') li.classList.add('is-toggle-end');
            // name the control after the text next to it, without touching the markup
            if (controls.length === 1 && !controls[0].getAttribute('aria-labelledby')) {
                var hasTextLabel = Array.prototype.some.call(controls[0].labels || [], function (l) {
                    return l.textContent.trim();
                });
                if (!hasTextLabel && first.textContent.trim()) {
                    if (!first.id) first.id = 'ucp-lbl-' + (++uid);
                    controls[0].setAttribute('aria-labelledby', first.id);
                }
            }
            if (qsa('select', last).length >= 2) li.classList.add('is-inline-selects');
        });
    }

    function enhanceControls(root) {
        qsa('input[type=checkbox]', root).forEach(function (c) { c.classList.add('ucp-switch'); });
        qsa('.main_list .list > li', root).forEach(function (li) {
            if (li.closest('.tabs2') || qs('.tabs2', li)) return;   // the avatar source tabs are a segmented control
            var radio = null;
            Array.prototype.some.call(li.children, function (c) {
                if (c.classList && c.classList.contains('Sub')) { radio = qs('input[type=radio]', c); }
                return !!radio;
            });
            if (!radio) return;
            li.classList.add('ucp-choice');
            var sync = function () { li.classList.toggle('is-checked', radio.checked); };
            radio.form && radio.form.addEventListener('change', function () {
                qsa('.ucp-choice', radio.form).forEach(function (n) {
                    var r = qs('input[type=radio]', n);
                    n.classList.toggle('is-checked', !!(r && r.checked));
                });
            });
            sync();
        });
        qsa('textarea[maxlength]', root).forEach(addCounter);
    }

    function addCounter(field) {
        var max = parseInt(field.getAttribute('maxlength'), 10);
        if (!max || field.__ucpCounter) return;
        var c = el('div', 'ucp-counter');
        c.setAttribute('aria-hidden', 'true');
        field.insertAdjacentElement('afterend', c);
        function update() {
            var n = field.value.length;
            c.textContent = n + ' / ' + max;
            c.classList.toggle('is-near', n > max * 0.9);
        }
        field.addEventListener('input', update);
        update();
        field.__ucpCounter = c;
    }

    // ------------------------------------------------------------------------
    // save bar + unsaved-changes state
    // ------------------------------------------------------------------------
    function serialize(form) {
        var parts = [];
        new FormData(form).forEach(function (v, k) {
            if (k === 's' || k === 'act' || k === 'c' || k === 'CODE') return;
            parts.push(k + '=' + (typeof v === 'string' ? v : (v && v.name ? 'file:' + v.name + ':' + v.size : '')));
        });
        return parts.join('&');
    }

    function enhanceSaveBar(root) {
        var bars = qsa('.main_list > li > .darkbar', root);
        if (!bars.length) return;
        var bar = bars[bars.length - 1];
        var row = bar.parentNode;
        row.classList.add('ucp-savebar-row');

        var btn = qs('input[type=submit], input[type=button], button', bar);
        var form = (btn && btn.form) || qs('form[name="REPLIER"]', root) || qs('form', root);
        if (!form) return;

        var state = el('span', 'ucp-save-state', 'No changes');
        state.setAttribute('role', 'status');
        bar.insertBefore(state, bar.firstChild);

        var baseline = serialize(form);
        var dirty = false;
        var submitting = false;
        function refresh() {
            dirty = serialize(form) !== baseline;
            state.textContent = dirty ? 'Unsaved changes' : 'No changes';
            row.classList.toggle('is-dirty', dirty);
        }
        form.addEventListener('input', refresh);
        form.addEventListener('change', refresh);
        qsa('form', root).forEach(function (f) { f.addEventListener('submit', function () { submitting = true; }); });
        bar.addEventListener('click', function (e) {
            if (e.target.closest('input[type=submit], input[type=button], button')) submitting = true;
        });
        window.addEventListener('beforeunload', function (e) {
            if (!dirty || submitting) return;
            e.preventDefault();
            e.returnValue = '';
        });
        // the page may be restored with browser-filled values
        setTimeout(function () { baseline = serialize(form); refresh(); }, 400);
        root.__ucpRefresh = refresh;
    }

    // ------------------------------------------------------------------------
    // status icons used by the legacy inline scripts (nickname / email / password checks)
    // ------------------------------------------------------------------------
    function replaceAjaxOutput() {
        if (typeof window.ajaxOutput !== 'function' || window.ajaxOutput.__ucp) return;
        var fn = function (status, msg) {
            var icon = status === 'ok' ? 'fa-circle-check ucp-ok'
                     : status === 'ko' ? 'fa-circle-xmark ucp-ko'
                     : 'fa-triangle-exclamation ucp-warn';
            return '<i class="fa-regular ' + icon + '" aria-hidden="true"></i> ' + (msg || '');
        };
        fn.__ucp = true;
        window.ajaxOutput = fn;
    }

    // ------------------------------------------------------------------------
    // passwords (pages 02 and 28)
    // ------------------------------------------------------------------------
    function wrapPassword(input, autocomplete) {
        if (!input || input.closest('.ucp-pw')) return null;
        input.type = 'password';
        input.setAttribute('autocomplete', autocomplete);
        input.setAttribute('autocapitalize', 'off');
        input.spellcheck = false;
        input.classList.remove('pwd');
        ['font-family', 'font-size', 'line-height', 'width'].forEach(function (p) { input.style.removeProperty(p); });

        var wrap = el('span', 'ucp-pw');
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);

        var btn = el('button', 'ucp-pw-toggle');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Show password');
        btn.setAttribute('aria-pressed', 'false');
        var icon = el('i', 'fa-regular fa-eye');
        icon.setAttribute('aria-hidden', 'true');
        btn.appendChild(icon);
        wrap.appendChild(btn);

        function setVisible(v) {
            input.type = v ? 'text' : 'password';
            btn.setAttribute('aria-pressed', v ? 'true' : 'false');
            btn.setAttribute('aria-label', v ? 'Hide password' : 'Show password');
            icon.className = 'fa-regular ' + (v ? 'fa-eye-slash' : 'fa-eye');
        }
        btn.addEventListener('click', function () { setVisible(input.type === 'password'); });
        wrap.__ucpSetVisible = setVisible;
        return wrap;
    }

    function scorePassword(v) {
        if (!v) return 0;
        var pts = 0;
        if (v.length >= 8) pts++;
        if (v.length >= 12) pts++;
        if (/[a-z]/.test(v) && /[A-Z]/.test(v)) pts++;
        if (/\d/.test(v)) pts++;
        if (/[^A-Za-z0-9]/.test(v)) pts++;
        var level = pts <= 1 ? 1 : pts === 2 ? 2 : pts === 3 ? 3 : 4;
        if (/^(.)\1+$/.test(v) || /^(password|passw0rd|12345678|qwertyui|11111111)/i.test(v)) level = 1;
        return level;
    }
    var METER_TEXT = ['', 'Weak', 'Fair', 'Good', 'Strong'];

    function addMeter(input) {
        var wrap = input.closest('.ucp-pw-row') || input.closest('.ucp-pw') || input;
        var meter = el('div', 'ucp-meter');
        meter.setAttribute('data-level', '0');
        for (var i = 0; i < 4; i++) meter.appendChild(el('span'));
        var text = el('div', 'ucp-meter-text');
        text.setAttribute('aria-live', 'polite');
        wrap.insertAdjacentElement('afterend', meter);
        meter.insertAdjacentElement('afterend', text);
        function update() {
            var lvl = scorePassword(input.value);
            meter.setAttribute('data-level', String(lvl));
            text.textContent = lvl ? 'Strength: ' + METER_TEXT[lvl] : '';
        }
        input.addEventListener('input', update);
        update();
        return update;
    }

    function enhancePasswordFields(root, spec) {
        var updates = {};
        Object.keys(spec).forEach(function (name) {
            var input = qs('input[name="' + name + '"]', root);
            if (!input) return;
            var pw = wrapPassword(input, spec[name]);
            if (name === 'new_pass_1') {
                // keep the page's "Random" button on the same row as the field
                var cell = pw && pw.parentNode;
                var rnd = cell && qs('input[type=button]', cell);
                if (rnd) {
                    var row = el('div', 'ucp-pw-row');
                    cell.insertBefore(row, pw);
                    row.appendChild(pw);
                    row.appendChild(rnd);
                    rnd.classList.add('ucp-btn-secondary');
                }
                updates.meter = addMeter(input);
            }
        });
        // the page's "Random" button fills new_pass_1: show it so it can be copied
        if (typeof window.generate === 'function' && !window.generate.__ucp) {
            var original = window.generate;
            var wrapped = function () {
                var r = original.apply(this, arguments);
                var f = qs('input[name="new_pass_1"]', root);
                var w = f && f.closest('.ucp-pw');
                if (w && w.__ucpSetVisible) w.__ucpSetVisible(true);
                if (updates.meter) updates.meter();
                return r;
            };
            wrapped.__ucp = true;
            window.generate = wrapped;
        }
    }

    // ------------------------------------------------------------------------
    // per page
    // ------------------------------------------------------------------------
    function addPreview(field, label) {
        if (!field || field.__ucpPreview) return;
        var box = el('div', 'ucp-preview');
        box.appendChild(el('div', 'ucp-preview-label', label));
        var body = el('div', 'ucp-preview-body');
        box.appendChild(body);
        field.parentNode.appendChild(box);
        var render = function () {
            var v = field.value;
            body.textContent = '';
            if (!v.trim()) { body.appendChild(el('span', 'ucp-preview-empty', 'Nothing to preview')); return; }
            body.appendChild(sanitizeHtml(v));
        };
        field.addEventListener('input', debounce(render, 150));
        render();
        field.__ucpPreview = box;
    }

    function enhanceProfile(root) {
        var form = qs('form[name="usercp"]', root);
        if (!form) return;
        var f = form.elements;
        if (f.UserName) { f.UserName.setAttribute('autocomplete', 'nickname'); f.UserName.setAttribute('autocapitalize', 'off'); }
        if (f.WebSite) { f.WebSite.setAttribute('inputmode', 'url'); f.WebSite.setAttribute('autocomplete', 'url'); }
        var omega = qs('input.codebuttons[value*="Ω"]', form);
        if (omega) {
            omega.setAttribute('aria-label', 'Character map');
            if (omega.parentNode && omega.parentNode.classList.contains('Sub')) omega.parentNode.classList.add('ucp-field-with-action');
        }
        addPreview(f.member_title, 'Preview');
        addPreview(f.Interests, 'Preview');
        replaceAjaxOutput();
    }

    function enhanceAvatar(root) {
        var form = qs('form[name="creator"]', root);
        if (!form) return;
        var img = qs('img[alt="Avatar"]', root);
        var url = form.elements.url_avatar;
        var file = form.elements.FILE_UPLOAD;
        var maxBytes = parseInt((form.elements.MAX_FILE_SIZE || {}).value, 10) || 0;
        var original = img ? img.getAttribute('src') : '';
        var blob = null;

        var status = el('div', 'ucp-avatar-status');
        status.setAttribute('role', 'status');
        if (img && img.parentNode) img.parentNode.appendChild(status);

        function note(text, kind) {
            status.textContent = text || '';
            status.className = 'ucp-avatar-status' + (kind ? ' is-' + kind : '');
        }
        function dims() {
            if (!img || !img.naturalWidth) return;
            var w = img.naturalWidth, h = img.naturalHeight;
            var over = w > 250 || h > 400;
            note(w + ' × ' + h + ' px' + (over ? ' — above the 250 × 400 limit' : ''), over ? 'warn' : 'ok');
        }
        function setSrc(src) {
            if (!img) return;
            img.onload = dims;
            img.onerror = function () { note('That image could not be loaded', 'bad'); };
            img.src = src;
        }
        function releaseBlob() {
            if (blob && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(blob);
            blob = null;
        }

        if (url) {
            url.setAttribute('inputmode', 'url');
            url.setAttribute('autocomplete', 'off');
            url.addEventListener('input', debounce(function () {
                var v = url.value.trim();
                releaseBlob();
                if (/^https?:\/\//i.test(v)) setSrc(v);
                else if (!v) { note('', ''); if (original) setSrc(original); }
                else note('Enter a full link that starts with http:// or https://', 'warn');
            }, 350));
        }

        if (file) {
            var zone = file.parentNode;
            if (zone) zone.classList.add('ucp-dropzone');
            file.addEventListener('change', function () {
                var picked = file.files && file.files[0];
                releaseBlob();
                if (!picked) { note('', ''); return; }
                if (!/^image\/(png|jpe?g|gif)$/i.test(picked.type)) {
                    note('Only .gif, .jpg and .png files are allowed', 'bad');
                    file.value = '';
                    return;
                }
                if (maxBytes && picked.size > maxBytes) {
                    note('That file is larger than ' + Math.round(maxBytes / 1048576) + ' MB', 'bad');
                    file.value = '';
                    return;
                }
                if (typeof URL.createObjectURL === 'function') { blob = URL.createObjectURL(picked); setSrc(blob); }
                else note(picked.name, 'ok');
            });
            if (zone) {
                ['dragenter', 'dragover'].forEach(function (t) {
                    zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-drag'); });
                });
                ['dragleave', 'drop'].forEach(function (t) {
                    zone.addEventListener(t, function () { zone.classList.remove('is-drag'); });
                });
                zone.addEventListener('drop', function (e) {
                    e.preventDefault();
                    var dt = e.dataTransfer;
                    if (!dt || !dt.files || !dt.files.length) return;
                    try { file.files = dt.files; } catch (err) { return; }
                    if (typeof window.select_upload === 'function') window.select_upload();
                    file.dispatchEvent(new Event('change', { bubbles: true }));
                });
            }
        }
    }

    function tippyText(node) {
        var raw = node.getAttribute('data-tippy-content') || '';
        if (!raw) return '';
        var d = new DOMParser().parseFromString(raw, 'text/html');
        return (d.body.textContent || '').replace(/\s*\(alt \+ \w\)\s*$/i, '').trim();
    }

    function enhanceSignature(root) {
        var area = qs('textarea#Post', root);
        if (area) area.setAttribute('spellcheck', 'true');
        var holder = qs('.codebuttons', root);
        holder = holder && holder.closest('li');
        if (holder) {
            holder.setAttribute('role', 'toolbar');
            holder.setAttribute('aria-label', 'Signature formatting');
            // icon-only controls get a name from their tooltip; clickable images become keyboard buttons
            qsa('button.codebuttons, input.codebuttons, select.codebuttons', holder).forEach(function (b) {
                if (!b.getAttribute('aria-label')) { var t = tippyText(b); if (t) b.setAttribute('aria-label', t); }
            });
            qsa('img[onclick]', holder).forEach(function (img) {
                var t = tippyText(img) || img.getAttribute('alt') || '';
                img.setAttribute('role', 'button');
                img.setAttribute('tabindex', '0');
                if (t) img.setAttribute('aria-label', t);
                img.addEventListener('keydown', function (e) {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); img.click(); }
                });
            });
        }
    }

    function enhanceSettings(root) {
        var form = qs('form[name="prefs"]', root);
        if (!form) return;
        // the legacy script keeps these flag/icon images in sync with the selects: leave them alone
        replaceAjaxOutput();
    }

    function enhanceEmail(root) {
        var form = qs('form[name="form1"]', root);
        if (!form) return;
        replaceAjaxOutput();
        enhancePasswordFields(root, { pass: 'current-password' });
        ['in_email_1', 'in_email_2'].forEach(function (n) {
            var f = form.elements[n];
            if (!f) return;
            f.setAttribute('inputmode', 'email');
            f.setAttribute('autocomplete', 'email');
            f.setAttribute('autocapitalize', 'off');
            f.spellcheck = false;
        });
    }

    function enhancePassword(root) {
        replaceAjaxOutput();
        enhancePasswordFields(root, { current_pass: 'current-password', new_pass_1: 'new-password', new_pass_2: 'new-password' });
        // the login options show the providers with 13px images: use brand icons
        qsa('img[alt="FB"]', root).forEach(function (img) {
            var i = el('i', 'fa-brands fa-facebook ucp-brand'); i.setAttribute('aria-label', 'Facebook'); img.replaceWith(i);
        });
        qsa('img[alt="G+"]', root).forEach(function (img) {
            var i = el('i', 'fa-brands fa-google ucp-brand'); i.setAttribute('aria-label', 'Google'); img.replaceWith(i);
        });
    }

    var PAGES = { '01': enhanceProfile, '24': enhanceAvatar, '22': enhanceSignature, '04': enhanceSettings, '02': enhanceEmail, '28': enhancePassword };

    // ------------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------------
    function run(root) {
        var code = enhanceNav(root);
        root.classList.add('ucp');
        root.setAttribute('data-ucp-page', code || 'x');
        enhanceRows(root);
        enhanceControls(root);
        if (PAGES[code]) PAGES[code](root);
        enhanceSaveBar(root);
    }

    function initialize() {
        if (initialized) return;
        if (!document.body || document.body.id !== 'user') return;
        var root = qs('.cp');
        if (!root) return;
        initialized = true;
        try {
            run(root);
        } catch (err) {
            console.error('[' + NAME + '] failed, legacy page left as is:', err);
        }
    }

    return {
        name: NAME,
        initialize: initialize,
        sanitizeHtml: sanitizeHtml,
        scorePassword: scorePassword
    };
})(typeof ForumDOMUtils !== 'undefined' ? ForumDOMUtils : (window.ForumDOMUtils || null));
