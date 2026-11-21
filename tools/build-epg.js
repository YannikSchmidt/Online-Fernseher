#!/usr/bin/env node
/*
 * Erzeugt app/epg/epg.json aus einer oder mehreren XMLTV-Dateien.
 *
 *   node tools/build-epg.js --input build/guide.xml --output app/epg/epg.json \
 *        --channels app/channels.json --hours 48 [--fallback https://.../epg/epg.json]
 *
 * --input     XMLTV-Datei oder -Adresse (.xml oder .xml.gz), mehrfach möglich
 * --channels  nur Sender übernehmen, die in dieser Senderliste unter "epg" stehen
 * --hours     wie weit in die Zukunft (Standard 48 Stunden)
 * --fallback  bisherige epg.json (Datei oder Adresse); wird benutzt, wenn die neuen
 *             Daten leer sind, damit der Fernseher nicht plötzlich ohne Programm dasteht
 *
 * Keine externen Abhängigkeiten – läuft mit Node.js ab Version 18.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DESC_MAX = 400;

function parseArgs(argv) {
  const args = { input: [], output: 'app/epg/epg.json', channels: '', hours: 48, fallback: '' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--input' || a === '-i') args.input.push(next());
    else if (a === '--output' || a === '-o') args.output = next();
    else if (a === '--channels' || a === '-c') args.channels = next();
    else if (a === '--hours') args.hours = parseFloat(next());
    else if (a === '--fallback') args.fallback = next();
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error('Unbekannte Option: ' + a);
  }
  return args;
}

async function readSource(src) {
  let buf;
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { redirect: 'follow' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' für ' + src);
    buf = Buffer.from(await res.arrayBuffer());
  } else {
    buf = fs.readFileSync(src);
  }
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  return buf.toString('utf8');
}

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(attrs, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"').exec(attrs) ||
    new RegExp('\\b' + name + "\\s*=\\s*'([^']*)'").exec(attrs);
  return m ? decodeEntities(m[1]) : '';
}

/** "20261121201500 +0100" -> Sekunden seit 1970 (UTC) */
function parseXmltvTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\s*([+-]\d{2}):?(\d{2})?)?/.exec(String(s).trim());
  if (!m) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  let offsetMin = 0;
  if (m[7]) {
    const sign = m[7][0] === '-' ? -1 : 1;
    offsetMin = sign * (Math.abs(parseInt(m[7], 10)) * 60 + parseInt(m[8] || '0', 10));
  }
  return Math.round((utc - offsetMin * 60000) / 1000);
}

/** Bevorzugt deutschsprachige Elemente (<title lang="de">). */
function childText(body, tag) {
  const re = new RegExp('<' + tag + '\\b([^>]*)>([\\s\\S]*?)</' + tag + '>', 'g');
  let first = '';
  let m;
  while ((m = re.exec(body)) !== null) {
    const text = decodeEntities(m[2]).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/lang\s*=\s*["']de/i.test(m[1])) return text;
    if (!first) first = text;
  }
  return first;
}

function shorten(text, max) {
  if (!text || text.length <= max) return text || '';
  const cut = text.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '') + ' …';
}

function normKey(id) {
  return String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function baseKey(id) {
  return normKey(String(id || '').replace(/@.*$/, ''));
}

/** Liest alle Sendungen einer XMLTV-Datei. */
function parseXmltv(xml) {
  const out = [];
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const start = parseXmltvTime(attr(attrs, 'start'));
    const stop = parseXmltvTime(attr(attrs, 'stop'));
    const channel = attr(attrs, 'channel');
    const title = childText(body, 'title');
    if (!channel || !title || isNaN(start)) continue;
    out.push({
      channel,
      start,
      stop: isNaN(stop) ? NaN : stop,
      title,
      subtitle: childText(body, 'sub-title'),
      desc: childText(body, 'desc')
    });
  }
  return out;
}

function wantedIds(channelsFile) {
  if (!channelsFile) return null;
  const data = JSON.parse(fs.readFileSync(channelsFile, 'utf8'));
  const set = new Set();
  for (const ch of data.channels || []) {
    const ids = Array.isArray(ch.epg) ? ch.epg : (ch.epg ? [ch.epg] : []);
    for (const id of ids) {
      set.add(normKey(id));
      set.add(baseKey(id));
    }
  }
  return set;
}

