import { createHash, randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const localDir = resolve(import.meta.dirname, 'local');
const configPath = resolve(localDir, 'config.json');
const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const [key, ...parts] = value.replace(/^--/, '').split('=');
  return [key, parts.join('=')];
}));
const lanIp = args['lan-ip'];
if (!lanIp || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lanIp)) {
  console.error('Bitte die IPv4-Adresse deines PCs im WLAN als --lan-ip=192.168.x.x angeben.');
  process.exitCode = 2;
} else {
  const certPath = resolve(localDir, 'jarvis-lan.pem');
  const keyPath = resolve(localDir, 'jarvis-lan-key.pem');
  const rootPath = resolve(localDir, 'rootCA.pem');
  let rootCertificate;
  try {
    await Promise.all([readFile(certPath), readFile(keyPath)]);
    rootCertificate = new X509Certificate(await readFile(rootPath));
  }
  catch {
    console.error('TLS-Zertifikat fehlt. Erzeuge zuerst mit mkcert die Dateien server/local/jarvis-lan.pem und jarvis-lan-key.pem.');
    process.exitCode = 2;
  }
  if (!process.exitCode) {
    await mkdir(localDir, { recursive: true });
    const existing = await readFile(configPath, 'utf8').then(JSON.parse).catch(() => ({}));
    const config = {
      host: '0.0.0.0', port: 8765,
      token: existing.token || randomBytes(32).toString('base64url'),
      model: process.env.JARVIS_MODEL || existing.model || 'qwen3:14b',
      ollamaUrl: 'http://127.0.0.1:11434',
      allowedOrigins: ['https://elfhame888.github.io'],
      tls: { keyPath, certPath },
      buildId: `local-${Date.now()}`,
      contextLength: 8192,
      maxTokens: 512,
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
      repeatPenalty: 1.0,
      think: false
    };
    await mkdir(dirname(configPath), { recursive: true });
    await writeFile(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
    const profileUuid = randomUUID().toUpperCase();
    const profile = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>PayloadContent</key><array><dict><key>PayloadCertificateFileName</key><string>JARVIS-Local-Root.cer</string><key>PayloadContent</key><data>${rootCertificate.raw.toString('base64')}</data><key>PayloadDescription</key><string>Root-Zertifikat für den lokalen J.A.R.V.I.S.-Server</string><key>PayloadDisplayName</key><string>J.A.R.V.I.S. lokales Root-Zertifikat</string><key>PayloadIdentifier</key><string>local.jarvis.rootca</string><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadUUID</key><string>${profileUuid}</string><key>PayloadVersion</key><integer>1</integer></dict></array><key>PayloadDisplayName</key><string>J.A.R.V.I.S. lokaler Server</string><key>PayloadIdentifier</key><string>local.jarvis.profile</string><key>PayloadOrganization</key><string>Private local network</string><key>PayloadRemovalDisallowed</key><false/><key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>${randomUUID().toUpperCase()}</string><key>PayloadVersion</key><integer>1</integer></dict></plist>\n`;
    await writeFile(resolve(localDir, 'jarvis-root.mobileconfig'), profile, { mode: 0o600 });
    const fingerprint = createHash('sha256').update(rootCertificate.raw).digest('hex').match(/.{1,2}/g).join(':').toUpperCase();
    console.log('Konfiguration lokal erstellt; sie wird nicht versioniert.');
    console.log(`PC-Adresse: https://${lanIp}:8765`);
    console.log(`Verbindungstoken (nur lokal aufbewahren): ${config.token}`);
    console.log(`Modell: ${config.model}; Kontext: ${config.contextLength}; TLS ist eingeschaltet.`);
    console.log(`Installiere server/local/jarvis-root.mobileconfig auf dem iPhone und vergleiche diesen SHA-256-Fingerabdruck: ${fingerprint}`);
  }
}
