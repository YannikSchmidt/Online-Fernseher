/*
 * Test-Server: liefert die App aus und spielt künstliche Live-Sender ab.
 *
 *   /app/...                     Dateien aus app/
 *   /test/...                    Testdaten (Senderliste, EPG)
 *   /live/<name>/index.m3u8      Live-Playlist mit wanderndem Fenster (wie ein echter Sender)
 *   /live/<name>/seg/<n>.ts      Segmente (Testbild + Ton, in Schleife)
 *   /status/<code>/index.m3u8    antwortet immer mit diesem HTTP-Code (404, 403 …)
 *   /switch/<name>/index.m3u8    Live-Sender, der sich per setDown(name, true) "abschalten" lässt
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SEG_SECONDS = 2;
const WINDOW = 5;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t'
};

/** Erzeugt einmalig Testsegmente mit ffmpeg (Testbild 320x180, 440-Hz-Ton). */
function ensureSegments(dir) {
  const marker = path.join(dir, 'seg019.ts');
  if (fs.existsSync(marker)) return;
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '40',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-g', '50', '-keyint_min', '50', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '64k', '-ac', '2',
    '-f', 'hls', '-hls_time', String(SEG_SECONDS), '-hls_list_size', '0',
    '-hls_segment_filename', path.join(dir, 'seg%03d.ts'),
    path.join(dir, 'vod.m3u8')
  ], { stdio: 'inherit' });
}

function segmentCount(dir) {
  return fs.readdirSync(dir).filter((f) => /^seg\d+\.ts$/.test(f)).length;
}

function startServer(opts) {
  const appDir = opts.appDir;
  const testDir = opts.testDir;
  const segDir = opts.segDir;
  ensureSegments(segDir);
  const segCount = segmentCount(segDir);
  const t0 = Date.now() - WINDOW * SEG_SECONDS * 1000;
  const down = {};
  const requests = [];

  function livePlaylist() {
    const seq = Math.floor((Date.now() - t0) / (SEG_SECONDS * 1000));
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:' + SEG_SECONDS,
      '#EXT-X-MEDIA-SEQUENCE:' + seq,
      '#EXT-X-DISCONTINUITY-SEQUENCE:' + (seq > 0 ? Math.floor((seq - 1) / segCount) : 0)];
    for (let i = 0; i < WINDOW; i++) {
      const n = seq + i;
      if (n > 0 && n % segCount === 0) lines.push('#EXT-X-DISCONTINUITY');
      lines.push('#EXTINF:' + SEG_SECONDS.toFixed(3) + ',', 'seg/' + n + '.ts');
    }
    return lines.join('\n') + '\n';
  }

  function sendFile(res, file) {
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      });
      res.end(buf);
    });
  }

  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    requests.push(url);
    let m;
    if (url === '/' || url === '/app') {
      res.writeHead(302, { Location: '/app/' });
      res.end();
    } else if (url.startsWith('/app/')) {
      let rel = url.slice('/app/'.length) || 'index.html';
      if (rel.endsWith('/')) rel += 'index.html';
      sendFile(res, path.join(appDir, path.normalize(rel).replace(/^(\.\.[/\\])+/, '')));
    } else if (url.startsWith('/test/')) {
      sendFile(res, path.join(testDir, path.normalize(url.slice('/test/'.length)).replace(/^(\.\.[/\\])+/, '')));
    } else if ((m = /^\/(live|switch)\/([^/]+)\/index\.m3u8$/.exec(url))) {
      if (m[1] === 'switch' && down[m[2]]) {
        res.writeHead(503, { 'Access-Control-Allow-Origin': '*' });
        res.end('down');
        return;
      }
      res.writeHead(200, { 'Content-Type': TYPES['.m3u8'], 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      res.end(livePlaylist());
    } else if ((m = /^\/(live|switch)\/([^/]+)\/seg\/(\d+)\.ts$/.exec(url))) {
      if (m[1] === 'switch' && down[m[2]]) {
        res.writeHead(503, { 'Access-Control-Allow-Origin': '*' });
        res.end('down');
        return;
      }
      const n = parseInt(m[3], 10) % segCount;
      sendFile(res, path.join(segDir, 'seg' + String(n).padStart(3, '0') + '.ts'));
    } else if ((m = /^\/status\/(\d{3})\//.exec(url))) {
      res.writeHead(parseInt(m[1], 10), { 'Access-Control-Allow-Origin': '*' });
      res.end('status ' + m[1]);
    } else {
      res.writeHead(404);
      res.end('not found');
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const base = 'http://127.0.0.1:' + server.address().port;
      resolve({
        base,
        requests,
        setDown(name, value) { down[name] = value; },
        close() { return new Promise((r) => server.close(r)); }
      });
    });
  });
}

module.exports = { startServer, ensureSegments };
