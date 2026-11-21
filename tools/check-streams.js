#!/usr/bin/env node
/*
 * Prüft alle Stream-Adressen einer Senderliste.
 *
 *   node tools/check-streams.js [app/channels.json] [--origin https://name.github.io] [--strict]
 *
 * Ergebnis je Adresse:
 *   OK      Playlist erreichbar
 *   GEO     HTTP 403 – meist "nur in Deutschland" (von GitHub aus normal, die Server stehen im Ausland)
 *   FEHLT   HTTP 404/410 – Adresse existiert nicht mehr, bitte ersetzen
 *   FEHLER  sonstiger Fehler (Zeitüberschreitung, DNS …)
 * Zusätzlich wird angezeigt, ob der Server CORS erlaubt (nötig für hls.js im Browser;
 * fehlt es, nutzt die App automatisch den eingebauten Player des Fernsehers).
 *
 * In GitHub Actions wird eine Tabelle in die Zusammenfassung des Laufs geschrieben.
 */
'use strict';

const fs = require('fs');

const TIMEOUT_MS = 15000;

function parseArgs(argv) {
  const args = { file: 'app/channels.json', origin: 'https://example.github.io', strict: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--origin') args.origin = argv[++i];
    else if (argv[i] === '--strict') args.strict = true;
    else args.file = argv[i];
  }
  return args;
}

async function check(url, origin) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        Origin: origin,
        'User-Agent': 'Mozilla/5.0 (SMART-TV; Linux) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0 Safari/537.36'
      }
    });
    const cors = res.headers.get('access-control-allow-origin') || '';
    let text = '';
    try { text = (await res.text()).slice(0, 2000); } catch (e) { /* egal */ }
    let result;
    if (res.ok && text.indexOf('#EXTM3U') !== -1) result = 'OK';
    else if (res.ok) result = 'FEHLER';
    else if (res.status === 403 || res.status === 451) result = 'GEO';
    else if (res.status === 404 || res.status === 410) result = 'FEHLT';
    else result = 'FEHLER';
    return { result, status: res.status, cors: cors ? (cors === '*' ? '*' : 'ja') : 'nein', note: res.ok && result === 'FEHLER' ? 'keine HLS-Playlist' : '' };
  } catch (e) {
    return { result: 'FEHLER', status: 0, cors: '?', note: e.name === 'AbortError' ? 'Zeitüberschreitung' : (e.cause && e.cause.code) || e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const data = JSON.parse(fs.readFileSync(args.file, 'utf8'));
  const rows = [];
  const jobs = [];
  for (const ch of data.channels || []) {
    const streams = Array.isArray(ch.streams) ? ch.streams : [ch.streams || ch.url];
    streams.forEach((url, i) => {
      if (!url) return;
      jobs.push(check(url, args.origin).then((r) => rows.push({ ch, i, url, ...r })));
    });
  }
  await Promise.all(jobs);
  rows.sort((a, b) => a.ch.number - b.ch.number || a.i - b.i);

  const counts = {};
  const lines = ['| Platz | Sender | Nr. | Ergebnis | HTTP | CORS | Hinweis |', '|---:|---|---:|---|---:|---|---|'];
  for (const r of rows) {
    counts[r.result] = (counts[r.result] || 0) + 1;
    const icon = { OK: '✅', GEO: '🌍', FEHLT: '❌', FEHLER: '⚠️' }[r.result];
    lines.push(`| ${r.ch.number} | ${r.ch.name} | ${r.i + 1} | ${icon} ${r.result} | ${r.status || ''} | ${r.cors} | ${r.note || ''} |`);
    console.log(`${String(r.ch.number).padStart(3)} ${r.ch.name.padEnd(28)} #${r.i + 1} ${r.result.padEnd(6)} ${String(r.status || '').padEnd(4)} CORS:${r.cors.padEnd(4)} ${r.note || ''}`);
  }
  const summary = Object.keys(counts).map((k) => `${k}: ${counts[k]}`).join(', ');
  console.log('\n' + summary);
  console.log('Hinweis: GEO (403) ist normal, wenn die Prüfung nicht aus Deutschland läuft.');

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '## Stream-Prüfung\n\n' + summary +
      '\n\n_GEO (HTTP 403) ist normal: GitHub prüft aus dem Ausland, die Sender sind nur in Deutschland frei._\n\n' +
      lines.join('\n') + '\n');
  }
  if (args.strict && (counts.FEHLT || 0) > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
