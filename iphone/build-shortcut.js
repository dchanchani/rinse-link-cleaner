/*
 * Builds the iPhone version of Rinse: an Apple Shortcut.
 *
 * Shortcuts can't run our JavaScript engine (core/scrub.js), so this file turns
 * the same rule files into a Shortcut made only of Apple's built-in actions:
 * Match Text, Replace Text, dictionaries, and Expand URL. No apps, no scripts,
 * no servers. The rules travel inside the Shortcut as one block of text.
 *
 * The Shortcut does what scrub.js does, step by step:
 *   1. Split the copied text into links and everything else.
 *   2. For each link: trim sentence punctuation off the end, then find the
 *      sites whose rules might apply (looked up by the parts of the website
 *      name, e.g. "amazon" in www.amazon.co.uk) and apply them in rule order:
 *      unwrap redirect links, cut tracking out of the path, remove tracking
 *      parameters.
 *   3. Short share links (reddit.com/r/x/s/..., vm.tiktok.com/...) are opened
 *      with Apple's Expand URL action if that setting is on, and the address
 *      they lead to is checked and cleaned the same way.
 *
 * iphone/shortcut-sim.js runs the result against tests/cases.json, and
 * tests/icu-check.py checks every pattern with the regex engine Apple uses.
 *
 * Usage: node iphone/build-shortcut.js   (writes iphone/Rinse-unsigned.shortcut)
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const OUTPUT = path.join(__dirname, "Rinse-unsigned.shortcut");
// The iPhone version. Unlike the other apps, it only changes when the Shortcut itself does,
// so a release that doesn't touch the iPhone doesn't need a new iCloud link. When this file's
// output changes, set this to the version being released (see "To release a new version" in the README).
const VERSION = "1.0.2";

// Shortcuts file format details (iOS 26 / macOS 26 era; older versions also open these).
const CLIENT_VERSION = "4033.0.4.3";
const ICON = { WFWorkflowIconGlyphNumber: 59866 /* water drop */, WFWorkflowIconStartColor: 463140863 /* blue */ };
const OBJECT_REPLACEMENT = "￼"; // where a variable sits inside a text field

// ---------- the regular expressions the Shortcut uses ----------
// Written in the subset that JavaScript and Apple's ICU engine read the same way.

const URL_CHAR = "[^\\s<>\"'`{}|\\\\^\\u00A0\\u2028\\u2029\\u3000]";
const PUNCTUATION = ".,;:!?*\\u201D\\u2019\\u00BB\\u3002\\uFF0C\\u3001\\uFF01\\uFF1F";
const RE = {
  anyLink: "https?://",
  // Every character of the text lands in exactly one piece: a link, or a run of non-link text.
  pieces: `\\bhttps?://${URL_CHAR}+|(?:(?!\\bhttps?://${URL_CHAR})[\\s\\S])+`,
  isLink: `^https?://${URL_CHAR}+$`,
  // "link" + "punctuation after it", split by a space (links never contain spaces).
  trimSplit: `^(\\S+?)([${PUNCTUATION}\\)\\]]*)$`,
  // Give back a ")" that closes a "(" inside the link (Wikipedia: /wiki/Mercury_(planet)).
  trimParen: "^(\\S*\\((?:[^()\\s]|\\([^()\\s]*\\))*) ([^)\\s]*\\))",
  trimBracket: "^(\\S*\\[[^\\[\\]\\s]*) ([^\\]\\s]*\\])",
  splitCore: "^(\\S+) (\\S*)$",
  local: "^https?://(?:[^@/?#]*@)?(?:localhost(?=[/?#:]|$)|[^/?#:]*\\.local(?=[/?#:]|$)|127\\.|10\\.|192\\.168\\.|172\\.(?:1[6-9]|2[0-9]|3[01])\\.|\\[)",
  host: "^(?:https?://(?:[^@/?#]*@)?([^/?#:]*))?[\\s\\S]*$",
  parts: "^([^?#]*)(\\?[^#]*|)(#[\\s\\S]*|)$",
  digit: "[0-9]",
  nonEmpty: "[\\s\\S]",
  doubleEncoded: "^https?%3A",
  target: "^https?://\\S+$",
  trailingSlash: "/$",
  // Tidying after parameters were marked for removal with a space.
  dropEmptyPair: "&(?: )?(?=&|$)",
  queryStart: "^\\?(?: )?(?:&|$)",
  queryEmpty: "^\\?$",
  fragmentStart: "^#(?: )?(?:&|$)",
  fragmentEmpty: "^#$"
};
const PARAM_BEFORE_QUERY = "(?<=[?&])(?:";
const PARAM_BEFORE_FRAGMENT = "(?<=[#&])(?:";
const PARAM_AFTER = ")(?:=[^&]*)?(?=&|$)";
// Same as matchesSite() in core/scrub.js: a site's pattern has to match whole website
// names (x.com, not x.company.com), so the match can't stop partway through a word of the name.
const WHOLE_NAME = "(?!(?<=^https?://[^/?#]{0,300}[a-z0-9-])[a-z0-9-])";

