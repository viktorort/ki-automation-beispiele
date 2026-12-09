// Prüft den Regelkern (TypeScript in src/, übersetzt nach dist/) so, wie ihn n8n bekommt: als Skript ohne import/export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const lese = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const lade = (name) => lese(`dist/${name}`);
const REGELN = ['gemeinsam.js', 'triage.js', 'crm.js', 'fehler.js'].map(lade).join('\n');
const R = new Function(REGELN + '\nreturn { maskiere, pruefeTriage, schwaerze, zerlegeLog, pruefeFehler, parseCrm, analysiereCrm, pruefeCrm, normTelefon, normName, kostenCt, monatsSumme, levenshtein, aehnlichkeit };')();

const typen = (m) => Object.fromEntries(m.treffer.map((t) => [t.typ, t.anzahl]));

// ---------- Regelkern liegt als TypeScript vor ----------
test('Regelkern: TypeScript-Quellen und übersetzte Dateien gehören zusammen', () => {
  for (const n of ['gemeinsam', 'triage', 'crm', 'fehler']) {
    assert.ok(existsSync(new URL(`../src/${n}.ts`, import.meta.url)), `src/${n}.ts fehlt`);
    assert.ok(lade(`${n}.js`).length > 500, `code/${n}.js leer`);
  }
  assert.ok(existsSync(new URL('../tsconfig.json', import.meta.url)));
  assert.match(lese('tsconfig.json'), /"strict": true/);
  assert.doesNotMatch(REGELN, /^\s*(import|export) /m, 'n8n-Code-Knoten kennen keine Module');
});

// ---------- Probe 1: Datenschutz-Filter ----------
test('Datenschutz-Filter: E-Mail, Telefon, Geburtsdatum, IBAN, Versichertennummer, Adresse, PLZ und Name', () => {
  const text = 'Hallo, hier ist Anna Muster. Meine Mail ist anna.muster@example.de, Telefon 0170 12 34 56 78 oder +49 30 123456. Geboren am 12.03.1985. '
    + 'IBAN DE89 3704 0044 0532 0130 00, Versichertennummer A123456789. Wohnhaft Musterstraße 2, 12345 Musterstadt. Bestellung B-48213 und Rezept R-2291 fehlen noch. Viele Grüße\nAnna Muster';
  const m = R.maskiere(text);
  for (const roh of ['anna.muster@example.de', '0170', '30 123', '12.03.1985', 'DE89', 'A123456789', 'Musterstraße', '12345', 'Musterstadt', 'Anna', 'Muster']) assert.ok(!m.text.includes(roh), `${roh} noch im Text: ${m.text}`);
  for (const platz of ['[E-MAIL]', '[TELEFON]', '[DATUM]', '[IBAN]', '[VERSICHERTENNR]', '[ADRESSE]', '[PLZ ORT]', '[NAME]']) assert.ok(m.text.includes(platz), platz);
  assert.deepEqual(typen(m), { 'E-MAIL': 1, 'IBAN': 1, 'DATUM': 1, 'VERSICHERTENNR': 1, 'TELEFON': 2, 'ADRESSE': 1, 'PLZ ORT': 1, 'NAME': 2 });
  // Bestell- und Rezeptnummern bleiben als Referenz stehen
  assert.ok(m.text.includes('B-48213') && m.text.includes('R-2291'));
  assert.ok(m.text.includes('Hallo, hier ist [NAME]'));
});
test('Datenschutz-Filter: weitere Schreibweisen und Fälle, die stehen bleiben', () => {
  assert.equal(R.maskiere('Zum 1985-03-12 und am 5. März 1990 sowie 05/06/2001.').text, 'Zum [DATUM] und am [DATUM] sowie [DATUM].');
  assert.equal(R.maskiere('Beispielweg 22 und Hauptweg 5a').text, '[ADRESSE] und [ADRESSE]');
  assert.equal(R.maskiere('Mein Name ist Erika Beispiel, ich melde mich.').text, 'Mein Name ist [NAME], ich melde mich.');
  // keine Treffer: Bestellnummer mit Nullen, Mengen, Datum ohne Jahr, Ich bin Patient
  const bleibt = 'Ich bin Patient. Bestellung B-048213 vom 05.12. Menge 0,5 Stück, Rezept R-2291, 2 Wochen her.';
  const m = R.maskiere(bleibt);
  assert.equal(m.text, bleibt);
  assert.deepEqual(m.treffer, []);
  assert.equal(R.maskiere('Kontakt: a@b.de, c@d.org').treffer[0].anzahl, 2);
});

