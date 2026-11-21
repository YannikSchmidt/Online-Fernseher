#!/usr/bin/env node
/*
 * Prüft eine Senderliste auf Fehler, bevor sie auf den Fernseher kommt.
 *
 *   node tools/validate-channels.js [app/channels.json]
 *
 * Fehler (Abbruch): ungültiges JSON, fehlende Pflichtfelder, doppelte Senderplätze/IDs.
 * Warnungen: http-Adressen (werden von einer https-Seite blockiert), fehlende EPG-Zuordnung.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function validate(data, opts) {
  opts = opts || {};
  const errors = [];
  const warnings = [];
  if (!data || !Array.isArray(data.channels)) {
    errors.push('Es fehlt die Liste "channels".');
    return { errors, warnings };
  }
  const numbers = new Map();
  const ids = new Map();
  data.channels.forEach((ch, idx) => {
    const where = `Eintrag ${idx + 1}${ch && ch.name ? ' (' + ch.name + ')' : ''}`;
    if (!ch || typeof ch !== 'object') {
      errors.push(`${where}: kein gültiger Eintrag.`);
      return;
    }
    if (ch.disabled === true) return;
    if (!Number.isInteger(ch.number) || ch.number < 0) errors.push(`${where}: "number" muss eine ganze Zahl ab 0 sein.`);
    if (!ch.name || typeof ch.name !== 'string') errors.push(`${where}: "name" fehlt.`);
    const streams = Array.isArray(ch.streams) ? ch.streams : (ch.streams ? [ch.streams] : []);
    if (!streams.length) errors.push(`${where}: "streams" enthält keine Adresse.`);
    streams.forEach((s) => {
      if (typeof s !== 'string' || !/^(https?:\/\/|\/|\.\/|[a-z0-9])/i.test(s)) errors.push(`${where}: ungültige Adresse ${JSON.stringify(s)}.`);
      else if (/^http:\/\//i.test(s)) warnings.push(`${where}: http-Adresse ${s} – wird auf einer https-Seite meist blockiert.`);
    });
    if (numbers.has(ch.number)) errors.push(`${where}: Senderplatz ${ch.number} ist schon an "${numbers.get(ch.number)}" vergeben.`);
    else numbers.set(ch.number, ch.name);
    if (ch.id) {
      if (ids.has(ch.id)) errors.push(`${where}: id "${ch.id}" ist doppelt.`);
      else ids.set(ch.id, ch.name);
    }
    const epg = Array.isArray(ch.epg) ? ch.epg : (ch.epg ? [ch.epg] : []);
    if (!epg.length && !ch.radio) warnings.push(`${where}: keine "epg"-Kennung – es wird kein Programm angezeigt.`);
    if (opts.epgIds && epg.length && !epg.some((id) => opts.epgIds.has(id))) {
      warnings.push(`${where}: EPG-Kennung ${epg.join(', ')} steht nicht in tools/epg/channels.xml.`);
    }
    if (ch.color && !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(ch.color)) warnings.push(`${where}: Farbe "${ch.color}" ist kein #RRGGBB-Wert.`);
  });
  if (!numbers.size) errors.push('Die Senderliste ist leer.');
  return { errors, warnings };
}

function readEpgIds(file) {
  if (!fs.existsSync(file)) return null;
  const xml = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const set = new Set();
  const re = /xmltv_id="([^"]+)"/g;
  let m;
  while ((m = re.exec(xml)) !== null) set.add(m[1]);
  return set;
}

function main() {
  const file = process.argv[2] || 'app/channels.json';
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`❌ ${file} ist kein gültiges JSON: ${e.message}`);
    process.exit(1);
  }
  const epgIds = readEpgIds(path.join(__dirname, 'epg', 'channels.xml'));
  const { errors, warnings } = validate(data, { epgIds });
  warnings.forEach((w) => console.log('⚠️  ' + w));
  errors.forEach((e) => console.log('❌ ' + e));
  if (errors.length) {
    console.log(`\n${file}: ${errors.length} Fehler – bitte korrigieren.`);
    process.exit(1);
  }
  console.log(`✅ ${file}: ${data.channels.filter((c) => !c.disabled).length} Sender, keine Fehler.`);
}

if (require.main === module) main();

module.exports = { validate, readEpgIds };
