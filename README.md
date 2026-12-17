# Mehrmodell-Wetter

Wetter-App (PWA) für die nächsten 48 Stunden und 10 Tage. Sie zeigt mehrere Wettermodelle
(DWD ICON, ECMWF, MeteoSwiss, GeoSphere Austria, Météo-France, NOAA GFS, optional UKMO, KNMI, GEM)
und deren Mittelwert samt Streuung.

- Aktueller Ort per GPS (Ortsname über BigDataCloud bzw. OpenStreetMap Nominatim), dazu gespeicherte Orte
- Eigene Niederschlagsgrafik: Menge und Wahrscheinlichkeit aus den Ensembles von DWD ICON-EPS und ECMWF
- DWD MOSMIX (statistisch korrigierte Stationsvorhersage, über Bright Sky) als zusätzliche Quelle
- Amtliche Unwetterwarnungen des DWD für die Gemeinde (über Bright Sky), farbig nach Warnstufe
- Windgrafik mit Böen, Mittelwind und DWD-Warnschwellen
- Karten vom DWD-GeoServer: Niederschlagsradar mit 2-Stunden-Radarvorhersage (animiert), Satellitenbild (Wolken), Warnkarte, Blitze; Grundkarte TopPlusOpen des BKG, Kartenbibliothek Leaflet (von unpkg.com geladen, mit Integritätsprüfung)
- Bereich „Wetterdienste erklärt“: Begriffe, alle Quellen im Detail, Rangliste, Warnstufen, kommerzielle Dienste
- Modelle einzeln oder kombiniert anzeigen (Leiste unter der Überschrift)
- Daten: [Open-Meteo](https://open-meteo.com/) (kostenlos für nicht-kommerzielle Nutzung, CC BY 4.0), kein API-Schlüssel nötig
- Reine statische Dateien: auf jedem HTTPS-Webspace lauffähig (z. B. GitHub Pages)
- Auf dem Handy: Seite öffnen → „Zum Home-Bildschirm“
