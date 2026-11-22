/*
 * Bildkonverter für den Redaktionsbereich
 *
 * 1. Wandelt jedes ausgewählte Foto vor dem Hochladen im Browser in ein
 *    web-taugliches JPEG um (max. 1600 px Kantenlänge). Damit funktionieren
 *    auch HEIC-Fotos vom iPhone und sehr große Kamerabilder, ohne dass
 *    Redakteure vorher etwas konvertieren müssen.
 * 2. Vergibt saubere Dateinamen (Kleinbuchstaben, keine Umlaute oder
 *    Leerzeichen, Datum davor).
 * 3. Zeigt frisch hochgeladene Bilder sofort als Vorschau an. Decap lädt
 *    Vorschaubilder sonst von der Live-Seite, wo ein neues Foto erst nach
 *    dem nächsten Deploy liegt, und zeigt bis dahin ein kaputtes Bild.
 *
 * Funktionsweise: fängt die Dateiauswahl ab, bevor Decap CMS sie sieht,
 * tauscht die Dateien aus und reicht die Auswahl dann an das CMS weiter.
 */
(function () {
  'use strict';

  var MAX_KANTE = 1600;
  var JPEG_QUALITAET = 0.82;
  var AB_GROESSE_VERKLEINERN = 600 * 1024;
  var IMMER_UMWANDELN = /\.(heic|heif|tif|tiff|bmp)$/i;
  var NIE_UMWANDELN = /\.(svg|gif)$/i;
  var BILD_ENDUNG = /\.(jpe?g|png|webp|avif|gif|svg|heic|heif|tiff?|bmp)$/i;
  var HEIC = /\.(heic|heif)$/i;
  var MARKER = '_svogVorbereitet';

  function dateiname(original, endung) {
    var basis = (original || '')
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    var jetzt = new Date();
    var datum =
      jetzt.getFullYear() +
      '-' +
      String(jetzt.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(jetzt.getDate()).padStart(2, '0');
    // Datum davor: iPhone-Namen wie IMG_0001 wiederholen sich und würden sonst
    // ein älteres Bild gleichen Namens überschreiben.
    if (basis.indexOf(datum) !== 0) basis = datum + '-' + (basis || 'bild');
    return basis + '.' + endung;
  }

  function istBild(datei) {
    return /^image\//.test(datei.type || '') || BILD_ENDUNG.test(datei.name || '');
  }

  function istHeic(datei) {
    return HEIC.test(datei.name || '') || /hei[cf]/i.test(datei.type || '');
  }

  function mussUmgewandeltWerden(datei) {
    var name = datei.name || '';
    if (NIE_UMWANDELN.test(name)) return false;
    if (IMMER_UMWANDELN.test(name) || istHeic(datei)) return true;
    return datei.size > AB_GROESSE_VERKLEINERN;
  }

  var geladeneSkripte = {};
  function ladeSkript(src) {
    if (!geladeneSkripte[src]) {
      geladeneSkripte[src] = new Promise(function (fertig, fehler) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = fertig;
        s.onerror = function () {
          fehler(new Error('Skript nicht ladbar: ' + src));
        };
        document.head.appendChild(s);
      });
    }
    return geladeneSkripte[src];
  }

  function ueberBildElement(blob) {
    return new Promise(function (fertig, fehler) {
      var url = URL.createObjectURL(blob);
      var bild = new Image();
      bild.onload = function () {
        URL.revokeObjectURL(url);
        fertig(bild);
      };
      bild.onerror = function () {
        URL.revokeObjectURL(url);
        fehler(new Error('Format wird vom Browser nicht gelesen'));
      };
      bild.src = url;
    });
  }

  function dekodiere(blob) {
    return createImageBitmap(blob, { imageOrientation: 'from-image' })
      .catch(function () {
        return createImageBitmap(blob);
      })
      .catch(function () {
        return ueberBildElement(blob);
      });
  }

  function lies(datei) {
    return dekodiere(datei).catch(function (fehler) {
      // Safari liest HEIC selbst. Andere Browser brauchen den Decoder.
      if (!istHeic(datei)) throw fehler;
      return ladeSkript('/admin/heic2any.min.js')
        .then(function () {
          return window.heic2any({ blob: datei, toType: 'image/jpeg', quality: 0.92 });
        })
        .then(function (ergebnis) {
          return dekodiere(Array.isArray(ergebnis) ? ergebnis[0] : ergebnis);
        });
    });
  }

  function wandleUm(datei) {
    return lies(datei).then(function (bild) {
      var breite = bild.width || bild.naturalWidth;
      var hoehe = bild.height || bild.naturalHeight;
      var faktor = Math.min(1, MAX_KANTE / Math.max(breite, hoehe));
      var flaeche = document.createElement('canvas');
      flaeche.width = Math.round(breite * faktor);
      flaeche.height = Math.round(hoehe * faktor);
      var stift = flaeche.getContext('2d');
      // Weißer Grund, damit transparente PNGs nicht schwarz werden.
      stift.fillStyle = '#ffffff';
      stift.fillRect(0, 0, flaeche.width, flaeche.height);
      stift.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
      if (bild.close) bild.close();
      return new Promise(function (fertig, fehler) {
        flaeche.toBlob(
          function (blob) {
            if (!blob) return fehler(new Error('JPEG konnte nicht erzeugt werden'));
            fertig(new File([blob], dateiname(datei.name, 'jpg'), { type: 'image/jpeg' }));
          },
          'image/jpeg',
          JPEG_QUALITAET
        );
      });
    });
  }

  function nurUmbenennen(datei) {
    var endung = ((datei.name || '').match(/\.([^.]+)$/) || [, 'jpg'])[1].toLowerCase();
    return new File([datei], dateiname(datei.name, endung), {
      type: datei.type,
      lastModified: datei.lastModified,
    });
  }

  function bereiteVor(datei) {
    if (!istBild(datei)) return Promise.resolve(datei);
    if (!mussUmgewandeltWerden(datei)) return Promise.resolve(nurUmbenennen(datei));
    return wandleUm(datei).catch(function (fehler) {
      // Im Zweifel das Original durchlassen, statt den Upload zu blockieren.
      console.warn('Bildkonverter: ' + datei.name + ' bleibt unverändert.', fehler);
      return nurUmbenennen(datei);
    });
  }

  function markiere(datei) {
    try {
      Object.defineProperty(datei, MARKER, { value: true });
    } catch (e) {
      /* dann eben ohne Marker */
    }
    return datei;
  }

  /* ---------- Hinweis während der Umwandlung ---------- */

  var hinweis = null;
  function zeigeHinweis(text) {
    if (!hinweis) {
      hinweis = document.createElement('div');
      hinweis.setAttribute('role', 'status');
      hinweis.style.cssText =
        'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:100000;' +
        'background:#16361f;color:#fff;border:2px solid #a8842c;border-radius:10px;' +
        'padding:12px 20px;font:600 15px system-ui,-apple-system,sans-serif;' +
        'box-shadow:0 12px 28px -12px rgba(0,0,0,.6)';
      document.body.appendChild(hinweis);
    }
    hinweis.textContent = text;
    hinweis.style.display = 'block';
  }
  function versteckeHinweis() {
    if (hinweis) hinweis.style.display = 'none';
  }

  /* ---------- Sofort-Vorschau für frisch hochgeladene Bilder ---------- */

  var frischeBilder = {};
  var vorschauLaeuft = false;

  function letzterPfadteil(adresse) {
    try {
      var pfad = new URL(adresse, location.href).pathname;
      return decodeURIComponent(pfad.split('/').pop() || '').toLowerCase();
    } catch (e) {
      return '';
    }
  }

  function repariereBild(bild) {
    var src = bild.getAttribute('src') || '';
    if (!src || src.indexOf('blob:') === 0 || src.indexOf('data:') === 0) return;
    var ersatz = frischeBilder[letzterPfadteil(src)];
    if (ersatz && bild.complete && bild.naturalWidth === 0) bild.src = ersatz;
  }

  function repariereDokument(dokument) {
    var bilder = dokument.querySelectorAll('img');
    for (var i = 0; i < bilder.length; i++) repariereBild(bilder[i]);
  }

  function repariereAlle() {
    repariereDokument(document);
    // Die Seitenvorschau rechts liegt in einem eigenen Rahmen.
    var rahmen = document.querySelectorAll('iframe');
    for (var i = 0; i < rahmen.length; i++) {
      try {
        if (rahmen[i].contentDocument) repariereDokument(rahmen[i].contentDocument);
      } catch (e) {
        /* fremder Rahmen, nicht unser Thema */
      }
    }
  }

  function merkeFuerVorschau(datei) {
    if (!istBild(datei)) return;
    frischeBilder[(datei.name || '').toLowerCase()] = URL.createObjectURL(datei);
    if (!vorschauLaeuft) {
      vorschauLaeuft = true;
      setInterval(repariereAlle, 1000);
    }
  }

  document.addEventListener(
    'error',
    function (ereignis) {
      var ziel = ereignis.target;
      if (ziel && ziel.tagName === 'IMG') repariereBild(ziel);
    },
    true
  );

  /* ---------- Dateiauswahl abfangen ---------- */

  function reicheWeiter(feld, dateien) {
    var uebergabe = new DataTransfer();
    dateien.forEach(function (datei) {
      merkeFuerVorschau(datei);
      uebergabe.items.add(markiere(datei));
    });
    feld.files = uebergabe.files;
    feld.dispatchEvent(new Event('change', { bubbles: true }));
  }

  document.addEventListener(
    'change',
    function (ereignis) {
      var feld = ereignis.target;
      if (!feld || feld.tagName !== 'INPUT' || feld.type !== 'file') return;
      var dateien = Array.prototype.slice.call(feld.files || []);
      var offen = dateien.filter(function (datei) {
        return !datei[MARKER] && istBild(datei);
      });
      if (offen.length === 0) return;

      // Das CMS bekommt die Auswahl erst, wenn die Dateien vorbereitet sind.
      ereignis.stopImmediatePropagation();
      if (offen.some(mussUmgewandeltWerden)) {
        zeigeHinweis(offen.length > 1 ? 'Fotos werden vorbereitet …' : 'Foto wird vorbereitet …');
      }

      Promise.all(dateien.map(bereiteVor)).then(function (fertige) {
        versteckeHinweis();
        reicheWeiter(feld, fertige);
      });
    },
    true
  );
})();
