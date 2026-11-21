#!/usr/bin/env node
/* Erzeugt die PNG-Symbole in app/icons aus tools/icon/icon.svg (braucht Playwright). */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SIZES = [512, 400, 256, 192, 96];

(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const out = path.join(__dirname, '..', '..', 'app', 'icons');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const size of SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: path.join(out, `icon-${size}.png`), omitBackground: true });
    await page.close();
  }
  fs.copyFileSync(path.join(__dirname, 'icon.svg'), path.join(out, 'icon.svg'));
  await browser.close();
  console.log('Symbole erzeugt in', out);
})();
