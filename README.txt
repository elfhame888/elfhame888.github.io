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

FEHLERSUCHE
Wenn das lokale Modell nicht startet, prüfen Sie Safari/iOS, freien Gerätespeicher und die Internetverbindung. „Object has already been disposed“ deutet auf eine bereits beendete Modell- oder WebGPU-Ressource hin. J.A.R.V.I.S. sperrt Modellanfragen gegen Überschneidungen und setzt die Sitzung nach einem solchen Fehler kontrolliert zurück. Laden Sie das Modell danach erneut. Ein Browser- oder Gerätefehler kann dadurch nicht in jedem Fall verhindert werden.

DATEIEN
- index.html: Oberfläche und Funktionen
- manifest.webmanifest: PWA-Metadaten
- sw.js: Offline-Cache
- icon.svg: App-Symbol

Das Projekt ist eine statische Web-App. Service Worker und PWA-Installation benötigen HTTPS, z. B. GitHub Pages.
