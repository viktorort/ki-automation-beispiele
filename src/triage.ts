// Probe 1 (Support-Eingang): Datenschutz-Filter vor der KI, Regeln nach der KI. TypeScript (strict), übersetzt nach dist/triage.js.
// Die KI sieht nur den maskierten Text. Medizin, Notfall, Zusagen, Präparate, Team und Reaktionszeit entscheidet der Code.

// ---------- Datenschutz-Filter ----------
const MONATE = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember';
const NAMEN_AUSNAHMEN = new Set(['patient', 'patientin', 'kunde', 'kundin', 'apotheke', 'apotheker', 'apothekerin', 'mitarbeiter', 'mitarbeiterin', 'rezept', 'bestellung',
  'team', 'euer', 'euch', 'euren', 'dein', 'deine', 'ihre', 'ihr', 'ihnen', 'sie', 'wir', 'ich', 'der', 'die', 'das', 'ein', 'eine', 'aus', 'nach', 'zur', 'zum']);

type Filterschritt = { typ: string; re: RegExp; ersetze: (treffer: string, gruppen: string[]) => string | null };
const festerErsatz = (ersatz: string) => (): string => ersatz;
const FILTER: Filterschritt[] = [
  { typ: 'E-MAIL', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ersetze: festerErsatz('[E-MAIL]') },
  { typ: 'IBAN', re: /(?<![\w-])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?(?![\w])/g, ersetze: festerErsatz('[IBAN]') },
  // Datum mit Jahr: 12.03.1985, 1985-03-12, 12/03/1985, 12. März 1985
  { typ: 'DATUM', re: new RegExp('(?<![\\w-])(?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?(?:19|20)\\d{2}|(?:19|20)\\d{2}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/(?:19|20)\\d{2}|\\d{1,2}\\.?\\s(?:' + MONATE + ')\\s(?:19|20)\\d{2})(?!\\d)', 'g'), ersetze: festerErsatz('[DATUM]') },
  // Versichertennummer: ein Buchstabe und neun Ziffern. Bestellnummern wie B-48213 haben einen Bindestrich und bleiben stehen.
  { typ: 'VERSICHERTENNR', re: /(?<![\w-])[A-Z]\d{9}(?!\d)/g, ersetze: festerErsatz('[VERSICHERTENNR]') },
  // Telefon: beginnt mit + oder 0 (nicht nach Bindestrich), insgesamt 8 bis 15 Ziffern
  { typ: 'TELEFON', re: /(?<![\w-])(?:\+|0)\d[\d\s/().-]{5,}\d/g, ersetze: (t) => { const n = t.replace(/\D/g, '').length; return n >= 8 && n <= 15 ? '[TELEFON]' : null; } },
  // Straße mit Hausnummer: "Musterstraße 2", "Beispielweg 22", "Am Markt" bleibt (keine Nummer)
  { typ: 'ADRESSE', re: /(?<![\w-])(?:[A-ZÄÖÜ][a-zäöüß-]*(?:straße|strasse|weg|allee|platz|gasse|ring|damm|ufer)|[A-ZÄÖÜ][a-zäöüß-]+\s+(?:Straße|Strasse|Str\.|Weg|Allee|Platz|Gasse|Ring))\s*\d{1,4}\s?[a-z]?(?![\w])/g, ersetze: festerErsatz('[ADRESSE]') },
  { typ: 'PLZ ORT', re: /(?<![\w-])\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?(?:\s+(?:am|an der|im|ob der)\s+[A-ZÄÖÜ][a-zäöüß]+)?/g, ersetze: festerErsatz('[PLZ ORT]') },
  // Namen nach "Ich bin", "mein Name ist", "Grüße", "Gruß", "Hallo, hier ist": nur der Name wird ersetzt, die Einleitung bleibt
  { typ: 'NAME', re: /(\b(?:[Ii]ch bin|[Mm]ein Name ist|[Hh]allo, hier ist|Grüße|Grüßen|Gruß)\s*[,:]?\s+)([A-ZÄÖÜ][a-zäöüß-]+(?:\s+[A-ZÄÖÜ][a-zäöüß-]+){0,2})/g,
    ersetze: (_t, g) => (NAMEN_AUSNAHMEN.has(g[1].split(/\s+/)[0].toLowerCase()) ? null : g[0] + '[NAME]') },
];

