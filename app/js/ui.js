/*
 * Online-Fernseher – Bildschirmanzeigen.
 *
 * Alles groß, kontrastreich und ohne Menü-Verschachtelung:
 *  - Infoleiste unten (Senderplatz, Name, laufende und nächste Sendung)
 *  - Senderliste mit Programmvorschau (OK-Taste)
 *  - Ziffernanzeige bei Direktwahl
 *  - Hinweise bei Störungen ("Einen Moment bitte …")
 *  - Hilfe-Seite (rote Taste)
 */
(function (OFS) {
  'use strict';

  var U = OFS.U;
  var Epg = OFS.Epg;

  // So lange lädt ein Sender still (schwarzes Bild), bevor "Einen Moment bitte …" erscheint.
  var LOADING_HINT_MS = 5000;

  function $(id) { return document.getElementById(id); }

  function UI(opts) {
    this.epg = opts.epg;
    this.settings = opts.settings || {};
    this.infoTimer = null;
    this.toastTimer = null;
    this.statusTimer = null;
    this.listChannels = [];
    this.listIndex = 0;
    this.listRowsVisible = 9;
    this.infoChannel = null;

    this.n = {
      infobar: $('infobar'),
      ibNumber: $('ib-number'),
      ibBadge: $('ib-badge'),
      ibName: $('ib-name'),
      ibNowTime: $('ib-now-time'),
      ibNowTitle: $('ib-now-title'),
      ibProgress: $('ib-progress'),
      ibProgressFill: $('ib-progress-fill'),
      ibNext: $('ib-next'),
      ibClock: $('ib-clock'),
      ibRemaining: $('ib-remaining'),
      ibFlags: $('ib-flags'),
      number: $('number'),
      toast: $('toast'),
      status: $('status'),
      statusTitle: $('status-title'),
      statusText: $('status-text'),
      statusSpinner: $('status-spinner'),
      list: $('list'),
      listRows: $('list-rows'),
      listClock: $('list-clock'),
      listScroll: $('list-scroll'),
      detailName: $('detail-name'),
      detailNow: $('detail-now'),
      detailUpcoming: $('detail-upcoming'),
      help: $('help'),
      helpDiag: $('help-diag'),
      radio: $('radio'),
      radioBadge: $('radio-badge'),
      radioName: $('radio-name'),
      radioNow: $('radio-now'),
      soundHint: $('soundhint')
    };
  }

  /* ---------- Bausteine ---------- */

  function fillBadge(node, channel) {
    U.clear(node);
    node.style.backgroundColor = channel.color || '#3a4a66';
    if (channel.logo) {
      var img = document.createElement('img');
      img.alt = '';
      img.src = channel.logo;
      img.onerror = function () {
        U.clear(node);
        node.appendChild(document.createTextNode(channel.short));
      };
      node.appendChild(img);
    } else {
      node.appendChild(document.createTextNode(channel.short));
    }
  }

  function remainingText(prog, t) {
    var min = Math.max(0, Math.round((prog.stop - t) / 60000));
    if (min >= 60) {
      var h = Math.floor(min / 60);
      var m = min % 60;
      return 'noch ' + h + ' Std. ' + (m ? m + ' Min.' : '');
    }
    return 'noch ' + min + ' Min.';
  }

  function progTitle(p) {
    return p.title + (p.subtitle ? ' – ' + p.subtitle : '');
  }

  /* ---------- Infoleiste ---------- */

  UI.prototype.showInfoBar = function (channel, opts) {
    var self = this;
    opts = opts || {};
    this.infoChannel = channel;
    this.renderInfoBar(opts.flags);
    U.show(this.n.infobar);
    if (this.infoTimer) { clearTimeout(this.infoTimer); }
    var secs = opts.seconds || this.settings.infoBarSeconds || 6;
    this.infoTimer = setTimeout(function () { self.hideInfoBar(); }, secs * 1000);
  };

  UI.prototype.renderInfoBar = function (flags) {
    var ch = this.infoChannel;
    var n = this.n;
    if (!ch) { return; }
    var t = U.now();
    U.setText(n.ibNumber, ch.number);
    fillBadge(n.ibBadge, ch);
    U.setText(n.ibName, ch.name);
    U.setText(n.ibClock, U.fmtTime(t));
    var nn = this.epg.nowNext(ch, t);
    if (nn.now) {
      U.setText(n.ibNowTime, U.fmtTime(nn.now.start) + ' – ' + U.fmtTime(nn.now.stop));
      U.setText(n.ibNowTitle, progTitle(nn.now));
      n.ibProgressFill.style.width = Math.round(Epg.progress(nn.now, t) * 100) + '%';
      U.show(n.ibProgress);
      U.setText(n.ibRemaining, remainingText(nn.now, t));
    } else {
      U.setText(n.ibNowTime, '');
      U.setText(n.ibNowTitle, this.epg.hasData() ? 'Keine Programminformation' : '');
      U.hide(n.ibProgress);
      U.setText(n.ibRemaining, '');
    }
    U.setText(n.ibNext, nn.next ? 'Danach: ' + U.fmtTime(nn.next.start) + '  ' + progTitle(nn.next) : '');
    if (flags !== undefined) { U.setText(n.ibFlags, flags); }
  };

  UI.prototype.hideInfoBar = function () {
    if (this.infoTimer) { clearTimeout(this.infoTimer); this.infoTimer = null; }
    U.hide(this.n.infobar);
  };

  UI.prototype.isInfoBarVisible = function () {
    return !U.isHidden(this.n.infobar);
  };

  /* ---------- Direktwahl-Ziffern ---------- */

  UI.prototype.showNumber = function (text) {
    U.setText(this.n.number, text);
    U.show(this.n.number);
  };

  UI.prototype.hideNumber = function () {
    U.hide(this.n.number);
  };

  /* ---------- Kurze Hinweise ---------- */

  UI.prototype.toast = function (text, ms) {
    var self = this;
    U.setText(this.n.toast, text);
    U.show(this.n.toast);
    if (this.toastTimer) { clearTimeout(this.toastTimer); }
    this.toastTimer = setTimeout(function () { U.hide(self.n.toast); }, ms || 3000);
  };

  /* ---------- Störungs-/Ladehinweise ---------- */

  UI.prototype.setStatus = function (state, channel, info) {
    var self = this;
    var n = this.n;
    info = info || {};
    if (this.statusTimer) { clearTimeout(this.statusTimer); this.statusTimer = null; }

    function show(title, text, spinner, compact) {
      U.setText(n.statusTitle, title);
      U.setText(n.statusText, text);
      if (spinner) { U.show(n.statusSpinner); } else { U.hide(n.statusSpinner); }
      n.status.className = 'status' + (compact ? ' compact' : '');
    }

    var name = channel ? channel.name : '';
    if (state !== 'loading' && state !== 'retrying') { this.loadingSince = 0; }
    switch (state) {
      case 'loading':
      case 'retrying':
        // Erst anzeigen, wenn der Sender länger als LOADING_HINT_MS lädt: beim
        // normalen Umschalten bleibt das Bild einfach schwarz, bis es kommt.
        // Die Zeit läuft ab dem Umschalten ('loading'); Wiederholungen mit
        // einer anderen Adresse ('retrying') setzen sie nicht zurück.
        if (state === 'loading' || !this.loadingSince) { this.loadingSince = U.now(); }
        U.hide(n.status);
        this.statusTimer = setTimeout(function () {
          show('Einen Moment bitte …', name + ' wird geladen', true, false);
        }, Math.max(0, LOADING_HINT_MS - (U.now() - this.loadingSince)));
        break;
      case 'buffering':
        show('', '', true, true);
        break;
      case 'failed':
        show(name + ' ist gerade nicht erreichbar',
          (info.geoBlocked ? 'Dieser Sender ist nur in Deutschland empfangbar. ' : '') +
          'Wir versuchen es automatisch weiter. Mit ▲ ▼ können Sie einen anderen Sender wählen.', false, false);
        break;
      case 'offline':
        show('Keine Internetverbindung',
          'Bitte prüfen Sie, ob der Router (WLAN-Kasten) eingeschaltet ist. Das Bild kommt von selbst zurück.', false, false);
        break;
      case 'needs-gesture':
        show('Bitte einmal OK drücken', 'Dann startet ' + name + '.', false, false);
        break;
      default:
        U.hide(n.status);
    }
  };

  /** Hinweis, wenn das Bild stumm startet, weil der Browser einen Tastendruck verlangt. */
  UI.prototype.setSoundHint = function (on) {
    if (on) { U.show(this.n.soundHint); } else { U.hide(this.n.soundHint); }
  };

  /* ---------- Radio-Anzeige ---------- */

  UI.prototype.setRadio = function (channel) {
    var n = this.n;
    if (!channel || !channel.radio) {
      U.hide(n.radio);
      return;
    }
    fillBadge(n.radioBadge, channel);
    U.setText(n.radioName, channel.name);
    var nn = this.epg.nowNext(channel);
    U.setText(n.radioNow, nn.now ? progTitle(nn.now) : 'Radio');
    U.show(n.radio);
  };

  /* ---------- Senderliste ---------- */

  UI.prototype.openList = function (channels, index) {
    this.listChannels = channels;
    this.listIndex = U.clamp(index, 0, channels.length - 1);
    U.show(this.n.list);
    this.listRowsVisible = this._computeVisibleRows();
    this.renderList();
  };

  UI.prototype._computeVisibleRows = function () {
    var box = this.n.listScroll;
    var rowH = parseFloat(document.documentElement.style.fontSize || '20') * 3.4;
    var h = box && box.clientHeight ? box.clientHeight : window.innerHeight * 0.75;
    return Math.max(3, Math.floor(h / rowH));
  };

  UI.prototype.closeList = function () {
    U.hide(this.n.list);
  };

  UI.prototype.isListOpen = function () {
    return !U.isHidden(this.n.list);
  };

  UI.prototype.listMove = function (delta, wrap) {
    var len = this.listChannels.length;
    if (!len) { return; }
    var i = this.listIndex + delta;
    if (wrap) {
      i = ((i % len) + len) % len;
    } else {
      i = U.clamp(i, 0, len - 1);
    }
    this.listIndex = i;
    this.renderList();
  };

  UI.prototype.listPage = function (dir) {
    this.listMove(dir * this.listRowsVisible, false);
  };

  UI.prototype.listSelected = function () {
    return this.listChannels[this.listIndex] || null;
  };

  UI.prototype.renderList = function () {
    var n = this.n;
    var chs = this.listChannels;
    var t = U.now();
    var visible = this.listRowsVisible;
    var start = U.clamp(this.listIndex - Math.floor(visible / 2), 0, Math.max(0, chs.length - visible));
    var end = Math.min(chs.length, start + visible);

    U.setText(n.listClock, U.fmtTime(t));
    U.clear(n.listRows);
    for (var i = start; i < end; i++) {
      var ch = chs[i];
      var row = U.el('div', 'row' + (i === this.listIndex ? ' selected' : '') + (ch.isCurrent ? ' current' : ''));
      row.appendChild(U.el('div', 'row-number', ch.number));
      var main = U.el('div', 'row-main');
      main.appendChild(U.el('div', 'row-name', ch.name + (ch.isCurrent ? '  ◀' : '')));
      var nn = this.epg.nowNext(ch, t);
      if (nn.now) {
        main.appendChild(U.el('div', 'row-now', U.fmtTime(nn.now.start) + '  ' + nn.now.title));
        var bar = U.el('div', 'row-progress');
        var fill = U.el('div', 'row-progress-fill');
        fill.style.width = Math.round(Epg.progress(nn.now, t) * 100) + '%';
        bar.appendChild(fill);
        main.appendChild(bar);
      } else if (ch.radio) {
        main.appendChild(U.el('div', 'row-now', 'Radio'));
      }
      row.appendChild(main);
      n.listRows.appendChild(row);
    }
    if (start > 0) { n.listRows.insertBefore(U.el('div', 'row-more', '▲ weitere Sender'), n.listRows.firstChild); }
    if (end < chs.length) { n.listRows.appendChild(U.el('div', 'row-more', '▼ weitere Sender')); }
    this.renderDetail(chs[this.listIndex]);
  };

  UI.prototype.renderDetail = function (ch) {
    var n = this.n;
    U.clear(n.detailNow);
    U.clear(n.detailUpcoming);
    if (!ch) { return; }
    U.setText(n.detailName, ch.number + '  ' + ch.name);
    var t = U.now();
    var progs = this.epg.upcoming(ch, t, 7);
    if (!progs.length) {
      n.detailNow.appendChild(U.el('div', 'detail-empty',
        this.epg.hasData() ? 'Für diesen Sender gibt es keine Programminformationen.' :
          'Programminformationen werden geladen …'));
      return;
    }
    var first = progs[0];
    var running = first.start <= t;
    n.detailNow.appendChild(U.el('div', 'detail-label', running ? 'Jetzt' : 'Als Nächstes'));
    n.detailNow.appendChild(U.el('div', 'detail-time', U.fmtTime(first.start) + ' – ' + U.fmtTime(first.stop) +
      (running ? '   (' + remainingText(first, t) + ')' : '')));
    n.detailNow.appendChild(U.el('div', 'detail-title', first.title));
    if (first.subtitle) { n.detailNow.appendChild(U.el('div', 'detail-subtitle', first.subtitle)); }
    if (running) {
      var bar = U.el('div', 'progress');
      var fill = U.el('div', 'progress-fill');
      fill.style.width = Math.round(Epg.progress(first, t) * 100) + '%';
      bar.appendChild(fill);
      n.detailNow.appendChild(bar);
    }
    if (first.desc) { n.detailNow.appendChild(U.el('div', 'detail-desc', first.desc)); }

    if (progs.length > 1) {
      n.detailUpcoming.appendChild(U.el('div', 'detail-label', 'Danach'));
      for (var i = 1; i < progs.length; i++) {
        var r = U.el('div', 'up-row');
        r.appendChild(U.el('span', 'up-time', U.fmtTime(progs[i].start)));
        r.appendChild(U.el('span', 'up-title', progs[i].title));
        n.detailUpcoming.appendChild(r);
      }
    }
  };

  /* ---------- Hilfe ---------- */

  UI.prototype.openHelp = function (diagLines) {
    var n = this.n;
    U.clear(n.helpDiag);
    for (var i = 0; i < diagLines.length; i++) {
      n.helpDiag.appendChild(U.el('div', 'diag-line', diagLines[i]));
    }
    U.show(n.help);
  };

  UI.prototype.closeHelp = function () {
    U.hide(this.n.help);
  };

  UI.prototype.isHelpOpen = function () {
    return !U.isHidden(this.n.help);
  };

  /** Laufende Anzeigen auffrischen (Uhrzeit, Fortschrittsbalken). */
  UI.prototype.tick = function () {
    if (this.isInfoBarVisible()) { this.renderInfoBar(); }
    if (this.isListOpen()) { this.renderList(); }
  };

  OFS.UI = UI;
})(window.OFS);
