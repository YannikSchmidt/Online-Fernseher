/*
 * Ende-zu-Ende-Test: Die App läuft in einem echten Browser (Chromium) und wird
 * wie mit einer Fernbedienung bedient. Die Sender kommen von einem lokalen
 * Test-Server, der echte HLS-Livestreams (Testbild) ausliefert.
 *
 *   npm test            (alle Tests)
 *   node --test tests/e2e.test.js
 *
 * Voraussetzungen: Playwright mit Chromium, ffmpeg.
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/server');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SCREENSHOT_DIR || '';

let server;
let browser;
let testDir;

function nowSec() { return Math.floor(Date.now() / 1000); }

function writeFixtures(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const channels = {
    version: 'test',
    settings: { epgUrl: '/test/epg.json', infoBarSeconds: 3 },
    channels: [
      { number: 1, id: 'eins', name: 'Test Eins', short: 'EINS', color: '#003a7d', epg: ['Eins.test'], streams: ['/live/a/index.m3u8'] },
      { number: 2, id: 'zwei', name: 'Test Zwei', short: 'ZWEI', epg: ['Zwei.test'], streams: ['/status/404/index.m3u8', '/live/b/index.m3u8'] },
      { number: 3, id: 'drei', name: 'Test Drei', short: 'DREI', streams: ['/status/403/index.m3u8'] },
      { number: 5, id: 'fuenf', name: 'Test Fünf', short: 'FÜNF', streams: ['/switch/f/index.m3u8'] },
      { number: 12, id: 'zwoelf', name: 'Test Zwölf', short: 'ZWÖLF', streams: ['/live/d/index.m3u8'] }
    ]
  };
  fs.writeFileSync(path.join(dir, 'channels.json'), JSON.stringify(channels));
  const t = nowSec();
  const epg = {
    generated: Date.now(),
    channels: {
      'Eins.test': [
        [t - 1800, t + 1800, 'Nachrichten am Abend', 'Mit dem Wetter', 'Aktuelle Meldungen aus aller Welt.'],
        [t + 1800, t + 5400, 'Der große Spielfilm', '', 'Ein Film für die ganze Familie.'],
        [t + 5400, t + 7200, 'Tagesthemen', '', '']
      ],
      'Zwei.test': [
        [t - 600, t + 600, 'Quiz-Sendung', '', '']
      ]
    }
  };
  fs.writeFileSync(path.join(dir, 'epg.json'), JSON.stringify(epg));
}

async function openApp(query) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.base + '/app/index.html?liste=/test/channels.json' + (query || ''));
  return { page, context, errors };
}

function waitPlaying(page, channelName, timeout) {
  return page.waitForFunction((name) => {
    const app = window.OFS && window.OFS.app;
    return app && app.current && app.current.name === name &&
      app.player.state === 'playing' && document.getElementById('video').currentTime > 0;
  }, channelName, { timeout: timeout || 20000 });
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

before(async () => {
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-test-'));
  writeFixtures(testDir);
  server = await startServer({
    appDir: path.join(ROOT, 'app'),
    testDir,
    segDir: path.join(os.tmpdir(), 'ofs-test-segments')
  });
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});

test('startet direkt mit Sender 1 und zeigt die Infoleiste mit Programm', async () => {
  const { page, context, errors } = await openApp();
  await waitPlaying(page, 'Test Eins');
  const info = await page.textContent('#infobar');
  assert.match(info, /Test Eins/);
  assert.match(info, /Nachrichten am Abend/);
  assert.match(info, /Danach: .*Der große Spielfilm/);
  await shot(page, '01-infoleiste');
  // Infoleiste verschwindet von selbst (in der Testliste nach 3 s)
  await page.waitForSelector('#infobar.hidden', { state: 'attached', timeout: 6000 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('▲ schaltet weiter; defekte erste Adresse wird automatisch übersprungen', async () => {
  const { page, context } = await openApp('&sender=1');
  await waitPlaying(page, 'Test Eins');
  await page.keyboard.press('ArrowUp');
  await waitPlaying(page, 'Test Zwei', 25000);
  const diag = await page.evaluate(() => window.OFS.app.player.diagnostics());
  assert.equal(diag.urlInfo, '2/2');
  assert.ok(server.requests.includes('/status/404/index.m3u8'), 'erste Adresse wurde versucht');
  // ▼ zurück auf 1, P+ (PageUp) wieder auf 2
  await page.keyboard.press('ArrowDown');
  await waitPlaying(page, 'Test Eins');
  await context.close();
});

test('schnelles Durchschalten lädt nur den Zielsender', async () => {
  const { page, context } = await openApp('&sender=1');
  await waitPlaying(page, 'Test Eins');
  const before = server.requests.filter((r) => r === '/live/d/index.m3u8').length;
  // 1 -> 12 rückwärts: ▼ springt von 1 ans Ende der Liste (12)
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  // Jetzt steht "Test Drei" in der Infoleiste (12 -> 5 -> 3)
  await page.waitForFunction(() => /Test Drei/.test(document.getElementById('ib-name').textContent));
  await page.waitForFunction(() => window.OFS.app.current.name === 'Test Drei', null, { timeout: 5000 });
  const after = server.requests.filter((r) => r === '/live/d/index.m3u8').length;
  assert.equal(after, before, 'Zwischensender (12) wurde nicht geladen');
  await context.close();
});

test('Direktwahl mit Zifferntasten, unbekannter Platz gibt Hinweis', async () => {
  const { page, context } = await openApp('&sender=1');
  await waitPlaying(page, 'Test Eins');
  await page.keyboard.press('1');
  assert.equal((await page.textContent('#number')).trim(), '1–');
  await page.keyboard.press('2');
  await waitPlaying(page, 'Test Zwölf');
  await page.keyboard.press('4');
  await page.waitForFunction(() => /Platz 4 ist kein Sender/.test(document.getElementById('toast').textContent), null, { timeout: 5000 });
  // Einzelne Ziffer mit OK sofort bestätigen
  await page.keyboard.press('5');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.OFS.app.current.number === 5, null, { timeout: 3000 });
  await context.close();
});

test('ZURÜCK springt zum vorherigen Sender', async () => {
  const { page, context } = await openApp('&sender=12');
  await waitPlaying(page, 'Test Zwölf');
  await page.keyboard.press('1');
  await page.waitForFunction(() => window.OFS.app.current.number === 1, null, { timeout: 5000 });
  await page.keyboard.press('Backspace');
  await page.waitForFunction(() => window.OFS.app.current.number === 12, null, { timeout: 3000 });
  await page.keyboard.press('Backspace');
  await page.waitForFunction(() => window.OFS.app.current.number === 1, null, { timeout: 3000 });
  assert.ok(page.url().indexOf('/app/index.html') !== -1, 'App wurde nicht verlassen');
  await context.close();
});

test('OK öffnet die Senderliste mit Programmvorschau, OK wählt aus', async () => {
  const { page, context } = await openApp('&sender=1');
  await waitPlaying(page, 'Test Eins');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#list:not(.hidden)');
  assert.match(await page.textContent('.row.selected'), /Test Eins/);
  assert.match(await page.textContent('#detail-now'), /Nachrichten am Abend/);
  assert.match(await page.textContent('#detail-upcoming'), /Der große Spielfilm/);
  await shot(page, '02-senderliste');
  await page.keyboard.press('ArrowDown');
  assert.match(await page.textContent('.row.selected'), /Test Zwei/);
  assert.match(await page.textContent('#detail-now'), /Quiz-Sendung/);
  // ZURÜCK schließt ohne umzuschalten
  await page.keyboard.press('Backspace');
  await page.waitForSelector('#list.hidden', { state: 'attached' });
  assert.equal(await page.evaluate(() => window.OFS.app.current.number), 1);
  // Erneut öffnen, zwei runter, OK
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#list.hidden', { state: 'attached' });
  await page.waitForFunction(() => window.OFS.app.current.number === 3, null, { timeout: 3000 });
  await context.close();
});

test('Sender nur mit HTTP 403: verständliche Meldung, App versucht weiter', async () => {
  const { page, context } = await openApp('&sender=3');
  await page.waitForFunction(() => window.OFS.app.player.state === 'failed', null, { timeout: 20000 });
  const text = await page.textContent('#status');
  assert.match(text, /Test Drei ist gerade nicht erreichbar/);
  assert.match(text, /nur in Deutschland/);
  await shot(page, '03-stoerung');
  // Mit ▲ geht es normal weiter
  await page.keyboard.press('ArrowUp');
  await waitPlaying(page, 'Test Fünf', 20000);
  assert.ok(await page.$('#status.hidden'), 'Störungsmeldung ist verschwunden');
  await context.close();
});

test('Ausfall während der Sendung: App erholt sich von selbst', async () => {
  const { page, context } = await openApp('&sender=5');
  await waitPlaying(page, 'Test Fünf');
  server.setDown('f', true);
  await page.waitForFunction(() => {
    const s = window.OFS.app.player.state;
    return s === 'retrying' || s === 'failed' || s === 'buffering';
  }, null, { timeout: 40000 });
  server.setDown('f', false);
  await waitPlaying(page, 'Test Fünf', 60000);
  await context.close();
});

test('rote Taste zeigt Hilfe mit Diagnose, gelbe Taste schaltet Untertitel', async () => {
  const { page, context } = await openApp('&sender=1');
  await waitPlaying(page, 'Test Eins');
  await page.keyboard.press('r');
  await page.waitForSelector('#help:not(.hidden)');
  assert.match(await page.textContent('#help'), /So bedienen Sie den Fernseher/);
  assert.match(await page.textContent('#help-diag'), /Version 1\.0\.0/);
  await shot(page, '04-hilfe');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#help.hidden', { state: 'attached' });

  await page.keyboard.press('y');
  await page.waitForFunction(() => /Untertitel: An/.test(document.getElementById('toast').textContent));
  await page.keyboard.press('y');
  await page.waitForFunction(() => /Untertitel: Aus/.test(document.getElementById('toast').textContent));
  await context.close();
});

test('merkt sich den letzten Sender über einen Neustart hinweg', async () => {
  const { page, context } = await openApp('');
  await waitPlaying(page, 'Test Eins');
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await waitPlaying(page, 'Test Zwölf');
  await page.goto(server.base + '/app/index.html?liste=/test/channels.json');
  await waitPlaying(page, 'Test Zwölf');
  await context.close();
});

test('eingebauter Player (player=native) funktioniert ebenfalls', async () => {
  const { page, context } = await openApp('&sender=1&player=native');
  await waitPlaying(page, 'Test Eins');
  const engine = await page.evaluate(() => window.OFS.app.player.engine);
  assert.equal(engine, 'native');
  await context.close();
});

test('Tonspur: Audiodeskription wird nicht gewählt', async () => {
  const { page, context } = await openApp('&sender=1');
  const idx = await page.evaluate(() => window.OFS.Player.pickAudioTrack([
    { name: 'Audiodeskription', lang: 'de', default: true },
    { name: 'Deutsch', lang: 'de' },
    { name: 'Originalton', lang: 'en' }
  ]));
  assert.equal(idx, 1);
  const idx2 = await page.evaluate(() => window.OFS.Player.pickAudioTrack([
    { name: 'Deutsch (AD)', lang: 'deu', attrs: { CHARACTERISTICS: 'public.accessibility.describes-video' } },
    { name: 'Deutsch', lang: 'deu', default: true }
  ]));
  assert.equal(idx2, 1);
  await context.close();
});

test('ohne Autoplay-Erlaubnis: Bild läuft stumm, OK schaltet den Ton ein', async () => {
  const strict = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
  try {
    const page = await strict.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(server.base + '/app/index.html?liste=/test/channels.json&sender=1');
    await waitPlaying(page, 'Test Eins');
    await page.waitForSelector('#soundhint:not(.hidden)', { timeout: 5000 });
    assert.equal(await page.evaluate(() => document.getElementById('video').muted), true);
    await shot(page, '05-ton-hinweis');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#soundhint.hidden', { state: 'attached', timeout: 3000 });
    assert.equal(await page.evaluate(() => document.getElementById('video').muted), false);
    // Das erste OK hat nur den Ton eingeschaltet, nicht die Senderliste geöffnet
    assert.ok(await page.$('#list.hidden'));
    await page.keyboard.press('Enter');
    await page.waitForSelector('#list:not(.hidden)');
  } finally {
    await strict.close();
  }
});

test('M3U-Playlisten werden als Senderliste verstanden', async () => {
  const { page, context } = await openApp('&sender=1');
  const list = await page.evaluate(() => window.OFS.Channels.parseM3U([
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="DasErste.de" tvg-chno="1",Das Erste (1080p) [Geo-blocked]',
    'https://example.org/erste/de.m3u8',
    '#EXTINF:-1 tvg-id="DasErste.de" tvg-chno="1",Das Erste (1080p) [Geo-blocked]',
    'https://example.org/erste/int.m3u8',
    '#EXTINF:-1 tvg-id="ZDF.de",ZDF',
    'https://example.org/zdf.m3u8'
  ].join('\n'), 'https://example.org/liste.m3u'));
  assert.equal(list.channels.length, 2);
  assert.equal(list.channels[0].name, 'Das Erste');
  assert.equal(list.channels[0].streams.length, 2);
  assert.equal(list.channels[1].number, 2);
  assert.deepEqual(list.channels[1].epg, ['ZDF.de']);
  await context.close();
});
