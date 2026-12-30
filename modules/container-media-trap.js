(function () {
    'use strict';

    var processedDetails = new WeakSet();
    var processedBodies = new WeakSet();
    var processedNodes = new WeakSet();

    function isTopicPage() {
        return !!(document.body && document.body.id === 'topic');
    }

    function isInsideTemplate(node) {
        var cur = node;
        while (cur) {
            if (cur.nodeName === 'TEMPLATE') return true;
            cur = cur.parentNode;
        }
        return false;
    }

    function wrapElementInTemplate(el, kind) {
        if (!el || !el.parentNode || processedDetails.has(el) || isInsideTemplate(el)) return;
        processedDetails.add(el);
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
        if (!colorTable || processedBodies.has(colorTable) || isInsideTemplate(colorTable)) return;
        var cell = getPostBodyCell(colorTable);
        if (!cell) return;

        var sig = cell.querySelector('.signature');
        var nodesToMove = [];
        var hasMeaningfulNode = false;

        for (var node = cell.firstChild; node; node = node.nextSibling) {
            if (sig && (node === sig || node.contains(sig))) break;
            if (node.nodeName === 'TEMPLATE' && node.getAttribute('data-tpl') === 'post-body') continue;
            nodesToMove.push(node);
            if (node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim() !== '')) {
                hasMeaningfulNode = true;
            }
        }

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

    function trapNode(node) {
        if (!node || node.nodeType !== 1 || !isTopicPage()) return;
        if (processedNodes.has(node) || isInsideTemplate(node)) return;
        processedNodes.add(node);

        if (node.matches && node.matches('.details')) {
            wrapElementInTemplate(node, 'details');
            return;
        }

        if (node.matches && node.matches('table.color')) {
            wrapColorUntilSignature(node);
        }

        if (!node.querySelectorAll) return;

        var detailsList = node.querySelectorAll('.details');
        for (var i = 0; i < detailsList.length; i++) {
            wrapElementInTemplate(detailsList[i], 'details');
        }

        var colorTables = node.querySelectorAll('table.color');
        for (var j = 0; j < colorTables.length; j++) {
            wrapColorUntilSignature(colorTables[j]);
        }
    }

    // HTML-string wrapping for .details and table.color body (before .signature)
    function splitTag(html, tagName, attrName, attrValue) {
        var openRe = new RegExp('<' + tagName + '\\b([^>]*)>', 'i');
        var match = openRe.exec(html);
        if (!match) return null;

        var start = match.index;
        var openEnd = start + match[0].length;
        var tagRe = new RegExp('<\\/?' + tagName + '\\b[^>]*>', 'gi');
        tagRe.lastIndex = openEnd;

        var depth = 1;
        var closeStart = -1;
        var closeEnd = -1;
        var m;

        while ((m = tagRe.exec(html)) !== null) {
            if (m[0].charAt(1) === '/') {
                depth--;
                if (depth === 0) {
                    closeStart = m.index;
                    closeEnd = tagRe.lastIndex;
                    break;
                }
            } else {
                depth++;
            }
        }

        if (closeStart === -1) return null;

        return {
            before: html.slice(0, start),
            openTag: match[0],
            inner: html.slice(openEnd, closeStart),
            after: html.slice(closeEnd),
            tplAttr: ' data-tpl="' + attrName + '" data-src="' + attrValue + '"'
        };
    }

    function wrapDetailsInHtml(html) {
        var parts = splitTag(html, 'div', 'details', 'html-trap');
        if (!parts || !/\bclass\s*=\s*["'][^"']*\bdetails\b[^"']*["']/i.test(parts.openTag)) {
            return html;
        }
        return parts.before +
            '<template data-tpl="details" data-src="html-trap">' +
            parts.openTag + parts.inner + '</div>' +
            '</template>' +
            parts.after;
    }

    function wrapColorHtml(html) {
        var parts = splitTag(html, 'table', 'post-body', 'html-trap');
        if (!parts || !/\bclass\s*=\s*["'][^"']*\bcolor\b[^"']*["']/i.test(parts.openTag)) {
            return html;
        }

        var sigIdx = parts.inner.search(/<div\b[^>]*\bclass\s*=\s*["'][^"']*\bsignature\b/i);
        var wrappedInner;
        if (sigIdx !== -1) {
            var beforeSig = parts.inner.slice(0, sigIdx);
            var fromSig = parts.inner.slice(sigIdx);
            wrappedInner = '<template data-tpl="post-body" data-src="html-trap">' + beforeSig + '</template>' + fromSig;
        } else {
            wrappedInner = '<template data-tpl="post-body" data-src="html-trap">' + parts.inner + '</template>';
        }

        return parts.before + parts.openTag + wrappedInner + '</table>' + parts.after;
    }

    function wrapTopicHtml(html) {
        if (!isTopicPage() || typeof html !== 'string') return html;
        if (html.indexOf('details') === -1 && html.indexOf('color') === -1) return html;
        var out = html;
        if (/\bdetails\b/.test(out)) out = wrapDetailsInHtml(out);
        if (/\bcolor\b/.test(out)) out = wrapColorHtml(out);
        return out;
    }

    function interceptNodeArgs(nodes) {
        if (!isTopicPage()) return;
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (n && n.nodeType === 1) trapNode(n);
        }
    }

    // 1. Prototype traps for dynamic DOM insertion APIs
    var origInsertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (newNode, refNode) {
        if (newNode && newNode.nodeType === 1) trapNode(newNode);
        return origInsertBefore.call(this, newNode, refNode);
    };

    var origAppendChild = Node.prototype.appendChild;
    Node.prototype.appendChild = function (child) {
        if (child && child.nodeType === 1) trapNode(child);
        return origAppendChild.call(this, child);
    };

    ['append', 'prepend', 'replaceChildren'].forEach(function (method) {
        var orig = Element.prototype[method];
        if (!orig) return;
        Element.prototype[method] = function () {
            interceptNodeArgs(arguments);
            return orig.apply(this, arguments);
        };
    });

    var origReplaceWith = ChildNode.prototype.replaceWith;
    if (origReplaceWith) {
        ChildNode.prototype.replaceWith = function () {
            interceptNodeArgs(arguments);
            return origReplaceWith.apply(this, arguments);
        };
    }

    var origInsertAdjacentHTML = Element.prototype.insertAdjacentHTML;
    Element.prototype.insertAdjacentHTML = function (position, text) {
        if (isTopicPage()) text = wrapTopicHtml(text);
        return origInsertAdjacentHTML.call(this, position, text);
    };

    var desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    if (desc && desc.set) {
        Object.defineProperty(Element.prototype, 'innerHTML', {
            get: desc.get,
            configurable: true,
            set: function (value) {
                if (isTopicPage()) value = wrapTopicHtml(value);
                return desc.set.call(this, value);
            }
        });
    }

    // 2. Observer + sweep once body exists
    function startObserver() {
        if (!isTopicPage()) return;

        trapNode(document.body);

        var obs = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    if (added[j].nodeType === 1) trapNode(added[j]);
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
