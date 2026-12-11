#!/usr/bin/env node
// Draws Rinse's icons: a chain link with a water drop tucked in above it.
//
//   node icons/build-icons.js          writes the SVG drawings in icons/
//   node icons/build-icons.js --png    also renders the PNG and ICO files the apps use (needs Playwright)
//   node icons/build-icons.js --check  fails if anything is out of date (used by the automatic checks)
//
// There are two versions of the same shape. Small sizes (the menu bar, and the app icon at
// 16 and 32 points) get thicker lines, wider gaps, and a bigger drop, so they don't blur.
// All sizes are in units of a 1024 x 1024 canvas.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const BLUE = "#1B9AF7"; // the iPhone Shortcut's blue

const BIG = {
  linkLength: 341, linkWidth: 136, overlap: 94, line: 49, gap: 19, // the link
  drop: 84, dropGap: 27, dip: 30,                                    // the drop: radius, cut-out, how far it dips into the link
  right: 45, down: 26, left: 22,                                     // nudges, in the order they were made
};
const SMALL = {
  linkLength: 331, linkWidth: 130, overlap: 90, line: 60, gap: 34,
  drop: 92, dropGap: 34, dip: 24,
  right: 45, down: 26, left: 22,
};

const f = (n) => +n.toFixed(1);

// Apple-style rounded square (smooth corners), 824 wide in the 1024 canvas.
function squircle(x, y, size, n = 5) {
  const pts = [], c = size / 2;
  for (let i = 0; i < 360; i++) {
    const t = (i / 360) * 2 * Math.PI, cos = Math.cos(t), sin = Math.sin(t);
    pts.push(`${f(x + c + c * Math.sign(cos) * Math.abs(cos) ** (2 / n))} ${f(y + c + c * Math.sign(sin) * Math.abs(sin) ** (2 / n))}`);
  }
  return `M${pts.join("L")}Z`;
}

// Water drop: round bottom of radius r centered at (cx, cy), tip straight up.
function dropShape(cx, cy, r) {
  const d = 1.9 * r, tipY = cy - d, a = Math.acos(r / d);
  const px = r * Math.sin(a), py = cy - r * Math.cos(a);
  return { d: `M${f(cx)} ${f(tipY)}L${f(cx + px)} ${f(py)}A${f(r)} ${f(r)} 0 1 1 ${f(cx - px)} ${f(py)}Z`, top: tipY, bottom: cy + r, left: cx - r, right: cx + r };
}

// One drawing. background: a fill for the rounded square, or null for the mark alone.
// viewSize: how much of the canvas to show, centered (the menu bar version is cropped tight).
function draw(s, { id, background, color, viewSize = 1024 }) {
  const shift = (s.linkLength - s.overlap) / 2;            // each link's offset from the center
  const outerLength = 2 * shift + s.linkLength + s.line, outerWidth = s.linkWidth + s.line;
  const half = (outerLength + outerWidth) / (2 * Math.SQRT2); // half the link's square footprint (it's at 45°)

  // Put the drop across from the joint, dipping into the link, then apply the nudges.
  // The link runs along the line y = -x through the center, so the distance from it is |x + y| / √2.
  const fromLine = outerWidth / 2 + s.dropGap + s.drop - s.dip;
  let x = -fromLine / Math.SQRT2 + s.right;
  let y = -fromLine * Math.SQRT2 - x;                       // back to the same distance from the link after moving right
  y += s.down;
  x -= s.left;

  // Center the whole mark (link and drop) on the canvas.
  const d0 = dropShape(x, y, s.drop);
  const cx = 512 - (Math.min(-half, d0.left) + Math.max(half, d0.right)) / 2;
  const cy = 512 - (Math.min(-half, d0.top) + Math.max(half, d0.bottom)) / 2;
  const drop = dropShape(x + cx, y + cy, s.drop);

  // The two links pass over each other once each: a mask cuts a gap in one where the other crosses it.
  const link = (dx, attrs) => `<rect x="${f(-s.linkLength / 2 + dx)}" y="${f(-s.linkWidth / 2)}" width="${s.linkLength}" height="${s.linkWidth}" rx="${s.linkWidth / 2}" fill="none" ${attrs}/>`;
  const all = `x="-2000" y="-2000" width="4000" height="4000"`;
  const cut = (name, dx, lowerHalf) => `<mask id="${id}-${name}" maskUnits="userSpaceOnUse" ${all}><rect ${all} fill="#fff"/>` +
    `<clipPath id="${id}-${name}-half"><rect x="-2000" y="${lowerHalf ? 0 : -2000}" width="4000" height="2000"/></clipPath>` +
    `<g clip-path="url(#${id}-${name}-half)">${link(dx, `stroke="#000" stroke-width="${s.line + 2 * s.gap}"`)}</g></mask>`;
  const view = `${f(512 - viewSize / 2)} ${f(512 - viewSize / 2)} ${viewSize} ${viewSize}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">` +
    `<defs>${cut("a", shift, true)}${cut("b", -shift, false)}` +
    `<mask id="${id}-drop" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/>` +
    `<path d="${drop.d}" stroke="#000" stroke-width="${2 * s.dropGap}" stroke-linejoin="round"/></mask></defs>` +
    (background ? `<path d="${squircle(100, 100, 824)}" fill="${background}"/>` : "") +
    `<g mask="url(#${id}-drop)"><g transform="translate(${f(cx)} ${f(cy)}) rotate(-45)">` +
    `<g mask="url(#${id}-a)">${link(-shift, `stroke="${color}" stroke-width="${s.line}"`)}</g>` +
    `<g mask="url(#${id}-b)">${link(shift, `stroke="${color}" stroke-width="${s.line}"`)}</g></g></g>` +
    `<path d="${drop.d}" fill="${color}"/></svg>\n`;
}

