// modules/usercp.js
/**
 * User control panel (body#user, act=UserCP): modern account-settings UI.
 *
 * Same approach as profile.js: the legacy forms stay in the DOM, hidden by CSS, and are
 * the source of truth. The module reads them, renders clean modern markup next to them
 * and bridges every modern control back to its legacy field:
 *
 *   modern control  --writes value + fires input/change/keyup/blur-->  legacy field
 *   legacy field    --inline scripts (username/email checks) write-->  legacy status nodes
 *   legacy status   --mirrored by MutationObserver-->                  modern status line
 *   Save            --clicks the legacy submit button-->               ForumFree handles the POST
 *
 * So hidden inputs (act, c, CODE, s), field names and the page's own validation keep
 * working, and fields the modern UI does not show (gender, website, contacts) are submitted
 * exactly as they were.
 *
 * If anything throws while building, html.ucp-fallback is set and the legacy page comes back.
 *
 * Pages (from the current tab's CODE):
 *   01 Profile   24 Avatar   22 Signature   04 Settings   02 Email & notifications   28 Password
 *
 * Signature editor: editor-module.js mounts the TipTap editor into #ucp-signature-host and
 * reports through host.dataset.state ('ready' | 'unsupported'); until then (or if it never
 * loads) a plain textarea bound to the legacy #Post is shown.
 */