// ---------- rules → data the Shortcut can look up ----------

function readJSON(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
}

function compiles(source) {
  try { new RegExp(source, "i"); return true; } catch (e) { return false; }
}

function anyOf(list) {
  return list.length === 1 ? list[0] : list.map((s) => "(?:" + s + ")").join("|");
}

// The same provider list, overrides, and skips as buildSites() in core/scrub.js.
function loadProviders(clearUrls, extra) {
  const skip = new Set(extra.skipProviders || []);
  const overrides = extra.overrides || {};
  const out = [];
  for (const source of [clearUrls.providers || {}, extra.providers || {}]) {
    for (const name of Object.keys(source)) {
      if (skip.has(name)) continue;
      const def = source[name];
      const o = overrides[name] || {};
      const pick = (key) => (o[key] !== undefined ? o[key] : def[key] || []);
      out.push({
        name,
        urlPattern: o.urlPattern || def.urlPattern,
        exceptions: pick("exceptions"),
        redirections: pick("redirections"),
        rawRules: pick("rawRules"),
        params: pick("rules").concat(pick("referralMarketing"))
      });
    }
  }
  return out;
}

const GENERIC_LABELS = new Set(["www", "m", "mobile", "app", "apps", "api", "com", "net", "org", "co", "gov", "edu", "ac", "or", "ne", "go"]);

// Which parts of a website name are a site's "lookup keys"? Returns null when
// the pattern is too unusual to be sure, and the site is then checked for every
// link. A key must appear as a whole label (between dots) in every website the
// pattern can match, so looking a link up by its labels never misses a site.
// One allowance: a dot the pattern didn't escape ("twitter.com") is read as a dot.
function lookupKeys(urlPattern) {
  const anchored = /^\^https\?:(?:\\\/|\/){2}/.exec(urlPattern);
  return anchored ? keysFor(urlPattern.slice(anchored[0].length)) : null;
}

function keysFor(pattern) {
  let rest = pattern;
  // Any subdomains, and optional ones like (?:www\.)?, add no required label.
  const prefix = /^(?:\(\?:\[a-z0-9-\]\+\\\.\)\*\??|\(\[a-z0-9-(?:\\)?\.\]\*\\\.\)|\(\?:(?:[a-z0-9-]|\\-)+\\\.\)\?)/i;
  for (let m; (m = prefix.exec(rest)); ) rest = rest.slice(m[0].length);
  if (rest.charAt(0) === "(") {
    const group = readGroup(rest);
    if (!group) return null;
    const keys = [];
    for (const branch of group.branches) {
      const k = keysFor(branch + group.after);
      if (!k) return null;
      for (const key of k) if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  }
  const key = hostKey(rest);
  return key ? [key] : null;
}

// "(?:a|b)rest" or "(a|b)rest" -> { branches: ["a", "b"], after: "rest" }
function readGroup(text) {
  let i = text.startsWith("(?:") ? 3 : text.startsWith("(?") ? -1 : 1;
  if (i < 0) return null; // lookarounds and the like
  const branches = [];
  let depth = 0;
  let from = i;
  for (; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === "\\") { i++; continue; }
    if (ch === "[") { i = text.indexOf("]", i + 1); if (i < 0) return null; continue; }
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "|" && depth === 0) { branches.push(text.slice(from, i)); from = i + 1; }
    else if (ch === ")") {
      branches.push(text.slice(from, i));
      const after = text.slice(i + 1);
      return /^[?*{]/.test(after) ? null : { branches, after }; // an optional group isn't required
    }
  }
  return null;
}

