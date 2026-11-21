/*
 * Online-Fernseher – Programmzeitschrift (EPG).
 *
 * epg/epg.json wird per GitHub Action regelmäßig erzeugt (tools/build-epg.js).
 * Format:
 *   { "generated": 1732214400000,
 *     "channels": { "DasErste.de": [[start, ende, "Titel", "Untertitel", "Beschreibung"], ...] } }
 * start/ende in Sekunden seit 1970 (UTC). Fehlt die Datei, läuft die App ohne EPG.
 */
(function (OFS) {
  'use strict';

  var U = OFS.U;

  /** Vergleichsschlüssel: "DasErste.de@HD" -> "daserstedehd" (voll) bzw. "daserstede" (ohne @-Zusatz). */
  function normKey(id) {
    return String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function baseKey(id) {
    return normKey(String(id || '').replace(/@.*$/, ''));
  }

  function Epg() {
    this.data = {};       // normKey -> [Sendungen]
    this.generated = 0;
    this.loadedAt = 0;
    this.error = null;
  }

  Epg.prototype.load = function (url, callback) {
    var self = this;
    U.getJSON(U.cacheBust(url), 20000, function (err, json) {
      if (err || !json || !json.channels) {
        self.error = err ? err.message : 'leer';
        U.log('EPG nicht ladbar:', self.error);
        if (callback) { callback(err || new Error('EPG leer')); }
        return;
      }
      var data = {};
      var count = 0;
      for (var id in json.channels) {
        if (!Object.prototype.hasOwnProperty.call(json.channels, id)) { continue; }
        var rows = json.channels[id];
        var progs = [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r || r.length < 3) { continue; }
          progs.push({
            start: r[0] * 1000,
            stop: r[1] * 1000,
            title: r[2] || '',
            subtitle: r[3] || '',
            desc: r[4] || ''
          });
        }
        progs.sort(function (a, b) { return a.start - b.start; });
        data[normKey(id)] = progs;
        if (!data[baseKey(id)]) { data[baseKey(id)] = progs; }
        count += progs.length;
      }
      self.data = data;
      self.generated = json.generated || 0;
      self.loadedAt = U.now();
      self.error = null;
      U.log('EPG geladen:', count, 'Sendungen');
      if (callback) { callback(null); }
    });
  };

  Epg.prototype.programsFor = function (channel) {
    if (!channel || !channel.epg) { return []; }
    var i;
    var progs;
    for (i = 0; i < channel.epg.length; i++) {
      progs = this.data[normKey(channel.epg[i])];
      if (progs && progs.length) { return progs; }
    }
    for (i = 0; i < channel.epg.length; i++) {
      progs = this.data[baseKey(channel.epg[i])];
      if (progs && progs.length) { return progs; }
    }
    return [];
  };

  /** Jetzt laufende und nächste Sendung. */
  Epg.prototype.nowNext = function (channel, t) {
    t = t || U.now();
    var progs = this.programsFor(channel);
    var now = null;
    var next = null;
    for (var i = 0; i < progs.length; i++) {
      var p = progs[i];
      if (p.start <= t && p.stop > t) {
        now = p;
        next = progs[i + 1] || null;
        break;
      }
      if (p.start > t) {
        next = p;
        break;
      }
    }
    return { now: now, next: next };
  };

  /** Die nächsten n Sendungen ab jetzt (inklusive der laufenden). */
  Epg.prototype.upcoming = function (channel, t, n) {
    t = t || U.now();
    var progs = this.programsFor(channel);
    var out = [];
    for (var i = 0; i < progs.length && out.length < n; i++) {
      if (progs[i].stop > t) { out.push(progs[i]); }
    }
    return out;
  };

  Epg.progress = function (prog, t) {
    if (!prog) { return 0; }
    t = t || U.now();
    var d = prog.stop - prog.start;
    return d > 0 ? U.clamp((t - prog.start) / d, 0, 1) : 0;
  };

  Epg.prototype.hasData = function () {
    for (var k in this.data) {
      if (Object.prototype.hasOwnProperty.call(this.data, k)) { return true; }
    }
    return false;
  };

  OFS.Epg = Epg;
})(window.OFS);
