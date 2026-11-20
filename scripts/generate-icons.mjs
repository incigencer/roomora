// Regenerates Roomora's raster app icons from the brand mark: `node scripts/generate-icons.mjs`
//   src/app/icon.svg        (source, used directly by modern browsers)
//   src/app/favicon.ico     16/32/48 px (legacy browsers, /favicon.ico requests)
//   src/app/apple-icon.png  180 px, opaque (iOS home screen)
// Renders with Playwright's Chrome, so it needs a local Chrome install (dev only).
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const source = readFileSync("src/app/icon.svg", "utf8");

// At 16 px the window bars and sun turn to mush: use a bolder, simplified mark.
const small = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#7464C4"/>
  <path d="M17 54V31a15 15 0 0 1 30 0v23z" fill="#FAF8F5"/>
</svg>`;

// iOS applies its own rounded mask and dislikes transparency: full-bleed background.
const apple = source.replace('rx="16"', 'rx="0"');

const browser = await chromium.launch({ channel: process.env.ICON_CHANNEL ?? "chrome" });
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function render(svg, size, transparent = true) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  return page.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
}

/** Packs PNG images into a .ico container (PNG-compressed entries, supported by all modern browsers). */
function toIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); // palette
    e.writeUInt8(0, 3); // reserved
    e.writeUInt16LE(1, 4); // color planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

const ico = toIco([
  { size: 16, png: await render(small, 16) },
  { size: 32, png: await render(source, 32) },
  { size: 48, png: await render(source, 48) },
]);
writeFileSync("src/app/favicon.ico", ico);
writeFileSync("src/app/apple-icon.png", await render(apple, 180, false));
await browser.close();
console.log(`favicon.ico (${ico.length} bytes) and apple-icon.png written.`);
