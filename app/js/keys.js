/*
 * Online-Fernseher – Fernbedienungstasten.
 *
 * Fernseher-Browser melden die Tasten der Fernbedienung sehr unterschiedlich.
 * Hier werden alle bekannten Varianten (Hisense VIDAA, HbbTV/OIPF, Samsung
 * Tizen, LG webOS, Android TV, PC-Tastatur) auf einfache Aktionen abgebildet.
 */
(function (OFS) {
  'use strict';

  var BY_CODE = {
    38: 'UP', 40: 'DOWN', 37: 'LEFT', 39: 'RIGHT',
    13: 'OK', 29443: 'OK', 65376: 'OK', 23: 'OK',
    // Zurück: VIDAA/Android (8), Escape (27), webOS (461), Tizen (10009), BrowserBack (166)
    8: 'BACK', 27: 'BACK', 461: 'BACK', 10009: 'BACK', 166: 'BACK',
    // Programm +/-: Bild auf/ab, HbbTV/OIPF (427/428), Samsung-Altgeräte
    33: 'CH_UP', 427: 'CH_UP', 68: 'CH_UP_LEGACY',
    34: 'CH_DOWN', 428: 'CH_DOWN', 65: 'CH_DOWN_LEGACY',
    457: 'INFO', 73: 'INFO',                 // Info-Taste / "i" am PC
    458: 'GUIDE', 71: 'GUIDE',               // Guide/EPG-Taste / "g" am PC
    403: 'RED', 82: 'RED',                   // Rot / "r"
    404: 'GREEN',                            // Grün
    405: 'YELLOW', 89: 'YELLOW', 460: 'YELLOW', // Gelb / "y" / Untertitel-Taste
    406: 'BLUE', 66: 'BLUE',                 // Blau / "b"
    10221: 'YELLOW',                         // Tizen Untertitel ("Caption")
    415: 'PLAY', 19: 'PAUSE', 413: 'STOP', 10252: 'PLAYPAUSE', 179: 'PLAYPAUSE',
    // Zehnertasten (oben und Ziffernblock)
    48: 'D0', 49: 'D1', 50: 'D2', 51: 'D3', 52: 'D4', 53: 'D5', 54: 'D6', 55: 'D7', 56: 'D8', 57: 'D9',
    96: 'D0', 97: 'D1', 98: 'D2', 99: 'D3', 100: 'D4', 101: 'D5', 102: 'D6', 103: 'D7', 104: 'D8', 105: 'D9'
  };

  var BY_KEY = {
    ArrowUp: 'UP', Up: 'UP', ArrowDown: 'DOWN', Down: 'DOWN',
    ArrowLeft: 'LEFT', Left: 'LEFT', ArrowRight: 'RIGHT', Right: 'RIGHT',
    Enter: 'OK', Accept: 'OK', Select: 'OK',
    Backspace: 'BACK', Escape: 'BACK', Esc: 'BACK', GoBack: 'BACK', BrowserBack: 'BACK',
    ChannelUp: 'CH_UP', PageUp: 'CH_UP', ChannelDown: 'CH_DOWN', PageDown: 'CH_DOWN',
    Info: 'INFO', Guide: 'GUIDE',
    ColorF0Red: 'RED', ColorF1Green: 'GREEN', ColorF2Yellow: 'YELLOW', ColorF3Blue: 'BLUE',
    Subtitle: 'YELLOW', ClosedCaptionToggle: 'YELLOW',
    MediaPlay: 'PLAY', MediaPause: 'PAUSE', MediaStop: 'STOP', MediaPlayPause: 'PLAYPAUSE'
  };

  /**
   * Liefert die Aktion zu einem keydown-Ereignis oder null.
   * Buchstaben-Kürzel (r, g, y, b, i) gelten nur ohne Strg/Alt, damit
   * Browser-Tastenkombinationen am PC weiter funktionieren.
   */
  function actionFor(ev) {
    var code = ev.keyCode || ev.which || 0;
    var key = ev.key || '';
    var action = null;

    if (ev.ctrlKey || ev.altKey || ev.metaKey) { return null; }

    if (key && key !== 'Unidentified' && BY_KEY[key]) {
      action = BY_KEY[key];
    } else if (BY_CODE[code]) {
      action = BY_CODE[code];
    }

    // Buchstaben a/d/g/i/r/y/b nur als Kürzel, wenn wirklich der Buchstabe gemeint ist
    // (65/68 sind auf alten Samsung-Geräten CH-/CH+, am PC "a"/"d").
    if (action === 'CH_UP_LEGACY' || action === 'CH_DOWN_LEGACY') {
      if (key && key.length === 1) {
        action = (key === 'd' || key === 'D') ? 'CH_UP' : ((key === 'a' || key === 'A') ? 'CH_DOWN' : null);
      } else {
        action = action === 'CH_UP_LEGACY' ? 'CH_UP' : 'CH_DOWN';
      }
    }
    if (action && key && key.length === 1 && /[a-z]/i.test(key)) {
      // Am PC: Großbuchstaben (Shift) ignorieren, damit nichts versehentlich auslöst.
      if (key !== key.toLowerCase()) { return null; }
    }
    // Ziffern auch über ev.key erkennen (manche Geräte melden keyCode 229)
    if (!action && /^[0-9]$/.test(key)) {
      action = 'D' + key;
    }
    return action;
  }

  function digitOf(action) {
    if (action && action.length === 2 && action.charAt(0) === 'D') {
      var d = parseInt(action.charAt(1), 10);
      return isNaN(d) ? -1 : d;
    }
    return -1;
  }

  /** Meldet die Tasten bei Fernseher-Systemen an, die das verlangen. */
  function registerTvKeys() {
    // Samsung Tizen
    try {
      if (window.tizen && tizen.tvinputdevice) {
        var names = ['ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow',
          'ColorF3Blue', 'Info', 'Guide', 'Caption', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
          'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop'];
        for (var i = 0; i < names.length; i++) {
          try { tizen.tvinputdevice.registerKey(names[i]); } catch (e) { /* nicht unterstützt */ }
        }
      }
    } catch (e2) { /* egal */ }
    // HbbTV / OIPF Application Manager (manche Hisense-Modelle)
    try {
      var appMgr = document.getElementById('oipfAppMan');
      if (appMgr && appMgr.getOwnerApplication) {
        var app = appMgr.getOwnerApplication(document);
        if (app && app.privateData && app.privateData.keyset) {
          var ks = app.privateData.keyset;
          ks.setValue(ks.RED | ks.GREEN | ks.YELLOW | ks.BLUE | ks.NAVIGATION | ks.VCR | ks.NUMERIC | ks.INFO);
        }
      }
    } catch (e3) { /* egal */ }
  }

  OFS.Keys = {
    actionFor: actionFor,
    digitOf: digitOf,
    registerTvKeys: registerTvKeys
  };
})(window.OFS);
