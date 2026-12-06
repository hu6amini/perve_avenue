/**
 * top-menu.js
 * Builds a clean, accessible modern navigation bar from ForumFree / ForumCommunity
 * legacy #menu structures, with desktop dropdowns, mobile drawer, search scope
 * selector, badge syncing, and separator normalization.
 */
(function () {
    'use strict';

    const ROOT_ID = 'mfn-top-menu';
    const DRAWER_ID = 'mfn-mobile-drawer';
    const BACKDROP_ID = 'mfn-drawer-backdrop';
    const HIDE_STYLE_ID = 'mfn-hide-legacy-menu';
    const MOBILE_BREAKPOINT = 1024;
    const USER_NAME_BREAKPOINT = 860;

    let initScheduled = false;
    let listenersBound = false;
    let lastSnapshot = null;

    /* -------------------------------------------------------------------------
     * 1. Exclusion & Normalization Helpers
     * ---------------------------------------------------------------------- */

    function normalizeText(str) {
        return String(str || '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeAttr(str) {
        return escapeHtml(str).replace(/`/g, '&#96;');
    }

    /**
     * Checks whether a legacy menu link should be removed from the modern menu.
     * Targets:
     *  - Edit Folders (act=Msg&CODE=07)
     *  - Archive Messages (act=Msg&CODE=14)
     *  - Notepad (act=UserCP&CODE=00)
     *  - Send newsletter (act=newsletter)
     *  - Notifications from scripts (.sn-open-modal or label match)
     */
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

    /**
     * Collapses leading, trailing, and duplicate consecutive separator items
     * so removing items never leaves awkward dividers.
     */
    function cleanSeparators(items) {
        if (!Array.isArray(items) || items.length === 0) return [];
        const result = [];

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item) continue;

            if (item.type === 'separator') {
                if (result.length === 0) continue;
                if (result[result.length - 1].type === 'separator') continue;
                result.push(item);
            } else {
                result.push(item);
            }
        }

        while (result.length > 0 && result[result.length - 1].type === 'separator') {
            result.pop();
        }

        return result;
    }

    /**
     * Translates / standardizes known legacy forum labels into clean English.
     */
    function getEnglishLabel(rawLabel, href, isTopLevel, anchorEl) {
        const clean = normalizeText(rawLabel);
        const u = String(href || '');

        const exactMap = {
            'Home': 'Home',
            'Forum': 'Forum',
            'Portale': 'Portal',
            'Portal': 'Portal',
            'Blog': 'Blog',
            'Wiki': 'Wiki',
            'Chat': 'Chat',
            'Aiuto': 'Help',
            'Help': 'Help',
            'FAQ': 'FAQ',
            'Cerca': 'Search',
            'Search': 'Search',
            'Utenti': 'Members',
            'Members': 'Members',
            'Iscritti': 'Members',
            'Staff': 'Staff',
            'Gruppi': 'Groups',
            'Groups': 'Groups',
            'Calendario': 'Calendar',
            'Calendar': 'Calendar',
            'Messaggi': 'Messages',
            'Messages': 'Messages',
            'PM': 'Messages',
            'Nuovo messaggio': 'New Message',
            'Invia messaggio': 'New Message',
            'Cartelle': 'Folders',
            'Modifica cartelle': 'Edit Folders',
            'Edit Folders': 'Edit Folders',
            'Archivia messaggi': 'Archive Messages',
            'Archive Messages': 'Archive Messages',
            'Blocco note': 'Notepad',
            'Notepad': 'Notepad',
            'Invia newsletter': 'Send newsletter',
            'Send newsletter': 'Send newsletter',
            'Notifiche': 'Notifications',
            'Notifications': 'Notifications',
            'Notifiche dagli script': 'Notifications from scripts',
            'Notifications from scripts': 'Notifications from scripts',
            'Profilo': 'Profile',
            'Profile': 'Profile',
            'Il mio profilo': 'My Profile',
            'My Profile': 'My Profile',
            'Pannello di controllo': 'Control Panel',
            'Control Panel': 'Control Panel',
            'User CP': 'Control Panel',
            'Opzioni': 'Settings',
            'Settings': 'Settings',
            'Amministrazione': 'Admin CP',
            'Admin CP': 'Admin CP',
            'Admin': 'Admin CP',
            'Moderazione': 'Mod CP',
            'Mod CP': 'Mod CP',
            'Esci': 'Log Out',
            'Log Out': 'Log Out',
            'Logout': 'Log Out',
            'Entra': 'Log In',
            'Log In': 'Log In',
            'Login': 'Log In',
            'Registrati': 'Register',
            'Register': 'Register',
            'Segna forum come letti': 'Mark All Read',
            'Mark All Read': 'Mark All Read',
            'Nuovi messaggi': 'New Posts',
            'New Posts': 'New Posts',
            'Argomenti attivi': 'Active Topics',
            'Active Topics': 'Active Topics',
            'Oggi': "Today's Posts",
            "Today's Posts": "Today's Posts"
        };

        if (exactMap[clean]) {
            return exactMap[clean];
        }

        if (u.includes('act=Msg&CODE=04')) return 'New Message';
        if (u.includes('act=Msg&CODE=01')) return 'Inbox';
        if (u.includes('act=Msg&CODE=02')) return 'Sent Items';
        if (u.includes('act=Msg')) return 'Messages';
        if (u.includes('act=UserCP&CODE=01')) return 'Edit Profile';
        if (u.includes('act=UserCP')) return 'Control Panel';
        if (u.includes('act=Members')) return 'Members';
        if (u.includes('act=Search')) return 'Search';
        if (u.includes('act=Help')) return 'Help';
        if (u.includes('act=Calendar')) return 'Calendar';
        if (u.includes('act=Chat')) return 'Chat';
        if (u.includes('act=Stats')) return 'Statistics';
        if (u.includes('act=Login&CODE=03')) return 'Log Out';
        if (u.includes('act=Login')) return 'Log In';
        if (u.includes('act=Reg')) return 'Register';
        if (u.includes('admin.php') || u.includes('act=Admin')) return 'Admin CP';
        if (u.includes('act=Mod')) return 'Mod CP';

        if (clean) return clean;

        if (anchorEl) {
            const titleAttr = anchorEl.getAttribute('title') || anchorEl.getAttribute('aria-label') || '';
            if (normalizeText(titleAttr)) return normalizeText(titleAttr);
        }

        return isTopLevel ? 'Menu' : 'Link';
    }

    /**
     * Maps menu items or URLs to Font Awesome icon classes.
     */
    function resolveIconClass(label, href, explicitClass) {
        if (explicitClass && /\bfa-[a-z0-9-]+\b/i.test(explicitClass)) {
            const match = explicitClass.match(/\bfa-[a-z0-9-]+\b/i);
            if (match && !/^fa-(regular|solid|light|thin|duotone|brands)$/i.test(match[0])) {
                return 'fa-regular ' + match[0];
            }
        }

        const l = String(label || '').toLowerCase();
        const u = String(href || '').toLowerCase();

        if (l.includes('home') || u === '/' || u.includes('index.php')) return 'fa-regular fa-house';
        if (l.includes('forum') || u.includes('act=idx') || u.includes('?f=')) return 'fa-regular fa-comments';
        if (l.includes('portal') || u.includes('act=portal')) return 'fa-regular fa-grid-2';
        if (l.includes('blog') || u.includes('act=blog')) return 'fa-regular fa-newspaper';
        if (l.includes('wiki') || u.includes('act=wiki')) return 'fa-regular fa-book-open';
        if (l.includes('chat') || u.includes('act=chat')) return 'fa-regular fa-message-dots';
        if (l.includes('search') || u.includes('act=search')) return 'fa-regular fa-magnifying-glass';
        if (l.includes('member') || l.includes('user') || u.includes('act=members')) return 'fa-regular fa-users';
        if (l.includes('staff') || l.includes('group')) return 'fa-regular fa-user-shield';
        if (l.includes('calendar') || u.includes('act=calendar')) return 'fa-regular fa-calendar';
        if (l.includes('message') || l.includes('inbox') || l.includes('sent') || u.includes('act=msg')) {
            return 'fa-regular fa-envelope';
        }
        if (l.includes('notification') || u.includes('act=notify')) return 'fa-regular fa-bell';
        if (l.includes('profile') || u.includes('showuser=') || u.includes('act=profile')) {
            return 'fa-regular fa-user';
        }
        if (l.includes('control panel') || l.includes('setting') || u.includes('act=usercp')) {
            return 'fa-regular fa-sliders';
        }
        if (l.includes('admin') || l.includes('mod') || u.includes('admin.php')) {
            return 'fa-regular fa-shield-halved';
        }
        if (l.includes('help') || l.includes('faq') || u.includes('act=help')) {
            return 'fa-regular fa-circle-question';
        }
        if (l.includes('log out') || l.includes('logout') || u.includes('code=03')) {
            return 'fa-regular fa-arrow-right-from-bracket';
        }
        if (l.includes('log in') || l.includes('login') || u.includes('act=login')) {
            return 'fa-regular fa-arrow-right-to-bracket';
        }
        if (l.includes('register') || u.includes('act=reg')) return 'fa-regular fa-user-plus';

        return 'fa-regular fa-circle-dot';
    }

    function iconHtml(iconClass, extraClass) {
        const cls = ['mfn-icon', iconClass || 'fa-regular fa-circle-dot', extraClass || '']
            .join(' ')
            .trim();
        return '<i class="' + escapeAttr(cls) + '" aria-hidden="true"></i>';
    }

    /* -------------------------------------------------------------------------
     * 2. Legacy DOM Extraction & Snapshot
     * ---------------------------------------------------------------------- */

    function findLegacyMenuContainer() {
        return (
            document.querySelector('#menu') ||
            document.querySelector('.menu_forum') ||
            document.querySelector('#topmenu') ||
            document.querySelector('nav.main-menu') ||
            null
        );
    }

    function extractBadgeFromElement(el) {
        if (!el) return '';
        const badgeEl = el.querySelector('.badge, .mfn-badge, .new, .count, [class*="notif"], [class*="count"]');
        if (badgeEl) {
            const txt = normalizeText(badgeEl.textContent);
            if (txt && /^\d+\+?$/.test(txt)) return txt;
        }

        const text = normalizeText(el.textContent);
        const parenMatch = text.match(/\((\d+\+?)\)\s*$/);
        if (parenMatch) return parenMatch[1];

        return '';
    }

    function cleanLabelText(rawText, badge) {
        let t = normalizeText(rawText);
        if (badge) {
            t = t.replace(new RegExp('\\s*\\(?\\s*' + badge.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\)?\\s*$'), '');
        }
        return normalizeText(t);
    }

    /**
     * Recursively extracts menu items from a legacy <ul> / <li> structure,
     * applying exclusions and normalizing separators.
     */
    function extractItems(listEl, depth) {
        const currentDepth = depth || 0;
        if (!listEl) return [];

        const rawItems = [];
        const children = Array.from(listEl.children || []);

        for (let i = 0; i < children.length; i++) {
            const li = children[i];
            if (!li || li.tagName !== 'LI') continue;

            const liClass = li.getAttribute('class') || '';
            if (/\b(sep|separator|divider|hr)\b/i.test(liClass) && !li.querySelector('a')) {
                rawItems.push({ type: 'separator' });
                continue;
            }

            if (li.querySelector('hr')) {
                const onlyHr = !li.querySelector('a') && normalizeText(li.textContent) === '';
                if (onlyHr) {
                    rawItems.push({ type: 'separator' });
                    continue;
                }
            }

            const a = Array.from(li.children || []).find((el) => el.tagName === 'A') || li.querySelector('a');
            const subUl =
                Array.from(li.children || []).find((el) => el.tagName === 'UL') ||
                li.querySelector(':scope > div > ul') ||
                li.querySelector('ul');

            if (!a) continue;

            const href = a.getAttribute('href') || '#';
            const className = (a.getAttribute('class') || '') + ' ' + liClass;
            const badge = extractBadgeFromElement(li) || extractBadgeFromElement(a);
            const rawLabel = cleanLabelText(a.textContent, badge);
            const label = getEnglishLabel(rawLabel, href, currentDepth === 0, a);

            const submenu = subUl ? cleanSeparators(extractItems(subUl, currentDepth + 1)) : [];

            // Exclude requested entries (non-submenu items)
            if (!submenu.length && isExcludedMenuItem(href, className, label)) {
                continue;
            }

            // Also drop if the item itself matches an excluded entry even if a child list was empty
            if (isExcludedMenuItem(href, className, label) && submenu.length === 0) {
                continue;
            }

            const iconClass = resolveIconClass(label, href, className);
            const target = a.getAttribute('target') || '';
            const onclick = a.getAttribute('onclick') || '';

            rawItems.push({
                type: submenu.length > 0 ? 'submenu' : 'link',
                id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + i,
                label: label,
                href: href,
                target: target,
                onclick: onclick,
                className: className.trim(),
                icon: iconClass,
                badge: badge,
                submenu: submenu
            });
        }

        return cleanSeparators(rawItems);
    }

    function extractUserState(legacyMenu) {
        let isLoggedIn = false;
        let userName = '';
        let userHref = '?act=UserCP';
        let avatarUrl = '';

        const bodyClass = document.body ? document.body.className || '' : '';
        if (/\b(guest|ospite|logged_out|not_logged_in)\b/i.test(bodyClass)) {
            isLoggedIn = false;
        }

        const userLinks = Array.from(document.querySelectorAll('a[href*="showuser="], a[href*="act=UserCP"], a[href*="act=Profile"]'));
        for (let i = 0; i < userLinks.length; i++) {
            const link = userLinks[i];
            if (link.closest('#' + ROOT_ID) || link.closest('#' + DRAWER_ID)) continue;
            const txt = normalizeText(link.textContent);
            const href = link.getAttribute('href') || '';
            if (txt && !/^(profile|profilo|control panel|pannello|my profile|il mio profilo|edit profile)$/i.test(txt)) {
                isLoggedIn = true;
                userName = txt;
                userHref = href;
                const img = link.querySelector('img');
                if (img && img.getAttribute('src')) {
                    avatarUrl = img.getAttribute('src');
                }
                break;
            }
        }

        if (!isLoggedIn) {
            const logoutLink = document.querySelector('a[href*="act=Login&CODE=03"], a[href*="logout"]');
            if (logoutLink && !logoutLink.closest('#' + ROOT_ID)) {
                isLoggedIn = true;
                if (!userName) userName = 'Member';
            }
        }

        if (!avatarUrl && isLoggedIn) {
            const avatarImg = document.querySelector(
                '.avatar img, .user_avatar img, img[class*="avatar"]'
            );
            if (avatarImg && !avatarImg.closest('#' + ROOT_ID) && avatarImg.getAttribute('src')) {
                avatarUrl = avatarImg.getAttribute('src');
            }
        }

        if (!userName && legacyMenu) {
            const guestCheck = legacyMenu.querySelector('a[href*="act=Login"]');
            if (!guestCheck) {
                isLoggedIn = true;
                userName = 'Member';
            }
        }

        return {
            isLoggedIn: isLoggedIn,
            userName: userName || (isLoggedIn ? 'Member' : 'Guest'),
            userHref: userHref,
            avatarUrl: avatarUrl
        };
    }

    function extractSearchState() {
        const searchInput =
            document.querySelector('#search input[name="q"], #search input[type="search"], #search input[type="text"]') ||
            document.querySelector('form[action*="act=Search"] input[type="text"], form[action*="act=Search"] input[type="search"]') ||
            document.querySelector('input[name="keywords"], input[name="q"][placeholder*="Search"], input[name="q"][placeholder*="Cerca"]') ||
            null;

        const searchForm = searchInput ? searchInput.closest('form') : document.querySelector('form[action*="act=Search"]');
        const action = (searchForm && searchForm.getAttribute('action')) || '?act=Search&CODE=01';
        const method = ((searchForm && searchForm.getAttribute('method')) || 'get').toLowerCase();
        const inputName = (searchInput && searchInput.getAttribute('name')) || 'q';
        const placeholder = (searchInput && searchInput.getAttribute('placeholder')) || 'Search...';
        const currentValue = searchInput ? searchInput.value || '' : '';

        const hiddenInputs = [];
        if (searchForm) {
            const hiddens = Array.from(searchForm.querySelectorAll('input[type="hidden"]'));
            for (let i = 0; i < hiddens.length; i++) {
                const h = hiddens[i];
                const name = h.getAttribute('name');
                if (name && name !== inputName) {
                    hiddenInputs.push({
                        name: name,
                        value: h.getAttribute('value') || ''
                    });
                }
            }
        }

        const scopes = [
            { id: 'all', label: 'Everywhere', paramValue: '' },
            { id: 'topics', label: 'Topics', paramValue: 'topics' },
            { id: 'posts', label: 'Posts', paramValue: 'posts' },
            { id: 'members', label: 'Members', paramValue: 'members' }
        ];

        return {
            action: action,
            method: method === 'post' ? 'post' : 'get',
            inputName: inputName,
            placeholder: placeholder,
            currentValue: currentValue,
            hiddenInputs: hiddenInputs,
            scopes: scopes
        };
    }

    function buildMenuSnapshot() {
        const legacyMenu = findLegacyMenuContainer();
        const rootUl = legacyMenu
            ? legacyMenu.querySelector(':scope > ul') || legacyMenu.querySelector('ul')
            : null;

        const items = rootUl ? extractItems(rootUl, 0) : [];
        const user = extractUserState(legacyMenu);
        const search = extractSearchState();

        return {
            items: items,
            user: user,
            search: search
        };
    }

    /* -------------------------------------------------------------------------
     * 3. Rendering Desktop & Mobile Menu Structures
     * ---------------------------------------------------------------------- */

    function renderDropdownItem(item) {
        if (!item) return '';
        if (item.type === 'separator') {
            return '<li class="mfn-sep-item" role="separator"><hr class="mfn-sep"></li>';
        }

        const badgeHtml = item.badge
            ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>'
            : '';

        if (item.type === 'submenu' && item.submenu && item.submenu.length > 0) {
            const subHtml = item.submenu.map(renderDropdownItem).join('');
            return (
                '<li class="mfn-drop-item mfn-has-sub">' +
                '<details class="mfn-sub-details">' +
                '<summary class="mfn-sub-summary">' +
                iconHtml(item.icon, 'mfn-sub-icon') +
                '<span class="mfn-sub-label">' + escapeHtml(item.label) + '</span>' +
                badgeHtml +
                '<i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>' +
                '</summary>' +
                '<ul class="mfn-nested-list">' + subHtml + '</ul>' +
                '</details>' +
                '</li>'
            );
        }

        const targetAttr = item.target ? ' target="' + escapeAttr(item.target) + '" rel="noopener noreferrer"' : '';
        const onclickAttr = item.onclick ? ' data-legacy-onclick="' + escapeAttr(item.onclick) + '"' : '';

        return (
            '<li class="mfn-drop-item">' +
            '<a class="mfn-drop-link" href="' + escapeAttr(item.href) + '"' + targetAttr + onclickAttr + '>' +
            iconHtml(item.icon, 'mfn-drop-icon') +
            '<span class="mfn-drop-label">' + escapeHtml(item.label) + '</span>' +
            badgeHtml +
            '</a>' +
            '</li>'
        );
    }

    function renderDrawerItem(item) {
        if (!item) return '';
        if (item.type === 'separator') {
            return '<li class="mfn-drawer-sep-item" role="separator"><hr class="mfn-sep"></li>';
        }

        const badgeHtml = item.badge
            ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>'
            : '';

        if (item.type === 'submenu' && item.submenu && item.submenu.length > 0) {
            const subHtml = item.submenu.map(renderDrawerItem).join('');
            return (
                '<li class="mfn-drawer-item mfn-drawer-has-sub">' +
                '<details class="mfn-drawer-details">' +
                '<summary class="mfn-drawer-summary mfn-submenu-summary">' +
                iconHtml(item.icon, 'mfn-drawer-icon') +
                '<span class="mfn-drawer-label">' + escapeHtml(item.label) + '</span>' +
                badgeHtml +
                '<i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>' +
                '</summary>' +
                '<ul class="mfn-drawer-sublist">' + subHtml + '</ul>' +
                '</details>' +
                '</li>'
            );
        }

        const targetAttr = item.target ? ' target="' + escapeAttr(item.target) + '" rel="noopener noreferrer"' : '';
        const onclickAttr = item.onclick ? ' data-legacy-onclick="' + escapeAttr(item.onclick) + '"' : '';

        return (
            '<li class="mfn-drawer-item">' +
            '<a class="mfn-drawer-link" href="' + escapeAttr(item.href) + '"' + targetAttr + onclickAttr + '>' +
            iconHtml(item.icon, 'mfn-drawer-icon') +
            '<span class="mfn-drawer-label">' + escapeHtml(item.label) + '</span>' +
            badgeHtml +
            '</a>' +
            '</li>'
        );
    }

    /**
     * Builds a top-bar action element (.mfn-action).
     * Intentionally omits .mfn-action-label and .mfn-chev on .mfn-action items
     * since CSS hides them and accessibility labels are provided on the control.
     */
    function buildTopAction(item, options) {
        const opts = options || {};
        const isSubmenu = Boolean(item.submenu && item.submenu.length > 0);
        const badgeHtml = item.badge
            ? '<span class="mfn-badge">' + escapeHtml(item.badge) + '</span>'
            : '';
        const tippyAttr = ' data-tippy-content="' + escapeAttr(item.label) + '" aria-label="' + escapeAttr(item.label) + '"';

        if (isSubmenu) {
            const dropdownHtml = '<ul class="mfn-dropdown" role="menu">' + item.submenu.map(renderDropdownItem).join('') + '</ul>';
            return (
                '<div class="mfn-nav-group mfn-has-dropdown">' +
                '<button type="button" class="mfn-action mfn-action-btn" aria-expanded="false"' + tippyAttr + '>' +
                iconHtml(item.icon, 'mfn-action-icon') +
                badgeHtml +
                '</button>' +
                dropdownHtml +
                '</div>'
            );
        }

        const extraClass = opts.extraClass ? ' ' + opts.extraClass : '';
        const targetAttr = item.target ? ' target="' + escapeAttr(item.target) + '" rel="noopener noreferrer"' : '';
        const onclickAttr = item.onclick ? ' data-legacy-onclick="' + escapeAttr(item.onclick) + '"' : '';

        return (
            '<div class="mfn-nav-group">' +
            '<a class="mfn-action mfn-action-link' + extraClass + '" href="' + escapeAttr(item.href) + '"' +
            targetAttr + onclickAttr + tippyAttr + '>' +
            iconHtml(item.icon, 'mfn-action-icon') +
            badgeHtml +
            '</a>' +
            '</div>'
        );
    }

    function renderUserCluster(user) {
        if (!user || !user.isLoggedIn) {
            return (
                '<div class="mfn-auth-group">' +
                '<a class="mfn-auth-btn mfn-login-btn" href="?act=Login">' +
                iconHtml('fa-regular fa-arrow-right-to-bracket', 'mfn-auth-icon') +
                '<span class="mfn-auth-label">Log In</span>' +
                '</a>' +
                '<a class="mfn-auth-btn mfn-register-btn" href="?act=Reg">' +
                iconHtml('fa-regular fa-user-plus', 'mfn-auth-icon') +
                '<span class="mfn-auth-label">Register</span>' +
                '</a>' +
                '</div>'
            );
        }

        const avatarMarkup = user.avatarUrl
            ? '<img class="mfn-user-avatar" src="' + escapeAttr(user.avatarUrl) + '" alt="" loading="lazy" decoding="async">'
            : iconHtml('fa-regular fa-user', 'mfn-user-icon');

        const showName = window.innerWidth >= USER_NAME_BREAKPOINT;
        const nameHtml = showName
            ? '<span class="mfn-user-name">' + escapeHtml(user.userName) + '</span>'
            : '';

        return (
            '<div class="mfn-user-group">' +
            '<a class="mfn-user-trigger" href="' + escapeAttr(user.userHref) + '" ' +
            'data-tippy-content="' + escapeAttr(user.userName) + '" ' +
            'aria-label="' + escapeAttr(user.userName) + '">' +
            avatarMarkup +
            nameHtml +
            '</a>' +
            '</div>'
        );
    }

    function renderSearchBox(search, idPrefix) {
        const prefix = idPrefix || 'mfn';
        const defaultScope = search.scopes[0] || { id: 'all', label: 'Everywhere', paramValue: '' };
        const scopeOptionsHtml = search.scopes
            .map(function (sc, idx) {
                const activeCls = idx === 0 ? ' is-selected' : '';
                return (
                    '<li class="mfn-scope-item" role="option" aria-selected="' + (idx === 0 ? 'true' : 'false') + '">' +
                    '<button type="button" class="mfn-scope-option' + activeCls + '" ' +
                    'data-scope-id="' + escapeAttr(sc.id) + '" ' +
                    'data-scope-value="' + escapeAttr(sc.paramValue) + '">' +
                    escapeHtml(sc.label) +
                    '</button>' +
                    '</li>'
                );
            })
            .join('');

        const hiddenHtml = search.hiddenInputs
            .map(function (h) {
                return '<input type="hidden" name="' + escapeAttr(h.name) + '" value="' + escapeAttr(h.value) + '">';
            })
            .join('');

        return (
            '<form class="mfn-search-form" action="' + escapeAttr(search.action) + '" method="' + escapeAttr(search.method) + '" role="search">' +
            hiddenHtml +
            '<input type="hidden" class="mfn-scope-input" name="mfn_scope" value="' + escapeAttr(defaultScope.paramValue) + '">' +
            '<div class="mfn-search-pill">' +
            '<button type="button" class="mfn-scope-trigger" aria-expanded="false" aria-label="Search scope">' +
            '<span class="mfn-scope-label">' + escapeHtml(defaultScope.label) + '</span>' +
            '<i class="fa-regular fa-angle-down mfn-chev" aria-hidden="true"></i>' +
            '</button>' +
            '<ul class="mfn-scope-menu" role="listbox" id="' + escapeAttr(prefix) + '-scope-menu">' +
            scopeOptionsHtml +
            '</ul>' +
            '<input type="search" class="mfn-search-input" ' +
            'name="' + escapeAttr(search.inputName) + '" ' +
            'value="' + escapeAttr(search.currentValue) + '" ' +
            'placeholder="' + escapeAttr(search.placeholder) + '" ' +
            'aria-label="' + escapeAttr(search.placeholder) + '" autocomplete="off">' +
            '<button type="submit" class="mfn-search-submit" aria-label="Submit search">' +
            '<i class="fa-regular fa-magnifying-glass" aria-hidden="true"></i>' +
            '</button>' +
            '</div>' +
            '</form>'
        );
    }

    function renderTopBarHtml(snapshot) {
        const primaryItems = snapshot.items.slice(0, 7);
        const overflowItems = snapshot.items.slice(7);

        const navActionsHtml = primaryItems
            .map(function (item) {
                return buildTopAction(item);
            })
            .join('');

        let moreHtml = '';
        if (overflowItems.length > 0) {
            const moreItem = {
                label: 'More',
                icon: 'fa-regular fa-ellipsis',
                submenu: overflowItems
            };
            moreHtml = buildTopAction(moreItem, { extraClass: 'mfn-more-action' });
        }

        const themeToggleHtml =
            '<button type="button" class="mfn-action mfn-theme-toggle" ' +
            'data-tippy-content="Toggle theme" aria-label="Toggle theme">' +
            '<i class="fa-regular fa-circle-half-stroke mfn-action-icon" aria-hidden="true"></i>' +
            '</button>';

        const burgerHtml =
            '<button type="button" class="mfn-burger-btn" ' +
            'aria-controls="' + DRAWER_ID + '" aria-expanded="false" aria-label="Open navigation menu">' +
            '<i class="fa-regular fa-bars" aria-hidden="true"></i>' +
            '</button>';

        return (
            '<header id="' + ROOT_ID + '" class="mfn-top-menu" role="banner">' +
            '<div class="mfn-top-inner">' +
            '<div class="mfn-left-cluster">' +
            burgerHtml +
            '<nav class="mfn-primary-nav" aria-label="Primary navigation">' +
            navActionsHtml +
            moreHtml +
            '</nav>' +
            '</div>' +
            '<div class="mfn-right-cluster">' +
            renderSearchBox(snapshot.search, 'mfn-top') +
            themeToggleHtml +
            renderUserCluster(snapshot.user) +
            '</div>' +
            '</div>' +
            '</header>'
        );
    }

    function renderDrawerHtml(snapshot) {
        const drawerItemsHtml = snapshot.items.map(renderDrawerItem).join('');

        return (
            '<div id="' + BACKDROP_ID + '" class="mfn-drawer-backdrop" hidden></div>' +
            '<aside id="' + DRAWER_ID + '" class="mfn-mobile-drawer" aria-label="Mobile navigation" aria-hidden="true" tabindex="-1">' +
            '<div class="mfn-drawer-header">' +
            '<span class="mfn-drawer-title">Navigation</span>' +
            '<button type="button" class="mfn-drawer-close" aria-label="Close navigation menu">' +
            '<i class="fa-regular fa-xmark" aria-hidden="true"></i>' +
            '</button>' +
            '</div>' +
            '<div class="mfn-drawer-search">' +
            renderSearchBox(snapshot.search, 'mfn-drawer') +
            '</div>' +
            '<nav class="mfn-drawer-nav" aria-label="Drawer links">' +
            '<ul class="mfn-drawer-list">' + drawerItemsHtml + '</ul>' +
            '</nav>' +
            '<div class="mfn-drawer-footer">' +
            renderUserCluster(snapshot.user) +
            '</div>' +
            '</aside>'
        );
    }

    /* -------------------------------------------------------------------------
     * 4. DOM Mounting, Legacy Hiding & Interactive Behaviors
     * ---------------------------------------------------------------------- */

    function ensureLegacyHidden() {
        if (document.getElementById(HIDE_STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = HIDE_STYLE_ID;
        style.textContent =
            '#menu, .menu_forum, #topmenu, nav.main-menu { display: none !important; }';
        (document.head || document.documentElement).appendChild(style);
    }

    function closeAllDropdowns(exceptGroup) {
        const openGroups = document.querySelectorAll('#' + ROOT_ID + ' .mfn-nav-group.is-open');
        openGroups.forEach(function (grp) {
            if (exceptGroup && grp === exceptGroup) return;
            grp.classList.remove('is-open');
            const btn = grp.querySelector('.mfn-action-btn');
            if (btn) btn.setAttribute('aria-expanded', 'false');
        });
    }

    function closeAllScopeMenus(exceptSearchForm) {
        const openForms = document.querySelectorAll('.mfn-search-form.is-scope-open');
        openForms.forEach(function (form) {
            if (exceptSearchForm && form === exceptSearchForm) return;
            form.classList.remove('is-scope-open');
            const trigger = form.querySelector('.mfn-scope-trigger');
            if (trigger) trigger.setAttribute('aria-expanded', 'false');
        });
    }

    function setDrawerOpen(open) {
        const drawer = document.getElementById(DRAWER_ID);
        const backdrop = document.getElementById(BACKDROP_ID);
        const burger = document.querySelector('#' + ROOT_ID + ' .mfn-burger-btn');

        if (!drawer || !backdrop) return;

        if (open) {
            backdrop.hidden = false;
            requestAnimationFrame(function () {
                backdrop.classList.add('is-open');
                drawer.classList.add('is-open');
                drawer.setAttribute('aria-hidden', 'false');
            });
            if (burger) burger.setAttribute('aria-expanded', 'true');
            document.documentElement.classList.add('mfn-drawer-locked');
        } else {
            drawer.classList.remove('is-open');
            backdrop.classList.remove('is-open');
            drawer.setAttribute('aria-hidden', 'true');
            if (burger) burger.setAttribute('aria-expanded', 'false');
            document.documentElement.classList.remove('mfn-drawer-locked');

            window.setTimeout(function () {
                if (!drawer.classList.contains('is-open')) {
                    backdrop.hidden = true;
                }
            }, 220);
        }
    }

    function initTooltips() {
        if (typeof window.tippy !== 'function') return;
        const targets = document.querySelectorAll('#' + ROOT_ID + ' [data-tippy-content]');
        targets.forEach(function (el) {
            if (el._tippy) return;
            window.tippy(el, {
                placement: 'bottom',
                delay: [250, 0],
                appendTo: function () {
                    return document.body;
                }
            });
        });
    }

    function bindGlobalListeners() {
        if (listenersBound) return;
        listenersBound = true;

        document.addEventListener('click', function (event) {
            const target = event.target;
            if (!target || !(target instanceof Element)) return;

            // Legacy onclick bridge if an item had one
            const legacyClickEl = target.closest('[data-legacy-onclick]');
            if (legacyClickEl) {
                const code = legacyClickEl.getAttribute('data-legacy-onclick');
                if (code) {
                    try {
                        const fn = new Function(code);
                        const res = fn.call(legacyClickEl, event);
                        if (res === false) {
                            event.preventDefault();
                            return;
                        }
                    } catch (_err) {
                        // Ignore malformed legacy inline handler
                    }
                }
            }

            // Burger button
            if (target.closest('#' + ROOT_ID + ' .mfn-burger-btn')) {
                event.preventDefault();
                const drawer = document.getElementById(DRAWER_ID);
                const isOpen = drawer && drawer.classList.contains('is-open');
                setDrawerOpen(!isOpen);
                return;
            }

            // Drawer close / backdrop
            if (
                target.closest('#' + DRAWER_ID + ' .mfn-drawer-close') ||
                target.id === BACKDROP_ID
            ) {
                event.preventDefault();
                setDrawerOpen(false);
                return;
            }

            // Theme toggle button (delegates to MFNTheme if present, else toggles attribute)
            const themeBtn = target.closest('#' + ROOT_ID + ' .mfn-theme-toggle');
            if (themeBtn) {
                event.preventDefault();
                if (window.MFNTheme && typeof window.MFNTheme.toggle === 'function') {
                    window.MFNTheme.toggle();
                } else {
                    const html = document.documentElement;
                    const current = html.getAttribute('data-theme') || 'dark';
                    const next = current === 'dark' ? 'emerald-light' : 'dark';
                    html.setAttribute('data-theme', next);
                    try {
                        localStorage.setItem('mfn_theme', next);
                    } catch (_e) {}
                }
                return;
            }

            // Search scope trigger
            const scopeTrigger = target.closest('.mfn-scope-trigger');
            if (scopeTrigger) {
                event.preventDefault();
                const form = scopeTrigger.closest('.mfn-search-form');
                if (form) {
                    const willOpen = !form.classList.contains('is-scope-open');
                    closeAllScopeMenus(willOpen ? form : null);
                    form.classList.toggle('is-scope-open', willOpen);
                    scopeTrigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                }
                return;
            }

            // Search scope option
            const scopeOption = target.closest('.mfn-scope-option');
            if (scopeOption) {
                event.preventDefault();
                const form = scopeOption.closest('.mfn-search-form');
                if (form) {
                    const val = scopeOption.getAttribute('data-scope-value') || '';
                    const lbl = normalizeText(scopeOption.textContent) || 'Everywhere';
                    const hiddenScope = form.querySelector('.mfn-scope-input');
                    const triggerLabel = form.querySelector('.mfn-scope-label');
                    if (hiddenScope) hiddenScope.value = val;
                    if (triggerLabel) triggerLabel.textContent = lbl;

                    form.querySelectorAll('.mfn-scope-option').forEach(function (opt) {
                        const selected = opt === scopeOption;
                        opt.classList.toggle('is-selected', selected);
                        const li = opt.closest('[role="option"]');
                        if (li) li.setAttribute('aria-selected', selected ? 'true' : 'false');
                    });

                    form.classList.remove('is-scope-open');
                    const trigger = form.querySelector('.mfn-scope-trigger');
                    if (trigger) trigger.setAttribute('aria-expanded', 'false');
                }
                return;
            }

            // Top-bar dropdown trigger
            const actionBtn = target.closest('#' + ROOT_ID + ' .mfn-action-btn');
            if (actionBtn) {
                event.preventDefault();
                const group = actionBtn.closest('.mfn-nav-group.mfn-has-dropdown');
                if (group) {
                    const willOpen = !group.classList.contains('is-open');
                    closeAllDropdowns(willOpen ? group : null);
                    group.classList.toggle('is-open', willOpen);
                    actionBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                }
                return;
            }

            // Clicking outside dropdowns / scope menus closes them
            if (!target.closest('#' + ROOT_ID + ' .mfn-has-dropdown')) {
                closeAllDropdowns(null);
            }
            if (!target.closest('.mfn-search-form')) {
                closeAllScopeMenus(null);
            }
        });

        // Mutual exclusion among <details> submenus within the same parent list
        document.addEventListener('toggle', function (event) {
            const details = event.target;
            if (!(details instanceof HTMLDetailsElement)) return;
            if (!details.closest('#' + ROOT_ID) && !details.closest('#' + DRAWER_ID)) return;
            if (!details.open) return;

            const parentList = details.parentElement ? details.parentElement.parentElement : null;
            if (!parentList) return;

            const siblings = parentList.querySelectorAll(':scope > li > details[open]');
            siblings.forEach(function (other) {
                if (other !== details) {
                    other.open = false;
                }
            });
        }, true);

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                closeAllDropdowns(null);
                closeAllScopeMenus(null);
                setDrawerOpen(false);
            }
        });

        let resizeTimer = null;
        window.addEventListener('resize', function () {
            if (resizeTimer) window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(function () {
                if (window.innerWidth >= MOBILE_BREAKPOINT) {
                    setDrawerOpen(false);
                }
                if (lastSnapshot) {
                    const userGroup = document.querySelector('#' + ROOT_ID + ' .mfn-user-group');
                    const parent = userGroup ? userGroup.parentElement : null;
                    if (parent && lastSnapshot.user && lastSnapshot.user.isLoggedIn) {
                        const temp = document.createElement('div');
                        temp.innerHTML = renderUserCluster(lastSnapshot.user);
                        const fresh = temp.firstElementChild;
                        if (fresh) userGroup.replaceWith(fresh);
                    }
                }
            }, 120);
        });
    }

    function mountTopMenu() {
        initScheduled = false;
        ensureLegacyHidden();

        if (!document.body) return;

        const snapshot = buildMenuSnapshot();
        lastSnapshot = snapshot;

        let topBar = document.getElementById(ROOT_ID);
        const topBarHtml = renderTopBarHtml(snapshot);

        if (!topBar) {
            const wrapper = document.createElement('div');
            wrapper.innerHTML = topBarHtml;
            topBar = wrapper.firstElementChild;
            if (topBar) {
                document.body.insertBefore(topBar, document.body.firstChild);
            }
        } else {
            const wrapper = document.createElement('div');
            wrapper.innerHTML = topBarHtml;
            const nextTopBar = wrapper.firstElementChild;
            if (nextTopBar) {
                topBar.replaceWith(nextTopBar);
            }
        }

        let drawer = document.getElementById(DRAWER_ID);
        let backdrop = document.getElementById(BACKDROP_ID);
        const drawerWrapper = document.createElement('div');
        drawerWrapper.innerHTML = renderDrawerHtml(snapshot);
        const nextBackdrop = drawerWrapper.querySelector('#' + BACKDROP_ID);
        const nextDrawer = drawerWrapper.querySelector('#' + DRAWER_ID);

        if (backdrop) backdrop.replaceWith(nextBackdrop);
        else if (nextBackdrop) document.body.appendChild(nextBackdrop);

        if (drawer) drawer.replaceWith(nextDrawer);
        else if (nextDrawer) document.body.appendChild(nextDrawer);

        bindGlobalListeners();
        initTooltips();
    }

    function scheduleMount() {
        if (initScheduled) return;
        initScheduled = true;
        if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(mountTopMenu);
        } else {
            window.setTimeout(mountTopMenu, 0);
        }
    }

    /**
     * Updates or clears a numeric badge on a matching top-bar or drawer item.
     */
    function syncBadge(matchSubstring, count) {
        if (!matchSubstring) return;
        const normalizedCount = Number(count) > 0 ? String(count) : '';

        const links = document.querySelectorAll(
            '#' + ROOT_ID + ' a[href*="' + CSS.escape(matchSubstring) + '"], ' +
            '#' + DRAWER_ID + ' a[href*="' + CSS.escape(matchSubstring) + '"]'
        );

        links.forEach(function (link) {
            let badge = link.querySelector('.mfn-badge');
            if (!normalizedCount) {
                if (badge) badge.remove();
                return;
            }
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'mfn-badge';
                link.appendChild(badge);
            }
            badge.textContent = normalizedCount;
        });
    }

    /* -------------------------------------------------------------------------
     * 5. Public API & Bootstrapping
     * ---------------------------------------------------------------------- */

    window.MFNTopMenu = {
        init: mountTopMenu,
        refresh: scheduleMount,
        closeAll: function () {
            closeAllDropdowns(null);
            closeAllScopeMenus(null);
            setDrawerOpen(false);
        },
        syncBadge: syncBadge
    };

    window.MFNTopMenuSyncBadge = syncBadge;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountTopMenu, { once: true });
    } else {
        mountTopMenu();
    }

    window.addEventListener('pjax:complete', scheduleMount);
    window.addEventListener('mfn:navigation-ready', scheduleMount);
})();