// ---------- Probe 1: Regeln nach der KI ----------
const MASK = 'Hallo, ich warte seit Tagen auf den Status meines Rezepts R-2291 und Bestellung B-48213. Bitte meldet euch bei [E-MAIL], danke und viele Grüße [NAME]';
const TRI = (extra = {}) => ({ verwertbar: true, kategorie: 'Rezeptstatus', dringlichkeit: 'mittel', zusammenfassung: 'Der Patient fragt nach dem Status seines Rezepts.',
  zitat: 'warte seit Tagen auf den Status meines Rezepts R-2291', antwort: 'Hallo, danke für Deine Nachricht. Wir schauen uns Dein Rezept R-2291 an und melden uns mit dem Stand. Kannst Du uns bestätigen, welche Apotheke Du gewählt hast?', team: 'Kundenservice', ...extra });
const tri = (extra, ctx = {}) => R.pruefeTriage(TRI(extra), { absender: 'Patient', maskiert: MASK, treffer: [], ...ctx });
test('Triage: sauberer Entwurf, Team, Reaktionszeit und Jira-Vorschau', () => {
  const r = tri();
  assert.equal(r.brauchbar, true);
  assert.equal(r.inhalt.status, 'Entwurf bereit, wartet auf Freigabe');
  assert.deepEqual(r.inhalt.markierungen, []);
  assert.equal(r.inhalt.team, 'Kundenservice');
  assert.equal(r.inhalt.sla, '8 Std.');
  assert.equal(tri({ dringlichkeit: 'hoch' }).inhalt.sla, '2 Std.');
  assert.equal(tri({ dringlichkeit: 'niedrig' }).inhalt.sla, '24 Std.');
  assert.equal(r.inhalt.jira.projekt, 'SUP');
  assert.match(r.inhalt.jira.titel, /^Rezeptstatus: /);
  assert.ok(r.regeln.every((x) => x.ok), JSON.stringify(r.regeln.filter((x) => !x.ok)));
  assert.equal(r.regeln.length, 8);
  // Apotheke: Team Apotheken-Support
  assert.equal(tri({ team: 'Kundenservice' }, { absender: 'Apotheke' }).inhalt.team, 'Apotheken-Support');
  // Patient bekommt nie Apotheken-Support
  assert.equal(tri({ team: 'Apotheken-Support' }).inhalt.team, 'Kundenservice');
});
test('Triage: Medizinregel ersetzt den KI-Entwurf durch festen Text und setzt Medical Operations', () => {
  const med = 'Ich habe seit der Einnahme Schwindel und frage, ob ich die Dosis ändern soll. Bestellung B-48213 ist da.';
  const r = R.pruefeTriage(TRI({ kategorie: 'Sonstiges', antwort: 'Nimm einfach weniger.', zitat: 'seit der Einnahme Schwindel' }), { absender: 'Patient', maskiert: med, treffer: [] });
  assert.equal(r.inhalt.kategorie, 'Medizinische Frage');
  assert.equal(r.inhalt.team, 'Medical Operations');
  assert.doesNotMatch(r.inhalt.antwort, /weniger/);
  assert.match(r.inhalt.antwort, /medizinische/);
  assert.match(r.inhalt.antwort, /keine medizinische Auskunft per Automatik/);
  assert.equal(r.inhalt.status, 'An Medical Operations');
  assert.doesNotMatch(r.inhalt.antwort, /112/);
  // Kategorie der KI allein genügt auch
  assert.equal(tri({ kategorie: 'Medizinische Frage' }).inhalt.team, 'Medical Operations');
  // Apotheke mit Medizinwort geht ebenfalls an Medical Operations
  assert.equal(R.pruefeTriage(TRI(), { absender: 'Apotheke', maskiert: 'Ein Patient meldet Nebenwirkungen nach R-2291 und braucht Rückmeldung bald.', treffer: [] }).inhalt.team, 'Medical Operations');
});
test('Triage: Notfallwörter setzen Dringlichkeit hoch und den Hinweis auf 112', () => {
  const r = R.pruefeTriage(TRI({ dringlichkeit: 'niedrig', zitat: 'Atemnot nach R-2291' }), { absender: 'Patient', maskiert: 'Mein Mann hat Atemnot nach R-2291, bitte schnell melden.', treffer: [] });
  assert.equal(r.inhalt.dringlichkeit, 'hoch');
  assert.equal(r.inhalt.sla, '2 Std.');
  assert.match(r.inhalt.antwort, /112/);
  assert.equal(r.inhalt.team, 'Medical Operations');
  assert.ok(r.inhalt.jira.labels.includes('notfallwort'));
});
test('Triage: Zusagen, Präparatsangaben, Zitat und Länge markieren und Mensch prüft', () => {
  for (const wort of ['Das erstatten wir garantiert.', 'Wir melden uns heute noch.', 'Das ist morgen da.', 'Wir klären das sofort.', 'Ich habe es versprochen.']) {
    const r = tri({ antwort: wort });
    assert.ok(r.inhalt.markierungen.some((m) => m.grund.startsWith('Zusage')), wort);
    assert.equal(r.inhalt.status, 'Mensch prüft', wort);
    assert.equal(r.regeln[3].ok, false);
  }
  assert.equal(tri({ antwort: 'Guten Morgen, wir schauen uns das an.' }).inhalt.markierungen.length, 0);
  for (const wort of ['Wir haben die Sorte nicht.', 'Gern 10 Gramm.', 'Mit 20 mg THC.', 'Ein CBD Extrakt wäre möglich.']) {
    const r = tri({ antwort: wort });
    assert.ok(r.inhalt.markierungen.some((m) => m.grund.startsWith('Präparatsangabe')), wort);
    assert.equal(r.inhalt.status, 'Mensch prüft');
  }
  const erfunden = tri({ zitat: 'Das steht so nicht da im Text' });
  assert.equal(erfunden.inhalt.zitat, '');
  assert.equal(erfunden.inhalt.status, 'Mensch prüft');
  assert.equal(erfunden.regeln[1].ok, false);
  const lang = tri({ antwort: 'Hallo. ' + 'Wir schauen uns das an. '.repeat(60) });
  assert.ok(lang.inhalt.antwort.length <= 700);
  assert.equal(lang.regeln[5].ok, false);
  // Präparat nicht verfügbar bei Patienten: Medical Operations und Hinweis, kein Präparatsvorschlag
  const pr = tri({ kategorie: 'Präparat nicht verfügbar', team: 'Kundenservice' });
  assert.equal(pr.inhalt.team, 'Medical Operations');
  assert.match(pr.inhalt.jira.beschreibung, /Präparatsanpassung durch Arzt nötig/);
  assert.equal(pr.inhalt.status, 'An Medical Operations');
  assert.equal(R.pruefeTriage({ verwertbar: true }, { absender: 'Patient', maskiert: MASK, treffer: [] }).brauchbar, false);
});

