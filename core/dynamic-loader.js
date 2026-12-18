"use strict";

document.documentElement.lang = "en";

// ============================================================================
// SHARED DEDUPE REGISTRY
//
// All URLs loaded through loadScript() are registered here. The Set is
// attached to `window` so that `boot-loader.js`'s releaseAssets() can
// also consult it as a defence-in-depth check.
//
// Script elements created via document.createElement are non-blocking
// dynamically inserted scripts; setting `async = true` on non-module
// scripts also satisfies `boot-loader.js`'s trap check
// (!el.hasAttribute("async") && !el.hasAttribute("defer")).
// ============================================================================
const __loadedScriptUrls = (window.__loadedScriptUrls = window.__loadedScriptUrls || new Set());

function whenBodyReady(callback) {
    if (document.body) {
        callback();
    } else {
        document.addEventListener("DOMContentLoaded", () => callback(), { once: true });
    }
}

whenBodyReady(() => {
    // ========================================================================
    // PAGE GUARD
    //
    // user-msg-loader.js owns `msg` and `user` pages and loads the same core
    // modules. Exiting early here avoids duplicate lexical declarations and
    // double initialization on those views.
    // ========================================================================
    if (document.body && (document.body.id === "msg" || document.body.id === "user")) {
        console.debug("[Boot] dynamic-loader skipping — user-msg-loader handles this page");
        return;
    }

    // ========================================================================
    // PAGE GATES
    //
    // Every conditional script in this file reads its gate from here so the
    // rules are visible in one place. `PAGE_ID` is the <body> id.
    //
    //   mediaContent : topic / send / blog / search
    //                  → lightgallery, lite-embed, posts
    //   editor       : topic / blog / send
    //                  → editor-module
    //   topicAndBlog : topic / blog
    //                  → similar-topics
    //   topicOnly    : topic
    //                  → quote-queue, report
    //   profileOnly  : profile
    //                  → profile (modern member page) + profile.css
    // ========================================================================
    const PAGE_ID = (document.body && document.body.id) || "";
    const PAGE_GATES = Object.freeze({
        mediaContent: ["topic", "send", "blog", "search"],
        editor:       ["topic", "blog", "send"],
        topicAndBlog: ["topic", "blog"],
        topicOnly:    ["topic"],
        profileOnly:  ["profile"]
    });
    const onPage = (gates) => gates.includes(PAGE_ID);

    // ========================================================================
    // CONSTANTS
    // ========================================================================
    const STYLESHEETS = Object.freeze([
        "https://cdnjs.cloudflare.com/ajax/libs/slick-carousel/1.9.0/slick.min.css"
    ]);

    const IDLE_TIMEOUT_SLICK = 500;
    const IDLE_TIMEOUT_ENHANCEMENTS = 800;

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

    // ========================================================================
    // 1. STYLESHEETS (global – no lightgallery)
    // ========================================================================
    STYLESHEETS.forEach(applyNonBlockingStylesheet);

    // ========================================================================
    // 2. SCRIPT LOADER ENGINE
    //
    // Execution order across phases is controlled by awaiting Promises and
    // Promise.allSettled(). `crossOrigin = "anonymous"` aligns with any
    // matching crossorigin hints on preloaded foundation assets.
    // ========================================================================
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

    // ========================================================================
    // 3. UTILITY: schedule work during idle time
    // ========================================================================
    function scheduleWork(callback, timeout = 0) {
        if (window.requestIdleCallback) {
            requestIdleCallback(callback, { timeout });
        } else {
            setTimeout(callback, Math.max(0, timeout / 2));
        }
    }

    // ========================================================================
    // 4. LCP HELPERS
    // ========================================================================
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

    // ========================================================================
    // 5. CONDITIONAL LIGHTGALLERY LOADING
    //    Gated on PAGE_GATES.mediaContent
    // ========================================================================
    async function loadLightGallery() {
        const LIGHTGALLERY_CSS = [
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@b1f4e12ce14b0a52bcaef8d222bd2700a8f45f80/lightgallery@2.7.1/lightgallery.min.css",
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@e44a482dc929aec9979f410815e3bf7bdc233da7/lightgallery@2.7.1/lg-zoom.min.css",
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@c5a5f520f3985fb7ef4d90892360aba8bf55a2c0/lightgallery@2.7.1/lg-thumbnail.min.css",
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@b6a816af149a4736f9ee02135f35997b7c03eb4d/lightgallery@2.7.1/lg-fullscreen.min.css",
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@d4e08c60945a1d195666f212ada2df73eced5447/lightgallery@2.7.1/lg-share.min.css",
            "https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@c64ef501230b0ff4e87c4be912ba83686da2a8e6/lightgallery@2.7.1/lg-autoplay.min.css"
        ];

        LIGHTGALLERY_CSS.forEach(applyNonBlockingStylesheet);

        const results = await Promise.allSettled([
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@77a2243547e38cee67f93610cf59391795e8380c/lightgallery@2.7.1/lightgallery.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@e44a482dc929aec9979f410815e3bf7bdc233da7/lightgallery@2.7.1/lg-zoom.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@b199e98bff31d5d7d4cf359f779edc7a09ac2086/lightgallery@2.7.1/lg-thumbnail.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@8b2d601281752a66afad3bd04a7a084365b9d2a4/lightgallery@2.7.1/lg-fullscreen.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@42de4d63b84c47559296db9d026f39970d8f77c7/lightgallery@2.7.1/lg-share.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@a7e3cfe5755e6520972b53e8f0563d0b88771e5a/lightgallery@2.7.1/lg-autoplay.min.js"),
            loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@c98180cb5d0223215fbcce99520b806470836e40/lightgallery@2.7.1/lg-hash.min.js")
        ]);

        const failed = results.filter((r) => r.status === "rejected");
        if (failed.length > 0) {
            console.warn("[Boot] Some lightgallery modules failed to load:", failed);
        }
    }

    // ========================================================================
    // 6. PHASED EXECUTION
    // ========================================================================

    // profile.css is only needed on body#profile. Start it before Phase A so
    // it is already requested when the profile UI renders.
    // TODO: paste the pinned jsDelivr URL for profile.css here.
    const PROFILE_CSS = "";

    async function bootSystem() {
        try {
            const startTime = performance.now();

            if (onPage(PAGE_GATES.profileOnly) && PROFILE_CSS) {
                applyNonBlockingStylesheet(PROFILE_CSS);
            }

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

            // PHASE B: Visual core (Slick, DOM utils, Forum Observer, theme)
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

            // PHASE C: Third-party libraries.
            // twemoji lib always; lite-embed only on media content pages.
            const phaseCTasks = [
                loadScript("https://cdn.jsdelivr.net/npm/twemoji@14.0.2/dist/twemoji.min.js")
            ];
            if (onPage(PAGE_GATES.mediaContent)) {
                phaseCTasks.push(
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@9cdcc6c87d99bfce1f64f07fb1523b8b28f5a516/modules/lite-embed.min.js")
                );
            }
            const phaseCStart = performance.now();
            const resultsC = await Promise.allSettled(phaseCTasks);
            const failedC = resultsC.filter((r) => r.status === "rejected");
            if (failedC.length > 0) {
                console.warn("[Boot] Phase C had failures:", failedC);
            }
            console.debug(`[Boot] Phase C completed in ${(performance.now() - phaseCStart).toFixed(2)}ms`);

            // PHASE D: Essential module – carousel handling
            const phaseDStart = performance.now();
            try {
                await loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@aa4b053757399bdc7d19ad6e9ae0892b30922b2c/modules/slick-carousel.min.js");
                console.debug(`[Boot] Phase D completed in ${(performance.now() - phaseDStart).toFixed(2)}ms`);
            } catch (err) {
                console.error("[Boot] Phase D critical failure:", err);
            }

            // Initialise Slick carousel after a short idle delay
            const initSlick = () => {
                if (window.SlickCarouselModule && typeof window.SlickCarouselModule.initialize === "function") {
                    window.SlickCarouselModule.initialize();
                    console.debug("[Boot] Slick carousel initialized");
                }
            };
            scheduleWork(initSlick, IDLE_TIMEOUT_SLICK);

            // ============================================================
            // IDLE LOAD: remaining enhancement modules.
            // Unconditional modules first; page-gated modules pushed onto
            // the same batch so they still resolve in parallel.
            // ============================================================
            const loadEnhancements = async () => {
                const enhStart = performance.now();

                const enhTasks = [
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@2b0abc75ba05e721a2e1eb1760978b40d5260842/modules/media-dimensions.min.js"),
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@46350020f484a2835c0ea5c044bd480c7693a650/modules/twemoji.min.js"),
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@7d7bea5204abbb3aa8a752458150755867f7e7ab/modules/breadcrumbs.min.js"),
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@bbc714191b92839f16e2f7a94f9b43d95361c6de/modules/boards.min.js"),
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@6ea9e7e212f2b33fbf823333669fc2c1fcac8e59/modules/modals.min.js"),
                    loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@06e9937218c00ef1900b7f1d63d04901bd1aad83/modules/modern-chat.min.js")
                ];

                if (onPage(PAGE_GATES.mediaContent)) {
                    enhTasks.push(
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@42ede56b1ed0953a7e0073e866a54fdb556db932/modules/posts.min.js")
                    );
                }

                if (onPage(PAGE_GATES.editor)) {
                    enhTasks.push(
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@f7c71008bcb53baa6753256d3ca2653c9d52070e/modules/editor-module.min.js")
                    );
                }

                if (onPage(PAGE_GATES.topicOnly)) {
                    enhTasks.push(
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@4b6c36ab3cde44f79c3ddb4f7dfbeed8b98a83b6/modules/quote-queue.min.js"),
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@f9795272564a920b5d282749729e6a03ab727603/modules/report.min.js")
                    );
                }

                if (onPage(PAGE_GATES.profileOnly)) {
                    enhTasks.push(
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@32ce62306651e6091a4f9cdbae72cf0f4cb62123/modules/profile.min.js")
                    );
                }

                if (onPage(PAGE_GATES.topicAndBlog)) {
                    enhTasks.push(
                        loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@20ef33b86625a0afb5baae939a319ef3467f25bb/modules/similar-topics.min.js")
                    );
                }

                const results = await Promise.allSettled(enhTasks);
                const failed = results.filter((r) => r.status === "rejected");
                if (failed.length > 0) {
                    console.warn("[Boot] Enhancement load had failures:", failed);
                }
                console.debug(`[Boot] Enhancements loaded in ${(performance.now() - enhStart).toFixed(2)}ms (${enhTasks.length} module(s))`);

                loadScript("https://cdn.jsdelivr.net/gh/hu6amini/perve_avenue@6f0f2d2953d406c83205a4466c8f3b48e72ab235/core/forum-enhancer.min.js")
                    .then(() => console.log("[Boot] System Fully Enhanced"))
                    .catch((err) => console.warn("[Boot] Forum enhancer failed to load:", err));
            };

            // On the profile page the module output IS the page (the legacy profile
            // is hidden), so don't wait up to IDLE_TIMEOUT_ENHANCEMENTS for idle.
            scheduleWork(loadEnhancements, onPage(PAGE_GATES.profileOnly) ? 0 : IDLE_TIMEOUT_ENHANCEMENTS);

            // LightGallery — media content pages only.
            const checkAndLoadLightGallery = () => {
                if (onPage(PAGE_GATES.mediaContent)) {
                    loadLightGallery().catch((err) => console.error("[Boot] LightGallery failed:", err));
                }
            };
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", checkAndLoadLightGallery, { once: true });
            } else {
                checkAndLoadLightGallery();
            }

            console.log(`[Boot] System initialization completed in ${(performance.now() - startTime).toFixed(2)}ms`);
        } catch (err) {
            console.error("[Boot] Critical failure:", err);
        }
    }

    bootSystem();
});
