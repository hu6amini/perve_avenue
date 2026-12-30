(function () {
    'use strict';

    var wrappedCount = 0;

    function isExactContainer(el) {
        return !!(el && el.nodeType === 1 && el.classList &&
            el.classList.length === 1 && el.classList.contains('container'));
    }

    function wrapContainer(el) {
        if (!isExactContainer(el) || !el.parentNode) return;
        if (el.parentNode.tagName === 'TEMPLATE') return;

        var tpl = document.createElement('template');
        tpl.setAttribute('data-container-template', '1');
        el.parentNode.replaceChild(tpl, el);
        tpl.content.appendChild(el);
        wrappedCount++;
    }

    function sweep(root) {
        if (!root || !root.querySelectorAll) return;
        var list = root.querySelectorAll('.container');
        for (var i = 0; i < list.length; i++) {
            wrapContainer(list[i]);
        }
    }

    var obs = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
            var added = mutations[i].addedNodes;
            for (var j = 0; j < added.length; j++) {
                var node = added[j];
                if (node.nodeType !== 1) continue;
                if (isExactContainer(node)) {
                    wrapContainer(node);
                } else {
                    sweep(node);
                }
            }
        }
    });

    obs.observe(document.documentElement, { childList: true, subtree: true });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { sweep(document); });
    } else {
        sweep(document);
    }

    window.__containerTemplateStats = function () {
        return {
            wrappedCount: wrappedCount,
            templatesInDom: document.querySelectorAll('template[data-container-template="1"]').length
        };
    };
})();
