import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import * as x509 from '@peculiar/x509';

/**
 * `npm run apk`: genera el APK para que use a esta PC como servidor. Pone adentro la dirección de la PC y
 * su certificado. Si el router le cambia la dirección a la PC, hay que volver a ejecutarlo e instalarlo.
 */
const RAIZ = resolve(import.meta.dirname, '..');
const PUERTO = 4443;
const DIAS = 397;
const en = (...p) => join(RAIZ, ...p);
const GUARDADO = en('backend/data/servidor.json');
const RES = en('android/app/src/main/res');

/** La dirección con la que esta PC sale a la red (no manda nada: solo pregunta qué placa usaría). */
const direccion = () =>
  new Promise((ok, mal) => {
    const s = createSocket('udp4');
    s.on('error', () => mal(new Error('Esta PC no está conectada a ninguna red.')));
    s.connect(53, '8.8.8.8', () => {
      const { address } = s.address();
      s.close();
      ok(address);
    });
  });

/** Una autoridad que firma un solo certificado: su clave se descarta acá mismo, así nadie puede firmar otro. */
async function certificar(ip) {
  x509.cryptoProvider.set(webcrypto);
  const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
  const par = () => webcrypto.subtle.generateKey(alg, true, ['sign', 'verify']);
  const [autoridad, servidor] = [await par(), await par()];
  const fechas = { notBefore: new Date(Date.now() - 86_400_000), notAfter: new Date(Date.now() + DIAS * 86_400_000) };
  const raiz = await x509.X509CertificateGenerator.createSelfSigned({
    name: 'CN=Gestor de Metricas', keys: autoridad, signingAlgorithm: alg, ...fechas,
    extensions: [new x509.BasicConstraintsExtension(true, 0, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign, true), await x509.SubjectKeyIdentifierExtension.create(autoridad.publicKey)],
  });
  const hoja = await x509.X509CertificateGenerator.create({
    subject: `CN=${ip}`, issuer: raiz.subject, publicKey: servidor.publicKey, signingKey: autoridad.privateKey, signingAlgorithm: alg, ...fechas,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
      new x509.SubjectAlternativeNameExtension([{ type: 'ip', value: ip }]),
      await x509.AuthorityKeyIdentifierExtension.create(autoridad.publicKey),
    ],
  });
  const key = x509.PemConverter.encode(await webcrypto.subtle.exportKey('pkcs8', servidor.privateKey), 'PRIVATE KEY');
  return { url: `https://${ip}:${PUERTO}`, vence: fechas.notAfter.toISOString(), raiz: raiz.toString('pem'), cert: hoja.toString('pem'), key };
}

const carpeta = (variable, ...otras) => [process.env[variable], ...otras].find((r) => r && existsSync(r));
function herramientas() {
  const mias = join(homedir(), 'android-tools');
  const jdks = existsSync(join(mias, 'jdk-x')) ? readdirSync(join(mias, 'jdk-x')).map((d) => join(mias, 'jdk-x', d)) : [];
  const JAVA_HOME = carpeta('JAVA_HOME', ...jdks);
  const ANDROID_HOME = carpeta('ANDROID_HOME', join(mias, 'sdk'), join(homedir(), 'AppData/Local/Android/Sdk'));
  if (!JAVA_HOME || !ANDROID_HOME) throw new Error('No se encontraron Java o el SDK de Android: definí JAVA_HOME y ANDROID_HOME.');
  return { ...process.env, JAVA_HOME, ANDROID_HOME };
}

const env = herramientas();
const ip = await direccion();
const previo = existsSync(GUARDADO) ? JSON.parse(readFileSync(GUARDADO, 'utf-8')) : null;
// El mismo certificado sirve mientras no cambie la dirección ni esté por vencer.
const sirve = previo?.url === `https://${ip}:${PUERTO}` && Date.parse(previo.vence) - Date.now() > 60 * 86_400_000;
const c = sirve ? previo : await certificar(ip);
mkdirSync(en('backend/data'), { recursive: true });
writeFileSync(GUARDADO, JSON.stringify(c, null, 2));

const servidor = en('src/app/core/servidor.ts');
writeFileSync(servidor, readFileSync(servidor, 'utf-8').replace(/SERVIDOR: string = '.*'/, `SERVIDOR: string = '${c.url}'`));
mkdirSync(join(RES, 'raw'), { recursive: true });
writeFileSync(join(RES, 'raw/servidor.pem'), c.raiz);
writeFileSync(join(RES, 'xml/network_security_config.xml'), `<?xml version="1.0" encoding="utf-8"?>
<!-- Lo escribe herramientas/apk.mjs: el certificado de la PC vale solo para su dirección, y nunca se permite HTTP. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">${ip}</domain>
        <trust-anchors>
            <certificates src="@raw/servidor" />
        </trust-anchors>
    </domain-config>
</network-security-config>
`);

const correr = (programa, args, cwd = RAIZ, shell = false) => execFileSync(programa, args, { cwd, env, stdio: 'inherit', shell });
correr(process.execPath, [en('node_modules/@angular/cli/bin/ng.js'), 'build']);
correr(process.execPath, [en('node_modules/@capacitor/cli/bin/capacitor'), 'sync', 'android']);
// Un .bat necesita el intérprete de Windows.
if (process.platform === 'win32') correr('.\\gradlew.bat', ['assembleDebug', '--console=plain', '-q', '--no-daemon'], en('android'), true);
else correr('./gradlew', ['assembleDebug', '--console=plain', '-q', '--no-daemon'], en('android'));
copyFileSync(en('android/app/build/outputs/apk/debug/app-debug.apk'), en('gestor-metricas.apk'));
console.log(`\nListo: gestor-metricas.apk, para usar con ${c.url}. Instalalo en el celular y dejá abierto «npm run servidor».`);
