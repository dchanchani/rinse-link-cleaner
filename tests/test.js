// Runs every case in cases.json through the cleaning engine.
// Usage: node tests/test.js   (also works with bun, which uses the same JavaScript engine as the Mac app)
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const { create } = require(path.join(root, "core/scrub.js"));
const engine = create(read("core/rules/clearurls.json"), read("core/rules/extra.json"), read("core/rules/short-links.json"));
const cases = JSON.parse(read("tests/cases.json"));

let failures = 0;
let passes = 0;
function check(name, actual, expected) {
  if (actual === expected) { passes++; return; }
  failures++;
  console.log(`FAIL  ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
}

// 1. Every rule loaded in this JavaScript engine.
check("all rules load", engine.brokenRules.join(", "), "");
console.log(`Loaded rules for ${engine.siteCount} sites.`);

// 2. Links that get cleaned. Cleaning twice must change nothing more.
for (const c of cases.cleans) {
  const once = engine.scrubText(c.in).text;
  check(c.name, once, c.out);
  check(c.name + " (cleaning again changes nothing)", engine.scrubText(once).text, once);
}

// 3. Links that must stay exactly as copied.
for (const c of cases.unchanged) {
  const r = engine.scrubText(c.in);
  check(c.name, r.text, c.in);
  check(c.name + " (not reported as changed)", r.changed, false);
}

// 4. Short share links: flagged first, then cleaned with whatever the app found.
for (const c of cases.shortLinks) {
  const first = engine.scrubText(c.in);
  const flagged = first.links.filter((l) => l.needsExpansion).map((l) => l.after);
  check(c.name + " (flagged for opening)", flagged.length, 1);
  const found = {};
  if (c.expandsTo !== null) found[flagged[0]] = c.expandsTo;
  const second = engine.scrubText(c.in, found);
  check(c.name, second.text, c.out);
}

// 5. The string-in, string-out bridge the apps use.
const viaJSON = JSON.parse(engine.scrubTextJSON("https://youtu.be/dQw4w9WgXcQ?si=abc", null));
check("JSON bridge", viaJSON.text, "https://youtu.be/dQw4w9WgXcQ");
check("JSON bridge lists the link", viaJSON.links.length, 1);

// 6. Safety: a rule that would change which website a link points to is ignored.
const hostile = create(
  { providers: { bad: { urlPattern: ".*", rules: [], rawRules: ["news\\.examp"] } } }, {}, {});
check("a rule can't change the website", hostile.cleanUrl("https://news.example.com/story?id=1"), "https://news.example.com/story?id=1");
const fine = create(
  { providers: { ok: { urlPattern: ".*", rules: [], rawRules: ["\\/ref=[^/?]*"] } } }, {}, {});
check("a rule can still cut tracking from the path", fine.cleanUrl("https://shop.example.com/item/ref=abc?x=1"), "https://shop.example.com/item?x=1");

// 7. Size limits: huge clipboards are left alone; a big but normal one is fast.
const huge = "https://youtu.be/dQw4w9WgXcQ?si=abc ".repeat(4000);
check("huge clipboard left alone", engine.scrubText(huge).text, huge);
const many = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc\n".repeat(500);
const started = Date.now();
const manyOut = engine.scrubText(many).text;
const ms = Date.now() - started;
check("500 links cleaned", manyOut, "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT\n".repeat(500));
check(`500 links in under a second (took ${ms} ms)`, ms < 1000, true);

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
