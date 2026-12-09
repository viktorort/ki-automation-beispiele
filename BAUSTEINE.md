# Weitere Automatisierungen, die ich gebaut habe

Gebaut mit n8n und Sprachmodellen (gpt-4.1-mini) mit festem JSON-Schema und festen Prüfregeln im Code, jeweils als lauffähige Demo mit erfundenen Daten. Das Prinzip ist überall gleich: Die KI schlägt vor, feste Regeln belegen, zählen und rechnen.

## Texte und Dokumente prüfen

**Anfragen einordnen mit Schwärzung**
Eingehende Anfragen werden eingeordnet, priorisiert und mit einem Antwortentwurf versehen. Personenbezogene Angaben entfernt ein Filter, bevor die KI den Text sieht.
Technik: n8n-Webhook, Code-Knoten mit regulären Ausdrücken (E-Mail, IBAN, Datum, Nummern), gpt-4.1-mini mit JSON-Schema.
Prüfung: Dringlichkeit, Zusagen und Weiterleitung entscheidet der Code per Stichwortregeln, die KI kann sie nie herabstufen.

**Dokumentprüfung mit wörtlichem Beleg**
Notizen, Protokolle oder Mails werden in Felder zerlegt (Beschluss, Frist, Mangel, Verantwortlicher). Jedes Feld trägt sein Zitat aus der Vorlage.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Code-Knoten für die Nachprüfung.
Prüfung: Das Zitat muss wörtlich im Eingabetext stehen, Ziffern dürfen nur aus der Eingabe stammen. Sonst bleibt das Feld leer und gilt als "fehlt".

**Abgleich Anforderung gegen Text**
Aus einem Anforderungstext entstehen Anforderungen mit Priorität, offene Fragen und Annahmen. Jede Aussage zeigt die Fundstelle im Original.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Code-Knoten.
Prüfung: Zitate müssen exakte Teilstrings des Eingabetextes sein, Listen haben feste Obergrenzen, Links und Adressen in der Ausgabe werden verworfen.

**Vertragsfristen berechnen**
Die KI zieht Datum, Laufzeit und Kündigungsfrist samt Fundstelle aus einem Vertragstext. Die Termine rechnet der Code selbst.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Datumsrechnung im Code-Knoten.
Prüfung: Jede Zahl muss im Zitat vorkommen (auch als Zahlwort), Ende minus Kündigungsfrist und Verlängerungsrunden rechnet der Code, nicht das Modell.

**Wissensassistent mit "Beleg ansehen"**
Fragen werden nur aus einem mitgegebenen Wissenstext beantwortet. Die Fundstelle wird im Text markiert.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Seite mit Hervorhebung der Fundstelle.
Prüfung: Ein Zitat gilt nur bei wörtlicher Fundstelle (mindestens 8 Zeichen). Ohne Beleg wird die Antwort verworfen.

## Daten und CRM

**CRM-Dubletten und Datenqualität**
Eine CSV wird eingelesen, normalisiert und auf Dubletten, Lücken und Widersprüche untersucht. Die KI schlägt für jede Dublettengruppe einen Master-Datensatz und die Feldwerte vor.
Technik: n8n-Webhook, Code-Knoten (Parser, Namensähnlichkeit mit Schwelle), gpt-4.1-mini mit JSON-Schema.
Prüfung: Die Qualitätsquote rechnet der Code. Vorgeschlagene Werte müssen aus den Datensätzen der Gruppe stammen, sonst wird der Vorschlag verworfen.

**Log-Analyse mit Secrets-Filter**
Fehlerlogs werden zerlegt und von der KI auf Ursache und Behebung untersucht. Zugangsdaten, Tokens und Verbindungszeichenfolgen werden vorher ersetzt.
Technik: n8n-Webhook, Code-Knoten mit Filterliste und Logzerleger, gpt-4.1-mini mit JSON-Schema.
Prüfung: Die KI bekommt nur den gefilterten Text. Genannte Ursachen müssen sich auf Zeilen im Log beziehen, Treffer des Filters werden gezählt und angezeigt.