// ---------- Probe 3: Secrets-Filter und Logzerleger ----------
const LOG = `2026-12-07T10:15:02.114Z ERROR TypeError: Cannot read properties of undefined (reading 'id')
    at buildOrder (/app/src/orders/build-order.ts:42:17)
    at async handler (/app/src/api/checkout.ts:88:5)
    at Layer.handle [as handle_request] (/app/node_modules/express/lib/router/layer.js:95:5)
    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)
2026-12-07T10:15:03.001Z ERROR upstream returned status 502 for POST /api/checkout (order B-48213)
2026-12-07T10:15:04.001Z ERROR upstream returned status 503 for POST /api/checkout (order B-48214)`;
test('Secrets-Filter: Bearer, sk-, JWT, AWS, Zugangsdaten in URLs, Verbindungszeichenfolgen, Schlüssel-Wert-Paare', () => {
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTYifQ', 'abcdefGHIJ123456'].join('.');
  const roh = [`Authorization: Bearer abcDEF1234567890xyz`, 'key sk-proj-abcdefghijklmnop1234', `token ${jwt}`, 'aws AKIA' + 'IOSFODNN7EXAMPLE', 'url https://user:pass@example.com/x',
    'db postgres://admin:geheim@db.internal:5432/app', 'api_key=abc123 und password: hunter2 und secret="xyz"', 'apikey=ZZZ999'].join('\n');
  const s = R.schwaerze(roh);
  for (const geheim of ['abcDEF1234567890xyz', 'sk-proj-abcdefghijklmnop1234', jwt, 'AKIA' + 'IOSFODNN7EXAMPLE', 'user:pass', 'admin:geheim', 'abc123', 'hunter2', 'xyz"', 'ZZZ999']) assert.ok(!s.text.includes(geheim), `${geheim} im Text`);
  assert.match(s.text, /Bearer \[GEHEIM\]/);
  assert.match(s.text, /postgres:\/\/\[GEHEIM\]@db\.internal/);
  assert.match(s.text, /https:\/\/\[GEHEIM\]@example\.com/);
  assert.match(s.text, /api_key=\[GEHEIM\]/);
  const z = Object.fromEntries(s.arten.map((t) => [t.typ, t.anzahl]));
  assert.deepEqual(z, { 'Verbindungszeichenfolge': 1, 'Zugangsdaten in URL': 1, 'Bearer-Token': 1, 'JWT': 1, 'API-Schlüssel (sk-)': 1, 'AWS-Schlüssel': 1, 'Schlüssel-Wert-Paar': 4 });
  assert.equal(s.anzahl, 10);
  // Ohne Geheimnisse bleibt das Log unverändert
  const sauber = R.schwaerze(LOG);
  assert.equal(sauber.text, LOG);
  assert.equal(sauber.anzahl, 0);
  // Bearer mit JWT zählt nur einmal
  assert.equal(R.schwaerze('Authorization: Bearer ' + jwt).anzahl, 1);
});
test('Logzerleger: Fehlertyp, Meldung, Frames, erster eigener Frame, HTTP-Status, Wiederholungen', () => {
  const t = R.zerlegeLog(LOG);
  assert.equal(t.fehlertyp, 'TypeError');
  assert.equal(t.meldung, "Cannot read properties of undefined (reading 'id')");
  assert.equal(t.frames.length, 4);
  assert.deepEqual(t.frames[0], { funktion: 'buildOrder', datei: '/app/src/orders/build-order.ts', zeile: 42, spalte: 17 });
  assert.deepEqual(t.frame, { datei: '/app/src/orders/build-order.ts', zeile: 42, funktion: 'buildOrder' });
  assert.equal(t.http, 502);
  assert.equal(t.wiederholungen, 2); // zwei gleichartige Upstream-Zeilen (502 und 503)
  // erster eigener Frame überspringt node_modules und node:internal
  const nur = R.zerlegeLog('Error: boom\n    at x (/app/node_modules/a/b.js:1:1)\n    at y (node:internal/foo:2:2)\n    at z (/app/lib/z.js:3:4)');
  assert.deepEqual(nur.frame, { datei: '/app/lib/z.js', zeile: 3, funktion: 'z' });
  // Frame ohne Funktionsname
  assert.equal(R.zerlegeLog('Error: x\n    at /app/a.js:5:6').frames[0].funktion, '<anonym>');
  // gleichartige Zeilen
  const wdh = R.zerlegeLog('2026-12-07T10:00:01Z ERROR ConnectionError: timeout after 3000 ms\n2026-12-07T10:00:02Z ERROR ConnectionError: timeout after 3000 ms\n2026-12-07T10:00:09Z ERROR ConnectionError: timeout after 3100 ms\nandere Zeile');
  assert.equal(wdh.wiederholungen, 3);
  assert.equal(wdh.fehlertyp, 'ConnectionError');
  assert.equal(R.zerlegeLog('nur Text ohne Fehler').fehlertyp, '');
  // Anfragezeile mit Status am Ende (Express-Log), zweimal gleich
  const req = R.zerlegeLog('2026-12-09T10:14:02.311Z ERROR checkout POST /api/orders 500\nTypeError: x is undefined\n    at a (/app/src/a.ts:1:1)\n2026-12-09T10:14:05.902Z ERROR checkout POST /api/orders 500');
  assert.equal(req.http, 500);
  assert.equal(req.wiederholungen, 2);
});
const FKI = (extra = {}) => ({ verwertbar: true, ursache: 'Vermutlich ist die Bestellung beim Aufruf von buildOrder noch nicht geladen.', komponente: 'Bestell-API', schwere: 'mittel',
  reproduktion: ['Checkout mit leerem Warenkorb öffnen', 'Bestellung abschicken', 'Fehler im Log prüfen'], fix: 'In build-order.ts vor dem Zugriff auf id prüfen, ob die Bestellung existiert.', doku: 'TypeError bei leerer Bestellung im Checkout.',
  zitat: "TypeError: Cannot read properties of undefined (reading 'id')", ...extra });
