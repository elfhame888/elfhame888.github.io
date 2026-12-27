J.A.R.V.I.S. – persönlicher lokaler Assistent (Version 0.7)

FUNKTIONEN
- Deutschsprachiger Chat mit einem kleinen lokalen Sprachmodell im Browser
- Datum, Uhrzeit und Notizen ohne Sprachmodell
- Wetter für eine eingegebene Stadt über Open-Meteo (Internet erforderlich)
- Sprachausgabe über verfügbare Stimmen des Geräts
- Spracheingabe, sofern der Browser sie anbietet; iPhone-Diktat ist eine Alternative
- Lokaler Gesprächskontext und Notizen im Speicher dieses Browsers
- Als PWA zum iPhone-Home-Bildschirm hinzufügbar

KOSTEN UND DATEN
Die Anwendung verwendet keine kostenpflichtige KI-API und benötigt keinen KI-API-Schlüssel. Das Modell wird beim ersten Laden aus dem Internet geladen und rechnet anschließend auf dem Gerät. Der Browser muss WebGPU unterstützen und genügend Grafikspeicher haben. Der Modell-Download liegt je nach Modell bei mehreren hundert MB. Antworten des kleinen Modells können ungenau sein.

Wetter nutzt Open-Meteo und benötigt eine Internetverbindung. Die kostenlose API ist für nichtkommerzielle Nutzung vorgesehen. Der eingegebene Stadtname wird lokal gespeichert; für die Wetterabfrage werden Stadtname und Koordinaten an Open-Meteo gesendet. Die Daten werden mit Quellenangabe angezeigt.

Notizen und Gesprächskontext verbleiben im lokalen Browser-Speicher. Sie sind nicht synchronisiert und können beim Löschen von Safari-Websitedaten verloren gehen. Verwenden Sie die Schaltfläche „Alle Notizen und den Gesprächsverlauf löschen“, wenn Sie sie entfernen möchten.

INSTALLATION AUF DEM IPHONE
1. Öffnen Sie die veröffentlichte GitHub-Pages-Adresse in Safari.
2. Tippen Sie auf „Teilen“ und anschließend auf „Zum Home-Bildschirm“.
3. Öffnen Sie J.A.R.V.I.S. über das neue Symbol.
4. Laden Sie das Sprachmodell über „KI testen & laden“. Beim ersten Mal ist WLAN empfehlenswert.

IPHONE / WEBGPU
Safari unterstützt WebGPU ab iOS 26. Ein iPhone 14 mit iOS 27.2.1 erfüllt damit die grundlegende Browser-Voraussetzung. Das bestätigt nicht, dass Modell-Download und Inferenz auf jedem Gerät stabil laufen: Safari kann Grafikressourcen oder Tabs bei Speicher- und GPU-Problemen beenden. J.A.R.V.I.S. prüft beim Modellstart, ob Safari einen WebGPU-Adapter und ein Gerät bereitstellt, und die erste Antwort prüft danach die echte Inferenz.

„OBJECT HAS ALREADY BEEN DISPOSED“
Der passende Upstream-Fehler wurde in WebLLM 0.2.83/0.2.84 mit einem Shape-Cache eingeführt, der eine noch verwendete TVM-Ressource beim Entfernen freigeben konnte. Die Ursache wurde im Apache-TVM-Web-Runtime behoben. Dieses Projekt pinnt WebLLM auf 0.2.89, das Runtime 0.28.0-dev2 einbindet. Zusätzlich begrenzt J.A.R.V.I.S. Kontextlänge und Antwortgröße, blockiert parallele Modellaktionen und setzt bei einem Laufzeitfehler die Engine zurück. Wenn Safari selbst den GPU-Prozess beendet hat, muss Safari gegebenenfalls vollständig geschlossen und erneut geöffnet werden.

Wenn das lokale Modell nicht startet, prüfen Sie freien Gerätespeicher und Internetverbindung. Auch mit dem Upstream-Fix ist eine absolute Stabilitätsgarantie für iOS-Geräte nicht möglich.

DATEIEN
- index.html: Oberfläche und Funktionen
- manifest.webmanifest: PWA-Metadaten
- sw.js: Offline-Cache
- icon.svg: App-Symbol

Das Projekt ist eine statische Web-App. Service Worker und PWA-Installation benötigen HTTPS, z. B. GitHub Pages.