**Zwei Systeme verbinden, ohne KI**
Ein System schickt JSON, der Workflow prüft Aufbau und Werte, wandelt in das Format des zweiten Systems um und meldet Fehler lesbar zurück.
Technik: n8n-Webhook, Code-Knoten für Validierung und Umwandlung, eigene Tagesgrenze.
Prüfung: Schema- und Wertprüfung vor der Umwandlung, ungültige Eingaben werden mit konkreter Fehlermeldung abgelehnt.

## Prozesse messen

**Prozess-Bewertung mit gesparten Stunden**
Ein beschriebener Ablauf wird in Schritte zerlegt und als Regel, KI oder Mensch eingeordnet. Heraus kommen Ampel, Ersparnis je Schritt, Stunden pro Monat und eine Reihenfolge der Umsetzung.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Code-Knoten für die Rechnung.
Prüfung: Die KI liefert nur Zerlegung und Gewichte. Minuten verteilt der Code exakt auf die Schritte, die Ersparnis folgt festen Faktoren je Einordnung.

**Use-Case-Bewertung mit Punkten**
Eine Idee wird nach Nutzen, Aufwand und Risiko eingeschätzt und als Ampel mit nächstem Schritt ausgegeben.
Technik: n8n-Webhook, gpt-4.1-mini mit JSON-Schema, Code-Knoten.
Prüfung: Die KI schlägt Werte von 1 bis 5 vor, Punktzahl und Ampel bildet der Code. Hohes Risiko setzt die Ampel immer mindestens auf gelb.

## Betrieb und Termine

**Live-Cockpit aus einer Datentabelle**
Jeder Lauf schreibt nur Zeit, Art, Status, Dauer und Zähler in eine n8n-Datentabelle. Ein Webhook liefert daraus Kacheln: Läufe heute, Gesamtzahl, Durchschnittsdauer, Quote bestandener Prüfregeln und die letzten Läufe.
Technik: n8n-Datentabelle, Webhook, Code-Knoten für Kennzahlen, Seite mit Abruf.
Prüfung: Es werden keine Eingabetexte gespeichert. Fehlt ein Wert, zeigt die Kachel einen Strich statt einer Schätzung.

**Terminbuchung mit Kalenderabgleich und Absage-Link**
Freie Zeiten werden aus dem Kalender gelesen, gebucht, per Mail mit Kalenderdatei bestätigt und sind über einen persönlichen Link absag- und verschiebbar.
Technik: n8n-Webhooks, Google-Kalender- und Gmail-Knoten, ICS-Datei, 48-stelliges Token im Link.
Prüfung: Vor dem Eintrag wird erneut gegen den Kalender geprüft. Eingaben werden bereinigt, ein verstecktes Feld fängt Bots ab, Buchungen und Änderungen haben eine Tagesgrenze.

**Tagesgrenzen und Kostendeckel**
Jede KI-Anfrage läuft vorab durch eine Prüfung. Ein Tageslimit schützt vor Missbrauch, ein Kostendeckel pro Monat schützt vor Überraschungen.
Technik: n8n-Code-Knoten, Datentabelle mit Kosten je Lauf (Token mal Preis), täglicher Aufräum-Workflow, nginx-Ratenbegrenzung.
Prüfung: Ab einer Warnschwelle kommt eine einmalige Meldung je Monat, ab der Sperrschwelle werden KI-Läufe automatisch abgelehnt, Nicht-KI-Funktionen laufen weiter.

**Hero-Film aus Code mit synthetischer Stimme**
Ein kurzer Erklärfilm entsteht vollständig aus Code. Bild und Bewegung sind HTML und Animation, der Sprechtext kommt aus einer synthetischen Stimme.
Technik: HTML und CSS als Bildquelle, Rendering per Skript, Sprachsynthese, Zusammenschnitt auf der Kommandozeile.
Prüfung: Ein Prüfskript vergleicht alle Bildtexte und Zahlen im Film mit der Seite. Fehlerhaft gesprochene Sätze werden einzeln neu erzeugt.

Den Code der drei Agenten enthält dieses Repo, die Live-Demo steht in der README.