const fk = (extra, log = LOG) => { const g = R.schwaerze(log); return R.pruefeFehler(FKI(extra), { log: g.text, geschwaerzt: { anzahl: g.anzahl, arten: g.arten }, teile: R.zerlegeLog(g.text) }); };
test('Fehleranalyse: erfundene Datei und falsches Zitat werden markiert', () => {
  const ok = fk();
  assert.equal(ok.inhalt.markierungen.length, 0);
  assert.equal(ok.inhalt.status, 'Entwurf bereit, wartet auf Freigabe');
  assert.ok(ok.regeln.every((x) => x.ok), JSON.stringify(ok.regeln.filter((x) => !x.ok)));
  assert.equal(ok.inhalt.jira.projekt, 'DEV');
  assert.equal(ok.inhalt.slack.kanal, '#dev-alerts');
  const erf = fk({ fix: 'Ändere src/services/erfunden.ts und build-order.ts.' });
  assert.deepEqual(erf.inhalt.markierungen, [{ stelle: 'src/services/erfunden.ts', grund: 'Datei steht nicht im Log' }]);
  assert.equal(erf.inhalt.status, 'Mensch prüft');
  assert.equal(erf.regeln[2].ok, false);
  // Produktnamen sind keine Dateien
  assert.equal(fk({ ursache: 'Vermutlich ein Problem in Node.js bei buildOrder.' }).inhalt.markierungen.length, 0);
  const zit = fk({ zitat: 'Diese Zeile steht nicht im Log' });
  assert.equal(zit.inhalt.zitat, '');
  assert.equal(zit.inhalt.status, 'Mensch prüft');
  assert.equal(fk({ ursache: '' }).brauchbar, false);
});
test('Fehleranalyse: Schwere mindestens hoch bei 5xx und payment, checkout, prescription, rezept, order', () => {
  const r = fk({ schwere: 'niedrig' });
  assert.equal(r.inhalt.schwere, 'hoch');
  assert.equal(r.inhalt.jira.prioritaet, 'Hoch');
  assert.match(r.regeln[4].detail, /angehoben/);
  assert.equal(fk({ schwere: 'kritisch' }).inhalt.schwere, 'kritisch');
  // 4xx löst die Regel nicht aus, ebenso kein kritisches Wort
  const vier = LOG.replace(/status 50\d/g, 'status 404');
  assert.equal(fk({ schwere: 'niedrig' }, vier).inhalt.schwere, 'niedrig');
  const neutral = 'ERROR TypeError: x is not a function\n    at foo (/app/src/a.ts:1:1)\nERROR upstream returned status 500 for GET /api/health';
  assert.equal(fk({ schwere: 'mittel', zitat: 'upstream returned status 500', ursache: 'Vermutlich fehlt eine Funktion.', fix: 'Funktion in a.ts ergänzen.' }, neutral).inhalt.schwere, 'mittel');
  // Secrets gefunden: Hinweis "Schlüssel rotieren" im Ticket
  const mitKey = fk({}, LOG + '\nERROR config api_key=sk-' + 'abcdefghijklmnopqrstuv failed');
  assert.equal(mitKey.inhalt.geschwaerzt.anzahl, 1);
  assert.match(mitKey.inhalt.jira.beschreibung, /Schlüssel rotieren/);
  assert.ok(mitKey.inhalt.jira.labels.includes('schluessel-rotieren'));
  assert.doesNotMatch(fk().inhalt.jira.beschreibung, /rotieren/);
});

