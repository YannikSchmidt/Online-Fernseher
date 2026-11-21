'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseXmltv, parseXmltvTime, buildEpg, pruneOld, shorten } = require('../tools/build-epg');
const { validate, readEpgIds } = require('../tools/validate-channels');

const ROOT = path.join(__dirname, '..');

test('XMLTV-Zeiten mit Zeitzone werden richtig umgerechnet', () => {
  assert.equal(parseXmltvTime('20261121201500 +0100'), Date.UTC(2026, 10, 21, 19, 15, 0) / 1000);
  assert.equal(parseXmltvTime('20260701201500 +0200'), Date.UTC(2026, 6, 1, 18, 15, 0) / 1000);
  assert.equal(parseXmltvTime('20261121191500'), Date.UTC(2026, 10, 21, 19, 15, 0) / 1000);
  assert.ok(isNaN(parseXmltvTime('kaputt')));
});

test('XMLTV wird gelesen, deutsch bevorzugt, Sonderzeichen dekodiert', () => {
  const xml = `<?xml version="1.0"?><tv>
    <channel id="DasErste.de"><display-name>Das Erste</display-name></channel>
    <programme start="20261121200000 +0100" stop="20261121201500 +0100" channel="DasErste.de">
      <title lang="en">News</title><title lang="de">Tagesschau</title>
      <desc lang="de">Nachrichten &amp; Wetter &#252;ber Deutschland</desc>
    </programme>
    <programme channel="DasErste.de" start="20261121201500 +0100" stop="20261121214500 +0100">
      <title><![CDATA[Tatort]]></title><sub-title lang="de">Folge 1234</sub-title>
    </programme>
  </tv>`;
  const list = parseXmltv(xml);
  assert.equal(list.length, 2);
  assert.equal(list[0].title, 'Tagesschau');
  assert.equal(list[0].desc, 'Nachrichten & Wetter über Deutschland');
  assert.equal(list[1].title, 'Tatort');
  assert.equal(list[1].subtitle, 'Folge 1234');
});

test('EPG wird auf das Zeitfenster gekürzt, Überlappungen bereinigt, nur gewünschte Sender', () => {
  const now = Date.UTC(2026, 10, 21, 19, 0, 0);
  const t = now / 1000;
  const progs = [
    { channel: 'A.de', start: t - 86400, stop: t - 80000, title: 'Gestern', subtitle: '', desc: '' },
    { channel: 'A.de', start: t - 600, stop: t + 1200, title: 'Jetzt', subtitle: '', desc: 'x'.repeat(1000) },
    { channel: 'A.de', start: t + 900, stop: t + 3600, title: 'Danach', subtitle: '', desc: '' },
    { channel: 'A.de', start: t + 900, stop: t + 3600, title: 'Doppelt', subtitle: '', desc: '' },
    { channel: 'A.de', start: t + 3600, stop: NaN, title: 'Ohne Ende', subtitle: '', desc: '' },
    { channel: 'B.de', start: t, stop: t + 60, title: 'Fremd', subtitle: '', desc: '' }
  ];
  const { epg, count } = buildEpg(progs, { now, hours: 48, wanted: new Set(['ade']) });
  assert.equal(count, 3);
  assert.deepEqual(Object.keys(epg.channels), ['A.de']);
  const rows = epg.channels['A.de'];
  assert.equal(rows[0][2], 'Jetzt');
  assert.equal(rows[0][1], t + 900, 'Überlappung abgeschnitten');
  assert.ok(rows[0][4].length < 420, 'Beschreibung gekürzt');
  assert.equal(rows[1][2], 'Danach');
  assert.equal(rows[2][1], t + 7200, 'fehlendes Ende = +1 Stunde');
});

test('alte EPG-Datei wird um Vergangenes bereinigt', () => {
  const now = Date.now();
  const t = Math.floor(now / 1000);
  const { count } = pruneOld({ generated: 1, channels: { X: [[t - 90000, t - 86000, 'alt'], [t, t + 60, 'neu']] } }, now);
  assert.equal(count, 1);
});

test('shorten kürzt an Wortgrenzen', () => {
  assert.equal(shorten('eins zwei drei vier', 12), 'eins zwei …');
  assert.equal(shorten('kurz', 12), 'kurz');
});

test('mitgelieferte Senderliste ist gültig und jede EPG-Kennung ist dem Grabber bekannt', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'channels.json'), 'utf8'));
  const epgIds = readEpgIds(path.join(ROOT, 'tools', 'epg', 'channels.xml'));
  const { errors, warnings } = validate(data, { epgIds });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  for (const ch of data.channels) {
    for (const s of ch.streams) assert.match(s, /^https:\/\//, `${ch.name}: nur https-Adressen`);
  }
});

test('Prüfer erkennt doppelte Plätze und fehlende Adressen', () => {
  const { errors } = validate({ channels: [
    { number: 1, name: 'A', streams: ['https://a/x.m3u8'] },
    { number: 1, name: 'B', streams: ['https://b/x.m3u8'] },
    { number: 2, name: 'C', streams: [] }
  ] });
  assert.equal(errors.length, 2);
});
