(function () {
    'use strict';

    function isExactContainer(el) {
        return !!(el && el.nodeType === 1 && el.classList &&
            el.classList.length === 1 && el.classList.contains('container'));
    }

    function wrapTagsInHtml(html) {
        return String(html).replace(/<(img|iframe)\b[^>]*>(?:<\/\1>)?/gi, function (match) {
            return '<template data-trap="html">' + match + '</template>';
        });
    }

    var origInsertAdjacentHTML = Element.prototype.insertAdjacentHTML;
    Element.prototype.insertAdjacentHTML = function (position, text) {
        if ((position === 'beforeend' || position === 'afterbegin') && isExactContainer(this)) {
            text = wrapTagsInHtml(text);
        }
        return origInsertAdjacentHTML.call(this, position, text);
    };

    var desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    if (desc && desc.set) {
        Object.defineProperty(Element.prototype, 'innerHTML', {
            get: desc.get,
            configurable: true,
            set: function (value) {
                if (isExactContainer(this)) {
                    value = wrapTagsInHtml(value);
                }
                return desc.set.call(this, value);
            }
        });
    }
})();