// ---------- Probe 2: CRM ----------
const KOPF = 'id;name;email;telefon;plz;ort;phase;letzte_bestellung';
const CSV = [KOPF,
  '1;Adler Apotheke e.K.;Info@Adler-Apotheke.de;030 12345;10001;Beispielstadt;Kunde;2026-11-02',
  '2;ADLER APOTHEKE;info@adler-apotheke.de;;10001;Beispielstadt;Kunde;2026-11-20',
  '3;Rosen Apotheke;kontakt@rosen-apo.de;+49 3022 999888;10002;Musterhausen;Kunde;2026-10-10',
  '4;Rosen-Apotheke Inh. M. Roth;;0049 3022 999888;10002;Musterhausen;Kunde;',
  '5;Linden Apotheke;linden@apo.de;03033 5551;10003;Testdorf;Kunde;2026-09-01',
  '6;Linden Apotheke;linden@apo.de;03033 5551;10003;Testdorf;Kunde;2026-09-01',
  '7;Sonnen Apotheke;sonnen(at)apo;0171 222;6558;;Lead;2026-08-01',
  '8;Löwen Apotheke;loewen@apo.de;03022 777;10002;Elz;Lead;',
  '9;Stern Apotheke;stern@apo.de;03022 888;10002;Musterhausen;Lead;'].join('\n');
