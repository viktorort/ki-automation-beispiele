// Probe 2 (CRM-Datenqualität): Einlesen, Normalisieren, Dubletten, Lücken, Widersprüche, Qualitätsquote und Prüfung der KI-Zusammenführung.
// TypeScript (strict), übersetzt nach dist/crm.js. Die KI bekommt nur die Dubletten-Gruppen und schlägt Master und Feldwerte vor.

type Datensatz = { id: string; name: string; email: string; telefon: string; plz: string; ort: string; phase: string; letzte_bestellung: string };
type FeldName = keyof Datensatz;
const CRM_KOPF = 'id;name;email;telefon;plz;ort;phase;letzte_bestellung';
const CRM_FELDER: FeldName[] = ['id', 'name', 'email', 'telefon', 'plz', 'ort', 'phase', 'letzte_bestellung'];
const CRM_WERTFELDER: FeldName[] = ['name', 'email', 'telefon', 'plz', 'ort', 'phase', 'letzte_bestellung'];
const PFLICHTFELDER: FeldName[] = ['email', 'telefon', 'plz', 'ort'];
const NAMEN_SCHWELLE = 0.85;

type CrmEinlesen = { ok: true; daten: Datensatz[] } | { ok: false; fehler: string };
function parseCrm(text: string): CrmEinlesen {
  const zeilen = String(text ?? '').split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
  if (!zeilen.length || zeilen[0].replace(/\s/g, '').toLowerCase() !== CRM_KOPF) return { ok: false, fehler: 'Die erste Zeile muss die Kopfzeile sein: ' + CRM_KOPF };
  const daten: Datensatz[] = [];
  const ids = new Set<string>();
  for (let i = 1; i < zeilen.length; i++) {
    const teile = zeilen[i].split(';').map((t) => t.trim());
    if (zeilen[i].length > 300) return { ok: false, fehler: `Zeile ${i + 1} ist länger als 300 Zeichen.` };
    if (teile.length !== 8) return { ok: false, fehler: `Zeile ${i + 1} braucht genau 8 Felder, getrennt durch Semikolon.` };
    if (!teile[0]) return { ok: false, fehler: `Zeile ${i + 1} hat keine id.` };
    if (ids.has(teile[0])) return { ok: false, fehler: `Die id ${teile[0]} kommt doppelt vor.` };
    ids.add(teile[0]);
    daten.push({ id: teile[0], name: teile[1], email: teile[2], telefon: teile[3], plz: teile[4], ort: teile[5], phase: teile[6], letzte_bestellung: teile[7] });
  }
  if (daten.length < 3 || daten.length > 40) return { ok: false, fehler: 'Bitte gib 3 bis 40 Datenzeilen an.' };
  return { ok: true, daten };
}

