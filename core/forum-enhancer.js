// Main orchestrator for Forum Modernizer Suite
// Coordinates all modules and initializes the enhancement system
(function() {
    'use strict';

    // ===== USER TIMING: mark start =====
    if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('enhancer-start');
    }
    // ====================================

    // ============================================================================
    // CONFIGURATION
    // ============================================================================
    const ENHANCER_CONFIG = {
        name: 'Forum Enhancer',
        version: '1.0.0',
        debug: false,
        autoInitialize: true,
        createWrapper: true,
        wrapperId: 'modern-forum-wrapper',
        hideOriginal: false,
        modules: {
            'breadcrumbs': true,
            'theme': true,
            'media-dimensions': true,
            twemoji: true,
            posts: true,
            modals: true,
            messenger: true,
            'slick-carousel': true,
            boards: true, 
            'quote-queue': true,
            profile: true,
            usercp: true,
            'similar-topics': true,
            editor: true,
            report: true,
            'modern-chat': true,
            navigation: false,
            sidebar: false,
            footer: false
        }
    };
    
    // ============================================================================
    // MODULE REGISTRY
    // ============================================================================
    const modules = [];
    const moduleStatus = new Map();
    
    function log(message, type) {
        if (!ENHANCER_CONFIG.debug && type !== 'error') return;
        const prefix = '[ForumEnhancer]';
        if (type === 'error') {
            console.error(prefix, message);
        } else if (type === 'warn') {
            console.warn(prefix, message);
        } else {
            console.log(prefix, message);
        }
    }
    
    function registerModule(name, module, dependencies) {
        modules.push({
            name: name,
            module: module,
            dependencies: dependencies || [],
            initialized: false,
            enabled: ENHANCER_CONFIG.modules[name] !== false
        });
        if (ENHANCER_CONFIG.debug) {
            log('Registered module: ' + name);
        }
    }
    
    // ============================================================================
    // DEPENDENCY CHECKING
    // ============================================================================
    function checkDependencies(module) {
        if (!module.dependencies || module.dependencies.length === 0) {
            return true;
        }
        for (var i = 0; i < module.dependencies.length; i++) {
            var depName = module.dependencies[i];
            if (depName === 'forumObserver') {
                if (!globalThis.forumObserver) return false;
                continue;
            }
            if (depName === 'twemojiLib') {
                if (typeof twemoji === 'undefined') return false;
                continue;
            }
            if (depName === 'domUtils') {
                if (typeof ForumDOMUtils === 'undefined') return false;
                continue;
            }
            if (depName === 'eventBus') {
                if (typeof ForumEventBus === 'undefined') return false;
                continue;
            }
            var dep = modules.find(function(m) { return m.name === depName; });
            if (!dep || !dep.initialized) {
                return false;
            }
        }
        return true;
    }
    
    async function initializeModule(module) {
        if (module.initialized) return true;
        if (!module.enabled) {
            log('Module ' + module.name + ' is disabled, skipping', 'warn');
            return false;
        }
        if (!checkDependencies(module)) return false;
       
        try {
            if (module.module && typeof module.module.initialize === 'function') {
                await module.module.initialize();
                module.initialized = true;
                moduleStatus.set(module.name, { status: 'initialized', timestamp: Date.now() });
                log('✓ Initialized: ' + module.name);
                return true;
            }
        } catch (error) {
            log('Failed to initialize ' + module.name + ': ' + error.message, 'error');
            module.failed = true;   // threw: don't keep retrying it
            moduleStatus.set(module.name, { status: 'failed', error: error.message });
        }
        return false;
    }
    
    async function runInitPasses() {
        var maxAttempts = 10;
        var attempt = 0;
        var remainingModules = modules.filter(function(m) { return m.enabled && !m.initialized && !m.failed; });

        while (remainingModules.length > 0 && attempt < maxAttempts) {
            var initializedAny = false;

            for (var i = 0; i < modules.length; i++) {
                var module = modules[i];
                if (module.enabled && !module.initialized && !module.failed) {
                    if (await initializeModule(module)) {
                        initializedAny = true;
                    }
                }
            }

            if (!initializedAny) break;
            remainingModules = modules.filter(function(m) { return m.enabled && !m.initialized && !m.failed; });
            attempt++;
        }
    }

    async function initializeAllModules() {
        log('Initializing all modules...');

        await runInitPasses();

        // A module can be waiting on something that loads after the first pass
        // (the Twemoji library, the core observer). Previously it was abandoned
        // for good; now unmet dependencies are retried for up to ~5 s.
        for (var retry = 0; retry < 20; retry++) {
            var waiting = modules.filter(function(m) { return m.enabled && !m.initialized && !m.failed; });
            if (waiting.length === 0) break;
            await new Promise(function(resolve) { setTimeout(resolve, 250); });
            await runInitPasses();
        }

        var failedModules = modules.filter(function(m) { return m.enabled && !m.initialized; });
        if (failedModules.length > 0) {
            log('Warning: ' + failedModules.length + ' modules failed to initialize: ' +
                failedModules.map(function(m) { return m.name; }).join(', '), 'warn');
        }

        return modules.filter(function(m) { return m.initialized; }).length;
    }

    // ============================================================================
    // DEPENDENCY CHECKING (Core)
    // ============================================================================
    function checkDependenciesAvailable() {
        var required = ['ForumDOMUtils', 'ForumEventBus'];
        var missing = [];
        for (var i = 0; i < required.length; i++) {
            if (typeof window[required[i]] === 'undefined') {
                missing.push(required[i]);
            }
        }
        if (missing.length > 0) {
            log('Missing required dependencies: ' + missing.join(', '), 'error');
            return false;
        }
        log('All core dependencies available');
        return true;
    }
    
    // ============================================================================
    // WAIT FOR DEPENDENCIES
    // ============================================================================
    function waitForDependencies() {
        return new Promise(function(resolve) {
            var depsReady = {
                ForumDOMUtils: false,
                ForumEventBus: false
            };
            
            function checkAllReady() {
                if (depsReady.ForumDOMUtils && depsReady.ForumEventBus) {
                    resolve();
                }
            }
            
            if (typeof ForumDOMUtils !== 'undefined') {
                depsReady.ForumDOMUtils = true;
            } else {
                window.addEventListener('dom-utils-ready', function() {
                    depsReady.ForumDOMUtils = true;
                    checkAllReady();
                });
            }
            
            if (typeof ForumEventBus !== 'undefined') {
                depsReady.ForumEventBus = true;
            } else {
                window.addEventListener('event-bus-ready', function() {
                    depsReady.ForumEventBus = true;
                    checkAllReady();
                });
            }
            
            checkAllReady();
            setTimeout(resolve, 5000);
        });
    }
    
    // ============================================================================
    // WAIT FOR DOM READY
    // ============================================================================
    function domReady() {
        return new Promise(function(resolve) {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', resolve);
            } else {
                resolve();
            }
        });
    }
    
    // ============================================================================
    // WRAPPER CREATION
    // ============================================================================
    function createModernWrapper() {
    var existingWrapper = document.getElementById(ENHANCER_CONFIG.wrapperId);
    if (existingWrapper) {
        return existingWrapper;
    }

    var wrapper = document.createElement('div');
    wrapper.id = ENHANCER_CONFIG.wrapperId;
    wrapper.className = 'modern-forum-wrapper';

    // ── CANONICAL SLOT LAYOUT ────────────────────────────────────
    // The wrapper's structure is the contract. Every module fills
    // one of these slots with getElementById, regardless of init
    // order. Slots are created empty here and either filled by a
    // module or collapsed by CSS (:empty { display: none }).
    // To add a new top-level section, insert it here — every
    // module continues to work.
    var slots = [
        ['modern-breadcrumbs',     'modern-breadcrumbs'],
        ['modern-profile',         'modern-profile'],
        ['modern-topic-header',    'modern-topic-header'],
        ['modern-posts-container', 'modern-posts-container'],
        ['modern-pagination',      'modern-pagination']
    ];
    slots.forEach(function (pair) {
        var slot = document.createElement('div');
        slot.id = pair[0];
        slot.className = pair[1];
        wrapper.appendChild(slot);
    });

    var carousel = document.querySelector('.carousel-wrapper');
    if (carousel && carousel.parentNode) {
        carousel.parentNode.insertBefore(wrapper, carousel.nextSibling);
    } else {
        document.body.insertBefore(wrapper, document.body.firstChild);
    }

    log('Created modern wrapper with slots: ' + ENHANCER_CONFIG.wrapperId);
    return wrapper;
}
    
    // ============================================================================
    // REGISTER MODULES (with boards added)
    // ============================================================================
    function registerAllModules() {
        // --- BREADCRUMBS MODULE (must run before boards / messenger / editor
    //     so #modern-breadcrumbs is the wrapper's first child) ---
    if (typeof BreadcrumbsModule !== 'undefined') {
        registerModule('breadcrumbs', BreadcrumbsModule, ['domUtils', 'eventBus']);
    } else {
        log('BreadcrumbsModule not found, breadcrumbs disabled', 'warn');
        ENHANCER_CONFIG.modules.breadcrumbs = false;
    }
        // --- THEME MODULE ---
if (typeof ThemeModule !== 'undefined') {
    registerModule('theme', ThemeModule, ['eventBus']);
} else {
    log('ThemeModule not found, theme toggle disabled', 'warn');
    ENHANCER_CONFIG.modules.theme = false;
}
        if (typeof ModernReport !== 'undefined') {
    registerModule('report', ModernReport, ['domUtils', 'eventBus']);
} else {
    log('ModernReport not found, report UI disabled', 'warn');
    ENHANCER_CONFIG.modules.report = false;
}
        
        if (typeof MediaDimensionsModule !== 'undefined') {
            registerModule('media-dimensions', MediaDimensionsModule, ['forumObserver']);
        } else {
            log('MediaDimensionsModule not found, media dimensions disabled', 'warn');
            ENHANCER_CONFIG.modules['media-dimensions'] = false;
        }

        if (typeof TwemojiModule !== 'undefined') {
            registerModule('twemoji', TwemojiModule, ['twemojiLib', 'forumObserver']);
        } else {
            log('TwemojiModule not found, emoji replacement disabled', 'warn');
            ENHANCER_CONFIG.modules.twemoji = false;
        }

        if (typeof ForumPostsModule !== 'undefined') {
            registerModule('posts', ForumPostsModule, ['domUtils', 'eventBus']);
        } else {
            log('ForumPostsModule not found, posts enhancement disabled', 'warn');
            ENHANCER_CONFIG.modules.posts = false;
        }

        if (typeof ModalsModule !== 'undefined') {
            registerModule('modals', ModalsModule, ['forumObserver']);
        } else {
            log('ModalsModule not found, modern modals disabled', 'warn');
            ENHANCER_CONFIG.modules.modals = false;
        }

        // --- MESSENGER MODULE ---
        if (typeof MessengerModule !== 'undefined') {
            registerModule('messenger', MessengerModule, ['domUtils', 'eventBus']);
        } else {
            log('MessengerModule not found, messenger enhancement disabled', 'warn');
            ENHANCER_CONFIG.modules.messenger = false;
        }

        // Slick Carousel module registration
        if (typeof SlickCarouselModule !== 'undefined') {
            registerModule('slick-carousel', SlickCarouselModule, ['forumObserver']);
        } else {
            log('SlickCarouselModule not found, carousels will not be active', 'warn');
        }

        // --- BOARDS MODULE (NEW) ---
        if (typeof ForumBoardsModule !== 'undefined') {
            registerModule('boards', ForumBoardsModule, ['forumObserver']);
        } else {
            log('ForumBoardsModule not found, boards enhancement disabled', 'warn');
            ENHANCER_CONFIG.modules.boards = false;
        }

        // After the boards registration:
if (typeof QuoteQueueModule !== 'undefined') {
    registerModule('quote-queue', QuoteQueueModule, ['forumObserver']);
} else {
    log('QuoteQueueModule not found, multi-quote disabled', 'warn');
    ENHANCER_CONFIG.modules['quote-queue'] = false;
}

// --- PROFILE MODULE (body#profile only; profile.js is loaded just on that page) ---
if (typeof ProfileModule !== 'undefined') {
    registerModule('profile', ProfileModule, ['domUtils']);
} else {
    ENHANCER_CONFIG.modules.profile = false;
}

// --- USER CONTROL PANEL MODULE (body#user only; usercp.js is loaded just on that page) ---
if (typeof UserCPModule !== 'undefined') {
    registerModule('usercp', UserCPModule, ['domUtils']);
} else {
    ENHANCER_CONFIG.modules.usercp = false;
}
                 // --- EDITOR MODULE (NEW) ---
        if (typeof EditorModule !== 'undefined') {
            registerModule('editor', EditorModule, ['forumObserver']);
        } else {
            log('EditorModule not found, modern editors disabled', 'warn');
            ENHANCER_CONFIG.modules.editor = false;
        }
        // --- SIMILAR TOPICS MODULE (no dependencies — scan-once producer) ---
if (typeof SimilarTopicsModule !== 'undefined') {
    registerModule('similar-topics', SimilarTopicsModule, []);
} else {
    log('SimilarTopicsModule not found, similar topics disabled', 'warn');
    ENHANCER_CONFIG.modules['similar-topics'] = false;
}
        // --- MODERN CHAT (overlay; independent of the wrapper) ---
// Registered last so the wrapper and other UI settle first.
// No formal dependencies: ModernChat talks to <hello-box>
// (injected by Innovation's script-loader) and optionally
// uses Commons.toast at call time. Requiring domUtils here
// would only delay boot for no benefit.
if (typeof ModernChat !== 'undefined') {
    registerModule('modern-chat', ModernChat, []);
} else {
    log('ModernChat not found, chat overlay disabled', 'warn');
    ENHANCER_CONFIG.modules['modern-chat'] = false;
}
    }
    
    // ============================================================================
    // PUBLIC API
    // ============================================================================
    const ForumEnhancer = {
        version: ENHANCER_CONFIG.version,
        name: ENHANCER_CONFIG.name,
       
        registerModule: registerModule,
       
        enableModule: function(moduleName) {
            if (ENHANCER_CONFIG.modules.hasOwnProperty(moduleName)) {
                ENHANCER_CONFIG.modules[moduleName] = true;
                var module = modules.find(function(m) { return m.name === moduleName; });
                if (module) {
                    module.enabled = true;
                    initializeModule(module);
                }
                log('Enabled module: ' + moduleName);
            }
        },
       
        disableModule: function(moduleName) {
            if (ENHANCER_CONFIG.modules.hasOwnProperty(moduleName)) {
                ENHANCER_CONFIG.modules[moduleName] = false;
                var module = modules.find(function(m) { return m.name === moduleName; });
                if (module) {
                    module.enabled = false;
                }
                log('Disabled module: ' + moduleName);
            }
        },
       
        getModuleStatus: function() {
            var status = {};
            modules.forEach(function(m) {
                status[m.name] = {
                    enabled: m.enabled,
                    initialized: m.initialized,
                    dependencies: m.dependencies
                };
            });
            return status;
        },
       
        getStats: function() {
            var initialized = modules.filter(function(m) { return m.initialized; }).length;
            var enabled = modules.filter(function(m) { return m.enabled; }).length;
            return {
                version: ENHANCER_CONFIG.version,
                modules: {
                    total: modules.length,
                    enabled: enabled,
                    initialized: initialized,
                    failed: enabled - initialized
                },
                debug: ENHANCER_CONFIG.debug,
                timestamp: Date.now()
            };
        },
       
        enableDebug: function() {
            ENHANCER_CONFIG.debug = true;
            log('Debug mode enabled');
            if (typeof ForumEventBus !== 'undefined') {
                ForumEventBus.enableDebug();
            }
        },
       
        disableDebug: function() {
            ENHANCER_CONFIG.debug = false;
            if (typeof ForumEventBus !== 'undefined') {
                ForumEventBus.disableDebug();
            }
        },
       
        reinitialize: function() {
            log('Reinitializing all modules...');
            modules.forEach(function(m) {
                m.initialized = false;
            });
            initializeAllModules();
        },
       
        getObserver: function() {
            return globalThis.forumObserver || null;
        },
       
        getWrapper: function() {
            return document.getElementById(ENHANCER_CONFIG.wrapperId);
        },
       
        getPostsContainer: function() {
            return document.getElementById('modern-posts-container');
        }
    };
    
    // ============================================================================
    // INITIALIZATION
    // ============================================================================
    async function initialize() {
        log('========================================');
        log(ENHANCER_CONFIG.name + ' v' + ENHANCER_CONFIG.version);
        log('========================================');
       
        await waitForDependencies();
        if (!checkDependenciesAvailable()) {
            log('Cannot start - missing dependencies', 'error');
            return;
        }
       
        await domReady();
        log('DOM ready');
       
        if (ENHANCER_CONFIG.createWrapper) {
            createModernWrapper();
        }
       
        registerAllModules();
        var initializedCount = await initializeAllModules();
        log(initializedCount + ' of ' + modules.length + ' modules initialized');

        // ---- FALLBACK: ensure ForumPostsModule runs ----
        if (typeof ForumPostsModule !== 'undefined' && ForumPostsModule.initialize) {
            var postsMod = modules.find(function(m) { return m.name === 'posts'; });
            if (!postsMod || !postsMod.initialized) {
                log('Posts module not initialized – forcing start', 'warn');
                try {
                    await ForumPostsModule.initialize();
                } catch (e) {
                    log('Force‑start of posts module failed: ' + e.message, 'error');
                }
            }
        }
        // -----------------------------------------------

        if (typeof ForumEventBus !== 'undefined') {
            ForumEventBus.trigger('forum:enhancer:ready', {
                version: ENHANCER_CONFIG.version,
                modules: initializedCount,
                wrapper: document.getElementById(ENHANCER_CONFIG.wrapperId)
            });
        }
       
        log('========================================');
        log(ENHANCER_CONFIG.name + ' is ready!');
        log('========================================');

        // ===== USER TIMING: enhancer fully initialized =====
        if (typeof performance !== 'undefined' && performance.mark) {
            performance.mark('enhancer-ready');
            try {
                performance.measure('enhancer-init-time', 'enhancer-start', 'enhancer-ready');
            } catch (e) {
                // Ignore if marks are missing
            }
        }
        // ===================================================
    }
    
    // ============================================================================
    // EXPOSE GLOBALLY
    // ============================================================================
    window.ForumEnhancer = ForumEnhancer;
   
    if (ENHANCER_CONFIG.autoInitialize) {
        initialize();
    }
   
})();
