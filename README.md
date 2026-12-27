# J.A.R.V.I.S. – persönlicher KI-Assistent

Eine deutschsprachige J.A.R.V.I.S.-PWA mit lokalem Browsermodell als Offline-Fallback und optionalem Windows-PC als leistungsfähigem lokalem KI-Gehirn.

## Auf dem iPhone

Öffne die GitHub-Pages-Seite in Safari, tippe auf **Teilen → Zum Home-Bildschirm** und starte die App über das neue Symbol. Ohne Windows-PC kann das bisherige lokale WebLLM-Modell als Offline-Fallback geladen werden. Für das Windows-Gehirn braucht der PC Ollama und eine einmalige lokale HTTPS-/Zertifikatseinrichtung; Details stehen in [README.txt](README.txt).

Datum, Uhrzeit und Notizen funktionieren ohne Modell. Wetter wird über Open-Meteo abgerufen und benötigt Internet. Notizen und Gesprächskontext bleiben im Browser dieses Geräts gespeichert.

Ollama-Verbindung und Modellinferenz bleiben im Heimnetz. Der Server leitet nur Chatnachrichten an Ollama auf demselben PC weiter; technische Serverprotokolle enthalten keine Chattexte. Details zu Funktionen, Datenschutz, Einrichtung und Fehlersuche stehen in [README.txt](README.txt).