const SVGS = {
  "icons/rinse-icon.svg": draw(BIG, { id: "big", background: BLUE, color: "#fff" }),
  "icons/rinse-icon-small.svg": draw(SMALL, { id: "small", background: BLUE, color: "#fff" }),
  // The mark fills about 16 of the menu bar icon's 18 points, like other menu bar icons.
  // It's black; macOS recolors it to match the menu bar.
  "icons/menu-bar.svg": draw(SMALL, { id: "menu", background: null, color: "#000", viewSize: 654 }),
  // Shown for a moment after a clean, on Windows (the Mac uses Apple's own checkmark).
  "icons/cleaned.svg": checkmark(),
  // Android's app icon is the white mark on a blue background that Android shapes itself.
  // The mark stays inside the middle 61% that every phone shows.
  "icons/android-foreground.svg": draw(BIG, { id: "android", background: null, color: "#fff", viewSize: 1360 }),
};

// A checkmark in a circle, drawn with the small version's line width, framed like menu-bar.svg.
function checkmark() {
  const line = SMALL.line;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="185 185 654 654">` +
    `<circle cx="512" cy="512" r="${300 - line / 2}" fill="none" stroke="#000" stroke-width="${line}"/>` +
    `<path d="M392 520L474 600L636 432" fill="none" stroke="#000" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`;
}

// The PNGs macOS needs, and which drawing each comes from. App icon sizes are in points;
// "@2x" files are for Retina screens. 16 and 32 point sizes use the small version.
const PNGS = [];
for (const pt of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    PNGS.push({ file: `mac/Resources/AppIcon.iconset/icon_${pt}x${pt}${scale === 2 ? "@2x" : ""}.png`, svg: pt <= 32 ? "icons/rinse-icon-small.svg" : "icons/rinse-icon.svg", px: pt * scale });
  }
}
PNGS.push({ file: "mac/Resources/MenuBarIcon.png", svg: "icons/menu-bar.svg", px: 18 });
PNGS.push({ file: "mac/Resources/MenuBarIcon@2x.png", svg: "icons/menu-bar.svg", px: 36 });
// Android: one large size of each, which phones scale down.
PNGS.push({ file: "android/src/main/res/mipmap-xxxhdpi/ic_launcher.png", svg: "icons/rinse-icon.svg", px: 192 });
PNGS.push({ file: "android/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png", svg: "icons/android-foreground.svg", px: 432 });

// Windows icons (.ico files hold several sizes). Taskbar icons come in black and white to match
// the taskbar, dimmed for when Rinse is off. Sizes cover screens scaled 100% to 250%.
const TRAY = [16, 20, 24, 32, 40];
const ICOS = [
  { file: "windows/Resources/Rinse.ico", frames: [
    ...[16, 20, 24, 32].map((px) => ({ svg: "icons/rinse-icon-small.svg", px })),
    ...[40, 48, 64, 256].map((px) => ({ svg: "icons/rinse-icon.svg", px })),
  ] },
];
for (const [name, svg] of [["tray", "icons/menu-bar.svg"], ["cleaned", "icons/cleaned.svg"]]) {
  for (const white of [false, true]) {
    const shade = white ? "white" : "black";
    ICOS.push({ file: `windows/Resources/${name}-${shade}.ico`, frames: TRAY.map((px) => ({ svg, px, white })) });
    if (name === "tray") ICOS.push({ file: `windows/Resources/tray-off-${shade}.ico`, frames: TRAY.map((px) => ({ svg, px, white, alpha: 0.45 })) });
  }
}
const STAMP = "icons/made-from.txt"; // which drawings the PNG and ICO files were rendered from

function stamp() {
  return Object.keys(SVGS).map((p) => `${crypto.createHash("sha256").update(SVGS[p]).digest("hex")}  ${p}`).join("\n") + "\n";
}
function pngSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString("latin1", 1, 4) !== "PNG") throw new Error(`${file} isn't a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
function icoSizes(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt16LE(0) !== 0 || b.readUInt16LE(2) !== 1) throw new Error(`${file} isn't an ICO`);
  return Array.from({ length: b.readUInt16LE(4) }, (_, i) => b[6 + 16 * i] || 256);
}