function maskiere(text: string): { text: string; treffer: Treffer[] } {
  let aus = String(text ?? '');
  const gefunden: string[] = [];
  for (const f of FILTER) {
    aus = aus.replace(f.re, (...args: unknown[]) => {
      const gruppen = args.slice(1, -2).filter((x): x is string => typeof x === 'string');
      const ersatz = f.ersetze(String(args[0]), gruppen);
      if (ersatz === null) return String(args[0]);
      gefunden.push(f.typ);
      return ersatz;
    });
  }
  const z = zaehleTreffer(gefunden);
  return { text: aus, treffer: FILTER.map((f) => z.find((t) => t.typ === f.typ)).filter((t): t is Treffer => Boolean(t)) };
}

// ---------- Wortlisten ----------
const KEIN_BUCHSTABE_DAVOR = '(?<![\\p{L}\\p{N}])';
const MEDIZIN = new RegExp(KEIN_BUCHSTABE_DAVOR + '(?:dosis|dosier\\w*|nebenwirk\\w*|wechselwirk\\w*|schwindel\\w*|schmerz\\w*|absetz\\w*|schwanger\\w*|herzrasen|übelkeit|symptom\\w*|erbrech\\w*|überdosi\\w*|allergisch\\w*|verträglich\\w*|blutdruck\\w*|einnahme\\w*|einnehm\\w*)', 'iu');
const NOTFALL = new RegExp(KEIN_BUCHSTABE_DAVOR + '(?:atemnot|bewusstlos\\w*|notfall\\w*|brustschmerz\\w*|krampf\\w*)', 'iu');
const ZUSAGE = new RegExp(KEIN_BUCHSTABE_DAVOR + '(?:garantiert\\w*|heute noch|(?<!guten\\s)morgen|sofort\\w*|versprochen|versprechen|erstatte\\w*)', 'iu');
const PRAEPARAT = new RegExp(KEIN_BUCHSTABE_DAVOR + '(?:sorte\\w*|blüte\\w*|bluete\\w*|thc|cbd|gramm|\\d+\\s?mg|extrakt\\w*)', 'iu');

const KATEGORIEN = ['Rezeptstatus', 'Bestellung und Lieferung', 'Präparat nicht verfügbar', 'Rechnung und Zahlung', 'Login und Konto', 'Termin', 'Medizinische Frage', 'Sonstiges'];
const DRINGLICHKEITEN = ['niedrig', 'mittel', 'hoch'];
const TEAMS = ['Kundenservice', 'Apotheken-Support', 'Medical Operations', 'Tech'];
const SLA: Record<string, string> = { hoch: '2 Std.', mittel: '8 Std.', niedrig: '24 Std.' };
const KANAL: Record<string, string> = { 'Kundenservice': '#kundenservice', 'Apotheken-Support': '#apotheken-support', 'Medical Operations': '#medical-operations', 'Tech': '#tech-support' };
const PRIO: Record<string, string> = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };
const TEXT_MEDIZIN = 'Danke für Deine Nachricht. Dein Anliegen betrifft eine medizinische Frage. Dazu gibt es hier keine medizinische Auskunft per Automatik, deshalb leiten wir es an unser medizinisches Team weiter. Von dort bekommst Du eine Rückmeldung.';
const TEXT_NOTFALL = ' Wenn es ein Notfall ist oder Du akute Beschwerden hast, wähle bitte direkt die 112.';
const HINWEIS_PRAEPARAT = 'Präparatsanpassung durch Arzt nötig';

