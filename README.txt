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

PHASE 4: WINDOWS-GEHIRN MIT OLLAMA
Die bestehende WebLLM-Integration bleibt als Offline-Fallback erhalten. Optional kann die PWA mit einem eigenen Windows-PC und Ollama sprechen. Die KI-Inferenz läuft dann lokal auf diesem PC. Der J.A.R.V.I.S.-Server hat keine Funktion zum Ausführen von Befehlen oder zur Fernsteuerung.

MODELL UND AMD-GPU
Vorgabe ist qwen3:14b aus Ollama (Q4_K_M, ungefähr 9,3 GB Modell-Datei, Apache-2.0-Lizenz). Die RX 7900 GRE hat genug dedizierten VRAM für die Gewichte, aber zusätzlich braucht Ollama Speicher für Kontext/KV-Cache und Rechenpuffer. Daher ist 8K Kontext vorkonfiguriert; volle GPU-Auslagerung ist nicht garantiert. Der Status zeigt die von Ollama gemeldete Aufteilung GPU, GPU + CPU oder CPU. Ollamas aktuelle Windows-Dokumentation führt die RX 7900 GRE in der ROCm-Unterstützung auf; es wird ein passender aktueller AMD-Treiber/ROCm-HIP-Stack benötigt. Vulkan kann als zusätzlicher Ollama-Backendweg verfügbar sein. Ein Status mit CPU bedeutet, dass das Modell weiterhin lokal rechnet, aber langsamer. Kein echter Test auf diesem PC wurde als Teil der Entwicklung ausgeführt.

Wenn 14B nicht in den verfügbaren Speicher passt oder zu langsam ist, kann die lokale Datei server/local/config.json auf qwen3:8b geändert werden (ungefähr 5,2 GB, ebenfalls Apache-2.0). Das ist ein manueller Fallback, kein automatischer Modellwechsel. Downloadgröße ist nicht gleich Laufzeitspeicherbedarf.

EINRICHTUNG AUF WINDOWS 11
Voraussetzungen: Node.js 22 oder neuer, Ollama für Windows und mkcert. Installiere Ollama über die offizielle Ollama-Seite. Installiere mkcert aus dessen offiziellem Repository. Diese Projektdateien installieren keine Software, laden kein Modell herunter und verändern die Firewall nicht.

1. Ermittle die lokale IPv4-Adresse des PCs im WLAN (Windows-Einstellungen oder ipconfig).
2. In PowerShell im Projektordner: .\server\create-cert.ps1 -LanIp 192.168.1.20 (ersetze die Beispieladresse). Das Skript fragt ausdrücklich, bevor es mkcerts lokale CA in den Windows-Benutzerzertifikatsspeicher installiert. Danach bleiben Zertifikate in server/local und werden von Git ignoriert.
3. Führe aus: node server/setup.mjs --lan-ip=192.168.1.20. Das erzeugt ein zufälliges 32-Byte-Bearer-Token, die lokale Konfiguration und server/local/jarvis-root.mobileconfig. Bewahre das Token privat auf.
4. Installiere das Profil auf dem iPhone über eine lokale Übertragung (z. B. USB oder eigenes vertrauenswürdiges Heimnetz). Prüfe den im Setup ausgegebenen SHA-256-Fingerabdruck über einen unabhängigen Weg. Auf iOS musst du danach unter Einstellungen > Allgemein > Info > Zertifikatsvertrauenseinstellungen das Root-Zertifikat vollständig für SSL aktivieren. Apple verlangt diese zusätzliche Vertrauenseinstellung für manuell installierte Root-Zertifikate.
5. Lade das Modell in Ollama selbst herunter, z. B. ollama pull qwen3:14b. Dann starte server/start.ps1. Die App-Adresse lautet https://192.168.1.20:8765. Es wird kein Netzwerk-Firewallregel automatisch hinzugefügt; falls Windows eine eingehende Verbindung blockiert, ist eine manuelle, auf privates Netzwerk und Port 8765 begrenzte Regel nötig.
6. Öffne die Serveradresse im Safari auf dem iPhone, trage URL und Token in WINDOWS-GEHIRN ein und tippe PC VERBINDEN. Die App muss ein gültiges Zertifikat sehen. Alternativ kann die GitHub-Pages-Oberfläche den Server mit HTTPS ansprechen; dafür ist der exakte GitHub-Pages-Origin bereits erlaubt.

HTTPS, NETZWERK UND PRIVATSPHÄRE
Ollama bleibt an 127.0.0.1:11434 und wird nie direkt im LAN freigegeben. Nur der J.A.R.V.I.S.-Server lauscht auf Port 8765. Nicht-Loopback-Bindung ohne TLS wird abgelehnt. API-Aufrufe verlangen ein zufälliges Bearer-Token mit mindestens 32 Zeichen; Vergleiche erfolgen zeitkonstant. CORS erlaubt ausschließlich https://elfhame888.github.io; bei lokal gehosteter Oberfläche gilt Same-Origin. Private Network Access Preflight wird nur für den erlaubten Origin bestätigt. CORS ersetzt keine Authentifizierung.

Der Server protokolliert nur Methode, Pfad, HTTP-Status, technischen Fehlercode und Laufzeit. Er speichert keine Chattexte und leitet sie ausschließlich an Ollama auf demselben PC weiter. Der Token wird nur in der ignorierten lokalen Konfiguration gespeichert. In der iPhone-App ist das Merken optional und erfolgt im localStorage dieses App-Origins; wer das nicht möchte, lässt das Kontrollkästchen aus und gibt das Token nach einem Neuladen erneut ein. Technische Logs enthalten keine Anfrage oder Antworttexte. HTTPS und Token schützen Daten im Heimnetz; das private Netz und der Windows-PC müssen trotzdem vertrauenswürdig sein.

EINSCHRÄNKUNGEN UND TESTSTATUS
Die Einrichtung benötigt manuelle Installation von Ollama, Node.js, mkcert, Zertifikatvertrauen auf iOS und ggf. eine Firewallfreigabe. Eine iPhone-Verbindung wurde hier nicht auf echtem Gerät getestet. Safari/iOS kann lokale Netzwerkzugriffe oder Private Network Access anders behandeln als automatisierte Browser-/Node-Tests; Zertifikat, Installationsprofil, Heimnetz, Schlafzustand des PCs und Firewall müssen am echten iPhone geprüft werden. Die PWA kann bei Verbindungsfehlern weiterhin WebLLM lokal verwenden.

KOMPONENTEN UND LIZENZEN
Ollama: MIT (Projekt); Qwen3: Apache License 2.0; Node.js: MIT; mkcert: BSD 3-Clause. Diese Lizenzangaben beziehen sich auf die genannten Projekte/Modelle; prüfe die jeweiligen offiziellen Lizenzdateien für die konkrete Version. Keine zusätzliche Laufzeitbibliothek wurde eingeführt.
