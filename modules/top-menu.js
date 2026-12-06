'use strict';

const ForumTopMenuModule = (function () {
    console.log('🧭 ForumTopMenuModule initialized');

    const CONFIG = Object.freeze({
        MENU_ID: 'mfn-top-menu',
        SEARCH_INPUT_ID: 'mfn-search-input',
        AUTOCOMPLETE_ID: 'mfn-autocomplete-results',
        HASHTAG_RE: /#([\p{L}\p{N}_]{2,64})/gu,
        DEBOUNCE_MS: 220,
        MAX_RESULTS: 12
    });

    const _hashtagIndexCache = new Map();
    const _postLookupCache = new Map();
    let _debounceTimer = null;
    let _activeController = null;

    // ============================================================================
    // UTILITIES
    // ============================================================================
    const escapeHtml = (str) => {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    };

    const decodeHtmlEntities = (str) => {
        if (!str || typeof str !== 'string' || str.indexOf('&') === -1) return str || '';
        const ta = document.createElement('textarea');
        ta.innerHTML = str;
        return ta.value;
    };

    /**
     * Converts underscores in hashtag labels into normal spaces while preserving
     * a leading '#' (e.g. "#open_world_rpg" -> "#open world rpg").
     */
    function formatHashtagLabel(tag) {
        if (!tag || typeof tag !== 'string') return '';
        const trimmed = tag.trim();
        const hasHash = trimmed.startsWith('#');
        const body = (hasHash ? trimmed.slice(1) : trimmed).replace(/_/g, ' ').trim();
        return hasHash ? '#' + body : body;
    }

    function normalizeHashtagQuery(raw) {
        if (!raw) return '';
        return String(raw)
            .trim()
            .replace(/^#+/, '')
            .replace(/\s+/g, '_')
            .toLowerCase();
    }

    // ============================================================================
    // DATE PARSING & FRIENDLY FORMATTING (.mfn-ac-date)
    // ============================================================================
    function getLocale() {
        return document.documentElement.lang || navigator.language || 'en';
    }

    function getBodyLanguage() {
        const parts = (document.body.className || '').trim().split(/\s+/);
        const last = (parts[parts.length - 1] || '').toLowerCase();
        const eu = ['it', 'es', 'fr', 'de', 'pt', 'nl', 'sv', 'no', 'da', 'fi', 'pl', 'hu', 'cs', 'ro', 'bg', 'el'];
        if (eu.includes(last)) return 'eu';
        if (last === 'en') return 'us';
        return null;
    }

    function parseFlexibleDate(input) {
        if (!input) return null;
        if (input instanceof Date) {
            return isNaN(input.getTime()) ? null : input;
        }

        const raw = String(input).trim();
        if (!raw) return null;

        // ISO-8601 / RFC timestamps (including [2025-04-06T10:28:02+00:00] after stripping brackets)
        const cleaned = raw.replace(/^\[|\]$/g, '').trim();
        const isoDate = new Date(cleaned);
        if (!isNaN(isoDate.getTime()) && (cleaned.includes('T') || cleaned.includes('-') || /^\d{4}\//.test(cleaned))) {
            return isoDate;
        }

        // Legacy forum date strings (e.g. "06/04/2025, 10:28" or "04/06/2025 10:28 AM")
        const normalized = cleaned.replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?:(\d+)/i, '$1:$2 $3');
        const nums = normalized.match(/\d+/g);
        if (!nums || nums.length < 3) return null;

        const langMode = getBodyLanguage();
        const hasMeridiem = /[ap]m/i.test(normalized);
        const isUS = langMode === 'us' || (langMode === null && hasMeridiem);

        let year, month, day;
        if (isUS) {
            month = parseInt(nums[0], 10) - 1;
            day = parseInt(nums[1], 10);
            year = parseInt(nums[2], 10);
        } else {
            day = parseInt(nums[0], 10);
            month = parseInt(nums[1], 10) - 1;
            year = parseInt(nums[2], 10);
        }
        if (year < 100) year += year >= 70 ? 1900 : 2000;

        let hour = nums[3] ? parseInt(nums[3], 10) : 0;
        const minute = nums[4] ? parseInt(nums[4], 10) : 0;
        const second = nums[5] ? parseInt(nums[5], 10) : 0;

        if (hasMeridiem) {
            if (/pm/i.test(normalized) && hour < 12) hour += 12;
            if (/am/i.test(normalized) && hour === 12) hour = 0;
        }

        const parsed = new Date(year, month, day, hour, minute, second);
        return isNaN(parsed.getTime()) ? null : parsed;
    }

    function getRelativeTimeString(date) {
        if (!date || isNaN(date.getTime())) return '';
        const diffSec = (date.getTime() - Date.now()) / 1000;
        const absSec = Math.abs(diffSec);
        const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });

        if (absSec < 60)       return rtf.format(Math.trunc(diffSec), 'second');
        if (absSec < 3600)     return rtf.format(Math.trunc(diffSec / 60), 'minute');
        if (absSec < 86400)    return rtf.format(Math.trunc(diffSec / 3600), 'hour');
        if (absSec < 2592000)  return rtf.format(Math.trunc(diffSec / 86400), 'day');
        if (absSec < 31536000) return rtf.format(Math.trunc(diffSec / 2592000), 'month');
        return rtf.format(Math.trunc(diffSec / 31536000), 'year');
    }

    function formatAbsoluteDateTitle(date) {
        if (!date || isNaN(date.getTime())) return '';
        try {
            return date.toLocaleString(getLocale(), {
                weekday: 'short',
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch (e) {
            return date.toISOString();
        }
    }

    /**
     * Hydrates <span class="mfn-ac-date">[2025-04-06T10:28:02+00:00]</span> (or
     * elements carrying `data-date` / `datetime`) into a friendly relative label
     * with ISO `datetime` and full localized timestamp tooltip/title.
     */
    function formatFriendlyDateElement(el) {
        if (!el) return;
        const rawSource =
            el.getAttribute('data-date') ||
            el.getAttribute('datetime') ||
            el.dataset.rawDate ||
            el.textContent ||
            '';

        if (!el.dataset.rawDate) {
            el.dataset.rawDate = rawSource.trim();
        }

        const date = parseFlexibleDate(el.dataset.rawDate);
        if (!date) return;

        const friendly = getRelativeTimeString(date);
        const fullTitle = formatAbsoluteDateTitle(date);

        el.textContent = friendly;
        el.setAttribute('datetime', date.toISOString());
        el.setAttribute('title', fullTitle);
        el.setAttribute('aria-label', `${friendly} (${fullTitle})`);
    }

    function hydrateFriendlyDates(root) {
        const scope = root || document;
        scope.querySelectorAll('span.mfn-ac-date, .mfn-ac-date').forEach(formatFriendlyDateElement);
    }

    // ============================================================================
    // HASHTAG SEARCH (GraphQL index + /api.php post hydration)
    // ============================================================================
    function extractHashtagsFromHtml(html) {
        const tags = new Set();
        if (!html || typeof html !== 'string') return [];

        const tpl = document.createElement('template');
        tpl.innerHTML = html;

        tpl.content.querySelectorAll('mark.ht-entity').forEach((mark) => {
            const norm = normalizeHashtagQuery(mark.textContent);
            if (norm) tags.add(norm);
        });

        const SKIP = 'a, code, pre, blockquote, kbd, script, style, [class*="quote"], [class*="code"], [class*="spoiler"]';
        const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            const parent = node.parentElement;
            if (parent && parent.closest(SKIP)) continue;
            const text = node.nodeValue || '';
            CONFIG.HASHTAG_RE.lastIndex = 0;
            let match;
            while ((match = CONFIG.HASHTAG_RE.exec(text)) !== null) {
                const norm = normalizeHashtagQuery(match[1]);
                if (norm) tags.add(norm);
            }
        }

        return Array.from(tags);
    }

    async function fetchHashtagIndex(queryTag, signal) {
        const key = normalizeHashtagQuery(queryTag);
        if (!key) return [];
        if (_hashtagIndexCache.has(key)) return _hashtagIndexCache.get(key);

        const gqlQuery = `
            query HashtagSearch($tag: String!, $limit: Int!) {
                searchPosts(query: $tag, limit: $limit) {
                    id
                    topicId
                    date
                    content
                }
            }
        `;

        try {
            const res = await fetch('/graphql', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                signal,
                body: JSON.stringify({
                    query: gqlQuery,
                    variables: { tag: '#' + key, limit: CONFIG.MAX_RESULTS }
                })
            });

            if (res.ok) {
                const json = await res.json();
                const rawItems =
                    json?.data?.searchPosts ||
                    json?.data?.posts ||
                    [];

                const matches = rawItems
                    .filter((item) => {
                        const tags = extractHashtagsFromHtml(item.content || '');
                        return tags.includes(key) || String(item.content || '').toLowerCase().includes('#' + key);
                    })
                    .slice(0, CONFIG.MAX_RESULTS)
                    .map((item) => ({
                        postId: String(item.id || item.postId || ''),
                        topicId: String(item.topicId || ''),
                        date: item.date || item.createdAt || '',
                        tag: '#' + key
                    }));

                _hashtagIndexCache.set(key, matches);
                return matches;
            }
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
        }

        _hashtagIndexCache.set(key, []);
        return [];
    }

    async function fetchPostDetailsFromApi(postId, signal) {
        if (!postId) return null;
        if (_postLookupCache.has(postId)) return _postLookupCache.get(postId);

        try {
            const url = '/api.php?p=' + encodeURIComponent(postId);
            const res = await fetch(url, {
                credentials: 'same-origin',
                cache: 'no-store',
                signal
            });
            if (!res.ok) return null;

            const data = await res.json();
            const msg =
                data?.message ||
                (Array.isArray(data?.messages) ? data.messages[0] : null) ||
                data?.post ||
                null;

            if (!msg) return null;

            const normalized = {
                postId: String(msg.id || postId),
                topicId: String(msg.topic_id || msg.t || data?.info?.id || ''),
                title: decodeHtmlEntities(msg.topic_title || data?.info?.title || `Post #${postId}`),
                author: decodeHtmlEntities(msg.user?.nickname || msg.author || 'Member'),
                date: msg.info?.date || msg.date || ''
            };

            _postLookupCache.set(postId, normalized);
            return normalized;
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
            return null;
        }
    }

    async function runHashtagSearch(rawQuery, resultsContainer) {
        const normalizedTag = normalizeHashtagQuery(rawQuery);
        if (!normalizedTag || !resultsContainer) return;

        if (_activeController) _activeController.abort();
        _activeController = new AbortController();
        const { signal } = _activeController;

        const displayTag = formatHashtagLabel('#' + normalizedTag);
        resultsContainer.innerHTML = `
            <div class="mfn-ac-status">
                <i class="fa-regular fa-spinner fa-spin" aria-hidden="true"></i>
                <span>Searching <strong>${escapeHtml(displayTag)}</strong>…</span>
            </div>
        `;
        resultsContainer.hidden = false;

        try {
            const indexed = await fetchHashtagIndex(normalizedTag, signal);
            if (!indexed.length) {
                resultsContainer.innerHTML = `
                    <div class="mfn-ac-empty">
                        No posts found for <strong>${escapeHtml(displayTag)}</strong>.
                    </div>
                `;
                return;
            }

            const hydrated = await Promise.all(
                indexed.map(async (entry) => {
                    const details = await fetchPostDetailsFromApi(entry.postId, signal);
                    const topicId = details?.topicId || entry.topicId;
                    const href = topicId
                        ? `/?t=${encodeURIComponent(topicId)}#entry${encodeURIComponent(entry.postId)}`
                        : `/?p=${encodeURIComponent(entry.postId)}`;

                    return {
                        postId: entry.postId,
                        title: details?.title || `Post #${entry.postId}`,
                        author: details?.author || 'Member',
                        dateRaw: details?.date || entry.date || '',
                        tagLabel: formatHashtagLabel(entry.tag),
                        href
                    };
                })
            );

            resultsContainer.innerHTML = hydrated.map((item) => {
                const isoAttr = item.dateRaw ? ` data-date="${escapeHtml(item.dateRaw)}"` : '';
                return `
                    <a class="mfn-ac-item" href="${escapeHtml(item.href)}">
                        <div class="mfn-ac-item-main">
                            <span class="mfn-ac-item-title">${escapeHtml(item.title)}</span>
                            <span class="mfn-ac-item-meta">
                                <span class="mfn-ac-author">${escapeHtml(item.author)}</span>
                                <span class="mfn-ac-tag-pill">${escapeHtml(item.tagLabel)}</span>
                            </span>
                        </div>
                        <span class="mfn-ac-date"${isoAttr}>${escapeHtml(item.dateRaw)}</span>
                    </a>
                `;
            }).join('');

            hydrateFriendlyDates(resultsContainer);
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            resultsContainer.innerHTML = `
                <div class="mfn-ac-empty">
                    Unable to search hashtags right now.
                </div>
            `;
        }
    }

    // ============================================================================
    // DOM BUILD & EVENT WIRING
    // ============================================================================
    function buildTopMenuMarkup() {
        return `
            <header id="${CONFIG.MENU_ID}" class="mfn-top-menu" role="banner">
                <div class="mfn-top-menu-inner">
                    <a class="mfn-brand" href="/">
                        <i class="fa-regular fa-compass" aria-hidden="true"></i>
                        <span class="mfn-brand-text">Forum</span>
                    </a>
                    <nav class="mfn-nav" aria-label="Primary navigation">
                        <a class="mfn-nav-link" href="/?act=Members">Members</a>
                        <a class="mfn-nav-link" href="/?act=Search">Search</a>
                    </nav>
                    <div class="mfn-search-wrap">
                        <div class="mfn-search-box">
                            <i class="fa-regular fa-magnifying-glass mfn-search-icon" aria-hidden="true"></i>
                            <input
                                id="${CONFIG.SEARCH_INPUT_ID}"
                                class="mfn-search-input"
                                type="search"
                                placeholder="Search or #hashtag…"
                                aria-label="Search posts or hashtags"
                                autocomplete="off"
                            />
                            <button
                                type="button"
                                class="mfn-search-clear"
                                aria-label="Clear search"
                                hidden
                            >
                                <i class="fa-regular fa-xmark" aria-hidden="true"></i>
                            </button>
                        </div>
                        <div
                            id="${CONFIG.AUTOCOMPLETE_ID}"
                            class="mfn-autocomplete-results"
                            role="listbox"
                            aria-label="Search suggestions"
                            hidden
                        ></div>
                    </div>
                </div>
            </header>
        `;
    }

    function bindEvents(menuEl) {
        const input = menuEl.querySelector('#' + CONFIG.SEARCH_INPUT_ID);
        const clearBtn = menuEl.querySelector('.mfn-search-clear');
        const resultsEl = menuEl.querySelector('#' + CONFIG.AUTOCOMPLETE_ID);
        if (!input || !resultsEl) return;

        const syncClearButton = () => {
            if (clearBtn) clearBtn.hidden = input.value.length === 0;
        };

        input.addEventListener('input', () => {
            syncClearButton();
            const val = input.value.trim();

            clearTimeout(_debounceTimer);
            if (!val) {
                resultsEl.hidden = true;
                resultsEl.innerHTML = '';
                return;
            }

            if (val.startsWith('#')) {
                _debounceTimer = setTimeout(() => {
                    runHashtagSearch(val, resultsEl);
                }, CONFIG.DEBOUNCE_MS);
            } else {
                resultsEl.hidden = true;
            }
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                resultsEl.hidden = true;
                input.blur();
                return;
            }
            if (e.key === 'Enter') {
                const val = input.value.trim();
                if (!val) return;
                e.preventDefault();
                if (val.startsWith('#')) {
                    clearTimeout(_debounceTimer);
                    runHashtagSearch(val, resultsEl);
                } else {
                    window.location.href = '/?act=Search&q=' + encodeURIComponent(val);
                }
            }
        });

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                input.value = '';
                syncClearButton();
                resultsEl.hidden = true;
                resultsEl.innerHTML = '';
                input.focus();
            });
        }

        document.addEventListener('click', (e) => {
            if (!menuEl.contains(e.target)) {
                resultsEl.hidden = true;
            }
        });
    }

    function initialize() {
        let menuEl = document.getElementById(CONFIG.MENU_ID);
        if (!menuEl) {
            const wrapper = document.createElement('div');
            wrapper.innerHTML = buildTopMenuMarkup().trim();
            menuEl = wrapper.firstElementChild;
            document.body.insertBefore(menuEl, document.body.firstChild);
        }

        bindEvents(menuEl);
        hydrateFriendlyDates(document);

        // Keep relative dates fresh every 60s
        setInterval(() => {
            if (!document.hidden) hydrateFriendlyDates(document);
        }, 60 * 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }

    return {
        initialize,
        formatHashtagLabel,
        parseFlexibleDate,
        getRelativeTimeString,
        formatFriendlyDateElement,
        hydrateFriendlyDates,
        runHashtagSearch
    };
})();

if (typeof window !== 'undefined') {
    window.ForumTopMenuModule = ForumTopMenuModule;
}
