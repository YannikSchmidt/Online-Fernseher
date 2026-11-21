#!/usr/bin/env node
/*
 * Erzeugt die Bildschirmfotos für die Dokumentation (docs/bilder/).
 * Echte Senderliste, aber Testbild statt echter Streams und Beispiel-Programmdaten.
 *   node tests/helpers/make-screenshots.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { startServer } = require('./server');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'bilder');

(async () => {
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-docs-'));
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'channels.json'), 'utf8'));
  list.settings.epgUrl = '/test/epg.json';
  list.settings.infoBarSeconds = 60;
  list.channels.forEach((c, i) => { c.streams = ['/live/c' + i + '/index.m3u8']; });
  fs.writeFileSync(path.join(testDir, 'channels.json'), JSON.stringify(list));

  const now = new Date();
  now.setMinutes(now.getMinutes() < 30 ? 0 : 30, 0, 0);
  const t = Math.floor(now.getTime() / 1000) - 1800;
  const m = 60;
  const epg = { generated: Date.now(), channels: {
    'DasErste.de': [
      [t, t + 15 * m, 'Tagesschau', '', 'Die wichtigsten Nachrichten des Tages.'],
      [t + 15 * m, t + 105 * m, 'Tatort', 'Schattenland', 'Ein Toter am Hafen, eine verschwundene Zeugin und eine Spur, die weit in die Vergangenheit führt. Die Kommissare stehen vor einem Rätsel.'],
      [t + 105 * m, t + 135 * m, 'Tagesthemen', '', ''],
      [t + 135 * m, t + 195 * m, 'Hart aber fair', '', ''],
      [t + 195 * m, t + 225 * m, 'Nachtmagazin', '', '']
    ],
    'ZDF.de': [[t, t + 30 * m, 'heute', '', ''], [t + 30 * m, t + 120 * m, 'Der Bergdoktor', 'Neue Wege', ''], [t + 120 * m, t + 150 * m, 'heute journal', '', '']],
    'WDRFernsehen.de': [[t, t + 30 * m, 'Lokalzeit', '', ''], [t + 30 * m, t + 75 * m, 'Wunderschön!', 'Eifel', '']],
    'arte.de': [[t, t + 60 * m, 'Die Alpen von oben', '', ''], [t + 60 * m, t + 150 * m, 'Spielfilm: Das Leben der Anderen', '', '']],
    '3sat.de': [[t, t + 45 * m, 'Kulturzeit', '', '']],
    'phoenix.de': [[t, t + 60 * m, 'phoenix runde', '', '']],
    'ZDFneo.de': [[t, t + 50 * m, 'Wilsberg', '', '']],
    'ZDFinfo.de': [[t, t + 45 * m, 'Terra X: Geschichte', '', '']],
    'tagesschau24.de': [[t, t + 30 * m, 'tagesschau24', '', '']]
  } };
  fs.writeFileSync(path.join(testDir, 'epg.json'), JSON.stringify(epg));

  const server = await startServer({ appDir: path.join(ROOT, 'app'), testDir, segDir: path.join(os.tmpdir(), 'ofs-test-segments') });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(server.base + '/app/index.html?liste=/test/channels.json&sender=1');
  await page.waitForFunction(() => window.OFS.app.player.state === 'playing', null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'infoleiste.png') });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'senderliste.png') });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('r');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'hilfe.png') });
  await browser.close();
  await server.close();
  console.log('Bilder in', OUT);
})();