var UserCPModule = (function (Utils) {
    'use strict';

    var NAME = 'UserCPModule';
    var built = false;
    var idCounter = 0;

    var NAV = {
        '01': { icon: 'fa-user',           short: 'Profile' },
        '24': { icon: 'fa-image-portrait', short: 'Avatar' },
        '22': { icon: 'fa-signature',      short: 'Signature' },
        '04': { icon: 'fa-sliders',        short: 'Settings' },
        '02': { icon: 'fa-bell',           short: 'Email' },
        '28': { icon: 'fa-key',            short: 'Password' }
    };

    // ========================================================================
    // helpers
    // ========================================================================
    function qs(sel, root) { return (root || document).querySelector(sel); }
    function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    function nextId(prefix) { return 'ucp-' + prefix + '-' + (++idCounter); }
    function codeOf(href) { var m = /[?&]CODE=(\d+)/.exec(href || ''); return m ? m[1] : ''; }
    function trimText(node) { return (node && node.textContent || '').replace(/\s+/g, ' ').trim(); }
    function el(tag, className, text) {
        var n = document.createElement(tag);
        if (className) n.className = className;
        if (text != null) n.textContent = text;
        return n;
    }
    function icon(name, extra) {
        var i = document.createElement('i');
        i.className = (/fa-(brands|solid)/.test(name) ? '' : 'fa-regular ') + name + (extra ? ' ' + extra : '');
        i.setAttribute('aria-hidden', 'true');
        return i;
    }
    function fire(target, type) {
        if (!target) return;
        target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    }
    function debounce(fn, ms) {
        var t;
        return function () {
            var args = arguments, self = this;
            clearTimeout(t);
            t = setTimeout(function () { fn.apply(self, args); }, ms);
        };
    }

    // ========================================================================
    // sanitiser for previews and legacy status text
    // Builds new nodes from a whitelist, so scripts, event handlers, javascript:
    // links and anything unknown never reach the page.
    // ========================================================================
    var SAFE_TAGS = { a: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, del: 1, sup: 1, sub: 1, small: 1, span: 1, br: 1, img: 1 };
    var DROP_TAGS = { script: 1, style: 1, iframe: 1, object: 1, embed: 1, link: 1, meta: 1, form: 1, input: 1, button: 1,
                      textarea: 1, select: 1, svg: 1, math: 1, video: 1, audio: 1, template: 1, noscript: 1, base: 1 };

    function safeUrl(u) { u = (u || '').trim(); return /^https?:\/\//i.test(u) ? u : ''; }
    function safeClass(c) { c = (c || '').trim(); return /^[\w\- ]{1,100}$/.test(c) ? c : ''; }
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
    function sizeAttr(v) { var n = parseInt(v, 10); return n > 0 && n <= 400 ? String(n) : ''; }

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

    // Legacy status text (nickname / e-mail / password checks) comes with little status
    // images; show the same meaning with Font Awesome icons.
    function statusFragment(html) {
        if (!html || !String(html).trim()) return document.createDocumentFragment();
        var parsed = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
        qsa('img', parsed.body).forEach(function (img) {
            var probe = (img.getAttribute('src') || '') + ' ' + (img.getAttribute('style') || '');
            var cls = /\bko\b|ko\.|remove|error/i.test(probe) ? 'fa-regular fa-circle-xmark ucp-ko'
                    : /alert|warn/i.test(probe) ? 'fa-regular fa-triangle-exclamation ucp-warn'
                    : /\bok\b|ok\.|check/i.test(probe) ? 'fa-regular fa-circle-check ucp-ok' : '';
            if (cls) { var i = parsed.createElement('i'); i.className = cls; img.replaceWith(i); } else { img.remove(); }
        });
        return sanitizeHtml(parsed.body.innerHTML);
    }

    // the page's own scripts build status markup with ajaxOutput(); make it icon-based
    function replaceAjaxOutput() {
        if (typeof window.ajaxOutput !== 'function' || window.ajaxOutput.__ucp) return;
        var fn = function (status, msg) {
            var cls = status === 'ok' ? 'fa-circle-check ucp-ok'
                    : status === 'ko' ? 'fa-circle-xmark ucp-ko'
                    : 'fa-triangle-exclamation ucp-warn';
            return '<i class="fa-regular ' + cls + '" aria-hidden="true"></i> ' + (msg || '');
        };
        fn.__ucp = true;
        window.ajaxOutput = fn;
    }

    function mirrorStatus(legacyEl, target, host, loaderEl) {
        if (legacyEl) {
            var update = function () {
                target.textContent = '';
                target.appendChild(statusFragment(legacyEl.innerHTML));
            };
            new MutationObserver(update).observe(legacyEl, { childList: true, characterData: true, subtree: true });
            update();
        }
        if (loaderEl && host) {
            var spin = function () { host.classList.toggle('is-loading', !loaderEl.classList.contains('nascosta')); };
            new MutationObserver(spin).observe(loaderEl, { attributes: true, attributeFilter: ['class'] });
            spin();
        }
    }

    // ========================================================================
    // layout pieces
    // ========================================================================
    function card(title, children, opts) {
        opts = opts || {};
        var c = el('section', 'ucp-card' + (opts.cls ? ' ' + opts.cls : ''));
        var head = el('h3', 'ucp-card-title');
        if (opts.icon) head.appendChild(icon(opts.icon));
        head.appendChild(document.createTextNode(title));
        c.appendChild(head);
        var body = el('div', 'ucp-card-body');
        children.forEach(function (n) { if (n) body.appendChild(n); });
        c.appendChild(body);
        return c;
    }

    // label on the left (with an optional hint), control on the right; stacks on phones
    function row(label, build, opts) {
        opts = opts || {};
        var r = el('div', 'ucp-row' + (opts.cls ? ' ' + opts.cls : ''));
        var labelId = nextId('lbl');
        var head = el('div', 'ucp-row-label');
        var lab = el(opts.forId ? 'label' : 'div', 'ucp-label', label);
        lab.id = labelId;
        if (opts.forId) lab.htmlFor = opts.forId;
        head.appendChild(lab);
        if (opts.hint) {
            var h = el('div', 'ucp-hint');
            if (typeof opts.hint === 'string') h.textContent = opts.hint; else h.appendChild(opts.hint);
            head.appendChild(h);
        }
        var body = el('div', 'ucp-row-control');
        [].concat(build(labelId)).forEach(function (n) { if (n) body.appendChild(n); });
        r.appendChild(head);
        r.appendChild(body);
        return r;
    }

    function note(content, cls) {
        var n = el('p', 'ucp-note' + (cls ? ' ' + cls : ''));
        if (typeof content === 'string') n.textContent = content; else n.appendChild(content);
        return n;
    }

    function button(label, iconName, opts) {
        opts = opts || {};
        var b = el(opts.href ? 'a' : 'button', 'ucp-btn ucp-btn-' + (opts.kind || 'secondary'));
        if (opts.href) { b.href = opts.href; b.target = '_blank'; b.rel = 'noopener noreferrer'; } else { b.type = opts.type || 'button'; }
        if (iconName) b.appendChild(icon(iconName));
        if (label) b.appendChild(el('span', 'ucp-btn-label', label));
        if (opts.ariaLabel) b.setAttribute('aria-label', opts.ariaLabel);
        return b;
    }

    function chips(list) {
        var w = el('div', 'ucp-chips');
        list.forEach(function (t) { w.appendChild(el('span', 'ucp-chip', t)); });
        return w;
    }

    function fieldWithStatus(control) {
        var status = el('div', 'ucp-status');
        status.setAttribute('aria-live', 'polite');
        var host = el('div', 'ucp-field-status');
        host.appendChild(control);
        host.appendChild(status);
        return { host: host, status: status };
    }

    // ========================================================================
    // controls (each bound to a legacy field)
    // ========================================================================
    function textControl(legacy, o) {
        o = o || {};
        var input = el('input', 'ucp-input');
        input.type = o.type || 'text';
        input.id = o.id || nextId('in');
        input.value = legacy.value;
        if (legacy.maxLength > 0) input.maxLength = legacy.maxLength;
        ['autocomplete', 'inputmode', 'autocapitalize'].forEach(function (a) { if (o[a]) input.setAttribute(a, o[a]); });
        input.spellcheck = false;
        if (o.placeholder) input.placeholder = o.placeholder;
        if (o.labelId) input.setAttribute('aria-labelledby', o.labelId);

        input.addEventListener('input', function () {
            legacy.value = input.value;
            if (o.syncAttr) legacy.setAttribute('value', input.value);   // the page's e-mail check reads the attribute
            fire(legacy, 'input');
            fire(legacy, 'keyup');
        });
        input.addEventListener('change', function () { fire(legacy, 'change'); });
        input.addEventListener('blur', function () { fire(legacy, 'blur'); });
        return input;
    }

    function textareaControl(legacy, o) {
        o = o || {};
        var ta = el('textarea', 'ucp-textarea');
        ta.id = o.id || nextId('ta');
        ta.rows = o.rows || 5;
        ta.value = legacy.value;
        if (legacy.maxLength > 0) ta.maxLength = legacy.maxLength;
        if (o.labelId) ta.setAttribute('aria-labelledby', o.labelId);
        ta.spellcheck = true;
        ta.addEventListener('input', function () { legacy.value = ta.value; fire(legacy, 'input'); });
        ta.addEventListener('change', function () { fire(legacy, 'change'); });
        return ta;
    }

    function addCounter(input, max) {
        var c = el('div', 'ucp-counter');
        c.setAttribute('aria-hidden', 'true');
        var update = function () {
            var n = input.value.length;
            c.textContent = n + ' / ' + max;
            c.classList.toggle('is-near', n > max * 0.9);
        };
        input.addEventListener('input', update);
        update();
        return c;
    }

    function addPreview(input, label) {
        var box = el('div', 'ucp-preview');
        box.appendChild(el('div', 'ucp-preview-label', label || 'Preview'));
        var body = el('div', 'ucp-preview-body');
        box.appendChild(body);
        var render = function () {
            body.textContent = '';
            if (!input.value.trim()) { body.appendChild(el('span', 'ucp-preview-empty', 'Nothing to preview')); return; }
            body.appendChild(sanitizeHtml(input.value));
        };
        input.addEventListener('input', debounce(render, 150));
        render();
        return box;
    }

    // ---- dropdown ---------------------------------------------------------
    function createSelect(legacy, o) {
        o = o || {};
        var id = nextId('sel');
        var root = el('div', 'ucp-select');
        var trigger = el('button', 'ucp-select-trigger');
        trigger.type = 'button';
        trigger.id = id;
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', id + '-list');
        var valueEl = el('span', 'ucp-select-value');
        valueEl.id = id + '-value';
        trigger.appendChild(valueEl);
        trigger.appendChild(icon('fa-chevron-down', 'ucp-select-caret'));
        var labelledBy = [];
        if (o.srLabel) {
            var sr = el('span', 'ucp-sr', o.srLabel);
            sr.id = id + '-sr';
            root.appendChild(sr);
            labelledBy.push(sr.id);
        }
        if (o.labelId) labelledBy.unshift(o.labelId);
        labelledBy.push(valueEl.id);
        trigger.setAttribute('aria-labelledby', labelledBy.join(' '));

        var menu = el('ul', 'ucp-select-menu');
        menu.id = id + '-list';
        menu.setAttribute('role', 'listbox');
        menu.tabIndex = -1;
        menu.hidden = true;

        var items = Array.prototype.map.call(legacy.options, function (opt, i) {
            var li = el('li', 'ucp-select-option', opt.textContent.trim() || '\u2014');
            li.id = id + '-o' + i;
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            if (opt.disabled) li.setAttribute('aria-disabled', 'true');
            li.addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep focus on the list
            li.addEventListener('click', function () { choose(i); });
            li.addEventListener('mousemove', function () { setActive(i); });
            menu.appendChild(li);
            return li;
        });

        root.appendChild(trigger);
        root.appendChild(menu);

        var active = -1, backdrop = null, typed = '', typedTimer = null, openState = false;

        function render() {
            var idx = legacy.selectedIndex;
            valueEl.textContent = idx >= 0 && items[idx] ? items[idx].textContent : '';
            items.forEach(function (li, i) { li.setAttribute('aria-selected', i === idx ? 'true' : 'false'); });
        }
        function setActive(i) {
            if (i < 0 || i >= items.length) return;
            active = i;
            items.forEach(function (li, k) { li.classList.toggle('is-active', k === i); });
            menu.setAttribute('aria-activedescendant', items[i].id);
            if (items[i].scrollIntoView) items[i].scrollIntoView({ block: 'nearest' });
        }
        function onDocDown(e) { if (!root.contains(e.target)) close(false); }
        function open() {
            if (openState) return;
            openState = true;
            var sheet = window.matchMedia && window.matchMedia('(max-width: 680px)').matches;
            root.classList.toggle('is-sheet', !!sheet);
            if (sheet) {
                backdrop = el('div', 'ucp-backdrop');
                backdrop.addEventListener('click', function () { close(true); });
                document.body.appendChild(backdrop);
            } else {
                var r = trigger.getBoundingClientRect();
                root.classList.toggle('is-up', r.bottom + 280 > window.innerHeight && r.top > 280);
            }
            menu.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            menu.focus();
            setActive(legacy.selectedIndex >= 0 ? legacy.selectedIndex : 0);
            document.addEventListener('pointerdown', onDocDown, true);
        }
        function close(refocus) {
            if (!openState) return;
            openState = false;
            menu.hidden = true;
            root.classList.remove('is-sheet', 'is-up');
            trigger.setAttribute('aria-expanded', 'false');
            if (backdrop) { backdrop.remove(); backdrop = null; }
            document.removeEventListener('pointerdown', onDocDown, true);
            if (refocus) trigger.focus();
        }
        function choose(i) {
            var opt = legacy.options[i];
            if (!opt || opt.disabled) return;
            legacy.selectedIndex = i;
            fire(legacy, 'input');
            fire(legacy, 'change');
            render();
            close(true);
        }
        function typeahead(ch) {
            typed += ch.toLowerCase();
            clearTimeout(typedTimer);
            typedTimer = setTimeout(function () { typed = ''; }, 700);
            var start = openState ? active + 1 : legacy.selectedIndex + 1;
            for (var k = 0; k < items.length; k++) {
                var i = (start + k) % items.length;
                if (items[i].textContent.toLowerCase().indexOf(typed) === 0) {
                    if (openState) setActive(i);
                    else { legacy.selectedIndex = i; fire(legacy, 'change'); render(); }
                    return;
                }
            }
        }

        trigger.addEventListener('click', function () { if (openState) close(true); else open(); });
        trigger.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
            else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key);
        });
        menu.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(items.length - 1, active + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
            else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
            else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1); }
            else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
            else if (e.key === 'Tab') { close(false); }
            else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key);
        });
        menu.addEventListener('blur', function () {
            setTimeout(function () { if (openState && !root.contains(document.activeElement)) close(false); }, 0);
        });

        render();
        return { el: root, trigger: trigger, refresh: render, open: open, close: close };
    }

    // ---- on/off switch ----------------------------------------------------
    function createSwitch(get, set, labelId) {
        var b = el('button', 'ucp-switch');
        b.type = 'button';
        b.setAttribute('role', 'switch');
        if (labelId) b.setAttribute('aria-labelledby', labelId);
        b.appendChild(el('span', 'ucp-switch-knob'));
        var render = function () { b.setAttribute('aria-checked', get() ? 'true' : 'false'); };
        b.addEventListener('click', function () { set(!get()); render(); });
        render();
        return { el: b, refresh: render };
    }
    function checkboxBinding(cb) {
        return {
            get: function () { return cb.checked; },
            set: function (v) { cb.checked = v; fire(cb, 'input'); fire(cb, 'change'); }
        };
    }
    // a Yes/No <select> shown as a switch; "on" is the option whose text starts with "Yes"
    function yesNoBinding(sel) {
        var opts = Array.prototype.slice.call(sel.options);
        var on = opts.filter(function (o) { return /^\s*yes/i.test(o.textContent); })[0] || opts[0];
        var off = opts.filter(function (o) { return o !== on; })[0] || opts[opts.length - 1];
        return {
            get: function () { return sel.value === on.value; },
            set: function (v) { sel.value = (v ? on : off).value; fire(sel, 'input'); fire(sel, 'change'); }
        };
    }
    function switchRow(label, hint, binding) {
        var r = el('div', 'ucp-row ucp-row-switch');
        var head = el('div', 'ucp-row-label');
        var labelId = nextId('lbl');
        var lab = el('div', 'ucp-label', label);
        lab.id = labelId;
        head.appendChild(lab);
        if (hint) {
            var h = el('div', 'ucp-hint');
            if (typeof hint === 'string') h.textContent = hint; else h.appendChild(hint);
            head.appendChild(h);
        }
        r.appendChild(head);
        r.appendChild(createSwitch(binding.get, binding.set, labelId).el);
        return r;
    }

    // ---- password ---------------------------------------------------------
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

    function passwordControl(legacy, autocomplete, o) {
        o = o || {};
        var wrap = el('div', 'ucp-pw');
        var input = textControl(legacy, { type: 'password', autocomplete: autocomplete, autocapitalize: 'off', labelId: o.labelId });
        var toggle = button('', 'fa-eye', { kind: 'ghost', ariaLabel: 'Show password' });
        toggle.classList.add('ucp-pw-toggle');
        toggle.setAttribute('aria-pressed', 'false');
        function setVisible(v) {
            input.type = v ? 'text' : 'password';
            toggle.setAttribute('aria-pressed', v ? 'true' : 'false');
            toggle.setAttribute('aria-label', v ? 'Hide password' : 'Show password');
            toggle.firstChild.className = 'fa-regular ' + (v ? 'fa-eye-slash' : 'fa-eye');
        }
        toggle.addEventListener('click', function () { setVisible(input.type === 'password'); });
        wrap.appendChild(input);
        wrap.appendChild(toggle);
        return { el: wrap, input: input, setVisible: setVisible };
    }

    function meterFor(input) {
        var meter = el('div', 'ucp-meter');
        meter.setAttribute('data-level', '0');
        for (var i = 0; i < 4; i++) meter.appendChild(el('span'));
        var text = el('div', 'ucp-meter-text');
        text.setAttribute('aria-live', 'polite');
        var update = function () {
            var lvl = scorePassword(input.value);
            meter.setAttribute('data-level', String(lvl));
            text.textContent = lvl ? 'Strength: ' + METER_TEXT[lvl] : '';
        };
        input.addEventListener('input', update);
        update();
        return { els: [meter, text], update: update };
    }

    // ---- radio cards ------------------------------------------------------
    function radioCards(legacyRadios, bodyFor) {
        var group = el('div', 'ucp-radio-cards');
        group.setAttribute('role', 'radiogroup');
        var name = nextId('rg');
        var cards = [];
        legacyRadios.forEach(function (lr) {
            var lab = el('label', 'ucp-radio-card');
            var input = el('input', 'ucp-radio');
            input.type = 'radio';
            input.name = name;
            input.checked = lr.checked;
            input.addEventListener('change', function () {
                if (!input.checked) return;
                lr.checked = true;
                fire(lr, 'input');
                fire(lr, 'change');
                cards.forEach(function (c) { c.lab.classList.toggle('is-checked', c.input.checked); });
            });
            lab.appendChild(input);
            lab.appendChild(el('span', 'ucp-radio-dot'));
            var body = el('span', 'ucp-radio-body');
            body.appendChild(bodyFor(lr));
            lab.appendChild(body);
            lab.classList.toggle('is-checked', lr.checked);
            group.appendChild(lab);
            cards.push({ lab: lab, input: input });
        });
        return group;
    }

    // ========================================================================
    // reading the legacy page
    // ========================================================================
    function readNav(root) {
        var out = [];
        qsa('ul.tabs > li', root).forEach(function (li) {
            var a = qs('a', li);
            if (!a) return;
            var code = codeOf(a.getAttribute('href'));
            var meta = NAV[code] || { icon: 'fa-circle', short: trimText(a) };
            out.push({ code: code, href: a.getAttribute('href'), label: trimText(a), short: meta.short, icon: meta.icon, current: li.classList.contains('current') });
        });
        return out;
    }

    function lastSubmit(root) {
        var bars = qsa('.main_list > li > .darkbar', root);
        var bar = bars[bars.length - 1];
        return bar ? qs('input[type=submit], input[type=button], button', bar) : null;
    }

    function forgotLink(root) {
        var forgot = qs('a[href*="CODE=10"]', root);
        if (!forgot || !safeUrl(forgot.getAttribute('href'))) return null;
        var a = el('a', 'ucp-link', 'Forgot your password?');
        a.href = safeUrl(forgot.getAttribute('href'));
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
    }

    // ========================================================================
    // pages: each returns { cards, save: { label, button (legacy), form } }
    // ========================================================================
    function pageProfile(root) {
        var form = qs('form[name="usercp"]', root);
        if (!form) return null;
        var f = form.elements;
        var rows = [];

        if (f.UserName) {
            var nid = nextId('in');
            rows.push(row('Nickname', function () {
                var input = textControl(f.UserName, { id: nid, autocomplete: 'nickname', autocapitalize: 'off' });
                var fs = fieldWithStatus(input);
                mirrorStatus(qs('#ajaxUObject', root), fs.status, fs.host, qs('#loadU', root));
                return fs.host;
            }, { forId: nid }));
        }
        if (f.member_title) {
            var tid = nextId('in');
            rows.push(row('Custom member title', function () {
                var input = textControl(f.member_title, { id: tid });
                return [input, addPreview(input, 'Preview')];
            }, { forId: tid, hint: 'Basic formatting and Font Awesome icons are allowed.' }));
        }
        if (f.day && f.month && f.year) {
            rows.push(row('Date of birth', function (labelId) {
                var wrap = el('div', 'ucp-inline');
                wrap.appendChild(createSelect(f.day, { labelId: labelId, srLabel: 'day' }).el);
                wrap.appendChild(createSelect(f.month, { labelId: labelId, srLabel: 'month' }).el);
                wrap.appendChild(createSelect(f.year, { labelId: labelId, srLabel: 'year' }).el);
                return wrap;
            }));
        }
        if (f.Location) {
            var lid = nextId('in');
            rows.push(row('Location', function () { return textControl(f.Location, { id: lid, autocomplete: 'off' }); }, { forId: lid }));
        }
        if (f.Interests) {
            var iid = nextId('ta');
            rows.push(row('Interests', function () {
                var ta = textareaControl(f.Interests, { id: iid });
                return [ta, addCounter(ta, f.Interests.maxLength > 0 ? f.Interests.maxLength : 500), addPreview(ta, 'Preview')];
            }, { forId: iid, cls: 'ucp-row-tall', hint: 'Text, links and images.' }));
        }
        // gender, website and contacts are intentionally not shown; their legacy fields keep their values
        return { cards: [card('Your profile', rows, { icon: 'fa-user' })], save: { label: 'Save profile', button: lastSubmit(root), form: form } };
    }

    function pageAvatar(root) {
        var form = qs('form[name="creator"]', root);
        if (!form) return null;
        var f = form.elements;
        var legacyImg = qs('img[alt="Avatar"]', root);
        var maxBytes = parseInt((f.MAX_FILE_SIZE || {}).value, 10) || 0;
        var original = legacyImg ? legacyImg.getAttribute('src') : '';

        // current avatar + live preview
        var preview = el('div', 'ucp-avatar');
        var img = el('img', 'ucp-avatar-img');
        img.alt = 'Your avatar';
        img.width = 160;
        img.height = 160;
        if (original) img.src = original;
        preview.appendChild(img);
        var status = el('div', 'ucp-avatar-status');
        status.setAttribute('role', 'status');
        preview.appendChild(status);
        function say(text, kind) { status.textContent = text || ''; status.className = 'ucp-avatar-status' + (kind ? ' is-' + kind : ''); }
        function dims() {
            if (!img.naturalWidth) return;
            var w = img.naturalWidth, h = img.naturalHeight, over = w > 250 || h > 400;
            say(w + ' \u00d7 ' + h + ' px' + (over ? ' \u2014 above the 250 \u00d7 400 limit' : ''), over ? 'warn' : 'ok');
        }
        function show(src) { img.onload = dims; img.onerror = function () { say('That image could not be loaded', 'bad'); }; img.src = src; }

        var modes = [
            { label: 'Link',      icon: 'fa-link',                  n: 1, fn: 'select_url' },
            { label: 'Upload',    icon: 'fa-arrow-up-from-bracket', n: 2, fn: 'select_upload' },
            { label: 'No avatar', icon: 'fa-ban',                   n: 3, fn: 'select_none' }
        ];
        var startIdx = 0;
        qsa('input[name="choice"]', form).forEach(function (r, i) { if (r.checked) startIdx = i; });

        var tablist = el('div', 'ucp-seg');
        tablist.setAttribute('role', 'tablist');
        tablist.setAttribute('aria-label', 'Avatar source');
        var panels = [];
        var tabs = modes.map(function (m, i) {
            var t = button(m.label, m.icon, { kind: 'seg' });
            t.id = nextId('tab');
            t.setAttribute('role', 'tab');
            t.addEventListener('click', function () { selectMode(i, true); });
            t.addEventListener('keydown', function (e) {
                var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                var k = (i + d + modes.length) % modes.length;
                selectMode(k, true);
                tabs[k].focus();
            });
            tablist.appendChild(t);
            return t;
        });

        // link
        var urlPanel = el('div', 'ucp-tabpanel');
        var urlInput = f.url_avatar ? textControl(f.url_avatar, { id: nextId('in'), inputmode: 'url', autocomplete: 'off', placeholder: 'https://\u2026' }) : null;
        if (urlInput) {
            var urlLabel = el('label', 'ucp-label', 'Image link');
            urlLabel.htmlFor = urlInput.id;
            urlPanel.appendChild(urlLabel);
            urlPanel.appendChild(urlInput);
            urlInput.addEventListener('input', debounce(function () {
                var v = urlInput.value.trim();
                if (/^https?:\/\//i.test(v)) show(v);
                else if (!v) { say('', ''); if (original) show(original); }
                else say('Enter a full link that starts with http:// or https://', 'warn');
            }, 350));
        }
        urlPanel.appendChild(chips(['Max 250 \u00d7 400 px', 'GIF, JPG or PNG']));

        // upload
        var uploadPanel = el('div', 'ucp-tabpanel');
        var zone = el('div', 'ucp-dropzone');
        var fileInput = el('input', 'ucp-file');
        fileInput.type = 'file';
        fileInput.accept = 'image/png,image/jpeg,image/gif';
        fileInput.hidden = true;
        var pick = button('Choose an image', 'fa-arrow-up-from-bracket', { kind: 'secondary' });
        pick.addEventListener('click', function () { fileInput.click(); });
        zone.appendChild(icon('fa-image', 'ucp-dropzone-icon'));
        zone.appendChild(el('div', 'ucp-dropzone-text', 'Drop an image here, or'));
        zone.appendChild(pick);
        zone.appendChild(fileInput);
        uploadPanel.appendChild(zone);
        uploadPanel.appendChild(chips(['Max 250 \u00d7 400 px', 'GIF, JPG or PNG', 'Up to ' + (maxBytes ? Math.round(maxBytes / 1048576) : 10) + ' MB']));
        var blob = null;
        function releaseBlob() { if (blob && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(blob); blob = null; }
        function takeFile() {
            var picked = fileInput.files && fileInput.files[0];
            releaseBlob();
            if (!picked) { say('', ''); return; }
            if (!/^image\/(png|jpe?g|gif)$/i.test(picked.type)) { say('Only .gif, .jpg and .png files are allowed', 'bad'); try { fileInput.value = ''; } catch (e) { /* ignore */ } return; }
            if (maxBytes && picked.size > maxBytes) { say('That file is larger than ' + Math.round(maxBytes / 1048576) + ' MB', 'bad'); try { fileInput.value = ''; } catch (e) { /* ignore */ } return; }
            try { f.FILE_UPLOAD.files = fileInput.files; } catch (e) { /* the legacy input keeps its own selection */ }
            fire(f.FILE_UPLOAD, 'change');
            if (typeof URL.createObjectURL === 'function') { blob = URL.createObjectURL(picked); show(blob); } else say(picked.name, 'ok');
            zone.classList.add('has-file');
        }
        fileInput.addEventListener('change', takeFile);
        ['dragenter', 'dragover'].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-drag'); }); });
        ['dragleave', 'drop'].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.remove('is-drag'); }); });
        zone.addEventListener('drop', function (e) {
            e.preventDefault();
            var dt = e.dataTransfer;
            if (!dt || !dt.files || !dt.files.length) return;
            try { fileInput.files = dt.files; } catch (err) { return; }
            takeFile();
        });

        // none
        var nonePanel = el('div', 'ucp-tabpanel');
        nonePanel.appendChild(note(trimText(qs('#tab3 li.Item', root)) || 'This removes your current avatar.'));

        panels = [urlPanel, uploadPanel, nonePanel];
        panels.forEach(function (p, i) { p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', tabs[i].id); });

        function selectMode(i, user) {
            tabs.forEach(function (t, k) {
                t.setAttribute('aria-selected', k === i ? 'true' : 'false');
                t.tabIndex = k === i ? 0 : -1;
                t.classList.toggle('is-active', k === i);
                panels[k].hidden = k !== i;
            });
            if (!user) return;
            // the page's own functions switch the legacy radios (and clear the link when uploading)
            try {
                if (typeof window.tab === 'function') window.tab(modes[i].n);
                if (typeof window[modes[i].fn] === 'function') window[modes[i].fn]();
            } catch (err) { /* the tab already switched; a failing legacy helper must not break the UI */ }
            if (urlInput && f.url_avatar) urlInput.value = f.url_avatar.value;
            if (i === 2) say('', '');
        }
        selectMode(startIdx, false);

        return {
            cards: [
                card('Your avatar', [preview], { icon: 'fa-image-portrait' }),
                card('Change avatar', [tablist, urlPanel, uploadPanel, nonePanel], { icon: 'fa-pen' })
            ],
            save: { label: 'Update avatar', button: lastSubmit(root), form: form }
        };
    }

    function pageSignature(root) {
        var form = qs('form[name="REPLIER"]', root);
        var legacyPost = qs('textarea#Post', root) || (form && form.elements.Post);
        if (!form || !legacyPost) return null;
        var max = legacyPost.maxLength > 0 ? legacyPost.maxLength : 5000;

        // the signature as the server renders it now
        var sigCell = qs('td.signature', root);
        var current = el('div', 'ucp-signature-current');
        if (sigCell && sigCell.innerHTML.trim()) current.appendChild(sanitizeHtml(sigCell.innerHTML));
        else current.appendChild(el('span', 'ucp-preview-empty', 'You do not have a signature yet.'));

        // the visual editor mounts into this host (editor-module.js)
        var host = el('div', 'ucp-signature-host');
        host.id = 'ucp-signature-host';

        // plain-text fallback, shown until/unless the editor takes over
        var fallback = el('div', 'ucp-signature-fallback');
        var ta = textareaControl(legacyPost, { id: nextId('ta'), rows: 10 });
        ta.setAttribute('aria-label', 'Signature');
        var reason = note('', 'ucp-signature-reason');
        reason.hidden = true;
        fallback.appendChild(reason);
        fallback.appendChild(ta);
        fallback.appendChild(addCounter(ta, max));
        fallback.appendChild(note('BBCode works here: [IMG]link[/IMG], [URL=link]text[/URL], [QUOTE]\u2026[/QUOTE].', 'ucp-hint'));

        var wrap = el('div', 'ucp-signature-edit');
        wrap.appendChild(host);
        wrap.appendChild(fallback);

        function syncState() {
            var state = host.getAttribute('data-state') || '';
            wrap.setAttribute('data-state', state);
            fallback.hidden = state === 'ready';
            reason.hidden = state !== 'unsupported';
            if (state === 'unsupported') {
                reason.textContent = 'This signature is shown as text because ' + (host.getAttribute('data-reason') || 'it uses special formatting') +
                    ', which the visual editor would not keep.';
            }
        }
        new MutationObserver(syncState).observe(host, { attributes: true, attributeFilter: ['data-state', 'data-reason'] });
        syncState();

        return {
            cards: [
                card('Your signature', [current], { icon: 'fa-signature' }),
                card('Edit signature', [wrap], { icon: 'fa-pen' })
            ],
            save: { label: 'Save signature', button: lastSubmit(root), form: form }
        };
    }

    function pageSettings(root) {
        var form = qs('form[name="prefs"]', root);
        if (!form) return null;
        var f = form.elements;
        var cards = [];

        var privacy = [];
        if (f.Privacy) privacy.push(row('Appear in the active users list', function (l) { return createSelect(f.Privacy, { labelId: l }).el; }));
        if (f.PLAY_AUDIO) privacy.push(switchRow('Sound for new messages', 'Play a sound when a private message arrives.', yesNoBinding(f.PLAY_AUDIO)));
        if (privacy.length) cards.push(card('Privacy and notifications', privacy, { icon: 'fa-bell' }));

        var display = [];
        if (f.NOTIFY_MSG) display.push(row('Warn me about new replies', function (l) { return createSelect(f.NOTIFY_MSG, { labelId: l }).el; }, { hint: 'After you reply to a discussion, when others keep commenting.' }));
        if (f.SPOILER) display.push(switchRow('Open all spoilers at once', 'One click reveals every spoiler on the page.', yesNoBinding(f.SPOILER)));
        if (f.u_language) display.push(row('Interface language', function (l) { return createSelect(f.u_language, { labelId: l }).el; }));
        if (f.VIEW_SIGS) display.push(switchRow('Show signatures', 'Display member signatures under posts.', yesNoBinding(f.VIEW_SIGS)));
        var script = qsa('a[href]', root).filter(function (a) { return /script/i.test(a.getAttribute('href')) && /manager/i.test(a.textContent); })[0];
        if (script && safeUrl(script.getAttribute('href'))) {
            display.push(row('EasyScript', function () { return button('Script manager', 'fa-arrow-up-right-from-square', { href: safeUrl(script.getAttribute('href')) }); }));
        }
        if (display.length) cards.push(card('Display', display, { icon: 'fa-sliders' }));

        var zone = [];
        if (f.u_timezone) {
            var clock = trimText(qs('b.info', root));
            zone.push(row('Time zone', function (l) { return createSelect(f.u_timezone, { labelId: l }).el; }, { hint: clock ? 'Current forum time: ' + clock : '' }));
        }
        if (f.DST) {
            var dstHint = qs('label[for="DST"] small', root);
            zone.push(switchRow('Daylight saving time', dstHint ? trimText(dstHint).replace(/^\(|\)$/g, '') : '', checkboxBinding(f.DST)));
        }
        if (zone.length) cards.push(card('Time zone', zone, { icon: 'fa-clock' }));

        return { cards: cards, save: { label: 'Save settings', button: lastSubmit(root), form: form } };
    }

    function pageEmail(root) {
        var form = qs('form[name="form1"]', root);
        if (!form) return null;
        var f = form.elements;
        var cards = [];

        // ---- change e-mail address
        var rows = [];
        var cur = qs('.main_list li.Item', root);
        if (cur) rows.push(note(sanitizeHtml(cur.innerHTML), 'ucp-note-block'));
        if (f.pass) {
            rows.push(row('Current password', function (l) {
                var out = [passwordControl(f.pass, 'current-password', { labelId: l }).el];
                var fg = forgotLink(root);
                if (fg) out.push(fg);
                return out;
            }));
        }
        [['in_email_1', 'New email address', '#ajaxEObject', '#loadE'], ['in_email_2', 'Confirm new email address', '#ajaxMObject', null]].forEach(function (d) {
            if (!f[d[0]]) return;
            var id = nextId('in');
            rows.push(row(d[1], function () {
                var input = textControl(f[d[0]], { id: id, inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', syncAttr: true });
                var fs = fieldWithStatus(input);
                mirrorStatus(qs(d[2], root), fs.status, fs.host, d[3] ? qs(d[3], root) : null);
                return fs.host;
            }, { forId: id }));
        });
        var firstSubmit = qs('.main_list > li > .darkbar input[type=submit]', root);
        if (firstSubmit) {
            var inline = button('Change email address', 'fa-envelope', { kind: 'secondary' });
            inline.addEventListener('click', function () { firstSubmit.click(); });
            var act = el('div', 'ucp-row-actions');
            act.appendChild(inline);
            rows.push(act);
        }
        cards.push(card('Email address', rows, { icon: 'fa-envelope' }));

        // ---- notifications
        var sw = [];
        ['hide_email', 'admin_send', 'pm_reminder', 'autotracking', 'group_tags', 'email_login'].forEach(function (name) {
            var cb = f[name];
            if (!cb) return;
            sw.push(switchRow(trimText(qs('label[for="' + name + '"]', root)) || name, '', checkboxBinding(cb)));
        });
        if (f.tracking_cat) {
            var labT = qs('label[for="tracking_cat"]', root);
            var text = labT ? trimText(labT).replace(/\(filter forums\).*$/i, '').trim() : 'Notify me about new topics';
            sw.push(switchRow(text, '', checkboxBinding(f.tracking_cat)));
            var sel = qs('select[name="forums[]"]', root);
            if (sel) sw.push(forumPicker(sel));
        }
        var tracked = trackedForums(root, form);
        if (tracked) sw.push(tracked);
        cards.push(card('Notifications', sw, { icon: 'fa-bell' }));

        return { cards: cards, save: { label: 'Save changes', button: lastSubmit(root), form: form } };
    }

    // choose forums for new-topic notifications: a disclosure with a checklist bound to the legacy multi-select
    function forumPicker(sel) {
        var wrap = el('div', 'ucp-forums');
        var count = function () { return Array.prototype.filter.call(sel.options, function (o) { return o.selected; }).length; };
        var toggle = button('', 'fa-chevron-down', { kind: 'ghost' });
        toggle.classList.add('ucp-forums-toggle');
        var labelEl = el('span', 'ucp-btn-label');
        toggle.insertBefore(labelEl, toggle.firstChild);
        toggle.setAttribute('aria-expanded', 'false');
        var panel = el('div', 'ucp-checklist');
        panel.hidden = true;
        panel.id = nextId('chk');
        toggle.setAttribute('aria-controls', panel.id);
        function updateLabel() { labelEl.textContent = 'Choose forums (' + count() + ' selected)'; }
        function checkOption(o) {
            var lab = el('label', 'ucp-check');
            var cb = el('input', 'ucp-check-input');
            cb.type = 'checkbox';
            cb.checked = o.selected;
            cb.addEventListener('change', function () { o.selected = cb.checked; fire(sel, 'input'); fire(sel, 'change'); updateLabel(); });
            lab.appendChild(cb);
            var box = el('span', 'ucp-check-box');
            box.appendChild(icon('fa-check'));
            lab.appendChild(box);
            lab.appendChild(el('span', 'ucp-check-text', o.textContent.replace(/^[\s\u00a0-]+/, '').trim()));
            return lab;
        }
        Array.prototype.forEach.call(sel.children, function (child) {
            var group = el('div', 'ucp-checklist-group');
            if (child.tagName === 'OPTGROUP') {
                group.appendChild(el('div', 'ucp-checklist-title', child.label));
                Array.prototype.forEach.call(child.children, function (o) { group.appendChild(checkOption(o)); });
            } else if (child.tagName === 'OPTION') {
                group.appendChild(checkOption(child));
            }
            panel.appendChild(group);
        });
        toggle.addEventListener('click', function () {
            var open = panel.hidden;
            panel.hidden = !open;
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            toggle.lastChild.className = 'fa-regular ' + (open ? 'fa-chevron-up' : 'fa-chevron-down');
        });
        updateLabel();
        wrap.appendChild(toggle);
        wrap.appendChild(panel);
        return wrap;
    }

    // forums that already notify the member: chips with a remove button
    // (the legacy page uses a link that sets del_tracked and submits the form)
    function trackedForums(root, form) {
        var holder = qs('input[name="del_tracked"]', root);
        var li = holder && holder.closest('li');
        if (!li) return null;
        var list = [];
        qsa('a[onclick*="del_tracked"]', li).forEach(function (rm) {
            var m = /del_tracked\.value\s*=\s*(\d+)/.exec(rm.getAttribute('onclick') || '');
            var link = rm.previousElementSibling;
            while (link && !(link.tagName === 'A' && link.getAttribute('href'))) link = link.previousElementSibling;
            if (m && link) list.push({ id: m[1], name: trimText(link), href: safeUrl(link.getAttribute('href')) });
        });
        if (!list.length) return null;
        var wrap = el('div', 'ucp-tracked');
        wrap.appendChild(el('div', 'ucp-label', 'Notifications are on for'));
        var chipsEl = el('div', 'ucp-chips');
        list.forEach(function (t) {
            var chip = el('span', 'ucp-chip ucp-chip-removable');
            if (t.href) { var a = el('a', null, t.name); a.href = t.href; chip.appendChild(a); } else chip.appendChild(document.createTextNode(t.name));
            var rm = button('', 'fa-xmark', { kind: 'ghost', ariaLabel: 'Stop notifications for ' + t.name });
            rm.addEventListener('click', function () {
                holder.value = t.id;
                HTMLFormElement.prototype.submit.call(form);   // what the legacy link does
            });
            chip.appendChild(rm);
            chipsEl.appendChild(chip);
        });
        wrap.appendChild(chipsEl);
        return wrap;
    }

    function pagePassword(root) {
        var probe = qs('input[name="new_pass_1"]', root);
        var form = probe && probe.form;
        if (!form) return null;
        var f = form.elements;
        replaceAjaxOutput();
        var rows = [];

        rows.push(row('Current password', function (l) {
            var out = [passwordControl(f.current_pass, 'current-password', { labelId: l }).el];
            var fg = forgotLink(root);
            if (fg) out.push(fg);
            return out;
        }));

        var pw1, pw2;
        rows.push(row('New password', function (l) {
            pw1 = passwordControl(f.new_pass_1, 'new-password', { labelId: l });
            var line = el('div', 'ucp-pw-line');
            line.appendChild(pw1.el);
            var rnd = button('Random', 'fa-dice', { kind: 'secondary' });
            rnd.addEventListener('click', function () {
                if (typeof window.generate === 'function') window.generate(form);   // fills the legacy field and clears the confirmation
                pw1.input.value = f.new_pass_1.value;
                if (pw2) pw2.input.value = f.new_pass_2.value;
                pw1.setVisible(true);
                fire(pw1.input, 'input');
            });
            line.appendChild(rnd);
            return [line].concat(meterFor(pw1.input).els);
        }));

        rows.push(row('Confirm new password', function (l) {
            pw2 = passwordControl(f.new_pass_2, 'new-password', { labelId: l });
            var fs = fieldWithStatus(pw2.el);
            mirrorStatus(qs('#ajaxP2Object', root), fs.status, fs.host, null);
            return fs.host;
        }));

        var cards = [card('Password', rows, { icon: 'fa-key' })];

        var radios = qsa('input[name="login"]', form);
        if (radios.length) {
            var list = radios[0].closest('.list');
            var intro = list && qs(':scope > li.Item', list);
            var group = radioCards(radios, function (lr) {
                var lab = qs('label[for="' + lr.id + '"]', root);
                var frag = document.createDocumentFragment();
                if (lab) {
                    var tmp = lab.cloneNode(true);
                    qsa('img[alt="FB"]', tmp).forEach(function (i) { var e = icon('fa-brands fa-facebook', 'ucp-brand'); e.setAttribute('aria-label', 'Facebook'); e.removeAttribute('aria-hidden'); i.replaceWith(e); });
                    qsa('img[alt="G+"]', tmp).forEach(function (i) { var e = icon('fa-brands fa-google', 'ucp-brand'); e.setAttribute('aria-label', 'Google'); e.removeAttribute('aria-hidden'); i.replaceWith(e); });
                    frag.appendChild(sanitizeHtml(tmp.innerHTML));
                }
                return frag;
            });
            var items = [];
            if (intro) items.push(note(trimText(intro)));
            items.push(group);
            cards.push(card('Login method', items, { icon: 'fa-arrow-right-to-bracket' }));
        }
        return { cards: cards, save: { label: 'Save changes', button: lastSubmit(root), form: form } };
    }

    var PAGES = { '01': pageProfile, '24': pageAvatar, '22': pageSignature, '04': pageSettings, '02': pageEmail, '28': pagePassword };

    // ========================================================================
    // shell: navigation, save bar, unsaved-changes state
    // ========================================================================
    function renderNav(items) {
        var nav = el('nav', 'ucp-nav');
        nav.setAttribute('aria-label', 'Account settings');
        var list = el('ul', 'ucp-nav-list');
        items.forEach(function (it) {
            var li = el('li', 'ucp-nav-item');
            var a = el('a', 'ucp-nav-link');
            a.href = it.href && !/^\s*javascript:/i.test(it.href) ? it.href : '#';
            if (it.current) { a.setAttribute('aria-current', 'page'); a.classList.add('is-current'); }
            a.appendChild(icon(it.icon, 'ucp-nav-icon'));
            a.appendChild(el('span', 'ucp-nav-full', it.label));
            var s = el('span', 'ucp-nav-short', it.short);
            s.setAttribute('aria-hidden', 'true');
            a.appendChild(s);
            li.appendChild(a);
            list.appendChild(li);
        });
        nav.appendChild(list);
        return nav;
    }

    function serialize(form) {
        var parts = [];
        new FormData(form).forEach(function (v, k) {
            if (k === 's' || k === 'act' || k === 'c' || k === 'CODE') return;
            parts.push(k + '=' + (typeof v === 'string' ? v : (v && v.name ? 'file:' + v.name + ':' + v.size : '')));
        });
        return parts.join('&');
    }

    function renderSavebar(save, main) {
        var bar = el('div', 'ucp-savebar');
        var state = el('span', 'ucp-save-state', 'No changes');
        state.setAttribute('role', 'status');
        bar.appendChild(state);
        var btn = button(save.label, 'fa-floppy-disk', { kind: 'primary', type: 'submit' });
        bar.appendChild(btn);

        var form = save.form;
        var baseline = serialize(form);
        var dirty = false;
        var submitting = false;
        function refresh() {
            dirty = serialize(form) !== baseline;
            state.textContent = dirty ? 'Unsaved changes' : 'No changes';
            bar.classList.toggle('is-dirty', dirty);
        }
        form.addEventListener('input', refresh);
        form.addEventListener('change', refresh);
        window.addEventListener('beforeunload', function (e) {
            if (!dirty || submitting) return;
            e.preventDefault();
            e.returnValue = '';
        });
        setTimeout(function () { baseline = serialize(form); refresh(); }, 400);   // browser autofill may change values after load

        function doSave() {
            if (submitting || !save.button) return;
            submitting = true;
            btn.disabled = true;
            btn.setAttribute('aria-busy', 'true');
            btn.firstChild.className = 'fa-regular fa-spinner ucp-spin';
            save.button.click();                           // the page's own submit: token, button value and events included
            setTimeout(function () {                      // still here: the page blocked the submit, let the member try again
                submitting = false;
                btn.disabled = false;
                btn.removeAttribute('aria-busy');
                btn.firstChild.className = 'fa-regular fa-floppy-disk';
            }, 8000);
        }
        main.addEventListener('submit', function (e) { e.preventDefault(); doSave(); });
        return bar;
    }

    function render(root) {
        var nav = readNav(root);
        var current = (nav.filter(function (n) { return n.current; })[0] || {}).code || '';
        var reader = PAGES[current];
        if (!reader) throw new Error('no reader for UserCP page ' + current);
        var page = reader(root);
        if (!page || !page.cards.length) throw new Error('UserCP page ' + current + ' could not be read');

        replaceAjaxOutput();
        var app = el('div', 'ucp-app');
        app.setAttribute('data-page', current);
        app.appendChild(renderNav(nav));
        var main = el('form', 'ucp-main');
        main.noValidate = true;
        main.setAttribute('autocomplete', 'off');
        page.cards.forEach(function (c) { main.appendChild(c); });
        main.appendChild(renderSavebar(page.save, main));
        app.appendChild(main);
        return { app: app, nav: qs('.ucp-nav-list', app), current: current };
    }

    function build() {
        if (built) return;
        var root = qs('.cp');
        if (!root) return;
        built = true;
        try {
            var out = render(root);
            root.parentNode.insertBefore(out.app, root);
            var cur = qs('.is-current', out.nav);
            if (cur && out.nav.scrollWidth > out.nav.clientWidth) {
                out.nav.scrollLeft = Math.max(0, cur.parentNode.offsetLeft - (out.nav.clientWidth - cur.parentNode.offsetWidth) / 2);
            }
            document.documentElement.classList.add('ucp-ready');
            if (typeof ForumEventBus !== 'undefined' && ForumEventBus.trigger) {
                try { ForumEventBus.trigger('usercp:rendered', { page: out.current }); } catch (e) { /* ignore */ }
            }
        } catch (err) {
            // never leave the page empty: show the legacy panel again
            built = false;
            console.error('[' + NAME + '] render failed, showing the legacy panel:', err);
            document.documentElement.classList.add('ucp-fallback');
        }
    }

    function initialize() {
        if (!document.body || document.body.id !== 'user') return;
        build();
    }

    return {
        name: 'usercp',
        dependencies: ['domUtils'],
        initialize: initialize,
        sanitizeHtml: sanitizeHtml,
        scorePassword: scorePassword
    };
})(typeof ForumDOMUtils !== 'undefined' ? ForumDOMUtils : (typeof window !== 'undefined' ? window.ForumDOMUtils : null));
