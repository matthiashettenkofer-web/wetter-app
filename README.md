# Mehrmodell-Wetter

Wetter-App (PWA) für die nächsten 48 Stunden und 14 Tage (ab Tag 11 als Tendenz gekennzeichnet, dort rechnet praktisch nur noch ECMWF). Sie zeigt mehrere Wettermodelle
(DWD ICON, ECMWF, MeteoSwiss, GeoSphere Austria, Météo-France, NOAA GFS, optional UKMO, KNMI, GEM)
und deren Mittelwert samt Streuung.

- Aktueller Ort per GPS (Ortsname über BigDataCloud bzw. OpenStreetMap Nominatim), dazu gespeicherte Orte
- Eigene Niederschlagsgrafik: Menge und Wahrscheinlichkeit aus den Ensembles von DWD ICON-EPS und ECMWF
- DWD MOSMIX (statistisch korrigierte Stationsvorhersage, über Bright Sky) als zusätzliche Quelle
- Amtliche Unwetterwarnungen des DWD für die Gemeinde (über Bright Sky), farbig nach Warnstufe
- Windgrafik mit Böen, Mittelwind und DWD-Warnschwellen
- Rückblick (eigener Reiter): 7 Tage, 30 Tage, 12 Monate mit echten Temperaturen (Monats- und Tagesgrafik), Abweichung vom Mittel 1991–2020 und Tagesliste (nach Monaten aufklappbar); Skalen der wischbaren Grafiken bleiben beim Scrollen stehen (Open-Meteo Historical Weather API: ERA5/ERA5-Land, ECMWF-IFS-Analysen)
- Karten mit Gruppe „Vorhersage“: ICON-Modellkarten des DWD (Niederschlag, Tagessumme, Temperatur, Wind, Luftdruck) bis 72 Stunden
- Regen-Ansage auf die Viertelstunde im Kopfbereich („Regen ab 14:30, dauert etwa 45 Minuten“, Open-Meteo `minutely_15`, in Mitteleuropa ICON-D2), dazu „Was ziehe ich an?“ und ein Teilen-Knopf
- Winter & Glätte: Schneehöhe, Neuschnee je Tag, Schneefallgrenze, Glätte-Zeiträume (Glatteis, Schneeglätte, überfrierende Nässe, Reif) als eigene Abschätzung
- Aktivitäten: Stundenleiste (6–21 Uhr, ein Kästchen je Stunde) mit bester Zeit für Radfahren, Joggen, Spazieren, Wäsche, Grillen, Garten (heute bis übermorgen)
- Wetter-Details: Luftqualität (CAMS, Europäischer Luftqualitätsindex), Gewitterrisiko (CAPE), Schwüle, Nebel und Sicht, Luftdruckverlauf, Tageslänge, Mondphase
- Orte im Vergleich: alle gespeicherten Orte für 3 Tage nebeneinander
- „Wie gut lagen die Modelle bisher?“: Die App speichert täglich die Modellvorhersagen und vergleicht sie mit Messwerten der nächsten DWD-Station (Bright Sky); auf Wunsch gewichtet der Mittelwert danach
- Reihenfolge der Bereiche in den Einstellungen festlegbar, Bereiche ausblendbar
- Pollenflug: Gefahrenindex des DWD (heute bis übermorgen, Region automatisch oder wählbar), sonst CAMS-Pollen über Open-Meteo; DWD-Pollenkarte in den Vorhersagekarten
- UV-Index nach WHO-Stufen: CAMS (Copernicus) für 5 Tage, danach NOAA GFS, über Open-Meteo
- Drei Ansichten: Vorhersage, Karten (eigener Reiter, Karte füllt den Bildschirm) und Rückblick
- Kompakter Kopf; beim Scrollen bleibt oben eine schmale Leiste mit Symbol, Temperatur und Ort stehen (Antippen: nach oben)
- Aufgeräumte Startseite: Warnung (nur wenn vorhanden), 48 Stunden (Temperatur mit Einzelmodellen, darunter Niederschlag, Wolken (Bewölkung mit Modellspanne und Sonnenschein je Stunde), Wind und UV einzeln zuschaltbar; alle Grafiken im gleichen Maßstab, sie wischen gemeinsam), 14 Tage und Kacheln „Auf einen Blick“ (Glätte/Schnee, Wind, Pollen, UV nur wenn relevant; Anziehen, Aktivitäten, Details). Antippen öffnet die Vollansicht als Blatt von unten
- Tag antippen: Stundenverlauf des Tages und Werte der einzelnen Modelle
- Nächste Tage, Ansicht „Verlauf“: unter den Tagesspalten (gleicher Maßstab, wischt mit) je Stunde Niederschlag je Stunde (Balken) und Wahrscheinlichkeit (Linie), Sonnenschein in Minuten je Stunde, Bewölkung in Prozent (Mittel und Spanne der Modelle, je Tag „heiter“, „wolkig“ … mit Tagesmittel 8–16 Uhr), darunter Tagessummen, Sonnenstunden, Sonnenauf- und -untergang
- „Mehr“: Modelle & Qualität (Modellauswahl, Einigkeit, bisherige Genauigkeit, Ortsvergleich), Einstellungen, Wetterdienste erklärt, Teilen, Quellen
- In den Einstellungen lässt sich jeder Bereich zurück auf die Startseite holen
- Vom Home-Bildschirm gestartet (App-Modus): Reiterleiste unten (Wetter, Karten, Rückblick, Orte, Mehr), Aktualisieren oben rechts
- Lange Erklärtexte sind auf zwei Zeilen gekürzt, Antippen zeigt den ganzen Text
- Karten vom DWD-GeoServer: Niederschlagsradar mit 2-Stunden-Radarvorhersage (animiert), Satellitenbild (Wolken), Warnkarte, Blitze; Grundkarte TopPlusOpen des BKG, Kartenbibliothek Leaflet (von unpkg.com geladen, mit Integritätsprüfung)
- Bereich „Wetterdienste erklärt“: Begriffe, alle Quellen im Detail, Rangliste, Warnstufen, kommerzielle Dienste
- Grafiken antippen: senkrechte Linie mit allen Werten dieses Zeitpunkts (am Computer folgt sie der Maus)
- Modelle einzeln oder kombiniert anzeigen (Leiste unter der Überschrift)
- Daten: [Open-Meteo](https://open-meteo.com/) (kostenlos für nicht-kommerzielle Nutzung, CC BY 4.0), kein API-Schlüssel nötig
- Reine statische Dateien: auf jedem HTTPS-Webspace lauffähig (z. B. GitHub Pages)
- Auf dem Handy: Seite öffnen → „Zum Home-Bildschirm“
- Widget fürs iPhone (`widget/wetter-widget.js`, läuft in der kostenlosen App [Scriptable](https://scriptable.app/)): Start- und Sperrbildschirm in allen Größen, gewichtetes Mittel derselben Modelle (ohne MOSMIX), 12-Stunden-Grafik mit Temperatur und Regen, 7 Tage im großen Widget. Einrichtung in der App unter „Mehr → Widget fürs iPhone“ (Code kopieren, in Scriptable einfügen). Parameter: leer = GPS, `Egmating`, `Taufkirchen` oder `Breite,Länge,Name`; mit `Ausblick` (z. B. `Egmating; Ausblick`) zeigt das mittlere Widget links die nächsten Stunden und rechts 4 Tage
- Design wählbar unter Einstellungen → Design: Standard (farbiger Himmel), Edel (dunkel, Elfenbein und Champagner-Gold, Serifenschrift) oder Clean (weiß, dünne Schrift, Linien statt Kästen) oder Atmosphäre (ganzer Bildschirm in der Farbe des aktuellen Himmels, getönte Karten, Modellfächer mit allen Modellkurven der nächsten 24 Stunden); Regeln in `themes.css`
- Quellen in der App: über das ⓘ in der Kartenüberschrift eine Quellenzeile unter jeder Grafik (Anzahl der Modelle, Ensemble-Läufe, MOSMIX), Antippen öffnet „Wetterdienste erklärt“ mit der Übersicht „Welcher Wert woher kommt“ und den gerade geladenen Modellen
- Reihenfolge der Modelle in den Einstellungen mit Pfeilen änderbar (Leiste, Einzellinien, Listen, Werte-Kästchen); am Mittelwert ändert das nichts
- Fehlende Modelle werden automatisch bis zu viermal nachgeholt (nach 2, 8, 30 und 120 Sekunden); ein vollständigerer, höchstens 3 Stunden alter Stand bleibt solange sichtbar
- Aufgeräumte Oberfläche: knapper Kopf (gefühlte Temperatur, Wind), Stand und „Jetzt aktualisieren“ unter „Mehr“, Erklärungen hinter ⓘ, Zuschalter als eine Leiste, trockene 48 Stunden als eine Zeile statt leerer Regenreihe
