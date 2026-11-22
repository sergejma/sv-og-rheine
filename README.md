# SV OG Rheine – Vereinswebsite

Website des Vereins für Deutsche Schäferhunde (SV) e.V. – Ortsgruppe Rheine.

**Stack:** Next.js 15 (App Router, statischer Export nach `out/`) + [Decap CMS](https://decapcms.org) unter `/admin/`. Keine Datenbank, kein Server: Inhalte liegen als Markdown/YAML im Repo, jede Änderung im CMS erzeugt einen Git-Commit und löst einen neuen Build aus.

## Entwicklung

```bash
npm install
npm run dev      # Entwicklungsserver auf http://localhost:3000
npm run build    # statischer Export nach out/
```

## Inhalte

| Pfad | Inhalt |
| --- | --- |
| `content/berichte/*.md` | News-Berichte (Frontmatter: `title`, `date`, `teaser`, `image`) |
| `content/vorstand.yml` | Vorstand (strukturierte Liste: Name, Funktion, Foto, Kontakt) |
| `content/mitglieder.yml` | Mitglieder (strukturierte Listen: Hundeführer + Mitglieder) |
| `content/pruefungen.yml` | Prüfungsergebnisse (strukturierte Tabellen) |
| `content/seiten/*.md` | Statische Seiten: Impressum, Datenschutz |
| `content/termine.yml` | Terminkalender (Jahr + Liste) |
| `content/galerie.yml` | Galerie-Bildliste |
| `public/uploads/` | Medienordner des CMS |

Der Content-Layer (`lib/content.ts`) liest diese Dateien beim Build mit gray-matter, js-yaml und marked.

## Design

Dunkelgrün (`#16361f` / `#24532f`) mit Messing-Akzent (`#a8842c`). Schriften: Archivo Variable (Überschriften/UI) und Source Serif 4 Variable (Fließtext), selbst gehostet via @fontsource — kein Google-Fonts-CDN (DSGVO).

## CMS-Login (DecapBridge)

Das CMS unter `/admin/` nutzt [DecapBridge](https://decapbridge.com) für den Redakteurs-Login (kein GitHub-Account nötig):

1. Account auf [decapbridge.com](https://decapbridge.com) anlegen.
2. Dort eine neue Site erstellen und mit dem GitHub-Repo `sergejma/sv-og-rheine` verknüpfen.
3. Die PKCE-Auth-Endpunkte der DecapBridge-Site sind in `public/admin/config.yml` unter `backend:` eingetragen (`auth_endpoint`/`auth_token_endpoint` mit der Site-ID). Bei einer neuen DecapBridge-Site diese beiden Pfade aus dem Dashboard-Snippet aktualisieren.
4. Redakteure im DecapBridge-Dashboard per E-Mail einladen — sie erhalten einen Einladungslink und setzen sich ein Passwort.

Als „Decap CMS login URL" in DecapBridge die dauerhafte Adresse eintragen (aktuell `https://stalwart-tarsier-11fda8.netlify.app/admin/`, nach dem Domain-Umzug `https://www.sv-og-rheine.de/admin/`) — keine Deploy-Permalink-URL mit Hash-Präfix.

Danach ist das CMS unter `https://<domain>/admin/` erreichbar; Änderungen werden als Commits ins Repo geschrieben und lösen automatisch einen neuen Build aus.

Zum lokalen Testen des CMS ohne Login: in `public/admin/config.yml` die Zeile `# local_backend: true` einkommentieren und `npx decap-server` parallel zu `npm run dev` starten (`http://localhost:3000/admin/`).

## Fotos im CMS (automatische Umwandlung)

`public/admin/bildkonverter.js` bereitet jedes Foto beim Auswählen im Browser vor, bevor es hochgeladen wird:

- HEIC-Fotos vom iPhone, TIFF, BMP und alles über 600 KB werden in ein JPEG mit maximal 1600 px Kantenlänge umgewandelt. Redakteure müssen nichts vorher konvertieren.
- Dateinamen werden bereinigt (Kleinbuchstaben, keine Umlaute oder Leerzeichen, Datum davor).
- Frisch hochgeladene Bilder erscheinen sofort als Vorschau. Decap lädt Vorschaubilder sonst von der Live-Seite, wo ein neues Foto erst nach dem Deploy liegt.

Der HEIC-Decoder (`heic2any.min.js`, Version 0.0.4) liegt lokal im Admin-Ordner und wird nur geladen, wenn der Browser HEIC nicht selbst lesen kann. Bei den Bildfeldern ist „Von URL einfügen" abgeschaltet (`choose_url: false`), damit keine Pfade ohne `/uploads/` entstehen. Die Website ergänzt fehlende `/uploads/`-Pfade zusätzlich selbst (`bildPfad` in `lib/content.ts`).

## Deployment (all-inkl)

Jeder Push auf `main` (auch durch CMS-Commits) startet den Workflow `.github/workflows/deploy.yml`: Er baut die Seite (`npm run build`) und lädt den Ordner `out/` per FTPS (lftp) auf den all-inkl-Webspace. Die Zugangsdaten liegen als Repo-Secrets `FTP_SERVER`, `FTP_USERNAME` und `FTP_PASSWORD` vor.
