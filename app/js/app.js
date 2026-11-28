/*
 * Online-Fernseher – Steuerung.
 *
 * Verhalten wie ein Satelliten-Receiver:
 *  - Startet sofort mit dem zuletzt gesehenen Sender, ohne Menü.
 *  - ▲/▼ bzw. P+/P−: Sender wechseln (schnelles Durchschalten möglich).
 *  - 0–9: Senderplatz direkt eingeben.
 *  - OK: Senderliste mit Programmvorschau.
 *  - ◀/▶/INFO: Infoleiste (was läuft gerade, was kommt danach).
 *  - ZURÜCK: vorheriger Sender.
 *  - GELB: Untertitel an/aus.   ROT: Hilfe.
 *  - Lautstärke regelt der Fernseher selbst wie gewohnt.
 */
(function (OFS) {
  'use strict';

  var U = OFS.U;
  var Keys = OFS.Keys;

  var VERSION = '1.1.0';

  // Neue App-Version erst so lange nach dem Bemerken laden, damit der
  // Zwischenspeicher von GitHub Pages (10 Minuten) sicher abgelaufen ist.
  var UPDATE_SETTLE_MS = 15 * 60000;
  // Nachts neu laden nur, wenn so lange keine Taste gedrückt wurde.
  var UPDATE_IDLE_MS = 30 * 60000;

  var DEFAULTS = {
    channelList: 'channels.json',
    epgUrl: 'epg/epg.json',
    versionUrl: 'version.json',
    updateCheckMinutes: 30,
    playerMode: 'auto',          // 'auto' | 'hlsjs' | 'native'
    infoBarSeconds: 6,
    zapDelayMs: 450,             // Wartezeit beim schnellen Durchschalten
    digitTimeoutMs: 2200,        // Wartezeit nach der letzten Ziffer
    listAutoCloseSeconds: 40,
    epgRefreshMinutes: 30,
    listRefreshMinutes: 360,
    backIsLastChannel: true
  };

  function App() {
    this.query = U.query();
    this.settings = U.extend({}, DEFAULTS);
    this.channels = [];
    this.current = null;
    this.previous = null;
    this.pending = null;          // Sender, auf den gerade umgeschaltet wird
    this.zapTimer = null;
    this.digits = '';
    this.digitTimer = null;
    this.listTimer = null;
    this.listInfo = {};
    this.lastKeyAt = U.now();
    this.build = '';              // Versionskennung beim Start (aus version.json)
    this.updateSeenAt = 0;        // wann eine neuere Version bemerkt wurde
    this.epg = new OFS.Epg();
    this.video = document.getElementById('video');
    this.ui = null;
    this.player = null;
  }

  App.prototype.start = function () {
    var self = this;
    this._applyScale();
    window.addEventListener('resize', function () { self._applyScale(); }, false);

    if (this.query.liste || this.query.list) {
      this.settings.channelList = this.query.liste || this.query.list;
    }
    if (this.query.player) { this.settings.playerMode = this.query.player; }

    this.ui = new OFS.UI({ epg: this.epg, settings: this.settings });
    this.player = new OFS.Player(this.video, {
      mode: this.settings.playerMode,
      onState: function (state, player, notifyOnly) { self._onPlayerState(state, player, notifyOnly); }
    });

    Keys.registerTvKeys();
    document.addEventListener('keydown', function (ev) { self._onKeyDown(ev); }, true);
    this._guardBackNavigation();

    window.addEventListener('online', function () {
      U.log('Internet wieder da');
      self.player.retryNow();
    }, false);
    window.addEventListener('offline', function () {
      U.log('Internet weg');
    }, false);
    document.addEventListener('visibilitychange', function () { self._onVisibility(); }, false);

    this._loadChannels(function (ok) {
      if (!ok) { return; }
      self._tuneInitial();
      self._loadEpg();
    });

    setInterval(function () { self.ui.tick(); }, 15000);
    setInterval(function () { self._loadEpg(); }, this.settings.epgRefreshMinutes * 60000);
    setInterval(function () { self._refreshChannels(); }, this.settings.listRefreshMinutes * 60000);
    this._checkForUpdate();
    setInterval(function () { self._checkForUpdate(); }, this.settings.updateCheckMinutes * 60000);
  };

  /* ---------- Neue App-Version (Fernwartung) ---------- */

  App.prototype._versionUrl = function () {
    return U.cacheBust(U.resolveUrl(this.settings.versionUrl, window.location.href));
  };

  /**
   * Prüft, ob auf GitHub eine neue Version der App liegt. Neu geladen wird nur,
   * wenn es niemand merkt: nachts ohne Tastendruck oder wenn die App gerade aus
   * dem Hintergrund zurückkommt (siehe _onVisibility).
   */
  App.prototype._checkForUpdate = function () {
    var self = this;
    U.getJSON(this._versionUrl(), 10000, function (err, data) {
      var build = !err && data && data.build ? String(data.build) : '';
      if (!build) { return; }
      if (!self.build) {
        self.build = build;
        return;
      }
      if (build !== self.build && !self.updateSeenAt) {
        self.updateSeenAt = U.now();
        U.log('Neue App-Version bereit:', build);
      }
      if (self._updateReady() && self._isQuietTime()) {
        // version.json kam gerade an, das Internet ist also da.
        U.log('Lade neue App-Version (nachts)');
        window.location.reload();
      }
    });
  };

  App.prototype._updateReady = function () {
    return !!this.updateSeenAt && U.now() - this.updateSeenAt > UPDATE_SETTLE_MS;
  };

  /** Zwischen 3 und 5 Uhr und seit einer halben Stunde keine Taste gedrückt. */
  App.prototype._isQuietTime = function () {
    var h = new Date().getHours();
    return h >= 3 && h < 5 && U.now() - this.lastKeyAt > UPDATE_IDLE_MS;
  };

  /**
   * Lädt die App neu, aber nur, wenn GitHub gerade erreichbar ist. Sonst stünde
   * statt des Fernsehbilds eine Fehlerseite des Browsers da.
   */
  App.prototype._reloadIfReachable = function (otherwise) {
    U.getText(this._versionUrl(), 8000, function (err) {
      if (err) {
        otherwise();
        return;
      }
      U.log('Lade neue App-Version');
      window.location.reload();
    });
  };

  /** Schriftgröße an die Bildschirmhöhe anpassen (720p und 1080p sehen gleich aus). */
  App.prototype._applyScale = function () {
    var h = window.innerHeight || document.documentElement.clientHeight || 720;
    var w = window.innerWidth || document.documentElement.clientWidth || 1280;
    var base = Math.min(h / 40, w / 71);
    document.documentElement.style.fontSize = Math.max(10, Math.round(base * 10) / 10) + 'px';
  };

  /* ---------- Senderliste ---------- */

  App.prototype._loadChannels = function (callback) {
    var self = this;
    var url = U.resolveUrl(this.settings.channelList, window.location.href);
    OFS.Channels.load(url, function (err, list, info) {
      if (err || !list) {
        self.ui.setStatus('failed', { name: 'Die Senderliste' }, {});
        U.log('Keine Senderliste:', err && err.message);
        // Später erneut versuchen
        setTimeout(function () { self._loadChannels(callback); }, 20000);
        return;
      }
      self._applyList(list, info);
      callback(true);
    });
  };

  App.prototype._applyList = function (list, info) {
    this.channels = list.channels;
    this.listInfo = { version: list.version, title: list.title, source: info ? info.source : '' };
    var s = list.settings || {};
    for (var k in s) {
      // Einstellungen aus der Senderliste übernehmen, Adresszeile hat Vorrang.
      if (Object.prototype.hasOwnProperty.call(s, k) && Object.prototype.hasOwnProperty.call(DEFAULTS, k) &&
        k !== 'channelList' && !(k === 'playerMode' && this.query.player)) {
        this.settings[k] = s[k];
      }
    }
    this.player.opts.mode = this.settings.playerMode;
    U.log('Senderliste:', this.channels.length, 'Sender, Stand', list.version || '?', '(' + (info && info.source) + ')');
  };

  /** Senderliste regelmäßig neu laden – so kommen Änderungen der Familie von selbst an. */
  App.prototype._refreshChannels = function () {
    var self = this;
    var url = U.resolveUrl(this.settings.channelList, window.location.href);
    OFS.Channels.load(url, function (err, list, info) {
      if (err || !list || info.source !== 'network') { return; }
      var oldCurrent = self.current;
      self._applyList(list, info);
      if (!oldCurrent) { return; }
      var same = self._findById(oldCurrent.id) || self.findByNumber(oldCurrent.number);
      if (!same) { return; }
      var changed = same.streams.join('|') !== oldCurrent.streams.join('|');
      self.current = same;
      if (self.previous) { self.previous = self._findById(self.previous.id) || null; }
      if (changed) {
        U.log('Adresse des laufenden Senders geändert – lade neu');
        self.player.play(same);
      }
    });
  };

  App.prototype._loadEpg = function () {
    var self = this;
    this.epg.load(U.resolveUrl(this.settings.epgUrl, window.location.href), function () {
      self.ui.tick();
      if (self.current) { self.ui.setRadio(self.current); }
    });
  };

  App.prototype.findByNumber = function (num) {
    for (var i = 0; i < this.channels.length; i++) {
      if (this.channels[i].number === num) { return this.channels[i]; }
    }
    return null;
  };

  App.prototype._findById = function (id) {
    for (var i = 0; i < this.channels.length; i++) {
      if (this.channels[i].id === id) { return this.channels[i]; }
    }
    return null;
  };

  App.prototype._indexOf = function (ch) {
    for (var i = 0; i < this.channels.length; i++) {
      if (this.channels[i] === ch) { return i; }
    }
    return -1;
  };

  /* ---------- Umschalten ---------- */

  App.prototype._tuneInitial = function () {
    var startNum = parseInt(this.query.sender || this.query.channel, 10);
    var last = U.store.get('lastChannel', null);
    var ch = (!isNaN(startNum) && this.findByNumber(startNum)) ||
      (last && (this._findById(last.id) || this.findByNumber(last.number))) ||
      this.channels[0];
    this.tune(ch);
  };

  /** Schaltet sofort auf einen Sender um. */
  App.prototype.tune = function (ch) {
    if (!ch) { return; }
    this._cancelZap();
    if (this.current === ch && this.player.state !== 'idle') {
      this.ui.showInfoBar(ch, { flags: this._flags() });
      // Gestörten Sender erneut gewählt: sofort neu versuchen statt auf die nächste Wiederholung zu warten.
      var st = this.player.state;
      if (st === 'failed' || st === 'retrying' || st === 'offline') { this.player.retryNow(); }
      return;
    }
    if (this.current) { this.previous = this.current; }
    this.current = ch;
    U.store.set('lastChannel', { id: ch.id, number: ch.number });
    this.ui.setRadio(ch);
    this.ui.showInfoBar(ch, { flags: this._flags() });
    this.player.play(ch);
  };

  /** ▲/▼: nächster/vorheriger Sender. Beim schnellen Drücken wird erst am Ende geladen. */
  App.prototype.zap = function (dir) {
    if (!this.channels.length) { return; }
    var base = this.pending || this.current;
    var idx = this._indexOf(base);
    var len = this.channels.length;
    idx = idx < 0 ? 0 : (((idx + dir) % len) + len) % len;
    var target = this.channels[idx];
    var self = this;
    this.pending = target;
    this.ui.showInfoBar(target, { flags: '' });
    if (this.zapTimer) { clearTimeout(this.zapTimer); }
    this.zapTimer = setTimeout(function () {
      self.zapTimer = null;
      var t = self.pending;
      self.pending = null;
      self.tune(t);
    }, this.settings.zapDelayMs);
  };

  App.prototype._cancelZap = function () {
    if (this.zapTimer) { clearTimeout(this.zapTimer); this.zapTimer = null; }
    this.pending = null;
  };

  App.prototype.goBack = function () {
    if (this.previous && this.previous !== this.current) {
      this.tune(this.previous);
    } else if (this.current) {
      this.ui.showInfoBar(this.current, { flags: this._flags() });
    }
  };

  /* ---------- Direktwahl ---------- */

  App.prototype._maxDigits = function () {
    var max = 0;
    for (var i = 0; i < this.channels.length; i++) { max = Math.max(max, this.channels[i].number); }
    return String(max).length;
  };

  App.prototype.enterDigit = function (d) {
    var self = this;
    if (!this.channels.length) { return; }
    this.digits += String(d);
    var maxDigits = this._maxDigits();
    if (this.digitTimer) { clearTimeout(this.digitTimer); }
    this.ui.showNumber(this.digits + (this.digits.length < maxDigits ? '–' : ''));
    if (this.digits.length >= maxDigits) {
      this._commitDigits();
    } else {
      this.digitTimer = setTimeout(function () { self._commitDigits(); }, this.settings.digitTimeoutMs);
    }
  };

  App.prototype._commitDigits = function () {
    if (this.digitTimer) { clearTimeout(this.digitTimer); this.digitTimer = null; }
    var num = parseInt(this.digits, 10);
    this.digits = '';
    this.ui.hideNumber();
    if (isNaN(num)) { return; }
    var ch = this.findByNumber(num);
    if (ch) {
      this.closeList();
      this.tune(ch);
    } else {
      this.ui.toast('Auf Platz ' + num + ' ist kein Sender', 3000);
    }
  };

  /* ---------- Senderliste (OK) ---------- */

  App.prototype.openList = function () {
    if (!this.channels.length) { return; }
    this.ui.hideInfoBar();
    for (var i = 0; i < this.channels.length; i++) {
      this.channels[i].isCurrent = this.channels[i] === this.current;
    }
    this.ui.openList(this.channels, Math.max(0, this._indexOf(this.current)));
    this._armListTimer();
  };

  App.prototype.closeList = function () {
    if (this.listTimer) { clearTimeout(this.listTimer); this.listTimer = null; }
    this.ui.closeList();
  };

  App.prototype._armListTimer = function () {
    var self = this;
    if (this.listTimer) { clearTimeout(this.listTimer); }
    this.listTimer = setTimeout(function () { self.closeList(); }, this.settings.listAutoCloseSeconds * 1000);
  };

  /* ---------- Hilfe (ROT) ---------- */

  App.prototype.openHelp = function () {
    this.closeList();
    this.ui.hideInfoBar();
    this.ui.openHelp(this._diagnostics());
  };

  App.prototype._diagnostics = function () {
    var d = this.player.diagnostics();
    var epgAge = this.epg.generated ? U.fmtDate(this.epg.generated) + ' ' + U.fmtTime(this.epg.generated) : 'nicht geladen';
    var lines = [
      'Version ' + VERSION + (this.build ? ' (' + this.build + ')' : '') +
        (this.updateSeenAt ? ' · neue Version wartet' : '') + ' · Senderliste: ' + this.channels.length + ' Sender, Stand ' +
        (this.listInfo.version || '?') + (this.listInfo.source === 'cache' ? ' (zwischengespeichert)' : '') +
        ' · Programmdaten vom ' + epgAge,
      'Sender: ' + (this.current ? this.current.number + ' ' + this.current.name : '–') +
        ' · Zustand: ' + d.state + ' · Player: ' + d.engine + ' · Adresse ' + d.urlInfo +
        (d.quality ? ' · ' + d.quality : '') + (d.buffer ? ' · Puffer ' + d.buffer : ''),
      'Letzte Störung: ' + (d.lastError || 'keine') + (d.geoBlocked ? ' · nur in DE empfangbar' : '') +
        ' · Internet: ' + (navigator.onLine === false ? 'GETRENNT' : 'verbunden') +
        ' · Bildschirm ' + window.innerWidth + '×' + window.innerHeight
    ];
    var log = U.logLines().slice(-3);
    for (var i = 0; i < log.length; i++) { lines.push(log[i]); }
    return lines;
  };

  /* ---------- Tasten ---------- */

  App.prototype._onKeyDown = function (ev) {
    var action = Keys.actionFor(ev);
    if (!action) { return; }  // z.B. Lautstärke: bleibt beim Fernseher
    ev.preventDefault();
    if (ev.stopPropagation) { ev.stopPropagation(); }
    this.lastKeyAt = U.now();

    // Falls der Browser vor dem ersten Ton einen Tastendruck verlangt hat:
    // Ton einschalten. OK/ZURÜCK dienen dann nur dazu, nicht zum Umschalten.
    var hintShown = this.player.needsUserGesture || this.player.mutedForAutoplay;
    if (this.player.userGesture() && hintShown && (action === 'OK' || action === 'BACK')) { return; }

    var digit = Keys.digitOf(action);

    if (this.ui.isHelpOpen()) {
      if (action === 'RED' || action === 'BACK' || action === 'OK' || action === 'INFO') {
        this.ui.closeHelp();
      } else if (action === 'GREEN') {
        // Grün auf der Hilfe-Seite: App komplett neu laden (für die Fernwartung)
        window.location.reload();
      }
      return;
    }

    if (this.ui.isListOpen()) {
      this._armListTimer();
      switch (action) {
        case 'UP': this.ui.listMove(-1, true); return;
        case 'DOWN': this.ui.listMove(1, true); return;
        case 'CH_UP': case 'LEFT': this.ui.listPage(-1); return;
        case 'CH_DOWN': case 'RIGHT': this.ui.listPage(1); return;
        case 'OK': {
          var sel = this.ui.listSelected();
          this.closeList();
          this.tune(sel);
          return;
        }
        case 'BACK': case 'GUIDE': case 'GREEN': this.closeList(); return;
        case 'RED': this.openHelp(); return;
        default:
          if (digit >= 0) { this.enterDigit(digit); }
          return;
      }
    }

    if (digit >= 0) {
      this.enterDigit(digit);
      return;
    }
    if (this.digits && (action === 'OK')) {
      this._commitDigits();
      return;
    }

    switch (action) {
      case 'UP': case 'CH_UP': this.zap(1); break;
      case 'DOWN': case 'CH_DOWN': this.zap(-1); break;
      case 'OK': case 'GUIDE': case 'GREEN': this.openList(); break;
      case 'LEFT': case 'RIGHT': case 'INFO':
        if (this.ui.isInfoBarVisible() && action === 'INFO') {
          this.ui.hideInfoBar();
        } else if (this.current) {
          this.ui.showInfoBar(this.pending || this.current, { flags: this._flags(), seconds: 10 });
        }
        break;
      case 'BACK':
        if (this.digits) {
          this.digits = '';
          if (this.digitTimer) { clearTimeout(this.digitTimer); this.digitTimer = null; }
          this.ui.hideNumber();
        } else if (this.ui.isInfoBarVisible() && !this.settings.backIsLastChannel) {
          this.ui.hideInfoBar();
        } else {
          this.goBack();
        }
        break;
      case 'YELLOW': this._toggleSubtitles(); break;
      case 'RED': this.openHelp(); break;
      case 'PLAY': case 'PAUSE': case 'PLAYPAUSE': case 'STOP':
        // Live-Fernsehen: kein Anhalten, nur Infoleiste zeigen
        if (this.current) { this.ui.showInfoBar(this.current, { flags: this._flags() }); }
        break;
      default:
        break;
    }
  };

  App.prototype._toggleSubtitles = function () {
    var r = this.player.toggleSubtitles();
    if (r.on && !r.available) {
      this.ui.toast('Untertitel: An (bei diesem Sender gerade keine verfügbar)', 4000);
    } else {
      this.ui.toast(r.on ? 'Untertitel: An' : 'Untertitel: Aus', 2500);
    }
    if (this.ui.isInfoBarVisible()) { this.ui.renderInfoBar(this._flags()); }
  };

  App.prototype._flags = function () {
    return this.player && this.player.subtitles ? 'UT' : '';
  };

  /** Verhindert, dass ZURÜCK die App (Browser-Verlauf) verlässt. */
  App.prototype._guardBackNavigation = function () {
    var self = this;
    try {
      if (window.history && history.pushState) {
        history.replaceState({ ofs: 'base' }, '');
        history.pushState({ ofs: 'guard' }, '');
        window.addEventListener('popstate', function () {
          try { history.pushState({ ofs: 'guard' }, ''); } catch (e) { /* egal */ }
          // Wurde ZURÜCK nicht schon als Taste verarbeitet, hier nachholen.
          if (U.now() - self.lastKeyAt > 300) {
            self._onKeyDown({ keyCode: 8, key: 'GoBack', preventDefault: function () {} });
          }
        }, false);
      }
    } catch (e) { /* egal */ }
  };

  App.prototype._onVisibility = function () {
    if (document.hidden) {
      U.log('App im Hintergrund – Wiedergabe angehalten');
      this.player.stop();
    } else if (this.current) {
      var self = this;
      var resume = function () {
        U.log('App wieder sichtbar – Sender neu laden');
        self.player.play(self.current);
        self.ui.showInfoBar(self.current, { flags: self._flags() });
      };
      if (this._updateReady()) {
        // Die Wiedergabe startet ohnehin neu: guter Moment für die neue Version.
        this._reloadIfReachable(resume);
      } else {
        resume();
      }
    }
  };

  App.prototype._onPlayerState = function (state, player, notifyOnly) {
    if (!notifyOnly) {
      this.ui.setStatus(state, this.current, { geoBlocked: player.geoBlocked });
    }
    this.ui.setSoundHint(player.mutedForAutoplay);
  };

  OFS.App = App;
  OFS.VERSION = VERSION;

  function boot() {
    try {
      var app = new App();
      OFS.app = app;
      app.start();
    } catch (e) {
      U.log('Startfehler:', e && e.message);
      var s = document.getElementById('status-title');
      if (s) {
        U.setText(s, 'Der Fernseher konnte nicht starten');
        U.show(document.getElementById('status'));
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, false);
  } else {
    boot();
  }
})(window.OFS);