function hostKey(rest) {
  const host = /^(?:[a-z0-9-]|\\-)+(?:(?:\\\.|\.)(?:[a-z0-9-]|\\-)+)*/i.exec(rest);
  if (!host) return null;
  const after = rest.slice(host[0].length);
  const labels = host[0].split(/\\?\./).map((l) => l.replace(/\\-/g, "-").toLowerCase());
  const continues = /^(?:\\\.|\(\?:\\\.\[a-z\]|\\\/|\/|\\\?|:|$)/.test(after);
  const hostGoesOn = /^(?:\\\.|\(\?:\\\.\[a-z\])/.test(after);
  // Every label but the last ends at a dot. The last ends cleanly only if what
  // follows starts a new label, a port, the path, or the query.
  const usable = labels.filter((label, i) => {
    const isLast = i === labels.length - 1;
    if (isLast && !continues) return false;
    if (isLast && !hostGoesOn && labels.length > 1) return false; // that's the ".com"
    return true;
  });
  const named = usable.filter((l) => !GENERIC_LABELS.has(l));
  const pick = named.length ? named : usable;
  return pick.length ? pick[pick.length - 1] : null;
}

function buildData(clearUrls, extra, shortLinks) {
  const providers = loadProviders(clearUrls, extra);
  const records = []; // in rule order, as core/scrub.js applies them
  const skipped = [];
  for (const p of providers) {
    if (!compiles(p.urlPattern)) { skipped.push(p.name); continue; }
    const exceptions = p.exceptions.filter(compiles);
    let params = p.params.filter(compiles);
    if (params.length && !compiles("^(?:" + params.join("|") + ")$")) params = [];
    const base = {
      provider: p.name,
      keys: lookupKeys(p.urlPattern),
      u: "(?:" + p.urlPattern + ")" + WHOLE_NAME,
      x: exceptions.length ? anyOf(exceptions) : "(?!)"
    };
    // One record per redirect pattern, then per cut, then the parameters, so the
    // Shortcut handles one simple step per record, in the engine's order.
    for (const d of p.redirections.filter(compiles)) records.push(Object.assign({ d }, base));
    for (const w of p.rawRules.filter(compiles)) records.push(Object.assign({ w }, base));
    if (params.length) records.push(Object.assign({ r: params.join("|") }, base));
  }

  const data = {};
  const everywhere = [];
  const byKey = {};
  records.forEach((rec, id) => {
    data["u" + id] = rec.u;
    data["x" + id] = rec.x;
    if (rec.d) data["d" + id] = rec.d;
    if (rec.w) data["w" + id] = rec.w;
    if (rec.r) data["r" + id] = rec.r;
    if (rec.keys === null) everywhere.push(id);
    else for (const key of rec.keys) (byKey[key] = byKey[key] || []).push(id);
  });
  // Each key lists its own records plus the ones that apply everywhere, in rule order.
  data.g = everywhere.join(",");
  for (const key of Object.keys(byKey).sort()) {
    data["k:" + key] = everywhere.concat(byKey[key]).sort((a, b) => a - b).join(",");
  }

  const shortPatterns = (shortLinks.shortLinks || []).map((s) => s.pattern).filter(compiles);
  const reject = (shortLinks.rejectExpansion || []).filter(compiles);
  data.short = anyOf(shortPatterns);
  data.reject = anyOf(["^(?!https?://)"].concat(shortPatterns, reject));

  return {
    data,
    stats: {
      providers: providers.length,
      records: records.length,
      everywhere: everywhere.map((id) => records[id].provider),
      keys: Object.keys(byKey).length,
      skipped
    }
  };
}

// ---------- a small builder for Shortcut actions ----------

class Builder {
  constructor(seed) {
    this.actions = [];
    this.seed = seed;
    this.count = 0;
    this.depth = 0;
    this.importQuestions = [];
  }

  // Stable ids, so rebuilding unchanged rules gives an identical file.
  uuid() {
    const h = crypto.createHash("sha1").update(this.seed + ":" + this.count++).digest("hex").toUpperCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  }

  push(id, params) {
    this.actions.push({ WFWorkflowActionIdentifier: "is.workflow.actions." + id, WFWorkflowActionParameters: params });
    return this.actions.length - 1;
  }

  // An action whose result later actions use.
  produce(id, params, outputName) {
    const uuid = this.uuid();
    params.UUID = uuid;
    this.push(id, params);
    return { type: "output", uuid, name: outputName };
  }

  // ----- values -----

  static refValue(ref) {
    switch (ref.type) {
      case "output": return { Type: "ActionOutput", OutputUUID: ref.uuid, OutputName: ref.name };
      case "variable": return { Type: "Variable", VariableName: ref.name };
      case "input": return { Type: "ExtensionInput" };
      default: throw new Error("unknown reference " + JSON.stringify(ref));
    }
  }

  static attachment(ref) {
    return { WFSerializationType: "WFTextTokenAttachment", Value: Builder.refValue(ref) };
  }

  // A text field: a plain string, or a list of strings and variables.
  static text(parts) {
    if (typeof parts === "string") return parts;
    if (!Array.isArray(parts)) parts = [parts];
    let string = "";
    const attachmentsByRange = {};
    for (const part of parts) {
      if (typeof part === "string") { string += part; continue; }
      attachmentsByRange[`{${string.length}, 1}`] = Builder.refValue(part); // UTF-16 positions
      string += OBJECT_REPLACEMENT;
    }
    if (!Object.keys(attachmentsByRange).length) return string;
    return { WFSerializationType: "WFTextTokenString", Value: { string, attachmentsByRange } };
  }

  variable(name) { return { type: "variable", name }; }
  repeatItem() { return { type: "variable", name: this.depth > 1 ? `Repeat Item ${this.depth}` : "Repeat Item" }; }
  shortcutInput() { return { type: "input" }; }

  // ----- actions -----

  comment(text) { this.push("comment", { WFCommentActionText: text }); }
  textAction(parts) { return this.produce("gettext", { WFTextActionText: Builder.text(parts) }, "Text"); }

  set(name, ref) {
    this.push("setvariable", { WFVariableName: name, WFInput: Builder.attachment(ref) });
    return this.variable(name);
  }

  setText(name, parts) { return this.set(name, this.textAction(parts)); }

  match(input, pattern) {
    return this.produce("text.match", {
      text: Builder.text(input), WFMatchTextPattern: Builder.text(pattern), WFMatchTextCaseSensitive: false
    }, "Matches");
  }

  firstItem(list) {
    return this.produce("getitemfromlist", { WFInput: Builder.attachment(list), WFItemSpecifier: "First Item" }, "Item from List");
  }

  group(matches, index) {
    return this.produce("text.match.getgroup", {
      matches: Builder.attachment(matches), WFGetGroupType: "Group At Index", WFGroupIndex: index
    }, "Text");
  }

  replace(input, find, replacement) {
    return this.produce("text.replace", {
      WFInput: Builder.text(input), WFReplaceTextFind: Builder.text(find), WFReplaceTextReplace: replacement,
      WFReplaceTextRegularExpression: true, WFReplaceTextCaseSensitive: false
    }, "Updated Text");
  }

  split(input, separator) {
    return this.produce("text.split", {
      text: Builder.text(input), WFTextSeparator: "Custom", WFTextCustomSeparator: separator
    }, "Split Text");
  }

  lowercase(input) {
    return this.produce("text.changecase", { text: Builder.text(input), WFCaseType: "lowercase" }, "Updated Text");
  }

  dictionaryFrom(ref) { return this.produce("detect.dictionary", { WFInput: Builder.attachment(ref) }, "Dictionary"); }

  valueFor(dictionary, key) {
    return this.produce("getvalueforkey", {
      WFInput: Builder.attachment(dictionary), WFGetDictionaryValueType: "Value", WFDictionaryKey: Builder.text(key)
    }, "Dictionary Value");
  }

  urlDecode(input) {
    return this.produce("urlencode", { WFInput: Builder.text(input), WFEncodeMode: "Decode" }, "URL Encoded Text");
  }

  expandURL(input) { return this.produce("url.expand", { URL: Builder.text(input) }, "Expanded URL"); }
  countCharacters(ref) { return this.produce("count", { Input: Builder.attachment(ref), WFCountType: "Characters" }, "Count"); }
  getClipboard() { return this.produce("getclipboard", {}, "Clipboard"); }
  setClipboard(ref) { this.push("setclipboard", { WFInput: Builder.attachment(ref) }); }
  share(ref) { this.push("share", { WFInput: Builder.attachment(ref) }); }

  notify(body) {
    this.push("notification", { WFNotificationActionTitle: "Rinse", WFNotificationActionBody: body, WFNotificationActionSound: false });
  }

  stop() { this.push("exit", {}); }

  // ----- control flow -----

  // cond: { ref, is: "any" | "none" | "equal" | "notEqual" | "contains" | "more", value }
  if(cond, then, otherwise) {
    const group = this.uuid();
    const codes = { any: 100, none: 101, equal: 4, notEqual: 5, contains: 99, more: 2 };
    const start = { GroupingIdentifier: group, WFControlFlowMode: 0, WFCondition: codes[cond.is],
      WFInput: { Type: "Variable", Variable: Builder.attachment(cond.ref) } };
    if (cond.is === "more") start.WFNumberValue = cond.value;
    else if (cond.value !== undefined) start.WFConditionalActionString = Builder.text(cond.value);
    this.push("conditional", start);
    then();
    if (otherwise) {
      this.push("conditional", { GroupingIdentifier: group, WFControlFlowMode: 1 });
      otherwise();
    }
    this.push("conditional", { GroupingIdentifier: group, WFControlFlowMode: 2, UUID: this.uuid() });
  }

  repeatEach(list, body) {
    const group = this.uuid();
    this.push("repeat.each", { GroupingIdentifier: group, WFControlFlowMode: 0, WFInput: Builder.attachment(list) });
    this.depth++;
    body(this.repeatItem());
    this.depth--;
    this.push("repeat.each", { GroupingIdentifier: group, WFControlFlowMode: 2, UUID: this.uuid() });
  }

  repeatTimes(times, body) {
    const group = this.uuid();
    this.push("repeat.count", { GroupingIdentifier: group, WFControlFlowMode: 0, WFRepeatCount: times });
    this.depth++;
    body();
    this.depth--;
    this.push("repeat.count", { GroupingIdentifier: group, WFControlFlowMode: 2, UUID: this.uuid() });
  }
}

// ---------- the Shortcut itself ----------

function buildActions(dataJSON, seed) {
  const b = new Builder(seed);
  const V = (name) => b.variable(name);
  const ifSome = (ref, then, otherwise) => b.if({ ref, is: "any" }, then, otherwise);
  const ifNone = (ref, then, otherwise) => b.if({ ref, is: "none" }, then, otherwise);
  const ifYes = (name, then, otherwise) => b.if({ ref: V(name), is: "equal", value: "Yes" }, then, otherwise);
  const ifMatches = (input, pattern, then, otherwise) => ifSome(b.match(input, pattern), then, otherwise);
  const hostOf = (ref) => b.lowercase(b.replace(ref, RE.host, "$1"));

  b.comment(`Rinse – Link Cleaner ${VERSION}\n\nCleans share IDs and tracking out of links. Share a link to Rinse and the share sheet opens again with the clean link, ready to send. Or copy a link and run Rinse.\n\nEverything happens on your phone, except short share links (like reddit.com/r/…/s/…), which it opens to find the real address. You can turn that off below.\n\nhttps://github.com/dchanchani/rinse-link-cleaner`);
  b.comment("Setting: open short share links to find the real address? Yes or No.");
  const setting = b.textAction("Yes");
  b.importQuestions.push({ ActionIndex: b.actions.length - 1, Category: "Parameter", DefaultValue: "Yes",
    ParameterKey: "WFTextActionText", Text: "Open short share links (like reddit.com/r/…/s/…) to find the real address? Answer Yes or No." });
  ifMatches([setting], "^\\s*y", () => b.setText("ExpandShortLinks", "Yes"), () => b.setText("ExpandShortLinks", "No"));

  b.comment("The cleaning rules: ClearURLs (LGPL v3) plus a few extras. They're rebuilt with every update, so don't edit them here.");
  b.set("Rules", b.dictionaryFrom(b.textAction(dataJSON)));

  ifSome(b.shortcutInput(), () => {
    b.setText("Source", [b.shortcutInput()]);
    b.setText("Mode", "share");
  }, () => {
    b.setText("Source", [b.getClipboard()]);
    b.setText("Mode", "clipboard");
  });

  b.if({ ref: b.countCharacters(V("Source")), is: "more", value: 100000 }, () => {
    b.notify("That's too much text to check. Nothing was changed.");
    b.stop();
  });
  ifNone(b.match([V("Source")], RE.anyLink), () => {
    b.notify("No links to clean.");
    b.stop();
  });

  b.comment("Go through the text one piece at a time. Links get cleaned and everything else stays as is.");
  b.setText("Out", "");
  b.repeatEach(b.match([V("Source")], RE.pieces), (piece) => {
    b.set("Piece", b.textAction([piece]));
    ifMatches([V("Piece")], RE.isLink, () => {
      cleanLink(b, V, { ifSome, ifNone, ifYes, ifMatches, hostOf });
      b.setText("Out", [V("Out"), V("Work"), V("Tail")]);
    }, () => {
      b.setText("Out", [V("Out"), V("Piece")]);
    });
  });

  b.comment("Shared: copy the result and open the share sheet again with it, so you can send it on. From the clipboard: copy it back if anything changed.");
  b.if({ ref: V("Mode"), is: "equal", value: "share" }, () => {
    b.setClipboard(V("Out"));
    b.share(V("Out"));
  }, () => {
    b.if({ ref: V("Out"), is: "equal", value: [V("Source")] }, () => {
      b.notify("Nothing to clean.");
    }, () => {
      b.setClipboard(V("Out"));
      b.notify("Cleaned and copied.");
    });
  });

  return b;
}

// Cleans the link in "Piece". Leaves the clean link in "Work" and any
// punctuation that followed it in "Tail".
function cleanLink(b, V, h) {
  const { ifSome, ifNone, ifYes, ifMatches, hostOf } = h;

  b.comment("Leave any punctuation after the link (like a period) out of it.");
  let marked = b.replace([V("Piece")], RE.trimSplit, "$1 $2");
  marked = b.replace([marked], RE.trimParen, "$1$2 ");
  marked = b.replace([marked], RE.trimParen, "$1$2 ");
  marked = b.replace([marked], RE.trimBracket, "$1$2 ");
  b.set("Work", b.replace([marked], RE.splitCore, "$1"));
  b.set("Tail", b.replace([marked], RE.splitCore, "$2"));

  // Round 1 cleans the link. Round 2 runs only if it was a short share link that
  // was opened, and cleans the address it led to.
  b.setText("Again", "Yes");
  b.setText("Round", "1");
  b.repeatTimes(2, () => {
    ifYes("Again", () => {
      b.setText("Again", "No");
      ifNone(b.match([V("Work")], RE.local), () => {
        b.setText("Go", "Yes");
        b.repeatTimes(3, () => {
          ifYes("Go", () => {
            b.setText("Go", "No");
            b.setText("Redirected", "No");
            cleanPass(b, V, h);
          });
        });
      });

      b.if({ ref: V("Round"), is: "equal", value: "1" }, () => {
        ifMatches([V("Work")], [b.valueFor(V("Rules"), "short")], () => {
          ifYes("ExpandShortLinks", () => {
            b.comment("A short share link. Open it with Apple's Expand URL to find the real address.");
            b.set("ShortLink", V("Work"));
            b.setText("Found", [b.expandURL([V("Work")])]);
            ifNone(b.match([V("Found")], [b.valueFor(V("Rules"), "reject")]), () => {
              const found = b.replace([V("Found")], RE.trailingSlash, "");
              const short = b.replace([V("Work")], RE.trailingSlash, "");
              b.if({ ref: found, is: "notEqual", value: [short] }, () => {
                b.set("Work", V("Found"));
                b.setText("Again", "Yes");
                b.setText("Round", "2");
              });
            });
          });
        });
      }, () => {
        b.comment("Still a short link after opening it, so keep the original.");
        ifMatches([V("Work")], [b.valueFor(V("Rules"), "short")], () => {
          b.set("Work", V("ShortLink"));
        });
      });
    });
  });
}

// One pass of the site rules over "Work". Sets "Go" to Yes if a redirect was
// unwrapped, so the real link gets its own pass.
function cleanPass(b, V, h) {
  const { ifSome, ifNone, ifYes, ifMatches, hostOf } = h;

  b.comment("Look up which sites' rules might apply, using the parts of the website name.");
  b.setText("Candidates", "");
  b.repeatEach(b.split([hostOf([V("Work")])], "."), (label) => {
    b.setText("Candidates", [V("Candidates"), ",", b.valueFor(V("Rules"), ["k:", label])]);
  });
  ifNone(b.match([V("Candidates")], RE.digit), () => {
    b.set("Candidates", b.valueFor(V("Rules"), "g"));
  });

  b.repeatEach(b.split([V("Candidates")], ","), (id) => {
    b.set("Id", b.textAction([id]));
    b.if({ ref: V("Redirected"), is: "equal", value: "No" }, () => {
      const pattern = b.valueFor(V("Rules"), ["u", V("Id")]);
      ifSome(pattern, () => {
        ifMatches([V("Work")], [pattern], () => {
          ifNone(b.match([V("Work")], [b.valueFor(V("Rules"), ["x", V("Id")])]), () => {
            applyRecord(b, V, h);
          });
        });
      });
    });
  });
}

// Applies one rule record (a redirect, a cut, or a parameter list) to "Work".
function applyRecord(b, V, h) {
  const { ifSome, ifNone, ifYes, ifMatches, hostOf } = h;

  const redirect = b.valueFor(V("Rules"), ["d", V("Id")]);
  ifSome(redirect, () => {
    const found = b.match([V("Work")], [redirect]);
    ifSome(found, () => {
      b.set("Wrapped", b.group(b.firstItem(found), 1));
      ifMatches([V("Wrapped")], RE.nonEmpty, () => {
        b.set("Target", b.urlDecode([V("Wrapped")]));
        ifMatches([V("Target")], RE.doubleEncoded, () => {
          b.set("Target", b.urlDecode([V("Target")]));
        });
        ifMatches([V("Target")], RE.target, () => {
          b.comment("A redirect link. Use the address inside it and clean that.");
          b.set("Work", V("Target"));
          b.setText("Redirected", "Yes");
          b.setText("Go", "Yes");
        });
      });
    });
  });

  const cut = b.valueFor(V("Rules"), ["w", V("Id")]);
  ifSome(cut, () => {
    b.set("Cut", b.replace([V("Work")], [cut], ""));
    b.comment("Never let a cut change which website the link points to.");
    b.if({ ref: hostOf([V("Cut")]), is: "equal", value: [hostOf([V("Work")])] }, () => {
      b.set("Work", V("Cut"));
    });
  });

  const params = b.valueFor(V("Rules"), ["r", V("Id")]);
  ifSome(params, () => {
    b.set("Params", params);
    const base = b.replace([V("Work")], RE.parts, "$1");
    b.set("Query", b.replace([V("Work")], RE.parts, "$2"));
    b.set("Fragment", b.replace([V("Work")], RE.parts, "$3"));
    b.set("Query", b.replace([V("Query")], [PARAM_BEFORE_QUERY, V("Params"), PARAM_AFTER], " "));
    b.if({ ref: V("Query"), is: "contains", value: " " }, () => {
      let q = b.replace([V("Query")], RE.dropEmptyPair, "");
      q = b.replace([q], RE.queryStart, "?");
      b.set("Query", b.replace([q], RE.queryEmpty, ""));
    });
    b.comment("Also check after the #, but only for name=value pairs, never a plain #section.");
    b.if({ ref: V("Fragment"), is: "contains", value: "=" }, () => {
      b.set("Fragment", b.replace([V("Fragment")], [PARAM_BEFORE_FRAGMENT, V("Params"), PARAM_AFTER], " "));
      b.if({ ref: V("Fragment"), is: "contains", value: " " }, () => {
        let f = b.replace([V("Fragment")], RE.dropEmptyPair, "");
        f = b.replace([f], RE.fragmentStart, "#");
        b.set("Fragment", b.replace([f], RE.fragmentEmpty, ""));
      });
    });
    b.setText("Work", [base, V("Query"), V("Fragment")]);
  });
}

// ---------- file output ----------

function build() {
  const clearUrls = readJSON("core/rules/clearurls.json");
  const extra = readJSON("core/rules/extra.json");
  const shortLinks = readJSON("core/rules/short-links.json");
  const { data, stats } = buildData(clearUrls, extra, shortLinks);
  const dataJSON = JSON.stringify(data);
  const seed = crypto.createHash("sha1").update(VERSION + dataJSON).digest("hex");
  const b = buildActions(dataJSON, seed);
  const shortcut = {
    WFWorkflowActions: b.actions,
    WFWorkflowClientVersion: CLIENT_VERSION,
    WFWorkflowHasOutputFallback: false,
    WFWorkflowHasShortcutInputVariables: true,
    WFWorkflowIcon: ICON,
    WFWorkflowImportQuestions: b.importQuestions,
    WFWorkflowInputContentItemClasses: ["WFRichTextContentItem", "WFSafariWebPageContentItem", "WFStringContentItem", "WFURLContentItem"],
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: "900",
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowTypes: ["ActionExtension"],
    WFQuickActionSurfaces: []
  };
  return { shortcut, data, stats, regexes: RE, paramPattern: { PARAM_BEFORE_QUERY, PARAM_BEFORE_FRAGMENT, PARAM_AFTER } };
}

// A plain XML property list, which `shortcuts sign` reads.
function toPlist(value) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = [];
  function write(v, indent) {
    const pad = "\t".repeat(indent);
    if (typeof v === "string") {
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/.test(v)) throw new Error("text that a plist can't hold: " + JSON.stringify(v));
      lines.push(`${pad}<string>${esc(v)}</string>`);
    } else if (typeof v === "boolean") lines.push(`${pad}<${v}/>`);
    else if (typeof v === "number") {
      if (!Number.isInteger(v)) throw new Error("only whole numbers are used");
      lines.push(`${pad}<integer>${v}</integer>`);
    } else if (Array.isArray(v)) {
      if (!v.length) { lines.push(`${pad}<array/>`); return; }
      lines.push(`${pad}<array>`);
      for (const item of v) write(item, indent + 1);
      lines.push(`${pad}</array>`);
    } else if (v && typeof v === "object") {
      const keys = Object.keys(v);
      if (!keys.length) { lines.push(`${pad}<dict/>`); return; }
      lines.push(`${pad}<dict>`);
      for (const k of keys) {
        lines.push(`${pad}\t<key>${esc(k)}</key>`);
        write(v[k], indent + 1);
      }
      lines.push(`${pad}</dict>`);
    } else throw new Error("can't write " + String(v));
  }
  write(value, 0);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0">\n' + lines.join("\n") + "\n</plist>\n";
}

module.exports = { build, toPlist, lookupKeys, OUTPUT };

if (require.main === module) {
  const { shortcut, stats } = build();
  const plist = toPlist(shortcut);
  const check = process.argv.includes("--check");
  if (check) {
    const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, "utf8") : "";
    if (current !== plist) {
      console.log("iphone/Rinse-unsigned.shortcut is out of date. Run: node iphone/build-shortcut.js");
      process.exit(1);
    }
    console.log("iphone/Rinse-unsigned.shortcut is up to date.");
  } else {
    fs.writeFileSync(OUTPUT, plist);
    console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: ${shortcut.WFWorkflowActions.length} actions, ` +
      `${stats.records} rule records from ${stats.providers} sites, ${stats.keys} lookup keys.`);
    console.log(`Checked for every link (no simple website key): ${stats.everywhere.join(", ")}`);
    if (stats.skipped.length) console.log("Skipped (pattern doesn't load): " + stats.skipped.join(", "));
  }
}
