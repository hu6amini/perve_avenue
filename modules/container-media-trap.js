(function () {
    'use strict';

    var doneDetails = new WeakSet();
    var doneBodies = new WeakSet();

    function wrapDetails(el) {
        if (!el || !el.parentNode || doneDetails.has(el) || el.closest('template')) return;
        doneDetails.add(el);
        var tpl = document.createElement('template');
        tpl.setAttribute('data-tpl', 'details');
        el.parentNode.insertBefore(tpl, el);
        tpl.content.appendChild(el);
    }

    function getBodyCell(table) {
        var cells = table.querySelectorAll('tbody > tr > td');
        if (!cells.length) return null;
        for (var i = cells.length - 1; i >= 0; i--) {
            if (cells[i].querySelector('.signature') || cells[i].children.length || cells[i].textContent.trim() !== '') {
                return cells[i];
            }
        }
        return cells[cells.length - 1];
    }

    function wrapBodyUntilSignature(table) {
        if (!table || doneBodies.has(table) || table.closest('template')) return;
        var cell = getBodyCell(table);
        if (!cell) return;

        var sig = cell.querySelector('.signature');
        var nodes = [];
        var meaningful = false;

        for (var n = cell.firstChild; n; n = n.nextSibling) {
            if (sig && (n === sig || n.contains(sig))) break;
            if (n.nodeName === 'TEMPLATE' && n.getAttribute('data-tpl') === 'post-body') continue;
            nodes.push(n);
            if (n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim() !== '')) meaningful = true;
        }

        if (!nodes.length || !meaningful) {
            doneBodies.add(table);
            return;
        }

        var tpl = document.createElement('template');
        tpl.setAttribute('data-tpl', 'post-body');
        cell.insertBefore(tpl, sig || null);
        for (var i = 0; i < nodes.length; i++) tpl.content.appendChild(nodes[i]);
        doneBodies.add(table);
    }

    function run(root) {
        if (!document.body || document.body.id !== 'topic' || !root || !root.querySelectorAll) return;
        root.querySelectorAll('.details').forEach(wrapDetails);
        root.querySelectorAll('table.color').forEach(wrapBodyUntilSignature);
    }

    function start() {
        if (!document.body || document.body.id !== 'topic') return;
        run(document.body);
        new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var added = muts[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    if (added[j].nodeType === 1) run(added[j]);
                }
            }
        }).observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
