(() => {
  'use strict';

  const EXCLUDED_KEYS = new Set([
    'email',
    'email settings',
    'preferred sites',
    'preferred site',
    'favs',
    'gender',
    'sex'
  ]);

  const EXCLUDED_CLASSES = [
    'profile-email',
    'profile-favs',
    'profile-gender',
    'male',
    'female',
    'box_male',
    'box_female'
  ];

  function isExcludedLabel(label) {
    const normalized = String(label || '')
      .replace(/\s*\(\d+\)\s*$/, '')
      .trim()
      .toLowerCase();
    return EXCLUDED_KEYS.has(normalized);
  }

  function hasExcludedClass(el) {
    if (!el || !el.classList) return false;
    return EXCLUDED_CLASSES.some((cls) => el.classList.contains(cls));
  }

  function resolveMediaUrl(img) {
    if (!img) return '';
    const candidate =
      img.getAttribute('data-original') ||
      img.dataset?.original ||
      img.getAttribute('src') ||
      '';
    if (!candidate || candidate === 'http' || candidate === 'https') return '';
    return candidate.trim();
  }

  function extractMid(root) {
    const box = root.closest('[class*="box_m"]') || root.querySelector('[class*="box_m"]');
    if (box) {
      for (const cls of box.classList) {
        const match = /^box_m(\d+)$/.exec(cls);
        if (match) return match[1];
      }
    }

    const link = root.querySelector('a[href*="MID="], a[href*="mid="]');
    if (link) {
      const href = link.getAttribute('href') || '';
      const match = /[?&]mid=(\d+)/i.exec(href);
      if (match) return match[1];
    }

    const urlMatch = /[?&]MID=(\d+)/i.exec(window.location.search);
    return urlMatch ? urlMatch[1] : '';
  }

  function parseLegacyProfile(root) {
    const mid = extractMid(root);
    const box = root.closest('[class^="box_"]') || root;
    const isOnlineByClass = box.classList?.contains('box_online') || false;

    const avatarImg = root.querySelector('.left .avatar img');
    const avatarUrl = resolveMediaUrl(avatarImg);
    const avatarEditHref = root.querySelector('.left h2 a[href]')?.getAttribute('href') || '';
    const nick = root.querySelector('.left .nick')?.textContent?.trim() || '';

    const statusDl = root.querySelector('.left .u_status');
    const statusText = statusDl?.querySelector('dd')?.textContent?.trim() || (isOnlineByClass ? 'Online' : 'Offline');
    const statusTitle = statusDl?.getAttribute('title') || '';

    const postsLink = root.querySelector('.left .mini_buttons a.member_posts')?.getAttribute('href') || '';

    // Tab 1: Info (excludes gender)
    const groupSpan = root.querySelector('#tab1 .profile-group dd span');
    const rawGroupClasses = groupSpan ? Array.from(groupSpan.classList) : [];
    const groupLabel = groupSpan?.textContent?.trim() || '';

    const titleCell = root.querySelector('#tab1 .profile-title dd');
    const titleHtml = titleCell ? titleCell.innerHTML.trim() : '';

    const dob = root.querySelector('#tab1 .profile-bday .when, #tab1 .profile-bday dd')?.textContent?.trim() || '';
    const location = root.querySelector('#tab1 .profile-location dd')?.textContent?.trim() || '';

    const langDd = root.querySelector('#tab1 .profile-lang dd');
    const langFlagUrl = resolveMediaUrl(langDd?.querySelector('img'));
    const langLabel = langDd?.textContent?.trim() || '';

    const interests = Array.from(root.querySelectorAll('#tab1 .profile-interests dd img')).map((img) => ({
      src: resolveMediaUrl(img),
      href: img.closest('a')?.getAttribute('href') || ''
    })).filter((item) => item.src);

    const friends = Array.from(root.querySelectorAll('#tab1 .profile-friends dd > a')).map((a) => {
      const img = a.querySelector('img');
      const name = (img?.getAttribute('alt') || img?.getAttribute('title') || a.textContent || '').trim();
      return {
        name,
        href: a.getAttribute('href') || '',
        avatar: resolveMediaUrl(img),
        isDefaultAvatar: Boolean(a.querySelector('.default-avatar'))
      };
    });

    // Any extra custom profile <dl> rows in #tab1 (strictly filtered)
    const extraInfoFields = [];
    const knownTab1Classes = new Set([
      'profile-group',
      'profile-title',
      'profile-bday',
      'profile-gender',
      'profile-location',
      'profile-lang',
      'profile-interests',
      'profile-friends'
    ]);
    root.querySelectorAll('#tab1 > dl').forEach((dl) => {
      if (hasExcludedClass(dl)) return;
      const cls = Array.from(dl.classList).find((c) => knownTab1Classes.has(c));
      if (cls) return;
      const label = dl.querySelector('dt')?.textContent?.trim() || '';
      if (isExcludedLabel(label)) return;
      const dd = dl.querySelector('dd');
      if (!dd) return;
      extraInfoFields.push({ label, html: dd.innerHTML.trim() });
    });

    // Tab 2: Stats (excludes .profile-favs / preferred sites)
    const postsDd = root.querySelector('#tab2 .profile-posts dd');
    const postsCount = postsDd?.querySelector('b')?.textContent?.trim() || '';
    const postsRateMatch = postsDd?.textContent?.match(/per day:\s*([^\)\s]+)/i);
    const postsPerDay = postsRateMatch ? postsRateMatch[1] : '';

    const repDd = root.querySelector('#tab2 .profile-rep dd');
    const repLinks = repDd ? Array.from(repDd.querySelectorAll('a')) : [];
    const repScore = repLinks[0]?.textContent?.trim() || '';
    const repScoreHref = repLinks[0]?.getAttribute('href') || '';
    const repGivenText = repLinks[1]?.textContent?.trim() || '';
    const repGivenHref = repLinks[1]?.getAttribute('href') || '';

    const joined = root.querySelector('#tab2 .profile-joined .when, #tab2 .profile-joined dd')?.textContent?.trim() || '';
    const lastVisit = root.querySelector('#tab2 .profile-lastaction .when, #tab2 .profile-lastaction dd')?.textContent?.trim() || '';

    const lastForumLink = root.querySelector('#tab2 .profile-lastforum dd a');
    const lastVisitedSite = lastForumLink
      ? {
          name: lastForumLink.textContent?.trim() || '',
          href: lastForumLink.getAttribute('href') || '',
          target: lastForumLink.getAttribute('target') || '_self'
        }
      : null;

    const reactionsReceived =
      root.querySelector('#tab2 .st-emoji-profile-received .st-emoji-counter')?.textContent?.trim() || '';
    const reactionsSent =
      root.querySelector('#tab2 .st-emoji-profile-sent .st-emoji-counter')?.textContent?.trim() || '';

    const allPostsHref = root.querySelector('#tab2 .profile-search dd a')?.getAttribute('href') || postsLink;

    // Tab 3: Contacts (excludes .profile-email)
    const pmHref = root.querySelector('#tab3 .profile-mp dd a[href]')?.getAttribute('href') || '';

    // Tab 4: Signature
    const sigContainer = root.querySelector('#tab4 .Item');
    const signatureHtml = sigContainer ? sigContainer.innerHTML.trim() : '';

    return {
      mid,
      nick,
      avatarUrl,
      avatarEditHref,
      statusText,
      statusTitle,
      isOnline: isOnlineByClass || /online/i.test(statusText),
      postsLink,
      groupLabel,
      rawGroupClasses,
      titleHtml,
      dob,
      location,
      langFlagUrl,
      langLabel,
      interests,
      friends,
      extraInfoFields,
      stats: {
        postsCount,
        postsPerDay,
        repScore,
        repScoreHref,
        repGivenText,
        repGivenHref,
        joined,
        lastVisit,
        lastVisitedSite,
        reactionsReceived,
        reactionsSent,
        allPostsHref
      },
      pmHref,
      signatureHtml
    };
  }

  function mergeApiProfile(base, apiData) {
    if (!apiData || typeof apiData !== 'object') {
      return {
        ...base,
        isFounder: base.rawGroupClasses.includes('founder'),
        isAdmin: base.rawGroupClasses.includes('amministratore') || /admin/i.test(base.groupLabel)
      };
    }

    // Explicitly strip any excluded keys from API payloads
    const sanitized = { ...apiData };
    for (const key of Object.keys(sanitized)) {
      if (isExcludedLabel(key) || /email|fav|bookmark|preferred|site|gender|sex/i.test(key)) {
        delete sanitized[key];
      }
    }

    const apiFounder = Boolean(
      sanitized.founder ||
      sanitized.isFounder ||
      (Array.isArray(sanitized.roles) && sanitized.roles.some((r) => /founder/i.test(String(r)))) ||
      /founder/i.test(String(sanitized.group || sanitized.groupName || ''))
    );

    const apiAdmin = Boolean(
      sanitized.admin ||
      sanitized.isAdmin ||
      base.rawGroupClasses.includes('amministratore') ||
      /admin/i.test(String(sanitized.group || sanitized.groupName || base.groupLabel))
    );

    const isFounder = base.rawGroupClasses.includes('founder') || apiFounder;
    const isAdmin = apiAdmin;

    return {
      ...base,
      nick: sanitized.name || sanitized.nick || sanitized.username || base.nick,
      avatarUrl: sanitized.avatar || sanitized.avatarUrl || base.avatarUrl,
      groupLabel: sanitized.group || sanitized.groupName || base.groupLabel,
      location: sanitized.location || base.location,
      isFounder,
      isAdmin,
      stats: {
        ...base.stats,
        postsCount: sanitized.posts != null ? String(sanitized.posts) : base.stats.postsCount,
        joined: sanitized.joined || base.stats.joined,
        lastVisit: sanitized.lastVisit || sanitized.lastSeen || base.stats.lastVisit
      }
    };
  }

  class ProfileModule {
    constructor(enhancer) {
      this.enhancer = enhancer;
      this.name = 'profile';
      this.dependencies = ['domUtils', 'eventBus'];
      this.rendered = false;
    }

    async initialize() {
      if (!this.enhancer && window.ForumEnhancer) {
        this.enhancer = window.ForumEnhancer;
      }
      return this.init();
    }

    isProfilePage() {
      const params = new URLSearchParams(window.location.search);
      return (params.get('act') || '').toLowerCase() === 'profile' || Boolean(document.querySelector('.profile'));
    }

    async fetchApiProfile(mid) {
      if (!mid) return null;
      const cache = this.enhancer?.apiCache || window.ForumApiCache;
      if (!cache) return null;

      try {
        if (typeof cache.getMember === 'function') {
          return await cache.getMember(mid);
        }
        if (typeof cache.get === 'function') {
          return await cache.get(`/api.php?mid=${encodeURIComponent(mid)}`);
        }
      } catch (err) {
        this.enhancer?.eventBus?.emit?.('profile:api-error', { mid, error: err });
      }
      return null;
    }

    buildRoleBadges(profile) {
      const badges = [];
      if (profile.isFounder) {
        badges.push({ label: 'Founder', roleClass: 'role-founder' });
      }
      if (profile.isAdmin) {
        badges.push({ label: profile.groupLabel || 'Administrator', roleClass: 'role-admin' });
      } else if (profile.groupLabel && !profile.isFounder) {
        badges.push({ label: profile.groupLabel, roleClass: 'role-member' });
      }
      return badges;
    }

    renderProfileView(profile) {
      const domUtils = this.enhancer?.domUtils || window.ForumDOMUtils;
      const container = document.createElement('section');
      container.id = 'modern-profile-view';
      container.className = 'mf-profile';
      if (profile.mid) {
        container.dataset.mid = profile.mid;
      }

      const roles = this.buildRoleBadges(profile);
      const roleBadgesHtml = roles
        .map(
          (r) =>
            `<span class="mf-badge ${domUtils?.escapeHtml ? domUtils.escapeHtml(r.roleClass) : r.roleClass}">${
              domUtils?.escapeHtml ? domUtils.escapeHtml(r.label) : r.label
            }</span>`
        )
        .join('');

      const esc = (val) => (domUtils?.escapeHtml ? domUtils.escapeHtml(String(val || '')) : String(val || ''));

      const avatarMarkup = profile.avatarUrl
        ? `<img src="${esc(profile.avatarUrl)}" alt="${esc(profile.nick)}" class="mf-profile__avatar-img" loading="lazy" decoding="async">`
        : `<div class="mf-profile__avatar-placeholder" aria-hidden="true">${esc(profile.nick.slice(0, 1).toUpperCase() || '?')}</div>`;

      const friendsHtml = profile.friends
        .map((f) => {
          const thumb = f.avatar
            ? `<img src="${esc(f.avatar)}" alt="${esc(f.name)}" loading="lazy" decoding="async">`
            : `<span class="mf-friend__fallback" aria-hidden="true"><i class="fa-regular fa-user"></i></span>`;
          return `
            <a href="${esc(f.href)}" class="mf-friend" title="${esc(f.name)}">
              <span class="mf-friend__avatar">${thumb}</span>
              <span class="mf-friend__name">${esc(f.name)}</span>
            </a>
          `;
        })
        .join('');

      const interestsHtml = profile.interests
        .map(
          (item) => `
            <a href="${esc(item.href || item.src)}" target="_blank" rel="noopener noreferrer" class="mf-interest">
              <img src="${esc(item.src)}" alt="" loading="lazy" decoding="async">
            </a>
          `
        )
        .join('');

      const extraFieldsHtml = profile.extraInfoFields
        .map(
          (field) => `
            <div class="mf-detail-row">
              <span class="mf-detail-label">${esc(field.label)}</span>
              <span class="mf-detail-value">${field.html}</span>
            </div>
          `
        )
        .join('');

      const lastVisitedHtml = profile.stats.lastVisitedSite
        ? `<a href="${esc(profile.stats.lastVisitedSite.href)}" target="${esc(profile.stats.lastVisitedSite.target)}" rel="noopener noreferrer">${esc(profile.stats.lastVisitedSite.name)}</a>`
        : '—';

      container.innerHTML = `
        <header class="mf-profile__hero">
          <div class="mf-profile__avatar">
            ${profile.avatarEditHref ? `<a href="${esc(profile.avatarEditHref)}">${avatarMarkup}</a>` : avatarMarkup}
          </div>
          <div class="mf-profile__identity">
            <div class="mf-profile__name-row">
              <h1 class="mf-profile__nick">${esc(profile.nick)}</h1>
              <span class="mf-status ${profile.isOnline ? 'is-online' : 'is-offline'}" title="${esc(profile.statusTitle)}">
                ${esc(profile.statusText)}
              </span>
            </div>
            <div class="mf-profile__badges">${roleBadgesHtml}</div>
            ${profile.titleHtml ? `<div class="mf-profile__custom-title">${profile.titleHtml}</div>` : ''}
          </div>
          <div class="mf-profile__actions">
            ${profile.pmHref ? `<a href="${esc(profile.pmHref)}" class="mf-btn mf-btn--primary">Send Message</a>` : ''}
            ${profile.stats.allPostsHref ? `<a href="${esc(profile.stats.allPostsHref)}" class="mf-btn">All Posts</a>` : ''}
            <button type="button" class="mf-btn mf-btn--ghost" data-action="copy-profile-link">Copy Link</button>
          </div>
        </header>

        <div class="mf-profile__stats">
          <div class="mf-stat-card">
            <span class="mf-stat-label">Posts</span>
            <strong class="mf-stat-value">${esc(profile.stats.postsCount || '0')}</strong>
            ${profile.stats.postsPerDay ? `<span class="mf-stat-sub">${esc(profile.stats.postsPerDay)} / day</span>` : ''}
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-label">Reputation</span>
            <strong class="mf-stat-value">${
              profile.stats.repScoreHref
                ? `<a href="${esc(profile.stats.repScoreHref)}">${esc(profile.stats.repScore || '0')}</a>`
                : esc(profile.stats.repScore || '0')
            }</strong>
            ${
              profile.stats.repGivenText
                ? `<span class="mf-stat-sub">${
                    profile.stats.repGivenHref
                      ? `<a href="${esc(profile.stats.repGivenHref)}">${esc(profile.stats.repGivenText)}</a>`
                      : esc(profile.stats.repGivenText)
                  }</span>`
                : ''
            }
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-label">Reactions</span>
            <strong class="mf-stat-value">${esc(profile.stats.reactionsReceived || '0')}</strong>
            ${profile.stats.reactionsSent ? `<span class="mf-stat-sub">${esc(profile.stats.reactionsSent)}</span>` : ''}
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-label">Joined</span>
            <strong class="mf-stat-value mf-stat-value--sm">${esc(profile.stats.joined || '—')}</strong>
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-label">Last Visit</span>
            <strong class="mf-stat-value mf-stat-value--sm">${esc(profile.stats.lastVisit || '—')}</strong>
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-label">Last Visited Site</span>
            <strong class="mf-stat-value mf-stat-value--sm">${lastVisitedHtml}</strong>
          </div>
        </div>

        <div class="mf-profile__grid">
          <section class="mf-panel">
            <h2 class="mf-panel__title">Details</h2>
            <div class="mf-details-list">
              ${
                profile.dob
                  ? `<div class="mf-detail-row"><span class="mf-detail-label">Date of Birth</span><span class="mf-detail-value">${esc(profile.dob)}</span></div>`
                  : ''
              }
              ${
                profile.location
                  ? `<div class="mf-detail-row"><span class="mf-detail-label">Location</span><span class="mf-detail-value">${esc(profile.location)}</span></div>`
                  : ''
              }
              ${
                profile.langLabel || profile.langFlagUrl
                  ? `<div class="mf-detail-row"><span class="mf-detail-label">Language</span><span class="mf-detail-value">${
                      profile.langFlagUrl ? `<img src="${esc(profile.langFlagUrl)}" alt="" class="mf-flag">` : ''
                    }${esc(profile.langLabel)}</span></div>`
                  : ''
              }
              ${extraFieldsHtml}
            </div>
            ${
              interestsHtml
                ? `<div class="mf-interests">
                    <h3 class="mf-panel__subtitle">Interests</h3>
                    <div class="mf-interests__grid">${interestsHtml}</div>
                   </div>`
                : ''
            }
          </section>

          <section class="mf-panel">
            <h2 class="mf-panel__title">Friends (${profile.friends.length})</h2>
            <div class="mf-friends-grid">${friendsHtml || '<span class="mf-muted">No friends listed.</span>'}</div>
          </section>
        </div>

        ${
          profile.signatureHtml
            ? `<section class="mf-panel mf-panel--signature">
                <h2 class="mf-panel__title">Signature</h2>
                <div class="mf-signature__body">${profile.signatureHtml}</div>
               </section>`
            : ''
        }
      `;

      const copyBtn = container.querySelector('[data-action="copy-profile-link"]');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(window.location.href);
            copyBtn.textContent = 'Copied';
            setTimeout(() => {
              copyBtn.textContent = 'Copy Link';
            }, 1500);
          } catch {
            // Clipboard fallback ignored
          }
        });
      }

      return container;
    }

async init() {
      if (this.rendered || !this.isProfilePage()) return;

      const legacyRoot = document.querySelector('.profile');
      if (!legacyRoot) return;

      const target =
        document.getElementById('modern-profile-container') ||
        document.getElementById('modern-forum-wrapper') ||
        this.enhancer?.getWrapper?.() ||
        legacyRoot.parentElement;

      const parsed = parseLegacyProfile(legacyRoot);
      const apiData = await this.fetchApiProfile(parsed.mid);
      const merged = mergeApiProfile(parsed, apiData);

      const view = this.renderProfileView(merged);
      if (target) {
        target.innerHTML = '';
        target.appendChild(view);
      }

      // Hide legacy profile container cleanly after render
      const outerBox = legacyRoot.closest('[class^="box_"]');
      if (outerBox && outerBox !== target) {
        outerBox.style.display = 'none';
      } else {
        legacyRoot.style.display = 'none';
      }

      this.rendered = true;
      this.enhancer?.eventBus?.emit?.('profile:rendered', { mid: merged.mid, profile: merged });
    }
  }

  const profileInstance = new ProfileModule(window.ForumEnhancer || null);
  window.ProfileModule = profileInstance;
  window.ProfileModuleClass = ProfileModule;
})();
