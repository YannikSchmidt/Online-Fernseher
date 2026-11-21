/*
 * Online-Fernseher – Wiedergabe.
 *
 * Spielt HLS-Livestreams ab, entweder mit hls.js (Media Source Extensions)
 * oder mit dem eingebauten Player des Fernsehers ("native").
 *
 * Ziel: Es soll sich wie Satellitenfernsehen anfühlen. Deshalb kümmert sich
 * der Player selbst um Störungen:
 *  - Wächter: bleibt das Bild stehen, wird der Sender neu geladen.
 *  - Mehrere Adressen pro Sender: fällt eine aus, wird die nächste versucht.
 *  - Wechsel des Abspielverfahrens (hls.js <-> eingebaut), falls eines scheitert.
 *  - Wiederholung mit wachsenden Pausen, ohne jemals aufzugeben.
 *  - Normale Tonspur bevorzugen (keine Audiodeskription).
 */
(function (OFS) {
  'use strict';

  var U = OFS.U;

  var BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 30000];
  var LOAD_TIMEOUT_MS = 25000;   // so lange darf der Start eines Senders dauern
  var STALL_MS = 15000;          // so lange darf das Bild stehen, bevor neu geladen wird
  var BUFFERING_MS = 2500;       // ab dann gilt "lädt nach"
  var STABLE_MS = 20000;         // so lange störungsfrei => Fehlerzähler zurücksetzen
  var FAIL_AFTER = 3;            // nach so vielen Fehlversuchen Meldung anzeigen

  var AD_PATTERN = /describes-video|audiodeskription|audio\s*description|h(ö|oe)rfilm|klare\s*sprache|\bAD\b/i;

  function isHlsUrl(url) {
    return !/\.(mp3|aac|m4a|mp4|ogg|oga|opus|webm)(\?|$)/i.test(url);
  }

  function pickAudioTrack(tracks) {
    var best = -1;
    var bestScore = -1e9;
    for (var i = 0; i < tracks.length; i++) {
      var t = tracks[i] || {};
      var attrs = t.attrs || {};
      var label = (t.name || '') + ' ' + (attrs.NAME || '') + ' ' + (attrs.CHARACTERISTICS || '') + ' ' + (t.characteristics || '');
      var score = 0;
      if (AD_PATTERN.test(label)) { score -= 100; }
      if (/^(de|deu|ger)/i.test(t.lang || attrs.LANGUAGE || '')) { score += 10; }
      if (t['default'] || attrs.DEFAULT === 'YES') { score += 5; }
      if (/originalton|original|\bOV\b|\bOmU\b/i.test(t.name || '')) { score -= 3; }
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  function pickSubtitleTrack(tracks) {
    var best = -1;
    var bestScore = -1e9;
    for (var i = 0; i < tracks.length; i++) {
      var t = tracks[i] || {};
      var attrs = t.attrs || {};
      var score = 0;
      if (t.forced || attrs.FORCED === 'YES') { score -= 50; }
      if (/^(de|deu|ger)/i.test(t.lang || attrs.LANGUAGE || '')) { score += 10; }
      if (t['default'] || attrs.DEFAULT === 'YES') { score += 2; }
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  function Player(video, opts) {
    this.video = video;
    this.opts = U.extend({
      mode: 'auto',               // 'auto' | 'hlsjs' | 'native'
      hlsConfig: null,
      onState: function () {}
    }, opts || {});
    this.hls = null;
    this.channel = null;
    this.engine = '';
    this.currentUrl = '';
    this.session = 0;
    this.urlIndex = 0;
    this.urlAttempts = 0;
    this.totalAttempts = 0;
    this.forceEngine = '';
    this.triedOtherEngine = false;
    this.state = 'idle';
    this.lastError = '';
    this.lastHttpStatus = 0;
    this.geoBlocked = false;
    this.retryTimer = null;
    this.watchdog = null;
    this.lastPos = -1;
    this.lastProgressAt = 0;
    this.startedAt = 0;
    this.playingSince = 0;
    this.mediaRecoveries = 0;
    this.needsUserGesture = false;
    this.mutedForAutoplay = false;   // Bild läuft stumm, bis eine Taste gedrückt wird
    this.subtitles = U.store.get('subtitles', false) === true;
    this.subtitlesAvailable = false;
    this._bindVideo();
  }

  Player.isHlsUrl = isHlsUrl;
  Player.pickAudioTrack = pickAudioTrack;
  Player.pickSubtitleTrack = pickSubtitleTrack;

  Player.prototype._bindVideo = function () {
    var self = this;
    var v = this.video;
    v.addEventListener('error', function () { self._onVideoError(); }, false);
    v.addEventListener('playing', function () { self.needsUserGesture = false; }, false);
    if (v.textTracks && v.textTracks.addEventListener) {
      v.textTracks.addEventListener('addtrack', function () {
        if (!self.hls) { self._applySubtitles(); }
      }, false);
    }
  };

  Player.prototype._setState = function (s) {
    if (this.state === s) { return; }
    this.state = s;
    try { this.opts.onState(s, this); } catch (e) { U.log('onState-Fehler:', e.message); }
  };

  Player.prototype.canNative = function () {
    var v = this.video;
    if (!v.canPlayType) { return false; }
    var r = v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL');
    return r === 'probably' || r === 'maybe';
  };

  Player.prototype.canHlsJs = function () {
    return !!(window.Hls && window.Hls.isSupported && window.Hls.isSupported());
  };

  Player.prototype._chooseEngine = function (url) {
    if (!isHlsUrl(url)) { return 'native'; }
    if (this.forceEngine) { return this.forceEngine; }
    var mode = (this.channel && this.channel.engine) || this.opts.mode;
    if (mode === 'native' && this.canNative()) { return 'native'; }
    if (this.canHlsJs()) { return 'hlsjs'; }
    return 'native';
  };

  Player.prototype._alternateEngine = function () {
    if (!isHlsUrl(this.currentUrl)) { return ''; }
    if (this.engine === 'hlsjs' && this.canNative()) { return 'native'; }
    if (this.engine === 'native' && this.canHlsJs()) { return 'hlsjs'; }
    return '';
  };

  /** Startet einen Sender (setzt alle Fehlerzähler zurück). */
  Player.prototype.play = function (channel) {
    this.channel = channel;
    this.urlIndex = 0;
    this.urlAttempts = 0;
    this.totalAttempts = 0;
    this.forceEngine = '';
    this.triedOtherEngine = false;
    this.geoBlocked = false;
    this.lastError = '';
    this.lastHttpStatus = 0;
    this.state = 'idle';
    this._start();
  };

  /** Hält die Wiedergabe an und gibt den Decoder frei. */
  Player.prototype.stop = function () {
    this.session++;
    this._clearTimers();
    this._teardown();
    this.channel = null;
    this._setState('idle');
  };

  /** Sofort neu versuchen (z.B. wenn das Internet zurück ist). */
  Player.prototype.retryNow = function () {
    if (!this.channel) { return; }
    if (this.state === 'playing' || this.state === 'buffering') { return; }
    this._start();
  };

  /**
   * Nach einem Tastendruck: Ton einschalten bzw. Wiedergabe starten, falls der
   * Browser das vor dem ersten Ton verlangt hat. Liefert true, wenn etwas zu tun war.
   */
  Player.prototype.userGesture = function () {
    var handled = false;
    if (this.mutedForAutoplay) {
      this.mutedForAutoplay = false;
      this.video.muted = false;
      handled = true;
    }
    if (this.needsUserGesture) {
      this.needsUserGesture = false;
      this.video.muted = false;
      this._setState('loading');
      this.startedAt = U.now();
      this._tryPlay();
      handled = true;
    }
    if (handled) { this._notify(); }
    return handled;
  };

  /** Meldet eine Änderung, ohne den Zustand zu wechseln (z.B. Ton an/aus). */
  Player.prototype._notify = function () {
    try { this.opts.onState(this.state, this, true); } catch (e) { U.log('onState-Fehler:', e.message); }
  };

  Player.prototype._clearTimers = function () {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null; }
  };

  Player.prototype._teardown = function () {
    var v = this.video;
    if (this.hls) {
      try { this.hls.destroy(); } catch (e) { /* egal */ }
      this.hls = null;
    }
    try { v.pause(); } catch (e2) { /* egal */ }
    if (v.getAttribute('src')) {
      v.removeAttribute('src');
      try { v.load(); } catch (e3) { /* egal */ }
    }
  };

  Player.prototype._start = function () {
    var self = this;
    var ch = this.channel;
    if (!ch) { return; }
    this._clearTimers();
    this._teardown();
    var session = ++this.session;
    var url = ch.streams[this.urlIndex % ch.streams.length];
    this.currentUrl = url;
    this.engine = this._chooseEngine(url);
    this.startedAt = U.now();
    this.lastProgressAt = this.startedAt;
    this.lastPos = -1;
    this.playingSince = 0;
    this.mediaRecoveries = 0;
    this.needsUserGesture = false;
    this.subtitlesAvailable = false;
    if (this.state !== 'failed' && this.state !== 'offline') {
      this._setState(this.totalAttempts > 0 ? 'retrying' : 'loading');
    }
    U.log('Starte', ch.number, ch.name, '– Adresse', (this.urlIndex % ch.streams.length) + 1, 'von',
      ch.streams.length, 'mit', this.engine === 'hlsjs' ? 'hls.js' : 'eingebautem Player');

    if (this.engine === 'hlsjs') {
      this._startHlsJs(url, session);
    } else {
      this._startNative(url, session);
    }
    this.watchdog = setInterval(function () { self._tick(session); }, 1000);
  };

  Player.prototype._startNative = function (url, session) {
    var v = this.video;
    v.setAttribute('src', url);
    try { v.load(); } catch (e) { /* egal */ }
    if (session === this.session) {
      this._tryPlay();
      this._applySubtitles();
    }
  };

  Player.prototype._startHlsJs = function (url, session) {
    var self = this;
    var Hls = window.Hls;
    var config = U.extend({
      enableWorker: true,
      lowLatencyMode: false,
      // Wenig Speicher verbrauchen: Fernseher haben oft nur 1–2 GB RAM.
      backBufferLength: 10,
      maxBufferLength: 20,
      maxMaxBufferLength: 40,
      maxBufferSize: 40 * 1000 * 1000,
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 10,
      manifestLoadingMaxRetry: 2,
      levelLoadingMaxRetry: 4,
      fragLoadingMaxRetry: 6,
      capLevelToPlayerSize: true,
      startLevel: -1,
      abrEwmaDefaultEstimate: 4000000,
      renderTextTracksNatively: true
    }, this.opts.hlsConfig || {});

    var hls = new Hls(config);
    this.hls = hls;
    hls.subtitleDisplay = false;

    hls.on(Hls.Events.MANIFEST_PARSED, function () {
      if (session !== self.session) { return; }
      self._pickAudio();
      self._tryPlay();
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function () {
      if (session === self.session) { self._pickAudio(); }
    });
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, function () {
      if (session === self.session) { self._applySubtitles(); }
    });
    hls.on(Hls.Events.ERROR, function (evt, data) {
      if (session === self.session) { self._onHlsError(data || {}); }
    });
    hls.loadSource(url);
    hls.attachMedia(this.video);
  };

  Player.prototype._pickAudio = function () {
    if (!this.hls) { return; }
    var tracks = this.hls.audioTracks || [];
    if (tracks.length < 2) { return; }
    var idx = pickAudioTrack(tracks);
    if (idx >= 0 && this.hls.audioTrack !== idx) {
      U.log('Tonspur gewählt:', tracks[idx].name || idx);
      this.hls.audioTrack = idx;
    }
  };

  Player.prototype._tryPlay = function () {
    var self = this;
    var session = this.session;
    var p;
    try {
      p = this.video.play();
    } catch (e) {
      return;
    }
    if (p && typeof p.then === 'function') {
      p.then(function () {
        self.needsUserGesture = false;
      }, function (err) {
        if (session !== self.session) { return; }
        if (err && err.name === 'NotAllowedError') {
          // Der Browser will einen Tastendruck, bevor Ton abgespielt wird.
          // Erst stumm versuchen (Bild läuft schon), sonst um OK bitten.
          if (!self.video.muted) {
            U.log('Autoplay mit Ton nicht erlaubt – starte stumm');
            self.video.muted = true;
            self.mutedForAutoplay = true;
            self._notify();
            self._tryPlay();
          } else {
            self.needsUserGesture = true;
            self._setState('needs-gesture');
          }
        } else if (err && err.name !== 'AbortError') {
          U.log('Abspielen abgelehnt:', err.name || err);
        }
      });
    }
  };

  Player.prototype._onHlsError = function (data) {
    var Hls = window.Hls;
    var code = data.response && data.response.code;
    if (code) { this.lastHttpStatus = code; }
    if (!data.fatal) {
      if (data.details !== 'bufferStalledError' && data.details !== 'bufferNudgeOnStall') {
        U.log('hls.js Hinweis:', data.details, code ? 'HTTP ' + code : '');
      }
      return;
    }
    var reason = (data.type || 'Fehler') + '/' + (data.details || '?') + (code ? ' (HTTP ' + code + ')' : '');
    U.log('hls.js Fehler:', reason);

    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.mediaRecoveries < 2) {
      this.mediaRecoveries++;
      if (this.mediaRecoveries === 2) {
        try { this.hls.swapAudioCodec(); } catch (e) { /* egal */ }
      }
      try {
        this.hls.recoverMediaError();
        return;
      } catch (e2) { /* weiter mit Neustart */ }
    }
    if (code === 403 || code === 451) { this.geoBlocked = true; }
    // Antwortet der Server gar nicht (z.B. CORS-Sperre), kann der eingebaute
    // Player des Fernsehers trotzdem funktionieren.
    var noResponse = data.type === Hls.ErrorTypes.NETWORK_ERROR && !code;
    var notNetwork = data.type !== Hls.ErrorTypes.NETWORK_ERROR;
    this._fail(reason, { tryOtherEngine: noResponse || notNetwork });
  };

  Player.prototype._onVideoError = function () {
    var v = this.video;
    var err = v.error;
    if (!this.channel || !err) { return; }
    if (this.hls) {
      // Bei hls.js kümmert sich zuerst hls.js selbst.
      if (this.mediaRecoveries < 2) {
        this.mediaRecoveries++;
        try { this.hls.recoverMediaError(); return; } catch (e) { /* weiter */ }
      }
      this._fail('Videofehler ' + err.code, { tryOtherEngine: true });
      return;
    }
    if (!v.getAttribute('src')) { return; }
    this._fail('Videofehler ' + err.code + (err.message ? ' ' + err.message : ''), { tryOtherEngine: true });
  };

  Player.prototype._fail = function (reason, opts) {
    var self = this;
    var ch = this.channel;
    opts = opts || {};
    if (!ch) { return; }
    this._clearTimers();
    this._teardown();
    this.session++;
    this.totalAttempts++;
    this.urlAttempts++;
    this.lastError = reason;
    U.log('Störung:', reason, '– Versuch', this.totalAttempts);

    var delay;
    if (window.navigator && navigator.onLine === false) {
      this._setState('offline');
      this.retryTimer = setTimeout(function () { self._start(); }, 5000);
      return;
    }

    var alt = this._alternateEngine();
    if (opts.tryOtherEngine && alt && !this.triedOtherEngine) {
      this.triedOtherEngine = true;
      this.forceEngine = alt;
      delay = 300;
    } else if (ch.streams.length > 1 && this.urlAttempts >= 2) {
      this.urlIndex = (this.urlIndex + 1) % ch.streams.length;
      this.urlAttempts = 0;
      this.forceEngine = '';
      this.triedOtherEngine = false;
      delay = this.totalAttempts < ch.streams.length * 2 ? 500 : BACKOFF_MS[Math.min(this.totalAttempts - 1, BACKOFF_MS.length - 1)];
    } else {
      delay = BACKOFF_MS[Math.min(this.totalAttempts - 1, BACKOFF_MS.length - 1)];
    }
    this._setState(this.totalAttempts >= FAIL_AFTER ? 'failed' : 'retrying');
    this.retryTimer = setTimeout(function () { self._start(); }, delay);
  };

  Player.prototype._tick = function (session) {
    if (session !== this.session) { return; }
    var v = this.video;
    var t = U.now();
    var pos = v.currentTime || 0;

    if (this.lastPos >= 0 && pos > this.lastPos + 0.01) {
      this.lastProgressAt = t;
      if (!this.playingSince) {
        this.playingSince = t;
        U.log('Läuft:', this.channel && this.channel.name);
      }
      if (this.state !== 'playing') { this._setState('playing'); }
    }
    this.lastPos = pos;

    if (!this.playingSince) {
      if (!this.needsUserGesture && t - this.startedAt > LOAD_TIMEOUT_MS) {
        this._fail('Zeitüberschreitung beim Laden', { tryOtherEngine: true });
      }
      return;
    }

    if (this.state === 'playing' && t - this.lastProgressAt > BUFFERING_MS) {
      this._setState('buffering');
    }
    if (t - this.lastProgressAt > STALL_MS) {
      this._fail('Bild steht still');
      return;
    }
    if (this.totalAttempts && t - this.playingSince > STABLE_MS) {
      this.totalAttempts = 0;
      this.urlAttempts = 0;
    }
    // Live-Fernsehen soll nie "pausiert" bleiben.
    if (v.paused && !this.needsUserGesture && v.readyState >= 2) {
      this._tryPlay();
    }
  };

  Player.prototype.setSubtitles = function (on) {
    this.subtitles = !!on;
    U.store.set('subtitles', this.subtitles);
    return this._applySubtitles();
  };

  Player.prototype.toggleSubtitles = function () {
    return this.setSubtitles(!this.subtitles);
  };

  Player.prototype._applySubtitles = function () {
    var available = false;
    var i;
    if (this.hls) {
      var tracks = this.hls.subtitleTracks || [];
      var idx = pickSubtitleTrack(tracks);
      available = idx >= 0;
      try {
        if (this.subtitles && idx >= 0) {
          this.hls.subtitleTrack = idx;
          this.hls.subtitleDisplay = true;
        } else {
          this.hls.subtitleDisplay = false;
          this.hls.subtitleTrack = -1;
        }
      } catch (e) { /* egal */ }
    } else {
      var tt = this.video.textTracks;
      if (tt) {
        var chosen = -1;
        for (i = 0; i < tt.length; i++) {
          if (tt[i].kind === 'subtitles' || tt[i].kind === 'captions') {
            if (chosen < 0 || /^de/i.test(tt[i].language || '')) { chosen = i; }
          }
        }
        for (i = 0; i < tt.length; i++) {
          if (tt[i].kind === 'subtitles' || tt[i].kind === 'captions') {
            tt[i].mode = (this.subtitles && i === chosen) ? 'showing' : 'disabled';
          }
        }
        available = chosen >= 0;
      }
    }
    this.subtitlesAvailable = available;
    return { on: this.subtitles, available: available };
  };

  /** Technische Angaben für die Hilfe-Seite (rote Taste). */
  Player.prototype.diagnostics = function () {
    var v = this.video;
    var d = {
      state: this.state,
      engine: this.engine === 'hlsjs' ? 'hls.js' : (this.engine ? 'eingebaut' : '–'),
      url: this.currentUrl,
      urlInfo: this.channel ? ((this.urlIndex % this.channel.streams.length) + 1) + '/' + this.channel.streams.length : '–',
      attempts: this.totalAttempts,
      lastError: this.lastError,
      httpStatus: this.lastHttpStatus,
      geoBlocked: this.geoBlocked,
      quality: '',
      buffer: '',
      dropped: ''
    };
    try {
      if (this.hls && this.hls.levels && this.hls.currentLevel >= 0) {
        var l = this.hls.levels[this.hls.currentLevel];
        if (l) {
          var parts = [];
          if (l.height) { parts.push(l.height + 'p'); }
          if (l.bitrate) { parts.push(Math.round(l.bitrate / 1000) + ' kbit/s'); }
          d.quality = parts.join(', ');
        }
      } else if (v.videoHeight) {
        d.quality = v.videoWidth + '×' + v.videoHeight;
      }
      if (v.buffered && v.buffered.length) {
        d.buffer = (v.buffered.end(v.buffered.length - 1) - v.currentTime).toFixed(1) + ' s';
      }
      if (v.getVideoPlaybackQuality) {
        var q = v.getVideoPlaybackQuality();
        d.dropped = q.droppedVideoFrames + ' von ' + q.totalVideoFrames;
      }
    } catch (e) { /* egal */ }
    return d;
  };

  OFS.Player = Player;
})(window.OFS);