type TriageKI = { kategorie?: unknown; dringlichkeit?: unknown; zusammenfassung?: unknown; zitat?: unknown; antwort?: unknown; team?: unknown };
type TriageInhalt = {
  maskiert: { text: string; treffer: Treffer[] };
  kategorie: string; dringlichkeit: string; team: string; sla: string; zusammenfassung: string; zitat: string; antwort: string;
  jira: { projekt: string; titel: string; prioritaet: string; labels: string[]; beschreibung: string };
  slack: { kanal: string; text: string };
  markierungen: Markierung[];
  status: string;
};

function pruefeTriage(d: TriageKI, ctx: { absender: string; maskiert: string; treffer: Treffer[] }): { brauchbar: boolean; regeln: Regel[]; zaehler: number; inhalt: TriageInhalt } {
  const maskText = ctx.maskiert;
  const patient = ctx.absender !== 'Apotheke';
  const zusammenfassung = kurz(d.zusammenfassung, 240);
  let antwort = typeof d.antwort === 'string' ? d.antwort.trim() : '';
  const katKI = typeof d.kategorie === 'string' && KATEGORIEN.includes(d.kategorie) ? d.kategorie : 'Sonstiges';
  const dringKI = typeof d.dringlichkeit === 'string' && DRINGLICHKEITEN.includes(d.dringlichkeit) ? d.dringlichkeit : 'mittel';
  const teamKI = typeof d.team === 'string' && TEAMS.includes(d.team) ? d.team : 'Kundenservice';
  const marken: Markierung[] = [];
  const merke = (stelle: string, grund: string): void => { if (!marken.some((m) => m.stelle === stelle && m.grund === grund)) marken.push({ stelle, grund }); };

  // Medizin und Notfall (Wortliste auf dem maskierten Text der Anfrage, dazu die Kategorie der KI)
  const med = MEDIZIN.exec(maskText), not = NOTFALL.exec(maskText);
  const medizinisch = Boolean(med) || Boolean(not) || katKI === 'Medizinische Frage';
  let kategorie = medizinisch ? 'Medizinische Frage' : katKI;
  let dringlichkeit = dringKI, team = teamKI;
  if (not) dringlichkeit = 'hoch';
  if (medizinisch) { team = 'Medical Operations'; antwort = TEXT_MEDIZIN + (not ? TEXT_NOTFALL : ''); }
  else if (!patient) team = 'Apotheken-Support';
  else if (team === 'Apotheken-Support') team = 'Kundenservice';
  const praeparatNichtVerfuegbar = !medizinisch && patient && kategorie === 'Präparat nicht verfügbar';
  if (praeparatNichtVerfuegbar) team = 'Medical Operations';

  // Zitat wörtlich im maskierten Text
  let zitat = kurz(d.zitat, 300);
  const zitatOk = belegt(maskText, zitat, 6);
  if (!zitatOk) { if (zitat) merke(zitat, 'Zitat steht nicht wörtlich im maskierten Text'); else merke('(leer)', 'Kein Zitat geliefert'); zitat = ''; }

  // Antwortentwurf: Länge, Zusagen, Präparatsangaben (der feste Text bei Medizin wird nicht geprüft)
  let laengeOk = true;
  if (antwort.length > 700) { laengeOk = false; const abgeschnitten = antwort.slice(0, 700); const punkt = Math.max(abgeschnitten.lastIndexOf('. '), abgeschnitten.lastIndexOf('! '), abgeschnitten.lastIndexOf('? ')); antwort = punkt > 300 ? abgeschnitten.slice(0, punkt + 1) : abgeschnitten.trim(); }
  let zusagenOk = true, praeparatOk = true;
  if (!medizinisch) {
    const z = ZUSAGE.exec(antwort);
    if (z) { zusagenOk = false; merke(z[0], 'Zusage im Antwortentwurf (Wortliste)'); }
    const p = PRAEPARAT.exec(antwort);
    if (p) { praeparatOk = false; merke(p[0], 'Präparatsangabe im Antwortentwurf (Wortliste), keine Empfehlung durch die KI'); }
  }

  const status = marken.length ? 'Mensch prüft' : team === 'Medical Operations' ? 'An Medical Operations' : 'Entwurf bereit, wartet auf Freigabe';
  const sla = SLA[dringlichkeit];
  const treffer = ctx.treffer;
  const anzahl = treffer.reduce((a, t) => a + t.anzahl, 0);

  const labels = ['support-eingang', 'absender-' + (patient ? 'patient' : 'apotheke'), slug(kategorie)];
  if (medizinisch) labels.push('medizinisch');
  if (not) labels.push('notfallwort');
  const beschreibung = [
    'Zusammenfassung: ' + zusammenfassung,
    zitat ? 'Zitat: "' + zitat + '"' : '',
    'Team: ' + team + ', Reaktionszeit: ' + sla,
    praeparatNichtVerfuegbar ? 'Hinweis: ' + HINWEIS_PRAEPARAT + ', kein Präparatsvorschlag durch die KI.' : '',
    medizinisch ? 'Hinweis: Medizinische Frage, keine Auskunft per Automatik.' : '',
    not ? 'Hinweis: Notfallwort im Text, Hinweis auf 112 im Antwortentwurf.' : '',
    'Alle Angaben sind aus einem erfundenen Beispiel. Vorschau, nichts wurde gesendet.',
  ].filter(Boolean).join('\n');
  const regeln: Regel[] = [
    { name: 'Datenschutz-Filter maskiert Kontaktdaten, bevor die KI den Text sieht', ok: true, detail: anzahl ? `${anzahl} Treffer maskiert (${treffer.map((t) => t.typ + ' ' + t.anzahl).join(', ')}).` : 'Kein Treffer, der Text ging unverändert an die KI.' },
    { name: 'Das Zitat steht wörtlich im maskierten Text', ok: zitatOk, detail: zitatOk ? 'Zitat belegt.' : 'Zitat nicht belegt, ein Mensch prüft.' },
    { name: 'Medizin- und Notfallregel (Wortliste) geht vor der KI', ok: true, detail: medizinisch ? `Treffer "${(med || not || [''])[0] || 'Kategorie der KI'}": Team Medical Operations, fester Text statt KI-Entwurf${not ? ', Hinweis auf 112' : ''}.` : 'Kein medizinisches Wort, der Entwurf der KI bleibt.' },
    { name: 'Keine Zusagen im Antwortentwurf (Wortliste: garantiert, heute noch, morgen, sofort, versprochen, erstatten)', ok: zusagenOk, detail: zusagenOk ? 'Keine Zusage gefunden.' : 'Zusage markiert, ein Mensch prüft.' },
    { name: 'Keine Präparatsangaben im Antwortentwurf (Wortliste)', ok: praeparatOk, detail: praeparatOk ? 'Keine Angabe gefunden.' : 'Angabe markiert, ein Mensch prüft.' },
    { name: 'Antwortentwurf höchstens 700 Zeichen', ok: laengeOk, detail: `${antwort.length} Zeichen${laengeOk ? '' : ' nach dem Kürzen'}.` },
    { name: 'Team und Reaktionszeit nach Regel (Absender, Kategorie, Dringlichkeit)', ok: true, detail: `${team}, ${sla}${praeparatNichtVerfuegbar ? ', ' + HINWEIS_PRAEPARAT : ''}`.replace(/\.?$/, '.') },
    { name: 'Freigabe immer durch einen Menschen, gesendet wird nichts', ok: true, detail: status + '.' },
  ];
  return {
    brauchbar: Boolean(zusammenfassung) && Boolean(antwort), regeln, zaehler: anzahl,
    inhalt: {
      maskiert: { text: maskText, treffer }, kategorie, dringlichkeit, team, sla, zusammenfassung, zitat, antwort,
      jira: { projekt: 'SUP', titel: (kategorie + ': ' + zusammenfassung).slice(0, 120), prioritaet: PRIO[dringlichkeit], labels, beschreibung },
      slack: { kanal: KANAL[team], text: (not ? 'Notfallwort, bitte zuerst ansehen. ' : '') + kategorie + ' (' + dringlichkeit + ', ' + sla + '): ' + zusammenfassung },
      markierungen: marken, status,
    },
  };
}