// Reads the RGBA pixels of a PNG (8 bits per channel, as the browser makes them).
function decodePng(buf) {
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20), depth = buf[24], type = buf[25];
  if (depth !== 8 || (type !== 6 && type !== 2)) throw new Error(`unexpected PNG type ${type}/${depth}`);
  const channels = type === 6 ? 4 : 3;
  const chunks = [];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at), kind = buf.toString("latin1", at + 4, at + 8);
    if (kind === "IDAT") chunks.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const stride = width * channels, out = Buffer.alloc(width * height * 4), prev = Buffer.alloc(stride), row = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0, b = prev[x], c = x >= channels ? prev[x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      row[x] = (line[x] + predict) & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      out[o] = row[x * channels]; out[o + 1] = row[x * channels + 1]; out[o + 2] = row[x * channels + 2];
      out[o + 3] = channels === 4 ? row[x * channels + 3] : 255;
    }
    row.copy(prev);
  }
  return { width, height, rgba: out };
}

// An ICO frame in the classic bitmap form every version of Windows reads (32-bit with transparency).
function icoBitmap({ width, height, rgba }) {
  const maskStride = Math.ceil(width / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(width, 4); header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  header.writeUInt32LE(width * height * 4 + maskStride * height, 20);
  const pixels = Buffer.alloc(width * height * 4), mask = Buffer.alloc(maskStride * height);
  for (let y = 0; y < height; y++) {
    const row = height - 1 - y; // bottom row first
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, o = (row * width + x) * 4;
      pixels[o] = rgba[i + 2]; pixels[o + 1] = rgba[i + 1]; pixels[o + 2] = rgba[i]; pixels[o + 3] = rgba[i + 3];
      if (rgba[i + 3] === 0) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

function ico(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach(({ px, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = px >= 256 ? 0 : px; head[e + 1] = px >= 256 ? 0 : px;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...frames.map((f) => f.data)]);
}

async function renderPngs() {
  let chromium;
  try { ({ chromium } = require("playwright")); } catch {
    console.error("Rendering the PNGs needs Playwright: npm install playwright, then run this again.");
    process.exit(1);
  }
  const browser = await chromium.launch();
  const render = async (svg, px) => {
    const page = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
    const src = "data:image/svg+xml;base64," + Buffer.from(SVGS[svg]).toString("base64");
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${src}" width="${px}" height="${px}" style="display:block"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    const png = await page.screenshot({ omitBackground: true });
    await page.close();
    return png;
  };
  for (const { file, svg, px } of PNGS) {
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), await render(svg, px));
  }
  for (const { file, frames } of ICOS) {
    const out = [];
    for (const { svg, px, white, alpha = 1 } of frames) {
      const png = await render(svg, px);
      if (px >= 256) { out.push({ px, data: png }); continue; } // big sizes stay PNG inside the ICO
      const image = decodePng(png);
      for (let i = 0; i < image.rgba.length; i += 4) {
        if (white) image.rgba[i] = image.rgba[i + 1] = image.rgba[i + 2] = 255;
        image.rgba[i + 3] = Math.round(image.rgba[i + 3] * alpha);
      }
      out.push({ px, data: icoBitmap(image) });
    }
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), ico(out));
  }
  await browser.close();
  fs.writeFileSync(path.join(ROOT, STAMP), stamp());
}

async function main() {
  const check = process.argv.includes("--check");
  const problems = [];
  for (const [p, text] of Object.entries(SVGS)) {
    const full = path.join(ROOT, p);
    if (check) {
      if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== text) problems.push(`${p} is out of date`);
    } else fs.writeFileSync(full, text);
  }
  if (process.argv.includes("--png")) await renderPngs();
  if (check) {
    const stampFile = path.join(ROOT, STAMP);
    if (!fs.existsSync(stampFile) || fs.readFileSync(stampFile, "utf8") !== stamp()) problems.push("the PNGs weren't rendered from the current drawings");
    for (const { file, px } of PNGS) {
      const full = path.join(ROOT, file);
      if (!fs.existsSync(full)) { problems.push(`${file} is missing`); continue; }
      const [w, h] = pngSize(full);
      if (w !== px || h !== px) problems.push(`${file} is ${w}x${h}, should be ${px}x${px}`);
    }
    for (const { file, frames } of ICOS) {
      const full = path.join(ROOT, file);
      if (!fs.existsSync(full)) { problems.push(`${file} is missing`); continue; }
      const want = frames.map((fr) => fr.px).join(","), have = icoSizes(full).join(",");
      if (want !== have) problems.push(`${file} has sizes ${have}, should be ${want}`);
    }
    if (problems.length) {
      console.error(problems.map((p) => "✗ " + p).join("\n") + "\nRun: node icons/build-icons.js --png");
      process.exit(1);
    }
    console.log(`Icons are up to date (${Object.keys(SVGS).length} drawings, ${PNGS.length} PNGs, ${ICOS.length} ICOs).`);
  } else {
    console.log(`Wrote ${Object.keys(SVGS).length} drawings${process.argv.includes("--png") ? `, ${PNGS.length} PNGs, and ${ICOS.length} ICOs` : ""}.`);
  }
}
main();
