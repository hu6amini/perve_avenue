(function () {
    'use strict';

    var processedDetails = new WeakSet();
    var processedBodies = new WeakSet();

    function isTopicPage() {
        return !!(document.body && document.body.id === 'topic');
    }

    function wrapElementInTemplate(el, kind) {
        if (!el || !el.parentNode || el.closest('template')) return;
        var tpl = document.createElement('template');
        tpl.setAttribute('data-tpl', kind);
        el.parentNode.insertBefore(tpl, el);
        tpl.content.appendChild(el);
    }

    function getPostBodyCell(colorTable) {
        var cells = colorTable.querySelectorAll('tbody > tr > td');
        if (!cells.length) return null;
        for (var i = cells.length - 1; i >= 0; i--) {
            if (cells[i].querySelector('.signature') || cells[i].textContent.trim() !== '' || cells[i].children.length) {
                return cells[i];
            }
        }
        return cells[cells.length - 1];
    }

    function wrapColorUntilSignature(colorTable) {
        if (!colorTable || processedBodies.has(colorTable)) return;
        var cell = getPostBodyCell(colorTable);
        if (!cell || cell.closest('template')) return;

        var sig = cell.querySelector('.signature');
        var nodesToMove = [];

        for (var node = cell.firstChild; node; node = node.nextSibling) {
            if (sig && (node === sig || node.contains(sig))) break;
            nodesToMove.push(node);
        }

        // Skip whitespace-only text nodes if nothing else is there
        var hasMeaningfulNode = nodesToMove.some(function (n) {
            return n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim() !== '');
        });
        if (!nodesToMove.length || !hasMeaningfulNode) {
            processedBodies.add(colorTable);
            return;
        }

        var tpl = document.createElement('template');
        tpl.setAttribute('data-tpl', 'post-body');
        if (sig) {
            cell.insertBefore(tpl, sig);
        } else {
            cell.appendChild(tpl);
        }

        for (var i = 0; i < nodesToMove.length; i++) {
            tpl.content.appendChild(nodesToMove[i]);
        }

        processedBodies.add(colorTable);
    }

    function processPostRoot(root) {
        if (!root || !isTopicPage()) return;

        if (root.nodeType === 1) {
            if (root.matches && root.matches('.details') && !processedDetails.has(root)) {
                processedDetails.add(root);
                wrapElementInTemplate(root, 'details');
                return;
            }
            if (root.matches && root.matches('table.color')) {
                wrapColorUntilSignature(root);
            }
        }

        if (!root.querySelectorAll) return;

        var detailsList = root.querySelectorAll('.details');
        for (var i = 0; i < detailsList.length; i++) {
            var d = detailsList[i];
            if (!processedDetails.has(d)) {
                processedDetails.add(d);
                wrapElementInTemplate(d, 'details');
            }
        }

        var colorTables = root.querySelectorAll('table.color');
        for (var j = 0; j < colorTables.length; j++) {
            wrapColorUntilSignature(colorTables[j]);
        }
    }

    function startObserver() {
        if (!isTopicPage()) return;

        processPostRoot(document.body);

        var obs = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    var node = added[j];
                    if (node.nodeType === 1) {
                        processPostRoot(node);
                    }
                }
            }
        });

        obs.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) {
        startObserver();
    } else {
        var bodyWatch = new MutationObserver(function () {
            if (document.body) {
                bodyWatch.disconnect();
                startObserver();
            }
        });
        bodyWatch.observe(document.documentElement, { childList: true });
    }
})();
