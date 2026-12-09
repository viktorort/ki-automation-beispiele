// Gemeinsame Hilfen der festen Regeln (Beispiel einer Telemedizin-Plattform). TypeScript (strict), übersetzt nach dist/gemeinsam.js.
// Die Dateien in src/ sind Skripte ohne import/export: n8n-Code-Knoten kennen keine Module, deshalb werden die übersetzten Dateien einfach vor den Code des n8n-Knotens gesetzt.

type Regel = { name: string; ok: boolean; detail: string };
type Treffer = { typ: string; anzahl: number };
type Markierung = { stelle: string; grund: string };
type Usage = { prompt_tokens?: number; completion_tokens?: number } | null | undefined;
type LaufZeile = { lauf_id?: unknown; tag?: unknown; kosten_ct?: unknown };

const norm = (x: unknown): string => String(x ?? '').toLowerCase().replace(/[„"“”‚‘’']/g, '').replace(/\s+/g, ' ').trim();
// Ein Zitat gilt als belegt, wenn es (ohne Groß- und Kleinschreibung und Anführungszeichen) wörtlich im Text steht und mindestens `min` Zeichen hat.
const belegt = (text: unknown, zitat: unknown, min = 4): boolean => norm(zitat).length >= min && norm(text).includes(norm(zitat));
const kurz = (x: unknown, max: number): string => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ').slice(0, max) : '');

// ---------- Kosten (Kostendeckel) ----------
// Preise in Cent je 1000 Token, aufgerundet auf ganze Cent je Lauf. Ohne usage (Fehler) 0.
const PREISE: Record<string, [number, number]> = { 'gpt-4.1-mini': [0.04, 0.16], 'gpt-4.1': [0.2, 0.8] };
function kostenCt(usage: Usage, modell: string): number {
  const p = PREISE[modell];
  if (!p || !usage) return 0;
  const ein = Number(usage.prompt_tokens) || 0, aus = Number(usage.completion_tokens) || 0;
  return Math.ceil(ein / 1000 * p[0] + aus / 1000 * p[1]);
}
const SPERRE_CT = 800, WARNUNG_CT = 500, TAGESGRENZE = 60;
function monatsSumme(zeilen: LaufZeile[], monat: string): number {
  return zeilen.filter((r) => r && r.lauf_id && String(r.tag).startsWith(monat)).reduce((a, r) => a + (Number(r.kosten_ct) || 0), 0);
}

// ---------- Texthilfen ----------
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let vor: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const jetzt: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      jetzt[j] = Math.min(vor[j] + 1, jetzt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    vor = jetzt;
  }
  return vor[b.length];
}
// Ähnlichkeit 0..1 (1 minus Levenshtein-Abstand geteilt durch die längere Länge)
function aehnlichkeit(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  return m === 0 ? 1 : 1 - levenshtein(a, b) / m;
}
function zaehleTreffer(liste: string[]): Treffer[] {
  const z = new Map<string, number>();
  for (const t of liste) z.set(t, (z.get(t) || 0) + 1);
  return [...z.entries()].map(([typ, anzahl]) => ({ typ, anzahl }));
}
const slug = (x: string): string => x.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
