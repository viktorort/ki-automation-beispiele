# KI-Automation-Beispiele

Drei KI-Agenten mit festem Regelkern in TypeScript: Die KI schlägt vor, feste Regeln prüfen, ein Mensch gibt frei.

## Live ausprobieren

https://bloomwell.viktorort.de

Die drei Agenten laufen als Demo mit n8n und gpt-4.1-mini, mit erfundenen Beispieldaten.

Weitere Automatisierungen, die ich gebaut habe: siehe [BAUSTEINE.md](BAUSTEINE.md).

## Was es macht

Beispielhaft für eine Telemedizin-Plattform mit Partnerapotheken:

1. **Support-Triage.** Eingehende Nachrichten von Patienten und Apotheken werden vorsortiert. Ein Datenschutz-Filter maskiert personenbezogene Daten, bevor die KI den Text sieht. Feste Regeln prüfen danach Medizin- und Notfallhinweise, Zusagen und Präparatsangaben, setzen Team und Reaktionszeit und erzeugen eine Jira- und Slack-Vorschau.
2. **CRM-Datenqualität.** Datensätze werden normalisiert und auf Dubletten, Lücken und Widersprüche geprüft. Die KI schlägt für Dubletten-Gruppen einen Master und die Feldwerte vor. Die Qualitätsquote vorher und nachher und eine HubSpot-Merge-Vorschau entstehen aus festen Regeln.
3. **Fehleranalyse für Entwickler.** Secrets in Logs werden geschwärzt, der Stacktrace wird zerlegt. Die KI nennt Ursache und Fix. Erfundene Dateien und falsche Zitate werden markiert, Schwere-Regeln heben kritische Fälle an.

## Wie es funktioniert

```mermaid
flowchart LR
  E[Eingang] --> F[Feste Regeln vor der KI:<br/>Schwärzen, Zerlegen, Dubletten]
  F --> K[KI schlägt vor<br/>festes JSON-Schema]
  K --> P[Feste Regeln prüfen:<br/>Zitate, Zusagen, Medizin, Schwere]
  P --> M[Mensch gibt frei]
```

Die KI entscheidet nichts allein. Was sie liefert, muss einem JSON-Schema entsprechen und gegen den Originaltext belegt sein. Alles Weitere entscheidet Code, den die Tests absichern.

## Technik

- Regelkern in TypeScript (strict): `src/gemeinsam.ts`, `triage.ts`, `crm.ts`, `fehler.ts`.
- n8n-Code-Knoten kennen keine Module. Die Dateien sind deshalb Skripte ohne `import` und `export`. `tsc` übersetzt sie nach `dist/`, und die übersetzten Dateien werden einfach vor den Code des Knotens gesetzt.
- `n8n/web.json` und `n8n/cockpit.json` sind bereinigte Beispiel-Workflows (Webhook, Datentabelle, Code, Modellaufruf, Antwort). Zugangsdaten, IDs und Webhook-Pfade sind durch Platzhalter ersetzt (`<webhook-pfad>`, `<DATA_TABLE_ID>`, `<TELEGRAM_CHAT_ID>`).
- Modell in der Demo: gpt-4.1-mini.

## Datenschutz und Sicherheit

- Schwärzung vor der KI: E-Mail, Telefon, Adresse, Geburtsdatum, IBAN, Versichertennummer und Namen werden durch Platzhalter ersetzt, Secrets in Logs durch `[GEHEIM]`. Die KI sieht nur den maskierten Text.
- Festes JSON-Schema für jede Modellantwort. Abweichungen werden verworfen.
- Keine Speicherung von Texten. Pro Lauf wird nur eine Zeile mit Art, Status, Dauer, Regel-Ergebnis und Kosten festgehalten.
- Tagesgrenze von 60 Läufen und Kostendeckel (Warnung ab 5 EUR, Sperre ab 8 EUR im Monat).
- Ein Mensch gibt jeden Entwurf frei. Es wird nichts automatisch gesendet.

## Tests

```bash
npm ci && npm test
```

19 Tests prüfen den Regelkern (Datenschutz-Filter, Triage-Regeln, Secrets-Filter, Logzerleger, Fehleranalyse, CRM-Dubletten und Qualitätsquote, Kostendeckel). Die Tests laufen gegen die übersetzten Dateien in `dist/`, also gegen das, was n8n bekommt. Auf GitHub läuft derselbe Befehl in `.github/workflows/tests.yml`.

## Starten

```bash
npm ci
npm run build   # übersetzt src/*.ts nach dist/*.js
npm test
```

Die Workflows aus `n8n/` lassen sich in n8n importieren. Danach Datentabelle, Webhook-Pfade und OpenAI-Zugang eintragen und den Inhalt der Dateien aus `dist/` vor den Code der Knoten setzen.

## Status

Lauffähige Demo mit erfundenen Beispieldaten.