test('CRM: Einlesen prüft Kopfzeile, Felderzahl, doppelte ids und Zeilenzahl', () => {
  assert.equal(R.parseCrm(CSV).ok, true);
  assert.equal(R.parseCrm(CSV).daten.length, 9);
  assert.equal(R.parseCrm('id;name\n1;a\n2;b\n3;c').ok, false);
  assert.equal(R.parseCrm(KOPF + '\n1;a;b;c;d;e;f').ok, false);   // 7 Felder
  assert.equal(R.parseCrm(KOPF + '\n1;a;;;;;;\n1;b;;;;;;\n3;c;;;;;;').ok, false);   // id doppelt
  assert.equal(R.parseCrm(KOPF + '\n1;a;;;;;;\n2;b;;;;;;').ok, false);   // zu wenige
  assert.equal(R.parseCrm(KOPF + '\n' + Array.from({ length: 41 }, (_, i) => `${i};a;;;;;;`).join('\n')).ok, false);
  assert.equal(R.parseCrm(KOPF + '\n1;a;;;;;;\n2;b;;;;;;\n3;' + 'x'.repeat(300) + ';;;;;;').ok, false);   // Zeile zu lang
});
test('CRM: Normalisieren', () => {
  assert.equal(R.normTelefon('030 12345'), '+4930' + '12345');
  assert.equal(R.normTelefon('0049 3022 999888'), '+493022999888');
  assert.equal(R.normTelefon('+49 (0) 3022 999888'), '+493022999888');
  assert.equal(R.normTelefon('3022-999888'), '+493022999888');
  assert.equal(R.normTelefon(''), '');
  assert.equal(R.normName('Adler Apotheke e.K.'), 'Adler Apotheke');
  assert.equal(R.normName('ADLER APOTHEKE'), 'Adler Apotheke');
  assert.equal(R.normName('Rosen-Apotheke Inh. M. Roth'), 'Rosen-Apotheke M Roth');
  assert.equal(R.normName('Adler Apotheke GmbH'), 'Adler Apotheke GmbH');
});
test('CRM: Dubletten nach E-Mail, Telefon und Namensähnlichkeit bei gleicher PLZ, Union-Find gruppiert', () => {
  const a = R.analysiereCrm(R.parseCrm(CSV).daten);
  assert.deepEqual(a.gruppen.map((g) => g.ids), [['1', '2'], ['3', '4'], ['5', '6']]);
  assert.match(a.gruppen[0].grund, /gleiche E-Mail/);
  assert.match(a.gruppen[1].grund, /gleiche Telefonnummer/);
  assert.doesNotMatch(a.gruppen[1].grund, /E-Mail/);
  // Levenshtein
  assert.equal(R.levenshtein('kitten', 'sitting'), 3);
  assert.ok(R.aehnlichkeit('rosen apotheke', 'rosen apotheke m roth') < 0.85);
  assert.ok(R.aehnlichkeit('linden apotheke', 'lindn apotheke') >= 0.85);
  // Namensähnlichkeit zählt nur bei gleicher PLZ
  const daten = R.parseCrm(KOPF + '\n1;Linden Apotheke;a@x.de;0111 1;10003;Testdorf;Kunde;2026-01-01\n2;Lindn Apotheke;b@x.de;0222 2;10003;Testdorf;Kunde;2026-01-01\n3;Lindn Apotheke;c@x.de;0333 3;12345;Berlin;Kunde;2026-01-01').daten;
  assert.deepEqual(R.analysiereCrm(daten).gruppen.map((g) => g.ids), [['1', '2']]);
  // Kette: A teilt E-Mail mit B, B Telefon mit C, alle in einer Gruppe
  const kette = R.parseCrm(KOPF + '\n1;Aaa;a@x.de;0111;11111;X;Kunde;2026-01-01\n2;Bbb;a@x.de;0222;22222;Y;Kunde;2026-01-01\n3;Ccc;c@x.de;0222;33333;Z;Kunde;2026-01-01').daten;
  assert.deepEqual(R.analysiereCrm(kette).gruppen.map((g) => g.ids), [['1', '2', '3']]);
});
test('CRM: Lücken und Widersprüche', () => {
  const a = R.analysiereCrm(R.parseCrm(CSV).daten);
  assert.deepEqual(a.luecken, [{ id: '2', felder: ['telefon'] }, { id: '4', felder: ['email'] }, { id: '7', felder: ['ort'] }]);
  const grund = (id) => a.widersprueche.filter((w) => w.id === id).map((w) => w.grund);
  assert.ok(grund('7').includes('E-Mail ungültig'));
  assert.ok(grund('7').includes('PLZ nicht 5 Ziffern'));
  assert.ok(grund('7').includes('Phase Lead, aber letzte Bestellung gefüllt'));
  assert.ok(grund('4').includes('Phase Kunde ohne letzte Bestellung'));
  // PLZ 10002 mit Musterhausen (3, 4, 9) und Elz (8): nur die Minderheit wird gemeldet
  assert.ok(grund('8').some((g) => g.startsWith('PLZ 10002 mit verschiedenen Orten')));
  assert.ok(!grund('3').some((g) => g.startsWith('PLZ 10002')));
});
const GRUPPEN_KI = (extra = {}) => ({ verwertbar: true, gruppen: [
  { gruppe: 1, master: '2', felder: { name: 'Adler Apotheke', email: 'info@adler-apotheke.de', telefon: '030 12345', plz: '10001', ort: 'Beispielstadt', phase: 'Kunde', letzte_bestellung: '2026-11-20' }, begruendung: 'Datensatz 2 hat die neueste Bestellung.' },
  { gruppe: 2, master: '3', felder: { name: 'Rosen Apotheke', email: 'kontakt@rosen-apo.de', telefon: '', plz: '10002', ort: 'Musterhausen', phase: 'Kunde', letzte_bestellung: '2026-10-10' }, begruendung: 'Datensatz 3 ist vollständig.' },
  { gruppe: 3, master: '5', felder: { name: '', email: '', telefon: '', plz: '', ort: '', phase: '', letzte_bestellung: '' }, begruendung: 'Beide Datensätze sind gleich.' },
], ...extra });
test('CRM: KI-Zusammenführung, Quote vorher und nachher, HubSpot-Vorschau', () => {
  const daten = R.parseCrm(CSV).daten;
  const r = R.pruefeCrm(daten, GRUPPEN_KI(), false);
  const i = r.inhalt;
  assert.equal(i.datensaetze, 9);
  assert.equal(i.dubletten.length, 3);
  assert.ok(i.dubletten.every((d) => d.ok), JSON.stringify(i.dubletten));
  assert.equal(i.dubletten[0].felder.email, 'info@adler-apotheke.de');
  assert.equal(i.dubletten[0].felder.telefon, '+4930' + '12345');   // übernommener Wert in fester Normalform
  assert.deepEqual(i.hubspot, [
    { methode: 'POST', pfad: '/crm/v3/objects/contacts/merge', inhalt: { primaryObjectId: '2', objectIdToMerge: '1' } },
    { methode: 'POST', pfad: '/crm/v3/objects/contacts/merge', inhalt: { primaryObjectId: '3', objectIdToMerge: '4' } },
    { methode: 'POST', pfad: '/crm/v3/objects/contacts/merge', inhalt: { primaryObjectId: '5', objectIdToMerge: '6' } },
  ]);
  // vorher: nur die Datensätze 9? (Stern: Phase Lead ohne Bestellung, Mail, Telefon, PLZ, Ort gefüllt, Format schon normal?) Darum nur ein Vergleich vorher gegenüber nachher
  assert.ok(i.quote.vorher >= 0 && i.quote.vorher < 1);
  assert.ok(i.quote.nachher > i.quote.vorher, `${i.quote.vorher} -> ${i.quote.nachher}`);
  assert.equal(i.status, 'Entwurf bereit, wartet auf Freigabe');
  assert.ok(r.regeln.every((x) => x.ok), JSON.stringify(r.regeln.filter((x) => !x.ok)));
  assert.equal(r.zaehler, 9);
});
test('CRM: KI-Merge mit erfundenem Wert oder fremdem Master wird verworfen', () => {
  const daten = R.parseCrm(CSV).daten;
  const erfunden = GRUPPEN_KI();
  erfunden.gruppen[0].felder.email = 'erfunden@adler.de';
  const r = R.pruefeCrm(daten, erfunden, false);
  assert.equal(r.inhalt.dubletten[0].ok, false);
  assert.equal(r.inhalt.dubletten[0].felder.email, undefined);
  assert.equal(r.inhalt.status, 'Mensch prüft');
  assert.equal(r.inhalt.hubspot.length, 2);   // nur die geprüften Gruppen
  assert.equal(r.regeln[4].ok, false);
  const fremd = GRUPPEN_KI();
  fremd.gruppen[1].master = '9';
  const f = R.pruefeCrm(daten, fremd, false);
  assert.equal(f.inhalt.dubletten[1].ok, false);
  assert.equal(f.inhalt.dubletten[1].master, '3');
  // fehlt die Gruppe ganz, bleibt sie offen
  const fehlt = R.pruefeCrm(daten, { verwertbar: true, gruppen: [] }, false);
  assert.ok(fehlt.inhalt.dubletten.every((d) => !d.ok));
  assert.equal(fehlt.inhalt.status, 'Mensch prüft');
  assert.equal(fehlt.inhalt.hubspot.length, 0);
  // offene Dubletten zählen nach dem Zusammenführen weiter als Fehler
  assert.ok(fehlt.inhalt.quote.nachher <= r.inhalt.quote.nachher);
});
test('CRM: ohne Dubletten läuft keine KI, Qualitätsquote zeigt nur Normalisierung', () => {
  const sauber = R.parseCrm(KOPF + '\n1;Adler Apotheke;a@x.de;+493011;10001;Beispielstadt;Kunde;2026-01-01\n2;Rosen Apotheke;b@y.de;+493022222;10002;Musterhausen;Kunde;2026-02-01\n3;Stern Berg;c@z.de;+493022333;12345;Berlin;Lead;').daten;
  const r = R.pruefeCrm(sauber, null, true);
  assert.deepEqual(r.inhalt.dubletten, []);
  assert.equal(r.inhalt.quote.vorher, 1);
  assert.equal(r.inhalt.quote.nachher, 1);
  assert.match(r.regeln[1].detail, /Keine Dubletten/);
  // nur Format: Mail in Großbuchstaben macht den Datensatz vorher unsauber, nachher nicht
  const format = R.parseCrm(KOPF + '\n1;Adler Apotheke;A@x.de;+493011;10001;Beispielstadt;Kunde;2026-01-01\n2;Rosen Apotheke;b@y.de;+493022222;10002;Musterhausen;Kunde;2026-02-01\n3;Stern Berg;c@z.de;+493022333;12345;Berlin;Lead;').daten;
  const f = R.pruefeCrm(format, null, true);
  assert.ok(Math.abs(f.inhalt.quote.vorher - 0.667) < 0.001);
  assert.equal(f.inhalt.quote.nachher, 1);
});

// ---------- Kostendeckel ----------
test('Kostendeckel: Kosten aus usage aufgerundet, Monatssumme, Grenzen', () => {
  assert.equal(R.kostenCt({ prompt_tokens: 1000, completion_tokens: 1000 }, 'gpt-4.1-mini'), 1);
  assert.equal(R.kostenCt(undefined, 'gpt-4.1-mini'), 0);
  assert.equal(R.kostenCt({ prompt_tokens: 1000 }, 'unbekanntes-modell'), 0);
  const zeile = (i, kosten, tag) => ({ lauf_id: 'x' + i, tag, kosten_ct: kosten });
  assert.equal(R.monatsSumme([zeile(1, 3, '2026-05-01'), zeile(2, 4, '2026-05-02'), zeile(3, 50, '2026-01-02')], '2026-05'), 7);
  const konstanten = new Function(REGELN + '\nreturn { SPERRE_CT, WARNUNG_CT, TAGESGRENZE };')();
  assert.deepEqual(konstanten, { SPERRE_CT: 800, WARNUNG_CT: 500, TAGESGRENZE: 60 });
});
