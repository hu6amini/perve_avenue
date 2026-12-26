/* Optimised Boot Loader – v8.3 (ordered release, bfcache-safe, resilient scheduling)
 *
 * Changes vs. v8.2:
 *   - Dropped `beforeunload` in favor of `pagehide` cleanup + `pageshow` (`persisted`)
 *     re-arming for bfcache eligibility.
 *   - Added a `window.__paBootLoaderV83` singleton guard to prevent duplicate
 *     loader execution/redeclaration on double-injection.
 *   - Added chunked / deadline-aware release scheduling (`requestIdleCallback`
 *     with `timeRemaining()` yield + `setTimeout` fallback) so script release
 *     does not starve main-thread input (INP).
 *   - Kept `releaseAssets()` idempotent and query-safe for `media-optimizer.js`
 *     and `event-bus.js` swaps.
 */
"use strict";
(function () {
  const GUARD_KEY = "__paBootLoaderV83";
  if (window[GUARD_KEY]) {
    console.warn("[Bypass]: boot-loader already initialized; skipping duplicate.");
    return;
  }
  window[GUARD_KEY] = true;

  let logBuffer = "[Bypass Active]:";

  const config = {
    neverTrap: [
      // Boot pipeline
      "boot-loader",
      "dynamic-loader",
      "user-msg-loader",
      "media-optimizer",
      "event-bus",
      "forum_core_observer",
      "dom-utils",
      "media-dimensions",
      // ForumFree core
      "jq.js",
      "plugin_v3.js",
      "script-loader"
    ],
    perveAvenueCDN: "cdn.jsdelivr.net/gh/hu6amini/perve_avenue",
    skipRelease: [
      "challenges.cloudflare.com",
      "turnstile",
      "recaptcha"
    ],
    emojiEditorPages: ["topic", "send", "blog"],
    capturedStyleKeys: {
      emoji: "emoji-picker",
      ffbEmbed: "ffb_embedlink",
      elModal: "el-modal",
      csFramework: "cs-framework",
      notifications: "notifications",
      uiDatepicker: "ui-datepicker"
    },
    releaseTimeoutMs: 2000,
    fallbackDelayMs: 1000,
    idleBudgetMs: 8
  };

  const state = {
    turnstileLoaded: false,
    recaptchaSrc: null,
    recaptchaLoaded: false,
    emojiCSSParts: [],
    emojiCSSLoaded: false,
    capturedCSS: {},
    injected: {},
    releaseScheduled: false,
    released: false,
    observerDisconnected: false,
    listenersAttached: false
  };

  const STYLE_CAPTURE_RULES = [
    {
      key: config.capturedStyleKeys.ffbEmbed,
      test: (t) => t.includes(".ffb_embedlink")
    },
    {
      key: config.capturedStyleKeys.elModal,
      test: (t) => t.includes(".el-modal")
    },
    {
      key: config.capturedStyleKeys.csFramework,
      test: (t) => t.includes(".cs-toast") && t.includes(".cs-modal") && t.includes(".cs-btn")
    },
    {
      key: config.capturedStyleKeys.notifications,
      test: (t) => t.includes(".script-notification-modal")
    },
    {
      key: config.capturedStyleKeys.uiDatepicker,
      test: (t) => t.includes(".ui-datepicker") && t.includes(".ui-timepicker")
    }
  ];

  const getFileName = (url) => String(url || "").split("/").pop().split("?")[0];

  const getPathname = (url) => {
    try {
      return new URL(url, window.location.origin).pathname;
    } catch (e) {
      return String(url || "").split("?")[0];
    }
  };

  const isNeverTrap = (src) => {
    if (src.includes(config.perveAvenueCDN)) return true;
    const fileName = getFileName(src);
    return config.neverTrap.some((item) => fileName.includes(item) || src.includes(item));
  };

  const cloneScriptAttributes = (from, to) => {
    const skip = { type: 1, src: 1, "data-original": 1, async: 1, defer: 1 };
    Array.prototype.forEach.call(from.attributes, (attr) => {
      if (skip[attr.name]) return;
      try {
        to.setAttribute(attr.name, attr.value);
      } catch (e) {
        /* ignore */
      }
    });
  };

  const shouldSkipRelease = (src) =>
    config.skipRelease.some((item) => src.includes(item));

  // ---------------------------------------------------------------
  // Startup catalogue — server-side pre-trapped scripts
  // ---------------------------------------------------------------
  (function cataloguePreTrapped() {
    const pre = document.querySelectorAll('script[type="text/plain"][data-original]');
    if (pre.length === 0) return;
    logBuffer += "\n\n\u25B8 Pre-trapped (server-side): " + pre.length;
    pre.forEach((el) => {
      logBuffer += "\n  \u00B7 " + getFileName(el.dataset.original || "");
    });
  })();

  // ---------------------------------------------------------------
  // <script> / <link> processing
  // ---------------------------------------------------------------
  const processElement = (el) => {
    const isScript = el.tagName === "SCRIPT";
    const isLink = el.tagName === "LINK" && el.rel === "stylesheet";
    if (!isScript && !isLink) return;

    const src = isScript ? (el.src || el.getAttribute("data-src")) : el.href;
    if (!src) return;

    if (isNeverTrap(src)) return;

    const fileName = getFileName(src);

    if (isScript && src.includes("script-loader")) {
      el.type = "text/plain";
      el.dataset.original = src;
      el.removeAttribute("src");
      logBuffer += "\n- Forced Trap (Loader): " + fileName;
      return;
    }

    if (isScript && src.includes("recaptcha/api.js")) {
      state.recaptchaSrc = src;
      el.type = "text/plain";
      el.dataset.original = src;
      el.removeAttribute("src");
      logBuffer += "\n- Forced Trap (reCAPTCHA): " + fileName;
      return;
    }

    if (isScript && !el.hasAttribute("async") && !el.hasAttribute("defer") && el.type !== "text/plain") {
      el.type = "text/plain";
      el.dataset.original = src;
      el.removeAttribute("src");
      logBuffer += "\n- Trapped JS: " + fileName;
      return;
    }

    if (isLink) {
      if (el.dataset.activated || el.media === "print") return;
      el.media = "print";
      const activate = function () {
        this.media = "all";
        this.dataset.activated = "true";
      };
      el.onload = activate;
      try {
        if (el.sheet && el.sheet.cssRules) activate.call(el);
      } catch (e) {
        /* CORS – onload will handle it */
      }
      logBuffer += "\n- Downgraded CSS: " + fileName;
    }
  };

  // ---------------------------------------------------------------
  // Style capture
  // ---------------------------------------------------------------
  const processCSSStyle = (styleEl) => {
    const text = styleEl.textContent || "";
    if (!text) return false;

    if (
      (styleEl.id === "emoji-picker-css" || text.includes(".emoji-picker")) &&
      !state.injected[config.capturedStyleKeys.emoji]
    ) {
      if (!state.emojiCSSParts) state.emojiCSSParts = [];
      state.emojiCSSParts.push(text);
      styleEl.remove();
      return true;
    }

    for (let i = 0; i < STYLE_CAPTURE_RULES.length; i++) {
      const rule = STYLE_CAPTURE_RULES[i];
      if (state.capturedCSS[rule.key]) continue;
      if (!rule.test(text)) continue;

      state.capturedCSS[rule.key] = text;
      styleEl.remove();

      if (rule.key === config.capturedStyleKeys.csFramework && text.includes("[data-credits]")) {
        const mini = document.createElement("style");
        mini.textContent = "[data-credits]{cursor:pointer}";
        document.head.appendChild(mini);
      }

      return true;
    }

    return false;
  };

  const injectCapturedCSS = (key, styleId) => {
    if (!state.capturedCSS[key] || state.injected[key]) return;
    state.injected[key] = true;
    const style = document.createElement("style");
    if (styleId) style.id = styleId;
    style.textContent = state.capturedCSS[key];
    document.head.appendChild(style);
    logBuffer += "\n- Injected CSS: " + key;
  };

  const injectEmojiCSS = () => {
    if (!state.emojiCSSParts || state.emojiCSSParts.length === 0 || state.emojiCSSLoaded) return;
    state.emojiCSSLoaded = true;
    const style = document.createElement("style");
    style.id = "emoji-picker-css";
    style.textContent = state.emojiCSSParts.join("\n");
    document.head.appendChild(style);
  };

  // ---------------------------------------------------------------
  // Unified MutationObserver
  // ---------------------------------------------------------------
  const observer = new MutationObserver((mutations) => {
    for (let m = 0; m < mutations.length; m++) {
      const added = mutations[m].addedNodes;
      for (let n = 0; n < added.length; n++) {
        const node = added[n];
        if (node.nodeType !== 1) continue;

        processElement(node);
        if (node.querySelectorAll) {
          try {
            node.querySelectorAll("script, link[rel='stylesheet']").forEach(processElement);
          } catch (e) {}
        }

        if (node.tagName === "STYLE") processCSSStyle(node);
        if (node.querySelectorAll) {
          try {
            node.querySelectorAll("style").forEach(processCSSStyle);
          } catch (e) {}
        }

        const pending =
          (state.capturedCSS[config.capturedStyleKeys.ffbEmbed] && !state.injected[config.capturedStyleKeys.ffbEmbed]) ||
          (state.capturedCSS[config.capturedStyleKeys.elModal] && !state.injected[config.capturedStyleKeys.elModal]) ||
          (state.capturedCSS[config.capturedStyleKeys.csFramework] && !state.injected[config.capturedStyleKeys.csFramework]) ||
          (state.capturedCSS[config.capturedStyleKeys.notifications] && !state.injected[config.capturedStyleKeys.notifications]);
        if (!pending) continue;

        try {
          const self = (sel) => node.matches && node.matches(sel);
          const child = (sel) => node.querySelector && node.querySelector(sel);

          if (state.capturedCSS[config.capturedStyleKeys.ffbEmbed] && !state.injected[config.capturedStyleKeys.ffbEmbed]) {
            if (self(".ffb_embedlink") || child(".ffb_embedlink")) {
              injectCapturedCSS(config.capturedStyleKeys.ffbEmbed);
            }
          }
          if (state.capturedCSS[config.capturedStyleKeys.elModal] && !state.injected[config.capturedStyleKeys.elModal]) {
            if (self(".el-modal") || child(".el-modal")) {
              injectCapturedCSS(config.capturedStyleKeys.elModal);
            }
          }
          if (state.capturedCSS[config.capturedStyleKeys.csFramework] && !state.injected[config.capturedStyleKeys.csFramework]) {
            if (
              self(".cs-toast, .cs-modal, .FFB_popup_credits") ||
              child(".cs-toast, .cs-modal, .FFB_popup_credits")
            ) {
              injectCapturedCSS(config.capturedStyleKeys.csFramework);
            }
          }
          if (state.capturedCSS[config.capturedStyleKeys.notifications] && !state.injected[config.capturedStyleKeys.notifications]) {
            if (self(".script-notification-modal") || child(".script-notification-modal")) {
              injectCapturedCSS(config.capturedStyleKeys.notifications);
            }
          }
        } catch (e) {
          /* ignore selector errors */
        }
      }
    }
  });

  const startObserver = () => {
    if (!state.observerDisconnected) return;
    observer.observe(document.documentElement, { childList: true, subtree: true });
    state.observerDisconnected = false;
  };

  observer.observe(document.documentElement, { childList: true, subtree: true });

  // ---------------------------------------------------------------
  // Initial scan of existing elements
  // ---------------------------------------------------------------
  document.querySelectorAll("script, link[rel='stylesheet'], style").forEach((el) => {
    if (el.tagName === "STYLE") processCSSStyle(el);
    else processElement(el);
  });

  (function injectIfPresent() {
    const triggers = {};
    triggers[config.capturedStyleKeys.ffbEmbed] = ".ffb_embedlink";
    triggers[config.capturedStyleKeys.elModal] = ".el-modal";
    triggers[config.capturedStyleKeys.csFramework] = ".cs-toast, .cs-modal, .FFB_popup_credits";
    triggers[config.capturedStyleKeys.notifications] = ".script-notification-modal";
    triggers[config.capturedStyleKeys.uiDatepicker] = ".hasDatepicker, .ui-datepicker";

    Object.keys(triggers).forEach((key) => {
      if (state.capturedCSS[key] && !state.injected[key]) {
        try {
          if (document.querySelector(triggers[key])) injectCapturedCSS(key);
        } catch (e) {}
      }
    });
  })();

  // ---------------------------------------------------------------
  // Interaction-triggered CSS & CAPTCHA loaders
  // ---------------------------------------------------------------
  function maybeInjectDatepicker() {
    const key = config.capturedStyleKeys.uiDatepicker;
    if (state.capturedCSS[key] && !state.injected[key]) injectCapturedCSS(key);
  }

  const onDocClick = (e) => {
    const t = e.target;
    if (!t || !t.closest) return;

    if (
      t.closest("#ADDCRON") ||
      t.closest("#TopicTime") ||
      t.closest(".hasDatepicker") ||
      t.closest(".ui-datepicker-trigger")
    ) {
      maybeInjectDatepicker();
    }

    const emojiBtn = t.closest(".ve-btn-emoji") || t.closest("#emoticons");
    if (emojiBtn && document.body && config.emojiEditorPages.includes(document.body.id)) {
      injectEmojiCSS();
    }
  };

  const onDocFocusIn = (e) => {
    const t = e.target;
    if (!t) return;

    if (t.id === "TopicTime" || (t.classList && t.classList.contains("hasDatepicker"))) {
      maybeInjectDatepicker();
    }

    if (t.closest && t.closest("form")) {
      loadTurnstile();
      loadRecaptcha();
    }
  };

  const attachListeners = () => {
    if (state.listenersAttached) return;
    document.addEventListener("click", onDocClick, { capture: true, passive: true });
    document.addEventListener("focusin", onDocFocusIn, { passive: true });
    state.listenersAttached = true;
  };

  attachListeners();

  function loadTurnstile() {
    if (state.turnstileLoaded) return;
    state.turnstileLoaded = true;
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    document.head.appendChild(script);
  }

  function loadRecaptcha() {
    if (state.recaptchaLoaded || !state.recaptchaSrc) return;
    state.recaptchaLoaded = true;
    const script = document.createElement("script");
    script.src = state.recaptchaSrc;
    script.async = true;
    document.head.appendChild(script);
  }

  // ---------------------------------------------------------------
  // Release trapped assets — ORDERED, IDEMPOTENT & YIELDING
  // ---------------------------------------------------------------
  const releaseAssets = () => {
    if (state.released) return;
    state.released = true;

    const queue = Array.from(document.querySelectorAll('script[type="text/plain"][data-original]'));
    const released = [];
    const skipped = [];
    let index = 0;

    const activateStyles = () => {
      document.querySelectorAll('link[media="print"]').forEach((link) => {
        if (!link.dataset.activated) {
          link.media = "all";
          link.dataset.activated = "true";
        }
      });
    };

    const finishLog = () => {
      if (released.length) {
        logBuffer += "\n\n\u25B8 Released in DOM order: " + released.length;
        released.forEach((name) => {
          logBuffer += "\n  \u00B7 " + name;
        });
      }
      if (skipped.length) {
        logBuffer += "\n\n\u25B8 Lazy-loaded on interaction: " + skipped.length;
        skipped.forEach((name) => {
          logBuffer += "\n  \u00B7 " + name;
        });
      }
      console.log(logBuffer);
    };

    const drainChunk = (deadline) => {
      const hasDeadline = deadline && typeof deadline.timeRemaining === "function";
      const chunkStart = performance.now();

      while (index < queue.length) {
        const oldScript = queue[index++];
        const src = oldScript.dataset.original;
        if (src && oldScript.parentNode) {
          if (shouldSkipRelease(src)) {
            skipped.push(getFileName(src));
          } else {
            const path = getPathname(src);

            if (path.endsWith("/media-optimizer.js") && !path.endsWith(".min.js")) {
              const minSrc = src.replace(/media-optimizer\.js(?=\?|#|$)/, "media-optimizer.min.js");
              const newScript = document.createElement("script");
              cloneScriptAttributes(oldScript, newScript);
              newScript.src = minSrc;
              newScript.type = "module";
              oldScript.parentNode.replaceChild(newScript, oldScript);
              released.push("media-optimizer.min.js (module)");
            } else if (path.endsWith("/event-bus.js") && !path.endsWith(".min.js")) {
              const minSrc = src.replace(/event-bus\.js(?=\?|#|$)/, "event-bus.min.js");
              const newScript = document.createElement("script");
              cloneScriptAttributes(oldScript, newScript);
              newScript.src = minSrc;
              newScript.async = false;
              oldScript.parentNode.replaceChild(newScript, oldScript);
              released.push("event-bus.min.js");
            } else {
              const newScript = document.createElement("script");
              cloneScriptAttributes(oldScript, newScript);
              newScript.src = src;
              newScript.async = false;
              oldScript.parentNode.replaceChild(newScript, oldScript);
              released.push(getFileName(src));
            }
          }
        }

        if (index < queue.length) {
          const outOfTime = hasDeadline
            ? deadline.timeRemaining() <= 1
            : (performance.now() - chunkStart) >= config.idleBudgetMs;
          if (outOfTime) {
            scheduleChunk(drainChunk);
            return;
          }
        }
      }

      activateStyles();
      finishLog();
    };

    const scheduleChunk = (cb) => {
      if ("requestIdleCallback" in window) {
        requestIdleCallback(cb, { timeout: config.releaseTimeoutMs });
      } else {
        setTimeout(() => cb(null), config.fallbackDelayMs);
      }
    };

    scheduleChunk(drainChunk);
  };

  const scheduleRelease = () => {
    if (state.releaseScheduled || state.released) return;
    state.releaseScheduled = true;

    if ("requestIdleCallback" in window) {
      requestIdleCallback(releaseAssets, { timeout: config.releaseTimeoutMs });
    } else {
      setTimeout(releaseAssets, config.fallbackDelayMs);
    }
  };

  if (document.readyState === "complete") {
    scheduleRelease();
  } else {
    window.addEventListener("load", scheduleRelease, { once: true });
  }

  // ---------------------------------------------------------------
  // bfcache-safe lifecycle: cleanup on pagehide, re-arm on pageshow
  // ---------------------------------------------------------------
  const cleanupForBfcache = () => {
    if (!state.observerDisconnected) {
      observer.disconnect();
      state.observerDisconnected = true;
    }
    if (state.listenersAttached) {
      document.removeEventListener("click", onDocClick, { capture: true });
      document.removeEventListener("focusin", onDocFocusIn);
      state.listenersAttached = false;
    }
  };

  window.addEventListener("pagehide", cleanupForBfcache, { passive: true });

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    startObserver();
    attachListeners();
    if (!state.released) {
      state.releaseScheduled = false;
      scheduleRelease();
    }
  }, { passive: true });
})();