/** Baut die kompakte Struktur für den Fernseher. */
function buildEpg(programmes, opts) {
  const nowSec = Math.floor((opts.now || Date.now()) / 1000);
  const from = nowSec - 3 * 3600;
  const to = nowSec + opts.hours * 3600;
  const byChannel = new Map();
  for (const p of programmes) {
    if (opts.wanted && !opts.wanted.has(normKey(p.channel)) && !opts.wanted.has(baseKey(p.channel))) continue;
    if (!byChannel.has(p.channel)) byChannel.set(p.channel, []);
    byChannel.get(p.channel).push(p);
  }
  const channels = {};
  let count = 0;
  for (const [id, list] of byChannel) {
    list.sort((a, b) => a.start - b.start);
    const rows = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      // Ende fehlt -> Beginn der nächsten Sendung
      let stop = p.stop;
      if (isNaN(stop) || stop <= p.start) stop = list[i + 1] ? list[i + 1].start : p.start + 3600;
      if (stop <= from || p.start >= to) continue;
      // Doppelte Einträge (gleiche Startzeit) überspringen
      if (rows.length && rows[rows.length - 1][0] === p.start) continue;
      // Überlappung mit der vorherigen Sendung abschneiden
      if (rows.length && rows[rows.length - 1][1] > p.start) rows[rows.length - 1][1] = p.start;
      rows.push([p.start, stop, p.title, p.subtitle || '', shorten(p.desc, DESC_MAX)]);
    }
    if (rows.length) {
      channels[id] = rows;
      count += rows.length;
    }
  }
  return { epg: { generated: opts.now || Date.now(), channels }, count };
}

/** Entfernt Vergangenes aus einer alten epg.json. */
function pruneOld(epg, nowMs) {
  const nowSec = Math.floor(nowMs / 1000);
  let count = 0;
  const channels = {};
  for (const id of Object.keys(epg.channels || {})) {
    const rows = epg.channels[id].filter((r) => r[1] > nowSec - 3 * 3600);
    if (rows.length) {
      channels[id] = rows;
      count += rows.length;
    }
  }
  return { epg: { generated: epg.generated || 0, channels }, count };
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || !args.input.length && !args.fallback) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 17).join('\n'));
    process.exit(args.help ? 0 : 1);
  }
  const wanted = wantedIds(args.channels);
  let programmes = [];
  for (const src of args.input) {
    try {
      const xml = await readSource(src);
      const list = parseXmltv(xml);
      console.log(`${src}: ${list.length} Sendungen gelesen`);
      programmes = programmes.concat(list);
    } catch (e) {
      console.error(`${src}: nicht lesbar – ${e.message}`);
    }
  }

  let result = buildEpg(programmes, { hours: args.hours, wanted });

  if (result.count === 0 && args.fallback) {
    console.warn('Keine neuen Programmdaten – verwende bisherige Datei:', args.fallback);
    try {
      const old = JSON.parse(await readSource(args.fallback));
      result = pruneOld(old, Date.now());
    } catch (e) {
      console.error('Bisherige Datei nicht lesbar:', e.message);
    }
  }

  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, JSON.stringify(result.epg));
  const size = fs.statSync(args.output).size;
  const channelCount = Object.keys(result.epg.channels).length;
  console.log(`${args.output}: ${channelCount} Sender, ${result.count} Sendungen, ${(size / 1024).toFixed(0)} KB`);
  if (wanted && channelCount) {
    const have = new Set(Object.keys(result.epg.channels).map(normKey));
    const data = JSON.parse(fs.readFileSync(args.channels, 'utf8'));
    const missing = (data.channels || []).filter((ch) => {
      const ids = Array.isArray(ch.epg) ? ch.epg : (ch.epg ? [ch.epg] : []);
      return !ids.some((id) => have.has(normKey(id)));
    }).map((ch) => ch.number + ' ' + ch.name);
    if (missing.length) console.log('Ohne Programmdaten:', missing.join(', '));
  }
  if (result.count === 0) process.exitCode = 2;
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { parseXmltv, parseXmltvTime, buildEpg, pruneOld, decodeEntities, shorten };
