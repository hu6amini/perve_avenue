"use strict";

const __loadedScriptUrls = (window.__loadedScriptUrls = window.__loadedScriptUrls || new Set());

// Wait for DOM to be ready before checking body id
function whenBodyReady(callback) {
    if (document.body) {
        callback();
    } else {
        document.addEventListener("DOMContentLoaded", () => callback(), { once: true });
    }
}

whenBodyReady(() => {
    const allowedIds = ["msg", "user"];
    if (!document.body || !allowedIds.includes(document.body.id)) {
        console.debug("[Boot] Skipped – not a msg/user page (body id:", document.body?.id, ")");
        return;
    }

    const IS_MSG_PAGE = document.body.id === "msg";
    const IS_SIGNATURE_PAGE = document.body.id === "user" && /[?&]CODE=22(?:&|$)/.test(window.location.search);

    // ============================================================================
    // CONDITIONAL PRELOADS (Bypasses ForumCommunity attribute mangling)
    // ============================================================================
    const url = window.location.href;
    const IS_COMPOSE_SECTION = IS_MSG_PAGE &&
        url.indexOf("CODE=01") === -1 &&
        url.indexOf("CODE=02") === -1;

    const MESSENGER_URL = "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@4bf7dbcaff661cb88ce79641323d3e84dcec3534/modules/messenger.min.js";
    const EDITOR_MODULE_URL = "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@f7c71008bcb53baa6753256d3ca2653c9d52070e/modules/editor-module.min.js";
    const FORUM_ENHANCER_URL = "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@6f0f2d2953d406c83205a4466c8f3b48e72ab235/core/forum-enhancer.min.js";

    if (IS_COMPOSE_SECTION) {
        const messengerLink = document.createElement("link");
        messengerLink.rel = "preload";
        messengerLink.as = "script";
        messengerLink.crossOrigin = "anonymous";
        messengerLink.href = MESSENGER_URL;
        document.head.appendChild(messengerLink);
    }

    if (IS_COMPOSE_SECTION || IS_SIGNATURE_PAGE) {
        const editorLink = document.createElement("link");
        editorLink.rel = "preload";
        editorLink.as = "script";
        editorLink.crossOrigin = "anonymous";
        editorLink.href = EDITOR_MODULE_URL;
        document.head.appendChild(editorLink);

        [
            "https://esm.sh/@tiptap/core@2.5.2",
            "https://esm.sh/@tiptap/starter-kit@2.5.2",
            "https://esm.sh/@tiptap/extension-placeholder@2.5.2",
            "https://esm.sh/@tiptap/extension-underline@2.5.2",
            "https://esm.sh/@tiptap/extension-image@2.5.2",
            "https://esm.sh/@tiptap/extension-link@2.5.2",
            "https://esm.sh/@tiptap/extension-mention@2.5.2",
            "https://esm.sh/@tiptap/extension-code-block-lowlight@2.5.2",
            "https://esm.sh/@tiptap/extension-character-count@2.5.2",
            "https://esm.sh/@tiptap/extension-typography@2.5.2",
            "https://esm.sh/prosemirror-state@1.4.3",
            "https://esm.sh/prosemirror-view@1.33.0",
            "https://esm.sh/lowlight@3"
        ].forEach((href) => {
            const link = document.createElement("link");
            link.rel = "modulepreload";
            link.crossOrigin = "anonymous";
            link.href = href;
            document.head.appendChild(link);
        });
    }

    // ============================================================================
    // CONSTANTS
    // ============================================================================
    const STYLESHEETS = Object.freeze([
        "https://cdnjs.cloudflare.com/ajax/libs/slick-carousel/1.9.0/slick.min.css"
    ]);

    function applyNonBlockingStylesheet(url) {
        const preload = document.createElement("link");
        preload.rel = "preload";
        preload.as = "style";
        preload.href = url;

        const sheet = document.createElement("link");
        sheet.rel = "stylesheet";
        sheet.media = "print";
        sheet.onload = () => {
            sheet.media = "all";
        };
        sheet.href = url;

        document.head.append(preload, sheet);
    }

    // ============================================================================
    // 1. STYLESHEETS (global – no lightgallery)
    // ============================================================================
    STYLESHEETS.forEach(applyNonBlockingStylesheet);

    // ============================================================================
    // 2. SCRIPT LOADER ENGINE
    // ============================================================================
    function loadScript(src, isModule = false) {
        if (__loadedScriptUrls.has(src)) {
            return Promise.resolve();
        }
        __loadedScriptUrls.add(src);

        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            const fileName = src.split("/")
                .pop()
                .replace(/\.min\.js$/, ".js")
                .replace(/\.js$/, "");

            if (isModule || fileName === "media-optimizer") {
                script.type = "module";
            } else {
                script.async = true;
            }

            script.crossOrigin = "anonymous";
            script.onload = () => resolve();
            script.onerror = () => reject(new Error(`Failed to load ${src}`));
            script.src = src;
            document.head.appendChild(script);
        });
    }

    // ============================================================================
    // 3. LCP HELPERS
    // ============================================================================
    function injectCriticalCSS() {
        const style = document.createElement("style");
        style.textContent = `
            /* Ensure first carousel slide is visible before Slick initialises */
            .slick_carousel .slick-slide:first-child,
            .slick_carousel .slick-slide[data-slick-index="0"] {
                opacity: 1 !important;
            }
        `;
        document.head.appendChild(style);
    }

    function preloadLCPImage() {
        const heroImg = document.querySelector(".slick_carousel .slick-slide:first-child img");
        if (heroImg && heroImg.src) {
            const link = document.createElement("link");
            link.rel = "preload";
            link.as = "image";
            link.fetchPriority = "high";
            link.href = heroImg.src;
            document.head.appendChild(link);
        }
    }

    // ============================================================================
    // 4. PHASED EXECUTION
    // ============================================================================
    async function bootSystem() {
        try {
            const startTime = performance.now();

            // Set language only on allowed pages
            document.documentElement.lang = "en";

            // PHASE A: Foundation (Popper + API cache before tippy, media optimizer & event bus)
            const phaseAStart = performance.now();
            const prereqs = await Promise.allSettled([
                loadScript("https://cdn.jsdelivr.net/npm/@popperjs/core@2.11.8/dist/umd/popper.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@5b946c6a86148ff47588e7254a6059a0a386a837/modules/api-cache.min.js")
            ]);
            if (prereqs[0].status === "rejected") {
                throw new Error("[Boot] Popper failed to load — critical");
            }
            if (prereqs[1].status === "rejected") {
                console.warn("[Boot] api-cache failed to load — media preload/seeding disabled:", prereqs[1].reason);
            }

            const resultsA = await Promise.allSettled([
                loadScript("https://cdn.jsdelivr.net/npm/tippy.js@6.3.7/dist/tippy-bundle.umd.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@dae54c55f1687137b36aee7f1aefdd25cc28dbe3/media-optimizer.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@7ea426bc5bb6e9522458b0825d23ae9f5138b77a/core/event-bus.min.js")
            ]);
            const failedA = resultsA.filter((r) => r.status === "rejected");
            if (failedA.length > 0) {
                console.error("[Boot] Phase A failures – system may not function correctly:", failedA);
            }
            console.debug(`[Boot] Phase A completed in ${(performance.now() - phaseAStart).toFixed(2)}ms`);

            // Fire-and-forget nav once Popper & Tippy are available
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@3372ec465766d38c3d5983ec1d9290250e3b11c5/modules/top-menu.min.js")
                .catch((err) => console.warn("[Boot] Top menu failed:", err));

            injectCriticalCSS();
            preloadLCPImage();

            // PHASE B: Visual core (Slick, DOM utils, Forum Observer, Theme)
            const phaseBStart = performance.now();
            const resultsB = await Promise.allSettled([
                loadScript("https://cdnjs.cloudflare.com/ajax/libs/slick-carousel/1.9.0/slick.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@fea2f6f5ec7630783ad7a634f86e023cfe4bfe43/core/dom-utils.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@856c37ee6931e1277065cf4a01b1afe8c830dffa/forum_core_observer.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@f026ad7f7daaf1eeb12eb4b6bcb46fe9f2d6d2cd/modules/theme.min.js")
            ]);
            const failedB = resultsB.filter((r) => r.status === "rejected");
            if (failedB.length > 0) {
                console.warn("[Boot] Phase B had failures:", failedB);
            }
            console.debug(`[Boot] Phase B completed in ${(performance.now() - phaseBStart).toFixed(2)}ms`);

            // PHASE C: Third-party libs + carousel (+ messenger & editor on compose views)
            const phaseCTasks = [
                loadScript("https://cdn.jsdelivr.net/npm/twemoji@14.0.2/dist/twemoji.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@9cdcc6c87d99bfce1f64f07fb1523b8b28f5a516/modules/lite-embed.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@aa4b053757399bdc7d19ad6e9ae0892b30922b2c/modules/slick-carousel.min.js")
            ];
            if (IS_COMPOSE_SECTION) {
                phaseCTasks.push(
                    loadScript(MESSENGER_URL),
                    loadScript(EDITOR_MODULE_URL)
                );
            }
            const phaseCStart = performance.now();
            const resultsC = await Promise.allSettled(phaseCTasks);
            const failedC = resultsC.filter((r) => r.status === "rejected");
            if (failedC.length > 0) {
                console.warn("[Boot] Phase C had failures:", failedC);
            }
            console.debug(`[Boot] Phase C completed in ${(performance.now() - phaseCStart).toFixed(2)}ms`);

            if (window.SlickCarouselModule && typeof window.SlickCarouselModule.initialize === "function") {
                window.SlickCarouselModule.initialize();
                console.debug("[Boot] Slick carousel initialized");
            }

            // PHASE D: Enhancement modules.
            const phaseDStart = performance.now();
            const resultsD = await Promise.allSettled([
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@2b0abc75ba05e721a2e1eb1760978b40d5260842/modules/media-dimensions.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@46350020f484a2835c0ea5c044bd480c7693a650/modules/twemoji.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@7d7bea5204abbb3aa8a752458150755867f7e7ab/modules/breadcrumbs.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@bbc714191b92839f16e2f7a94f9b43d95361c6de/modules/boards.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@42ede56b1ed0953a7e0073e866a54fdb556db932/modules/posts.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@6ea9e7e212f2b33fbf823333669fc2c1fcac8e59/modules/modals.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@4b6c36ab3cde44f79c3ddb4f7dfbeed8b98a83b6/modules/quote-queue.min.js"),
                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@32ce62306651e6091a4f9cdbae72cf0f4cb62123/modules/profile.min.js"),
                ...(IS_SIGNATURE_PAGE ? [loadScript(EDITOR_MODULE_URL)] : [])
            ]);
            const failedD = resultsD.filter((r) => r.status === "rejected");
            if (failedD.length > 0) {
                console.warn("[Boot] Phase D had failures:", failedD);
            }
            console.debug(`[Boot] Phase D completed in ${(performance.now() - phaseDStart).toFixed(2)}ms`);

            // PHASE E: Orchestrator.
            const phaseEStart = performance.now();
            try {
                await loadScript(FORUM_ENHANCER_URL);
                console.debug(`[Boot] Phase E completed in ${(performance.now() - phaseEStart).toFixed(2)}ms`);
                console.log("[Boot] System Fully Enhanced");
            } catch (err) {
                console.warn("[Boot] Forum enhancer failed to load:", err);
            }

            // LAZY LOAD: Social widgets (Twitter/Instagram) when they become visible
            const tweetEl = document.querySelector(".twitter-tweet, .twitter-timeline, [data-twitter]");
            if (tweetEl) {
                const tweetObserver = new IntersectionObserver((entries) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            const s = document.createElement("script");
                            s.src = "https://platform.twitter.com/widgets.js";
                            s.async = true;
                            document.head.appendChild(s);
                            tweetObserver.disconnect();
                            console.debug("[Boot] Twitter widgets loaded");
                        }
                    });
                }, { rootMargin: "200px" });
                tweetObserver.observe(tweetEl);
            }

            const instagramEl = document.querySelector(".instagram-media, .instagram-embed, [data-instagram]");
            if (instagramEl) {
                const instagramObserver = new IntersectionObserver((entries) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            const s = document.createElement("script");
                            s.src = "https://platform.instagram.com/en_US/embeds.js";
                            s.async = true;
                            document.head.appendChild(s);
                            instagramObserver.disconnect();
                            console.debug("[Boot] Instagram embeds loaded");
                        }
                    });
                }, { rootMargin: "200px" });
                instagramObserver.observe(instagramEl);
            }

            console.log(`[Boot] System initialization completed in ${(performance.now() - startTime).toFixed(2)}ms`);
        } catch (err) {
            console.error("[Boot] Critical failure:", err);
        }
    }

    bootSystem();
});
