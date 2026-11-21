/*
 * Online-Fernseher – Senderliste laden.
 *
 * Die Senderliste ist eine JSON-Datei (siehe app/channels.json und
 * docs/SENDERLISTE.md). Alternativ kann eine M3U-Playlist angegeben werden.
 * Die letzte funktionierende Liste wird auf dem Fernseher zwischengespeichert,
 * damit die App auch bei kurzzeitigen Server-Problemen startet.
 */
(function (OFS) {
  'use strict';

  var U = OFS.U;
  var CACHE_KEY = 'channelListCache';

  function slug(s) {
    return String(s || '').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function shortName(name) {
    var s = String(name || '').replace(/\s+(HD|SD|Fernsehen|TV)$/i, '');
    return s.length > 8 ? s.substr(0, 8) : s;
  }

  function toArray(v) {
    if (v === undefined || v === null || v === '') { return []; }
    return Object.prototype.toString.call(v) === '[object Array]' ? v : [v];
  }

  /** Bringt einen Eintrag in eine einheitliche Form; null bei unbrauchbaren Einträgen. */
  function normalizeChannel(raw, baseUrl) {
    if (!raw || raw.disabled === true) { return null; }
    var number = parseInt(raw.number, 10);
    var streams = toArray(raw.streams || raw.stream || raw.url);
    var cleanStreams = [];
    for (var i = 0; i < streams.length; i++) {
      var s = streams[i];
      if (s && typeof s === 'object') { s = s.url; }
      if (typeof s === 'string' && s.replace(/\s/g, '')) {
        cleanStreams.push(U.resolveUrl(s.replace(/^\s+|\s+$/g, ''), baseUrl));
      }
    }
    if (isNaN(number) || number < 0 || !raw.name || !cleanStreams.length) { return null; }
    return {
      id: raw.id ? String(raw.id) : slug(raw.name),
      number: number,
      name: String(raw.name),
      short: raw.short ? String(raw.short) : shortName(raw.name),
      color: raw.color ? String(raw.color) : '#3a4a66',
      logo: raw.logo ? U.resolveUrl(String(raw.logo), baseUrl) : '',
      epg: toArray(raw.epg),
      streams: cleanStreams,
      radio: raw.radio === true || raw.type === 'radio',
      engine: raw.engine ? String(raw.engine) : ''
    };
  }

  /** Prüft und sortiert die Liste; doppelte Senderplätze werden übersprungen. */
  function normalizeList(data, baseUrl) {
    var list = data && (data.channels || data.sender || data);
    var out = [];
    var seen = {};
    var ids = {};
    if (Object.prototype.toString.call(list) !== '[object Array]') {
      throw new Error('Senderliste enthält keine "channels"');
    }
    for (var i = 0; i < list.length; i++) {
      var ch = normalizeChannel(list[i], baseUrl);
      if (!ch) { continue; }
      if (seen[ch.number]) {
        U.log('Senderplatz doppelt vergeben, übersprungen:', ch.number, ch.name);
        continue;
      }
      while (ids[ch.id]) { ch.id += '-2'; }
      seen[ch.number] = true;
      ids[ch.id] = true;
      out.push(ch);
    }
    out.sort(function (a, b) { return a.number - b.number; });
    if (!out.length) { throw new Error('Senderliste ist leer'); }
    return {
      version: data && data.version ? String(data.version) : '',
      title: data && data.title ? String(data.title) : '',
      settings: (data && data.settings) || {},
      channels: out
    };
  }

  /** Einfache M3U-Auswertung (#EXTINF mit tvg-chno, tvg-id, tvg-logo). */
  function parseM3U(text, baseUrl) {
    var lines = String(text).split(/\r?\n/);
    var channels = [];
    var pending = null;
    var autoNumber = 1;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^\s+|\s+$/g, '');
      if (!line) { continue; }
      if (line.indexOf('#EXTINF') === 0) {
        var attrs = {};
        var re = /([a-zA-Z0-9-]+)="([^"]*)"/g;
        var m;
        while ((m = re.exec(line)) !== null) { attrs[m[1].toLowerCase()] = m[2]; }
        var comma = line.lastIndexOf(',');
        var name = comma >= 0 ? line.substr(comma + 1) : (attrs['tvg-name'] || 'Sender');
        pending = {
          name: name.replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\(\d+p\)\s*$/, ''),
          number: attrs['tvg-chno'] ? parseInt(attrs['tvg-chno'], 10) : null,
          epg: attrs['tvg-id'] || '',
          logo: attrs['tvg-logo'] || ''
        };
      } else if (line.charAt(0) !== '#') {
        if (!pending) { pending = { name: 'Sender ' + autoNumber, number: null, epg: '', logo: '' }; }
        // Gleicher Sender mehrfach hintereinander => Ersatz-Adresse
        var prev = channels.length ? channels[channels.length - 1] : null;
        if (prev && prev.name === pending.name) {
          prev.streams.push(line);
        } else {
          var num = pending.number;
          if (!num || isNaN(num)) { num = autoNumber; }
          autoNumber = Math.max(autoNumber, num) + 1;
          channels.push({ number: num, name: pending.name, epg: pending.epg, logo: pending.logo, streams: [line] });
        }
        pending = null;
      }
    }
    return normalizeList({ channels: channels, version: 'M3U' }, baseUrl);
  }

  function parse(text, url) {
    var trimmed = String(text).replace(/^﻿/, '').replace(/^\s+/, '');
    if (trimmed.indexOf('#EXTM3U') === 0 || /\.m3u8?(\?|$)/i.test(url)) {
      return parseM3U(trimmed, url);
    }
    return normalizeList(JSON.parse(trimmed), url);
  }

  /**
   * Lädt die Senderliste. callback(err, list, info)
   * info.source: 'network' | 'cache'
   */
  function load(url, callback) {
    U.getText(U.cacheBust(url), 15000, function (err, text) {
      var list = null;
      if (!err) {
        try {
          list = parse(text, url);
        } catch (e) {
          err = e;
        }
      }
      if (list) {
        U.store.set(CACHE_KEY, { url: url, text: text, savedAt: U.now() });
        callback(null, list, { source: 'network' });
        return;
      }
      U.log('Senderliste nicht ladbar:', err && err.message);
      var cached = U.store.get(CACHE_KEY, null);
      if (cached && cached.text && cached.url === url) {
        try {
          callback(null, parse(cached.text, cached.url), { source: 'cache', error: err });
          return;
        } catch (e2) {
          U.log('Zwischengespeicherte Liste defekt:', e2.message);
        }
      }
      callback(err || new Error('Senderliste nicht verfügbar'));
    });
  }

  OFS.Channels = {
    load: load,
    parse: parse,
    parseM3U: parseM3U,
    normalizeList: normalizeList
  };
})(window.OFS);
