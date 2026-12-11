// Runs the iPhone Shortcut (in the simulator) against every case in cases.json,
// and against the Mac engine on extra mixed-text examples.
// Usage: node tests/shortcut-test.js [--log regex-log.json]
//   --log writes every regular expression the Shortcut ran, for tests/icu-check.py.
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const { build, toPlist, OUTPUT } = require(path.join(root, "iphone/build-shortcut.js"));
const { simulate } = require(path.join(root, "iphone/shortcut-sim.js"));
const { create } = require(path.join(root, "core/scrub.js"));
const engine = create(read("core/rules/clearurls.json"), read("core/rules/extra.json"), read("core/rules/short-links.json"));
const cases = JSON.parse(read("tests/cases.json"));

const logAt = process.argv.indexOf("--log");
const regexLog = logAt > 0 ? [] : null;

let failures = 0;
let passes = 0;
let mostSteps = 0;
function check(name, actual, expected) {
  if (actual === expected) { passes++; return; }
  failures++;
  console.log(`FAIL  ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
}

const { shortcut, stats } = build();

function run(name, options) {
  try {
    const r = simulate(shortcut, Object.assign({ regexLog }, options));
    mostSteps = Math.max(mostSteps, r.steps);
    return r;
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n  the Shortcut stopped: ${e.message}`);
    return null;
  }
}

// Shared from the share sheet: the result is always copied, and the share sheet opens again with it.
function viaShare(name, text, expand) {
  const r = run(name, { input: text, clipboard: "(something else)", expand: expand || (() => null) });
  return r && r.clipboard;
}

// Run on its own: cleans what's on the clipboard, and leaves it alone if there's nothing to clean.
function viaClipboard(name, text) {
  const r = run(name, { input: null, clipboard: text });
  return r;
}

// 1. The file in the repo matches the rules.
const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, "utf8") : "";
check("iphone/Rinse-unsigned.shortcut is up to date (run: node iphone/build-shortcut.js)", current === toPlist(shortcut), true);
console.log(`Shortcut: ${shortcut.WFWorkflowActions.length} actions, rules for ${stats.providers} sites.`);

// 2. Links that get cleaned, shared or from the clipboard. Cleaning twice changes nothing more.
for (const c of cases.cleans) {
  const shared = viaShare(c.name, c.in);
  check(c.name, shared, c.out);
  if (shared !== null) check(c.name + " (cleaning again changes nothing)", viaShare(c.name, shared), shared);
  const r = viaClipboard(c.name, c.in);
  if (r) check(c.name + " (from the clipboard)", r.clipboard, c.out);
}

// 3. Links that must stay exactly as copied. From the clipboard, the clipboard isn't touched.
// (Shared text with no link in it leaves the clipboard alone too; nothing can share empty text.)
for (const c of cases.unchanged) {
  const hasLink = /https?:\/\//i.test(c.in);
  if (c.in !== "") check(c.name, viaShare(c.name, c.in), hasLink ? c.in : "(something else)");
  const r = viaClipboard(c.name, c.in);
  if (r) check(c.name + " (clipboard left alone)", r.clipboardWrites, 0);
}

// 4. Short share links: opened with Expand URL, then checked and cleaned.
for (const c of cases.shortLinks) {
  const opened = [];
  const expand = (url) => { opened.push(url); return c.expandsTo; };
  check(c.name, viaShare(c.name, c.in, expand), c.out);
  check(c.name + " (opened once)", opened.length, 1);
}
{
  // With the setting answered "no", short links are cleaned but never opened.
  const off = JSON.parse(JSON.stringify(shortcut));
  const question = off.WFWorkflowImportQuestions[0];
  off.WFWorkflowActions[question.ActionIndex].WFWorkflowActionParameters[question.ParameterKey] = "no";
  let opened = 0;
  const r = simulate(off, { input: "https://pin.it/4AbCdEfGh?utm_source=share", expand: () => { opened++; return null; } });
  check("setting off: short link cleaned but not opened", r.clipboard, "https://pin.it/4AbCdEfGh");
  check("setting off: nothing opened", opened, 0);
}
{
  let opened = 0;
  const r = run("ordinary links aren't opened", {
    input: cases.cleans.map((c) => c.in).join("\n"), expand: () => { opened++; return null; }
  });
  if (r) check("ordinary links are never opened", opened, 0);
}