// ---------- Normalisieren ----------
const normEmail = (x: string): string => x.trim().toLowerCase();
function normTelefon(x: string): string {
  const s = x.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (!s.replace(/\+/g, '')) return '';
  if (s.startsWith('+')) return '+' + s.replace(/\D/g, '');
  if (s.startsWith('00')) return '+' + s.slice(2);
  if (s.startsWith('0')) return '+49' + s.slice(1);
  if (s.startsWith('49') && s.length >= 11) return '+' + s;
  return '+49' + s;
}
function normName(x: string): string {
  let n = x.replace(/(?<![\p{L}])(?:e\.\s?K\.?|Inh\.)/giu, ' ').replace(/[.,;:"„“”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (n === n.toUpperCase() || n === n.toLowerCase()) n = n.split(/(\s|-)/).map((t) => (t.length > 1 ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t.toUpperCase())).join('');
  return n;
}
const normFeld = (feld: FeldName, wert: string): string => {
  if (feld === 'email') return normEmail(wert);
  if (feld === 'telefon') return normTelefon(wert);
  if (feld === 'name') return normName(wert);
  return wert.trim().replace(/\s+/g, ' ');
};
function normalisiere(d: Datensatz): Datensatz {
  const n = { ...d };
  for (const f of CRM_WERTFELDER) n[f] = normFeld(f, d[f]);
  return n;
}
const namensSchluessel = (x: string): string => normName(x).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

// ---------- Dubletten (Union-Find) ----------
type Gruppe = { ids: string[]; grund: string };
function findeDubletten(norm: Datensatz[]): Gruppe[] {
  const eltern = norm.map((_, i) => i);
  const wurzel = (i: number): number => { while (eltern[i] !== i) { eltern[i] = eltern[eltern[i]]; i = eltern[i]; } return i; };
  const gruende = new Map<string, Set<string>>();
  const paare: [number, number, string][] = [];
  for (let i = 0; i < norm.length; i++) {
    for (let j = i + 1; j < norm.length; j++) {
      const a = norm[i], b = norm[j];
      const gr: string[] = [];
      if (a.email && a.email === b.email) gr.push('gleiche E-Mail');
      if (a.telefon && a.telefon === b.telefon) gr.push('gleiche Telefonnummer');
      const ka = namensSchluessel(a.name), kb = namensSchluessel(b.name);
      if (a.plz && a.plz === b.plz && ka && kb && aehnlichkeit(ka, kb) >= NAMEN_SCHWELLE) gr.push('ähnlicher Name bei gleicher PLZ');
      for (const g of gr) paare.push([i, j, g]);
      if (gr.length) eltern[wurzel(j)] = wurzel(i);
    }
  }
  for (const [i, , g] of paare) { const w = wurzel(i); if (!gruende.has(String(w))) gruende.set(String(w), new Set()); gruende.get(String(w))!.add(g); }
  const gruppen = new Map<number, number[]>();
  norm.forEach((_, i) => { const w = wurzel(i); gruppen.set(w, [...(gruppen.get(w) || []), i]); });
  return [...gruppen.entries()].filter(([, m]) => m.length > 1)
    .map(([w, m]) => ({ ids: m.map((i) => norm[i].id), grund: [...(gruende.get(String(w)) || [])].join(' und ') }));
}

// ---------- Lücken und Widersprüche ----------
type Luecke = { id: string; felder: string[] };
type Widerspruch = { id: string; grund: string };
const EMAIL_GUELTIG = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
function findeBefunde(norm: Datensatz[]): { luecken: Luecke[]; widersprueche: Widerspruch[] } {
  const luecken: Luecke[] = [];
  const widersprueche: Widerspruch[] = [];
  for (const d of norm) {
    const leer = PFLICHTFELDER.filter((f) => !d[f]);
    if (leer.length) luecken.push({ id: d.id, felder: leer });
    if (d.email && !EMAIL_GUELTIG.test(d.email)) widersprueche.push({ id: d.id, grund: 'E-Mail ungültig' });
    if (d.plz && !/^\d{5}$/.test(d.plz)) widersprueche.push({ id: d.id, grund: 'PLZ nicht 5 Ziffern' });
    const phase = d.phase.toLowerCase();
    if (phase === 'lead' && d.letzte_bestellung) widersprueche.push({ id: d.id, grund: 'Phase Lead, aber letzte Bestellung gefüllt' });
    if (phase === 'kunde' && !d.letzte_bestellung) widersprueche.push({ id: d.id, grund: 'Phase Kunde ohne letzte Bestellung' });
  }
  // gleiche PLZ mit verschiedenem Ort: gemeldet werden die Datensätze, die nicht zum häufigsten Ort gehören (bei Gleichstand alle)
  const nachPlz = new Map<string, Datensatz[]>();
  for (const d of norm) if (d.plz && d.ort) nachPlz.set(d.plz, [...(nachPlz.get(d.plz) || []), d]);
  for (const [plz, liste] of nachPlz) {
    const zaehler = new Map<string, number>();
    for (const d of liste) zaehler.set(d.ort.toLowerCase(), (zaehler.get(d.ort.toLowerCase()) || 0) + 1);
    if (zaehler.size < 2) continue;
    const meist = Math.max(...zaehler.values());
    const orte = [...new Set(liste.map((d) => d.ort))].join(' und ');
    for (const d of liste) if ((zaehler.get(d.ort.toLowerCase()) || 0) < meist || [...zaehler.values()].every((z) => z === meist)) widersprueche.push({ id: d.id, grund: `PLZ ${plz} mit verschiedenen Orten (${orte})` });
  }
  return { luecken, widersprueche };
}

// ---------- Qualitätsquote ----------
const quote = (fehlerfrei: number, gesamt: number): number => (gesamt ? Math.round(fehlerfrei / gesamt * 1000) / 1000 : 1);

type CrmAnalyse = {
  norm: Datensatz[]; gruppen: Gruppe[]; luecken: Luecke[]; widersprueche: Widerspruch[]; formatFelder: number; vorher: number;
};
function analysiereCrm(daten: Datensatz[]): CrmAnalyse {
  const norm = daten.map(normalisiere);
  const gruppen = findeDubletten(norm);
  const { luecken, widersprueche } = findeBefunde(norm);
  let formatFelder = 0;
  const unformatiert = new Set<string>();
  daten.forEach((d, i) => { for (const f of CRM_WERTFELDER) if (d[f] !== norm[i][f]) { formatFelder += 1; unformatiert.add(d.id); } });
  const fehler = new Set<string>([...luecken.map((l) => l.id), ...widersprueche.map((w) => w.id), ...gruppen.flatMap((g) => g.ids), ...unformatiert]);
  return { norm, gruppen, luecken, widersprueche, formatFelder, vorher: quote(daten.length - fehler.size, daten.length) };
}

// ---------- Prüfung der KI-Zusammenführung ----------
type KIGruppe = { gruppe?: unknown; master?: unknown; felder?: unknown; begruendung?: unknown };
type Dublette = { ids: string[]; grund: string; master: string; felder: Record<string, string>; begruendung: string; ok: boolean };
type HubspotVorschau = { methode: 'POST'; pfad: string; inhalt: { primaryObjectId: string; objectIdToMerge: string } };

function pruefeZusammenfuehrung(a: CrmAnalyse, daten: Datensatz[], ki: unknown): Dublette[] {
  const liste: KIGruppe[] = ki && typeof ki === 'object' && Array.isArray((ki as { gruppen?: unknown }).gruppen) ? (ki as { gruppen: KIGruppe[] }).gruppen : [];
  return a.gruppen.map((g, nr) => {
    const vorschlag = liste.find((x) => x && Number(x.gruppe) === nr + 1);
    const roh = g.ids.map((id) => daten.find((d) => d.id === id)!);
    const nrm = g.ids.map((id) => a.norm.find((d) => d.id === id)!);
    let ok = Boolean(vorschlag);
    const masterKI = vorschlag && typeof vorschlag.master === 'string' ? vorschlag.master.trim() : '';
    const masterOk = g.ids.includes(masterKI);
    if (!masterOk) ok = false;
    const felder: Record<string, string> = {};
    const kiFelder = vorschlag && vorschlag.felder && typeof vorschlag.felder === 'object' ? vorschlag.felder as Record<string, unknown> : {};
    for (const f of CRM_WERTFELDER) {
      const wert = typeof kiFelder[f] === 'string' ? (kiFelder[f] as string).trim() : '';
      if (!wert) continue;
      // wörtlich in einem Datensatz der Gruppe (roh oder in der festen Normalform)
      const erlaubt = [...roh.map((d) => d[f]), ...nrm.map((d) => d[f])].some((v) => v.toLowerCase() === wert.toLowerCase());
      if (erlaubt) felder[f] = normFeld(f, wert); else ok = false;
    }
    return { ids: g.ids, grund: g.grund, master: masterOk ? masterKI : g.ids[0], felder, begruendung: vorschlag ? kurz(vorschlag.begruendung, 200) : '', ok };
  });
}

// Datensätze nach dem Zusammenführen (nur geprüfte Gruppen) und Quote danach
function nachZusammenfuehren(a: CrmAnalyse, dubletten: Dublette[]): { quote: number; datensaetze: number; luecken: Luecke[]; widersprueche: Widerspruch[] } {
  const ersetzt = new Set(dubletten.filter((d) => d.ok).flatMap((d) => d.ids));
  const liste: Datensatz[] = a.norm.filter((d) => !ersetzt.has(d.id));
  for (const d of dubletten.filter((x) => x.ok)) {
    const m = { ...a.norm.find((x) => x.id === d.master)! };
    for (const f of CRM_WERTFELDER) if (d.felder[f]) m[f] = d.felder[f];
    liste.push(m);
  }
  const { luecken, widersprueche } = findeBefunde(liste);
  const offen = new Set<string>([...luecken.map((l) => l.id), ...widersprueche.map((w) => w.id), ...dubletten.filter((d) => !d.ok).flatMap((d) => d.ids)]);
  return { quote: quote(liste.length - offen.size, liste.length), datensaetze: liste.length, luecken, widersprueche };
}

function pruefeCrm(daten: Datensatz[], ki: unknown, ohneKi: boolean): { brauchbar: boolean; regeln: Regel[]; zaehler: number; inhalt: Record<string, unknown> } {
  const a = analysiereCrm(daten);
  const dubletten = ohneKi ? [] : pruefeZusammenfuehrung(a, daten, ki);
  const danach = nachZusammenfuehren(a, dubletten);
  const hubspot: HubspotVorschau[] = dubletten.filter((d) => d.ok).flatMap((d) => d.ids.filter((id) => id !== d.master).map((id) => ({
    methode: 'POST' as const, pfad: '/crm/v3/objects/contacts/merge', inhalt: { primaryObjectId: d.master, objectIdToMerge: id },
  })));
  const alleOk = dubletten.every((d) => d.ok);
  const status = alleOk ? 'Entwurf bereit, wartet auf Freigabe' : 'Mensch prüft';
  const regeln: Regel[] = [
    { name: 'Normalisieren: E-Mail klein, Telefon im +49-Format, Name ohne "e.K." und "Inh."', ok: true, detail: `${a.formatFelder} Felder vereinheitlicht.` },
    { name: 'Dubletten nach E-Mail, Telefon oder Namensähnlichkeit (ab 0,85) bei gleicher PLZ', ok: true, detail: a.gruppen.length ? `${a.gruppen.length} Gruppen mit ${a.gruppen.reduce((s, g) => s + g.ids.length, 0)} Datensätzen.` : 'Keine Dubletten, die KI wurde nicht gebraucht.' },
    { name: 'Lücken: leere Pflichtfelder E-Mail, Telefon, PLZ, Ort', ok: true, detail: `${danach.luecken.length === a.luecken.length ? a.luecken.length : a.luecken.length + ' vorher, ' + danach.luecken.length + ' nachher'} Datensätze mit Lücken.` },
    { name: 'Widersprüche: E-Mail, PLZ, PLZ zu Ort, Phase zu letzter Bestellung', ok: true, detail: `${a.widersprueche.length} Widersprüche gefunden.` },
    { name: 'Der Master gehört zur Gruppe, jeder übernommene Wert steht wörtlich in einem Datensatz der Gruppe', ok: alleOk, detail: dubletten.length ? (alleOk ? `${dubletten.length} Gruppen geprüft.` : `${dubletten.filter((d) => !d.ok).length} Gruppen beanstandet, ein Mensch prüft.`) : 'Keine Gruppen zu prüfen.' },
    { name: 'Qualitätsquote: Anteil fehlerfreier Datensätze, nachher nicht schlechter als vorher', ok: danach.quote >= a.vorher, detail: `${Math.round(a.vorher * 100)} % vorher, ${Math.round(danach.quote * 100)} % nachher.` },
    { name: 'Freigabe immer durch einen Menschen, an HubSpot geht nichts', ok: true, detail: status + '.' },
  ];
  return {
    brauchbar: true, regeln, zaehler: daten.length,
    inhalt: {
      datensaetze: daten.length, dubletten, luecken: a.luecken, widersprueche: a.widersprueche,
      quote: { vorher: a.vorher, nachher: danach.quote }, hubspot, status,
    },
  };
}
