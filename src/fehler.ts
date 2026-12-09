// Probe 3 (Fehleranalyse-Agent): Secrets-Filter und Logzerleger vor der KI, Prüfungen nach der KI. TypeScript (strict), übersetzt nach dist/fehler.js.

// ---------- Secrets-Filter ----------
type Geheimnis = { typ: string; re: RegExp; ersetze: (treffer: string, gruppen: string[]) => string | null };
const GEHEIM = '[GEHEIM]';
const SECRETS: Geheimnis[] = [
  // Zugangsdaten in URLs (://user:pass@) und Verbindungszeichenfolgen von Datenbanken (postgres://...@)
  { typ: 'Verbindungszeichenfolge', re: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/)[^\s/@'"]+@/gi, ersetze: (_t, g) => g[0] + GEHEIM + '@' },
  { typ: 'Zugangsdaten in URL', re: /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@'":]+:[^\s/@'"]+@/gi, ersetze: (_t, g) => g[0] + GEHEIM + '@' },
  { typ: 'Bearer-Token', re: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, ersetze: (_t, g) => g[0] + GEHEIM },
  { typ: 'JWT', re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, ersetze: () => GEHEIM },
  { typ: 'API-Schlüssel (sk-)', re: /\bsk-[A-Za-z0-9_-]{16,}/g, ersetze: () => GEHEIM },
  { typ: 'AWS-Schlüssel', re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, ersetze: () => GEHEIM },
  // api_key=..., apikey: ..., password=..., secret=...: der Wert wird ersetzt, der Name bleibt
  { typ: 'Schlüssel-Wert-Paar', re: /\b((?:api[_-]?key|apikey|password|passwd|secret|client_secret|access_token|auth_token)["']?\s*[:=]\s*["']?)([^\s"',;&)]+)/gi,
    ersetze: (_t, g) => (g[1].startsWith('[GEHEIM') ? null : g[0] + GEHEIM) },
];

function schwaerze(log: string): { text: string; anzahl: number; arten: Treffer[] } {
  let aus = String(log ?? '');
  const gefunden: string[] = [];
  for (const s of SECRETS) {
    aus = aus.replace(s.re, (...args: unknown[]) => {
      const gruppen = args.slice(1, -2).filter((x): x is string => typeof x === 'string');
      const ersatz = s.ersetze(String(args[0]), gruppen);
      if (ersatz === null) return String(args[0]);
      gefunden.push(s.typ);
      return ersatz;
    });
  }
  const z = zaehleTreffer(gefunden);
  return { text: aus, anzahl: gefunden.length, arten: SECRETS.map((s) => z.find((t) => t.typ === s.typ)).filter((t): t is Treffer => Boolean(t)) };
}

// ---------- Logzerleger ----------
type Frame = { funktion: string; datei: string; zeile: number; spalte: number };
type LogTeile = { fehlertyp: string; meldung: string; frames: Frame[]; frame: { datei: string; zeile: number; funktion: string } | null; http: number | null; wiederholungen: number };

function zerlegeLog(log: string): LogTeile {
  const text = String(log ?? '');
  const kopf = /(?:^|[\s\]:])((?:[A-Za-z_$][\w$]*)?(?:Error|Exception))\s*:\s*(\S[^\n]*)/.exec(text);
  const fehlertyp = kopf ? kopf[1] : '';
  const meldung = kopf ? kopf[2].trim().slice(0, 300) : '';
  const frames: Frame[] = [];
  for (const m of text.matchAll(/^[ \t]*at\s+(?:(.+?)\s+\()?([^()\s]+?):(\d+):(\d+)\)?[ \t]*$/gm)) {
    frames.push({ funktion: m[1] || '<anonym>', datei: m[2], zeile: Number(m[3]), spalte: Number(m[4]) });
  }
  const eigen = frames.find((f) => !/node_modules/.test(f.datei) && !/^node:/.test(f.datei) && !/^internal\//.test(f.datei));
  const mHttp = /(?:status(?: code)?|HTTP\/\d(?:\.\d)?|responded with|returned|code)[\s:="]*([1-5]\d\d)\b/i.exec(text)
    || /\b([45]\d\d)\s+(?:Bad Gateway|Internal Server Error|Service Unavailable|Gateway Timeout|Not Found|Unauthorized|Forbidden|Bad Request|Too Many Requests)\b/.exec(text)
    || /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/\S*\s+([1-5]\d\d)\b/.exec(text);
  // gleichartige Zeilen: ohne Zeitstempel am Anfang, Ziffern als Platzhalter
  const glatt = (z: string): string => z.replace(/^\s*\S*\d{4}-\d\d-\d\d\S*\s*/, '').replace(/\d+/g, '#').trim();
  const kopfZeile = kopf ? text.split('\n').find((z) => z.includes(kopf[0].trim())) : undefined;
  const ziel = kopfZeile ? glatt(kopfZeile) : '';
  // häufigste gleichartige Zeile (ohne Stackframes), mindestens die Zeile mit dem Fehlertyp
  const zaehlung = new Map<string, number>();
  for (const z of text.split('\n')) {
    if (!z.trim() || /^\s*at\s/.test(z)) continue;
    const g = glatt(z);
    zaehlung.set(g, (zaehlung.get(g) ?? 0) + 1);
  }
  const wiederholungen = Math.max(ziel ? zaehlung.get(ziel) ?? 0 : 0, ...zaehlung.values(), 0);
  return {
    fehlertyp, meldung, frames, frame: eigen ? { datei: eigen.datei, zeile: eigen.zeile, funktion: eigen.funktion } : null,
    http: mHttp ? Number(mHttp[1]) : null, wiederholungen,
  };
}

// ---------- Prüfungen nach der KI ----------
const SCHWEREN = ['niedrig', 'mittel', 'hoch', 'kritisch'];
const PRIO_DEV: Record<string, string> = { niedrig: 'Niedrig', mittel: 'Mittel', hoch: 'Hoch', kritisch: 'Kritisch' };
const KRITISCHE_BEREICHE = /(?<![\p{L}\p{N}])(?:payment\w*|checkout\w*|prescription\w*|rezept\w*|order\w*)/iu;
const DATEI_ENDUNG = /[\w@./\\-]+\.(?:tsx?|jsx?|mjs|cjs)(?![\w])/g;
// Produktnamen wie "Node.js" sind keine Dateien
const PRODUKTNAMEN = /^(?:node|next|react|vue|nuxt|express|three|d3)\.js$/i;

type FehlerKI = { ursache?: unknown; komponente?: unknown; schwere?: unknown; reproduktion?: unknown; fix?: unknown; doku?: unknown; zitat?: unknown };

function pruefeFehler(d: FehlerKI, ctx: { log: string; geschwaerzt: { anzahl: number; arten: Treffer[] }; teile: LogTeile }): {
  brauchbar: boolean; regeln: Regel[]; zaehler: number; inhalt: Record<string, unknown>;
} {
  const { log, teile } = ctx;
  const ursache = kurz(d.ursache, 500), komponente = kurz(d.komponente, 120), fix = kurz(d.fix, 400), doku = kurz(d.doku, 300);
  const reproduktion = (Array.isArray(d.reproduktion) ? d.reproduktion : []).map((r) => kurz(r, 200)).filter(Boolean).slice(0, 3);
  let schwere = typeof d.schwere === 'string' && SCHWEREN.includes(d.schwere) ? d.schwere : 'mittel';
  const marken: Markierung[] = [];
  const merke = (stelle: string, grund: string): void => { if (!marken.some((m) => m.stelle === stelle && m.grund === grund)) marken.push({ stelle, grund }); };

  // Jede Datei, die die KI nennt, muss im Log stehen
  const genannt = new Set<string>();
  for (const t of [ursache, komponente, fix, doku, ...reproduktion]) for (const m of t.matchAll(DATEI_ENDUNG)) if (!PRODUKTNAMEN.test(m[0])) genannt.add(m[0]);
  let erfunden = 0;
  for (const f of genannt) if (!log.includes(f)) { erfunden += 1; merke(f, 'Datei steht nicht im Log'); }
  // Zitat wörtlich im geschwärzten Log
  let zitat = kurz(d.zitat, 300);
  const zitatOk = belegt(log, zitat, 8);
  if (!zitatOk) { merke(zitat || '(leer)', 'Zitat steht nicht wörtlich im geschwärzten Log'); zitat = ''; }
  // Schwere mindestens "hoch" bei HTTP 5xx in kritischen Bereichen
  const fuenfXX = teile.http !== null && teile.http >= 500 && teile.http <= 599;
  const bereich = KRITISCHE_BEREICHE.exec(log);
  const hochRegel = fuenfXX && Boolean(bereich);
  let angehoben = false;
  if (hochRegel && (schwere === 'niedrig' || schwere === 'mittel')) { schwere = 'hoch'; angehoben = true; }
  const rotieren = ctx.geschwaerzt.anzahl > 0;
  const reproOk = reproduktion.length === 3;
  const fixOk = Boolean(fix) && Boolean(ursache);
  const status = marken.length ? 'Mensch prüft' : 'Entwurf bereit, wartet auf Freigabe';

  const labels = ['fehleranalyse', slug(komponente || 'unbekannt')];
  if (teile.http !== null) labels.push('http-' + teile.http);
  if (rotieren) labels.push('schluessel-rotieren');
  const titel = ((teile.fehlertyp || 'Fehler') + (teile.meldung ? ': ' + teile.meldung : '')).slice(0, 120);
  const beschreibung = [
    'Ursache (Hypothese): ' + ursache,
    teile.frame ? 'Erster eigener Frame: ' + teile.frame.funktion + ' (' + teile.frame.datei + ':' + teile.frame.zeile + ')' : '',
    'Reproduktion: ' + reproduktion.map((r, i) => (i + 1) + '. ' + r).join(' '),
    'Fix-Vorschlag: ' + fix,
    rotieren ? 'Hinweis: Im Log standen Zugangsdaten (' + ctx.geschwaerzt.anzahl + ' Treffer). Schlüssel rotieren.' : '',
    'Alle Angaben sind aus einem erfundenen Beispiel. Vorschau, nichts wurde gesendet.',
  ].filter(Boolean).join('\n');
  const regeln: Regel[] = [
    { name: 'Secrets-Filter schwärzt Schlüssel, Token und Zugangsdaten, bevor die KI das Log sieht', ok: true, detail: rotieren ? `${ctx.geschwaerzt.anzahl} Treffer geschwärzt (${ctx.geschwaerzt.arten.map((t) => t.typ + ' ' + t.anzahl).join(', ')}).` : 'Kein Treffer im Log.' },
    { name: 'Fehlertyp, Meldung, Stackframes und HTTP-Status liest der Code wörtlich aus dem Log', ok: Boolean(teile.fehlertyp), detail: `${teile.fehlertyp || 'kein Fehlertyp'}, ${teile.frames.length} Frames, HTTP ${teile.http ?? 'unbekannt'}, ${teile.wiederholungen} gleichartige Zeilen.` },
    { name: 'Jede Datei, die die KI nennt, steht im Log', ok: erfunden === 0, detail: erfunden ? `${erfunden} genannte Dateien stehen nicht im Log, markiert.` : genannt.size ? `${genannt.size} Dateien geprüft.` : 'Die KI nennt keine Datei.' },
    { name: 'Das Zitat steht wörtlich im geschwärzten Log', ok: zitatOk, detail: zitatOk ? 'Zitat belegt.' : 'Zitat nicht belegt, ein Mensch prüft.' },
    { name: 'Schwere mindestens "hoch" bei HTTP 5xx in Bereichen wie payment, checkout, prescription, rezept, order', ok: true, detail: angehoben ? `Auf "hoch" angehoben (HTTP ${teile.http}, "${bereich ? bereich[0] : ''}" im Log).` : hochRegel ? 'Regel greift, die Schwere war schon hoch genug.' : 'Regel greift nicht.' },
    { name: 'Reproduktion in drei Schritten, Fix und Ursache vorhanden', ok: reproOk && fixOk, detail: `${reproduktion.length} Schritte${fixOk ? '' : ', Fix oder Ursache fehlt'}.` },
    { name: 'Gefundene Zugangsdaten setzen den Ticket-Hinweis "Schlüssel rotieren"', ok: true, detail: rotieren ? 'Hinweis im Ticket gesetzt.' : 'Keine Zugangsdaten gefunden.' },
    { name: 'Freigabe immer durch einen Menschen, gesendet wird nichts', ok: true, detail: status + '.' },
  ];
  return {
    brauchbar: Boolean(ursache) && Boolean(fix), regeln, zaehler: ctx.geschwaerzt.anzahl,
    inhalt: {
      geschwaerzt: { anzahl: ctx.geschwaerzt.anzahl, arten: ctx.geschwaerzt.arten, text: ctx.log.slice(0, 4000) },
      fehlertyp: teile.fehlertyp, meldung: teile.meldung, frame: teile.frame, frames: teile.frames.slice(0, 8), http: teile.http, wiederholungen: teile.wiederholungen,
      ursache, komponente, schwere, reproduktion, fix, doku, zitat,
      jira: { projekt: 'DEV', titel, prioritaet: PRIO_DEV[schwere], labels, beschreibung },
      slack: { kanal: '#dev-alerts', text: (schwere === 'kritisch' || schwere === 'hoch' ? 'Schwere ' + schwere + ': ' : '') + titel + (rotieren ? ' (Schlüssel rotieren)' : '') },
      markierungen: marken, status,
    },
  };
}