// 5. The same answers as the Mac engine, for links inside ordinary text.
const links = cases.cleans.map((c) => c.in).concat(cases.unchanged.map((c) => c.in).filter((t) => /^https?:\/\/\S+$/.test(t)));
const wrappers = [
  (l) => `see ${l}.`, (l) => `(${l})`, (l) => `${l}, and more`, (l) => `“${l}”`, (l) => `[${l}]`,
  (l) => `${l}?!`, (l) => `<${l}>`, (l) => `link:${l}\n\nnext line`, (l) => `(see ${l}).`
];
let compared = 0;
for (const l of links) {
  for (const wrap of wrappers) {
    const text = wrap(l);
    const expected = engine.scrubText(text).text;
    check(`same as the Mac engine: ${JSON.stringify(text)}`, viaShare(text, text), expected);
    compared++;
  }
}
const together = links.join(" ") + "\n" + links.slice(0, 5).join("\n");
check("many links in one text, same as the Mac engine", viaShare("many links", together), engine.scrubText(together).text);
console.log(`Compared ${compared + 1} mixed texts with the Mac engine.`);

// 6. Messages and limits.
{
  const r = viaClipboard("no links", "just some words");
  if (r) check("no links: says so", r.notifications.join(), "No links to clean.");
  const huge = "https://youtu.be/dQw4w9WgXcQ?si=abc ".repeat(3000);
  const big = viaClipboard("huge clipboard", huge);
  if (big) check("huge clipboard left alone", big.clipboardWrites, 0);
  const done = viaClipboard("cleaned", "https://youtu.be/dQw4w9WgXcQ?si=abc");
  if (done) check("cleaned: says so", done.notifications.join(), "Cleaned and copied.");
  const shared = run("shared", { input: "https://youtu.be/dQw4w9WgXcQ?si=abc", clipboard: "(something else)" });
  if (shared) check("shared: opens the share sheet with the clean link", JSON.stringify(shared.shared), JSON.stringify(["https://youtu.be/dQw4w9WgXcQ"]));
  if (shared) check("shared: no banner on top of the share sheet", shared.notifications.length, 0);
  const sharedClean = run("shared clean link", { input: "https://example.com/page", clipboard: "(something else)" });
  if (sharedClean) check("shared clean link: still opens the share sheet", JSON.stringify(sharedClean.shared), JSON.stringify(["https://example.com/page"]));
  const sharedWords = run("shared words", { input: "just some words", clipboard: "(something else)" });
  if (sharedWords) check("shared text with no link: no share sheet", sharedWords.shared.length, 0);
  if (done) check("from the clipboard: no share sheet", done.shared.length, 0);
}

{
  const one = run("steps for one link", { input: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=a1b2c3d4e5f64a7b" });
  const plain = run("steps for a clean link", { input: "https://example.com/page" });
  if (one && plain) console.log(`Actions run: ${one.steps} for one Spotify link, ${plain.steps} for an already clean link, ${mostSteps} at most (a text with ${links.length + 5} links).`);
}
if (regexLog) {
  // Also every pattern the Shortcut could ever run, used or not by these tests.
  const { data, regexes, paramPattern } = build();
  const patterns = Object.values(regexes);
  for (const key of Object.keys(data)) {
    if (/^[uxdw]\d+$/.test(key) || key === "short" || key === "reject") patterns.push(data[key]);
    if (/^r\d+$/.test(key)) {
      patterns.push(paramPattern.PARAM_BEFORE_QUERY + data[key] + paramPattern.PARAM_AFTER);
      patterns.push(paramPattern.PARAM_BEFORE_FRAGMENT + data[key] + paramPattern.PARAM_AFTER);
    }
  }
  fs.writeFileSync(process.argv[logAt + 1], JSON.stringify({ patterns, runs: regexLog }));
  console.log(`Wrote ${regexLog.length} regex runs to ${process.argv[logAt + 1]}`);
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
