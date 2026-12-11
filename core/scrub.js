/*
 * Rinse: the cleaning engine.
 *
 * Takes copied text, finds every web link in it, and removes the parts that
 * identify who shared it or where it came from (share IDs, utm_ tags, click IDs).
 *
 * Plain JavaScript with no dependencies and no browser APIs, so this one file
 * runs unchanged in the Mac app (JavaScriptCore), the Windows app (Jint), the
 * Android app (Android System WebView), and the tests (Node).
 *
 * Rules use the ClearURLs format (https://github.com/ClearURLs/Rules):
 *   urlPattern       which links a site's rules apply to
 *   rules            names of link parameters to remove (?name=value)
 *   referralMarketing  more parameters to remove (affiliate and referral codes)
 *   rawRules         bits of the link itself to cut out (e.g. Amazon's /ref=...)
 *   redirections     "go to this other link" wrappers to unwrap (e.g. google.com/url?q=...)
 *   exceptions       links the site's rules must leave alone
 *
 * Short share links (e.g. reddit.com/r/x/s/AbC123) hide the share ID in the
 * link itself. The engine can't open links, so it flags them; the app opens
 * them, passes back where they led, and the engine checks and cleans that.
 */
(function (root) {
  "use strict";

  var MAX_TEXT_LENGTH = 100000; // characters; bigger clipboards are left alone
  var MAX_PASSES = 5;           // cleaning repeats until the link stops changing
  var URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`{}|\\^\u00A0\u2028\u2029\u3000]+/gi;
  var TRAILING_PUNCTUATION = ".,;:!?*\u201D\u2019\u00BB\u3002\uFF0C\u3001\uFF01\uFF1F";

  // ---------- small helpers ----------

  function parseJSON(value) {
    return typeof value === "string" ? JSON.parse(value) : value;
  }

  function compile(source, flags, broken) {
    try {
      return new RegExp(source, flags);
    } catch (e) {
      broken.push(source); // a rule this engine can't read is skipped, not fatal
      return null;
    }
  }

  function compileList(list, flags, broken) {
    var out = [];
    for (var i = 0; i < (list || []).length; i++) {
      var re = compile(list[i], flags, broken);
      if (re) out.push(re);
    }
    return out;
  }

  // A site's rules apply only if its pattern matches whole website names: x.com, but not
  // x.company.com or x-comics.net. Many patterns don't say where the name ends, so a match
  // that stops partway through a word of the website name doesn't count.
  // (iphone/build-shortcut.js adds the same check to each pattern for the Shortcut.)
  var NAME_CHAR = /[a-z0-9-]/i;
  function matchesSite(pattern, url) {
    var m = pattern.exec(url);
    if (!m) return false;
    var end = m.index + m[0].length;
    var start = url.indexOf("://") + 3;
    if (start < 3 || end <= start) return true;
    var hostEnd = start + /^[^\/?#]*/.exec(url.slice(start))[0].length;
    return !(end < hostEnd && NAME_CHAR.test(url.charAt(end - 1)) && NAME_CHAR.test(url.charAt(end)));
  }

  function matchesAny(list, text) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].test(text)) return true;
    }
    return false;
  }

  function safeDecode(text) {
    try {
      return decodeURIComponent(text);
    } catch (e) {
      return text;
    }
  }

  function countOf(text, ch) {
    var n = 0;
    for (var i = 0; i < text.length; i++) if (text.charAt(i) === ch) n++;
    return n;
  }

  // One matcher per site: "does this parameter name match any of the site's rules?"
  function fieldMatcher(rules, broken) {
    if (!rules.length) return null;
    var combined = compile("^(?:" + rules.join("|") + ")$", "i", []);
    if (combined) return combined;
    var each = [];
    for (var i = 0; i < rules.length; i++) {
      var re = compile("^(?:" + rules[i] + ")$", "i", broken);
      if (re) each.push(re);
    }
    return { test: function (name) { return matchesAny(each, name); } };
  }

  // ---------- link anatomy ----------

  // Splits a link into what comes before "?", the "?..." part, and the "#..." part,
  // without re-encoding anything, so untouched parts stay exactly as copied.
  function splitUrl(url) {
    var hashAt = url.indexOf("#");
    var beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
    var queryAt = beforeHash.indexOf("?");
    return {
      base: queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt),
      query: queryAt < 0 ? null : beforeHash.slice(queryAt + 1),
      fragment: hashAt < 0 ? null : url.slice(hashAt + 1)
    };
  }

  function joinUrl(parts) {
    return parts.base +
      (parts.query !== null ? "?" + parts.query : "") +
      (parts.fragment !== null ? "#" + parts.fragment : "");
  }

  // Removes "name=value" pairs whose name matches. Returns null when nothing matched.
  function stripParams(paramText, matcher) {
    var pairs = paramText.split("&");
    var kept = [];
    var removed = false;
    for (var i = 0; i < pairs.length; i++) {
      var pair = pairs[i];
      if (pair === "") continue;
      var eq = pair.indexOf("=");
      var name = eq < 0 ? pair : pair.slice(0, eq);
      if (matcher.test(name) || matcher.test(safeDecode(name.replace(/\+/g, " ")))) {
        removed = true;
      } else {
        kept.push(pair);
      }
    }
    return removed ? kept.join("&") : null;
  }

  function stripUrlParams(url, matcher) {
    var parts = splitUrl(url);
    var changed = false;
    if (parts.query !== null) {
      var q = stripParams(parts.query, matcher);
      if (q !== null) { parts.query = q === "" ? null : q; changed = true; }
    }
    // Some sites put tracking after "#" as name=value pairs too. Plain "#section"
    // anchors have no "=" and are never touched.
    if (parts.fragment !== null && parts.fragment.indexOf("=") >= 0) {
      var f = stripParams(parts.fragment, matcher);
      if (f !== null) { parts.fragment = f === "" ? null : f; changed = true; }
    }
    return changed ? joinUrl(parts) : url;
  }

  function hostOf(url) {
    var m = /^https?:\/\/(?:[^@\/?#]*@)?([^\/?#:]+)/i.exec(url);
    return m ? m[1].toLowerCase() : null;
  }

  function isLocalAddress(url) {
    var host = hostOf(url);
    if (!host) return false;
    return host === "localhost" || /\.local$/.test(host) || /^127\./.test(host) ||
      /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.charAt(0) === "[";
  }

  // "foo%3A%2F%2F" style wrapped links: decode once, twice only if still encoded.
  function decodeTarget(text) {
    var target = safeDecode(text);
    if (/^https?%3A/i.test(target)) target = safeDecode(target);
    return /^https?:\/\/[^\s]+$/i.test(target) ? target : null;
  }

  // Splits a link found in text from punctuation that belongs to the sentence,
  // e.g. "see https://x.com/a." or "(https://en.wikipedia.org/wiki/A_(b))".
  function trimTrailing(candidate) {
    var url = candidate;
    while (url.length) {
      var last = url.charAt(url.length - 1);
      if (TRAILING_PUNCTUATION.indexOf(last) >= 0) { url = url.slice(0, -1); continue; }
      if (last === ")" && countOf(url, "(") < countOf(url, ")")) { url = url.slice(0, -1); continue; }
      if (last === "]" && countOf(url, "[") < countOf(url, "]")) { url = url.slice(0, -1); continue; }
      break;
    }
    return { url: url, tail: candidate.slice(url.length) };
  }

  // ---------- building the engine ----------

  function buildSites(clearUrls, extra, broken) {
    var skip = {};
    var i;
    for (i = 0; i < (extra.skipProviders || []).length; i++) skip[extra.skipProviders[i]] = true;
    var overrides = extra.overrides || {};
    var sites = [];

    function add(name, def) {
      var o = overrides[name] || {};
      function pick(key) { return o[key] !== undefined ? o[key] : (def[key] || []); }
      var pattern = compile(o.urlPattern || def.urlPattern, "i", broken);
      if (!pattern) return;
      sites.push({
        name: name,
        pattern: pattern,
        exceptions: compileList(pick("exceptions"), "i", broken),
        redirections: compileList(pick("redirections"), "i", broken),
        rawRules: compileList(pick("rawRules"), "gi", broken),
        params: fieldMatcher(pick("rules").concat(pick("referralMarketing")), broken)
      });
    }

    var lists = [clearUrls.providers || {}, extra.providers || {}];
    for (var l = 0; l < lists.length; l++) {
      for (var name in lists[l]) {
        if (Object.prototype.hasOwnProperty.call(lists[l], name) && !skip[name]) add(name, lists[l][name]);
      }
    }
    return sites;
  }

  function create(clearUrlsData, extraData, shortLinkData) {
    var broken = [];
    var sites = buildSites(parseJSON(clearUrlsData), parseJSON(extraData || "{}"), broken);
    var shortCfg = parseJSON(shortLinkData || "{}");
    var shortPatterns = [];
    for (var i = 0; i < (shortCfg.shortLinks || []).length; i++) {
      var re = compile(shortCfg.shortLinks[i].pattern, "i", broken);
      if (re) shortPatterns.push(re);
    }
    var rejectPatterns = compileList(shortCfg.rejectExpansion, "i", broken);

    function cleanUrl(url) {
      if (isLocalAddress(url)) return url;
      var current = url;
      for (var pass = 0; pass < MAX_PASSES; pass++) {
        var before = current;
        for (var s = 0; s < sites.length; s++) {
          var site = sites[s];
          if (!matchesSite(site.pattern, current) || matchesAny(site.exceptions, current)) continue;

          var unwrapped = null;
          for (var r = 0; r < site.redirections.length && !unwrapped; r++) {
            var m = site.redirections[r].exec(current);
            if (m && m[1]) unwrapped = decodeTarget(m[1]);
          }
          if (unwrapped) { current = unwrapped; break; } // start over on the real link

          // Cutting may never change which website a link points to.
          for (var w = 0; w < site.rawRules.length; w++) {
            var cut = current.replace(site.rawRules[w], "");
            if (hostOf(cut) === hostOf(current)) current = cut;
          }
          if (site.params) current = stripUrlParams(current, site.params);
        }
        if (current === before) break;
      }
      return current;
    }

    function isShortLink(url) {
      return matchesAny(shortPatterns, url);
    }

    // Given a short link and the address it led to, returns the cleaned address,
    // or null if it shouldn't be used (a login wall, an error page, another short link).
    function acceptExpansion(shortUrl, finalUrl) {
      if (typeof finalUrl !== "string" || !/^https?:\/\//i.test(finalUrl)) return null;
      if (finalUrl.replace(/\/$/, "") === shortUrl.replace(/\/$/, "")) return null;
      if (isShortLink(finalUrl) || matchesAny(rejectPatterns, finalUrl)) return null;
      var cleaned = cleanUrl(finalUrl);
      return isShortLink(cleaned) ? null : cleaned;
    }

    // expanded (optional): { "<short link>": "<where it led>" } from the app.
    function scrubText(text, expanded) {
      var result = { text: text, changed: false, links: [] };
      if (typeof text !== "string" || text.length > MAX_TEXT_LENGTH || !/https?:\/\//i.test(text)) return result;

      result.text = text.replace(URL_IN_TEXT, function (match) {
        var found = trimTrailing(match);
        var after = cleanUrl(found.url);
        var needsExpansion = false;
        if (isShortLink(after)) {
          var tried = expanded && Object.prototype.hasOwnProperty.call(expanded, after);
          if (!tried) {
            needsExpansion = true;
          } else {
            var accepted = acceptExpansion(after, expanded[after]);
            if (accepted) after = accepted;
          }
        }
        result.links.push({ before: found.url, after: after, needsExpansion: needsExpansion });
        return after + found.tail;
      });
      result.changed = result.text !== text;
      return result;
    }

    return {
      cleanUrl: cleanUrl,
      isShortLink: isShortLink,
      acceptExpansion: acceptExpansion,
      scrubText: scrubText,
      // String in, string out, for apps that talk to JavaScript through text.
      scrubTextJSON: function (text, expandedJSON) {
        var expanded = expandedJSON ? JSON.parse(expandedJSON) : null;
        return JSON.stringify(scrubText(text, expanded));
      },
      siteCount: sites.length,
      brokenRules: broken
    };
  }

  var api = { create: create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Rinse = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
