/*
 * Online-Fernseher – Hilfsfunktionen.
 *
 * Bewusst in ES5 geschrieben (kein let/const, keine Pfeilfunktionen), damit die
 * App auch auf älteren Fernseher-Browsern (Hisense VIDAA, ältere Tizen/webOS)
 * läuft. tests/es5.test.js prüft das automatisch.
 */
var OFS = window.OFS || {};
window.OFS = OFS;

(function (OFS) {
  'use strict';

  var U = {};
  var LOG_MAX = 80;
  var logLines = [];

  U.now = function () {
    return new Date().getTime();
  };

  U.pad2 = function (n) {
    return n < 10 ? '0' + n : String(n);
  };

  /** "20:15" aus einem Date oder einem Zeitstempel (ms). */
  U.fmtTime = function (d) {
    if (typeof d === 'number') { d = new Date(d); }
    return U.pad2(d.getHours()) + ':' + U.pad2(d.getMinutes());
  };

  var WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  var MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August',
    'September', 'Oktober', 'November', 'Dezember'];

  /** "Samstag, 21. November" */
  U.fmtDate = function (d) {
    if (typeof d === 'number') { d = new Date(d); }
    return WEEKDAYS[d.getDay()] + ', ' + d.getDate() + '. ' + MONTHS[d.getMonth()];
  };

  U.log = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      if (a && typeof a === 'object') {
        try { a = JSON.stringify(a); } catch (e) { a = String(a); }
      }
      parts.push(String(a));
    }
    var line = U.fmtTime(new Date()) + ' ' + parts.join(' ');
    logLines.push(line);
    if (logLines.length > LOG_MAX) { logLines.shift(); }
    if (window.console && console.log) { console.log('[OFS] ' + parts.join(' ')); }
  };

  U.logLines = function () {
    return logLines.slice();
  };

  /** Hängt einen Parameter gegen veraltete Zwischenspeicher an eine URL. */
  U.cacheBust = function (url) {
    return url + (url.indexOf('?') === -1 ? '?' : '&') + '_=' + U.now();
  };

  /** Lädt eine URL als Text. callback(err, text, status). */
  U.getText = function (url, timeoutMs, callback) {
    var xhr;
    var done = false;
    function finish(err, text, status) {
      if (done) { return; }
      done = true;
      callback(err, text, status);
    }
    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.timeout = timeoutMs || 15000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) { return; }
        // Status 0 bei file:// ist in Ordnung, wenn Text da ist.
        if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText)) {
          finish(null, xhr.responseText, xhr.status);
        } else {
          finish(new Error('HTTP ' + xhr.status), null, xhr.status);
        }
      };
      xhr.ontimeout = function () { finish(new Error('Zeitüberschreitung'), null, 0); };
      xhr.onerror = function () { finish(new Error('Netzwerkfehler'), null, 0); };
      xhr.send();
    } catch (e) {
      finish(e, null, 0);
    }
  };

  /** Lädt JSON. callback(err, data). */
  U.getJSON = function (url, timeoutMs, callback) {
    U.getText(url, timeoutMs, function (err, text) {
      if (err) { callback(err); return; }
      var data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        callback(new Error('Ungültiges JSON: ' + e.message));
        return;
      }
      callback(null, data);
    });
  };

  /** Dauerhafter Speicher (localStorage) mit Schutz gegen Fehler. */
  U.store = {
    get: function (key, fallback) {
      try {
        var v = window.localStorage.getItem('ofs.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem('ofs.' + key, JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    },
    remove: function (key) {
      try { window.localStorage.removeItem('ofs.' + key); } catch (e) { /* egal */ }
    }
  };

  /** Liest Parameter aus der Adresszeile (?liste=...&debug=1). */
  U.query = function () {
    var out = {};
    var q = window.location.search.replace(/^\?/, '');
    if (!q) { return out; }
    var pairs = q.split('&');
    for (var i = 0; i < pairs.length; i++) {
      var kv = pairs[i].split('=');
      var k = decodeURIComponent(kv[0] || '');
      if (!k) { continue; }
      out[k] = kv.length > 1 ? decodeURIComponent(kv.slice(1).join('=').replace(/\+/g, ' ')) : '1';
    }
    return out;
  };

  U.el = function (tag, className, text) {
    var e = document.createElement(tag);
    if (className) { e.className = className; }
    if (text !== undefined && text !== null) { e.appendChild(document.createTextNode(text)); }
    return e;
  };

  U.clear = function (node) {
    while (node && node.firstChild) { node.removeChild(node.firstChild); }
  };

  U.setText = function (node, text) {
    if (!node) { return; }
    U.clear(node);
    node.appendChild(document.createTextNode(text === undefined || text === null ? '' : String(text)));
  };

  U.show = function (node) {
    if (node) { node.className = node.className.replace(/\s*\bhidden\b/g, ''); }
  };

  U.hide = function (node) {
    if (node && !/\bhidden\b/.test(node.className)) { node.className += ' hidden'; }
  };

  U.isHidden = function (node) {
    return !node || /\bhidden\b/.test(node.className);
  };

  U.extend = function (target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) { continue; }
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k)) { target[k] = src[k]; }
      }
    }
    return target;
  };

  U.clamp = function (v, min, max) {
    return v < min ? min : (v > max ? max : v);
  };

  /** Löst eine relative Adresse gegenüber einer Basis-Adresse auf. */
  U.resolveUrl = function (url, base) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || !base) { return url; }
    var a = document.createElement('a');
    a.href = base;
    var baseDir = a.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
    a.href = url.charAt(0) === '/' ? url : baseDir + url;
    return a.href;
  };

  OFS.U = U;
})(OFS);
