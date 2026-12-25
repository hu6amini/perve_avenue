(function () {
  if (document.body.id !== "topic") return;                 // topic pages only
  if (document.querySelector('script[data-fc-jsonld="topic"]')) return;

  function visibleTitleCandidates() {
    return [...document.querySelectorAll("h1, .topic-title")]
      .filter(function (el) {
        var cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") return false;
        if (!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)) return false;
        var t = el.textContent.trim();
        if (!t) return false;
        if (/^Welcome to /i.test(t)) return false;           // site header H1
        return true;
      })
      .map(function (el) { return el.textContent.trim(); });
  }

  function getTopicTitle() {
    var cands = visibleTitleCandidates();
    // Prefer a real title over the stale "test" template placeholder.
    var best = cands.find(function (t) {
      return t.toLowerCase() !== "test" && t.length > 1;
    });
    return best || cands[0] || "";
  }

  function topicBaseUrl() {
    try {
      var u = new URL(location.href);
      u.searchParams.delete("st");                           // ForumCommunity pagination
      u.searchParams.delete("start");
      u.hash = "";
      return u.href;
    } catch (e) { return location.href; }
  }

  function inject() {
    if (document.querySelector('script[data-fc-jsonld="topic"]')) return true;

    var headline = getTopicTitle();
    if (!headline) return false;

    var canonical = document.querySelector('link[rel="canonical"]');
    var pageUrl = canonical ? canonical.href : location.href;
    var baseUrl = topicBaseUrl();                            // original post URL (page 1)

    var data = {
      "@context": "https://schema.org",
      "@type": "WebPage",
      "url": pageUrl,
      "mainEntity": {
        "@type": "DiscussionForumPosting",
        "headline": headline,
        "url": baseUrl
      }
    };

    var s = document.createElement("script");
    s.type = "application/ld+json";
    s.setAttribute("data-fc-jsonld", "topic");
    s.textContent = JSON.stringify(data);
    document.head.appendChild(s);
    return true;
  }

  // The topic header is rendered via API after boot; retry until it appears.
  var tries = 0;
  (function attempt() {
    if (inject()) return;
    if (++tries > 20) {
      console.warn("[JSON-LD] topic title not found after 6s — skipping");
      return;
    }
    setTimeout(attempt, 300);
  })();
})();
