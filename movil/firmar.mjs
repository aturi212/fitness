// Firma ONIX.xcarchive con un certificado de usar y tirar y lo sube a TestFlight.
//
// Por qué no lo hace Xcode: con su certificado en la nube, Apple rechaza la firma
// («Invalid Signature», 90035). La causa probable, sin confirmar, es la tilde del
// nombre de la cuenta (https://developer.apple.com/forums/thread/843700). Aquí la
// firma se identifica por el código del equipo, que no lleva tildes.
//
// Crea un certificado y un perfil, espera a que Apple procese la versión y borra
// los dos. Solo borra lo que ha creado él.
//
// Variables: TEAM, KEY_ID, ISSUER, P8, NUMERO (número de compilación).
import { execFileSync } from "node:child_process";
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ID = "io.github.aturi212.fitness";
const ID_WIDGETS = `${ID}.widgets`; // pantalla bloqueada y widgets
const ARCHIVO = "/tmp/ONIX.xcarchive";
const { TEAM, KEY_ID, ISSUER, P8, NUMERO } = process.env;
for (const [n, v] of Object.entries({ TEAM, KEY_ID, ISSUER, P8, NUMERO })) {
  if (!v) throw new Error(`Falta ${n}`);
}

const dir = mkdtempSync(join(tmpdir(), "firma-"));
const f = (n) => join(dir, n);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", ...opts });
const espera = (s) => new Promise((r) => setTimeout(r, s * 1000));

const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
const clave = createPrivateKey(P8);
function token() {
  const ahora = Math.floor(Date.now() / 1000);
  const t = `${b64({ alg: "ES256", kid: KEY_ID, typ: "JWT" })}.${b64({
    iss: ISSUER, iat: ahora, exp: ahora + 600, aud: "appstoreconnect-v1",
  })}`;
  return `${t}.${sign("sha256", Buffer.from(t), { key: clave, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
async function apple(metodo, ruta, data) {
  const pedir = () => fetch(`https://api.appstoreconnect.apple.com/v1/${ruta}`, {
    method: metodo,
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
    body: data && JSON.stringify({ data }),
  });
  // Un corte de red al consultar o borrar no tira la subida. Crear no se repite:
  // podría haber llegado y quedarían dos.
  let r;
  for (let i = 1; ; i++) {
    try { r = await pedir(); if (r.status < 500 || metodo === "POST" || i >= 5) break; }
    catch (e) { if (metodo === "POST" || i >= 5) throw e; }
    await espera(5 * i);
  }
  if (metodo === "DELETE" && r.status === 404) return null; // ya borrado
  const txt = await r.text();
  if (!r.ok) {
    const e = (() => { try { return JSON.parse(txt).errors.map((x) => `${x.code}: ${x.detail}`).join("; "); } catch { return ""; } })();
    throw new Error(`Apple ${metodo} ${ruta.split("?")[0]}: ${r.status} ${e}`);
  }
  return txt ? JSON.parse(txt) : null;
}

const llavero = f("onix.keychain-db");
let cert, llaverosAntes;
const perfiles = [];

async function limpiar() {
  let fallo = false;
  for (const [ruta, x] of [...perfiles.map((p) => ["profiles", p]), ["certificates", cert]]) {
    if (!x) continue;
    try { await apple("DELETE", `${ruta}/${x.id}`); console.log(`Borrado en Apple: ${ruta}`); }
    catch (e) { fallo = true; console.log(`::error::Sin borrar (${ruta}/${x.id}): ${e.message}`); }
  }
  if (llaverosAntes) {
    run("security", ["list-keychains", "-d", "user", "-s", ...llaverosAntes]);
    try { run("security", ["delete-keychain", llavero]); } catch { /* no llegó a crearse */ }
  }
  rmSync(dir, { recursive: true, force: true });
  if (fallo) process.exitCode = 1;
}

async function main() {
  const app = (await apple("GET", `apps?filter[bundleId]=${ID}`)).data.find((a) => a.attributes.bundleId === ID);
  const buscar = async (id) => (await apple("GET", `bundleIds?filter[identifier]=${id}`)).data.find((b) => b.attributes.identifier === id);
  const bundle = await buscar(ID);
  if (!app || !bundle) throw new Error("La app no está dada de alta en Apple");
  // El de los widgets se da de alta la primera vez (OK de Adrián, 29-dic-2026)
  let widgets = await buscar(ID_WIDGETS);
  if (!widgets) {
    widgets = (await apple("POST", "bundleIds", {
      type: "bundleIds", attributes: { identifier: ID_WIDGETS, name: "ONIX widgets", platform: "IOS" },
    })).data;
    console.log(`Dado de alta en Apple: ${ID_WIDGETS}`);
  }

  // Apple Salud, activado en el identificador de la app (mismo OK)
  // y en el de los widgets, que leen los pasos
  for (const b of [bundle, widgets]) {
    const tiene = (await apple("GET", `bundleIds/${b.id}/bundleIdCapabilities`)).data;
    if (tiene.some((c) => c.attributes.capabilityType === "HEALTHKIT")) continue;
    await apple("POST", "bundleIdCapabilities", {
      type: "bundleIdCapabilities", attributes: { capabilityType: "HEALTHKIT" },
      relationships: { bundleId: { data: { type: "bundleIds", id: b.id } } },
    });
    console.log(`Activado en Apple: Salud (${b.attributes.identifier})`);
  }

  // Iniciar sesión con Apple, solo en la app
  const caps = (await apple("GET", `bundleIds/${bundle.id}/bundleIdCapabilities`)).data;
  if (!caps.some((c) => c.attributes.capabilityType === "APPLE_ID_AUTH")) {
    await apple("POST", "bundleIdCapabilities", {
      type: "bundleIdCapabilities",
      attributes: { capabilityType: "APPLE_ID_AUTH", settings: [{ key: "APPLE_ID_AUTH_APP_CONSENT", options: [{ key: "PRIMARY_APP_CONSENT" }] }] },
      relationships: { bundleId: { data: { type: "bundleIds", id: bundle.id } } },
    });
    console.log("Activado en Apple: Iniciar sesión con Apple");
  }

  // Certificado y perfiles
  run("openssl", ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", f("llave.pem"), "-out", f("peticion.csr"), "-subj", "/CN=ONIX CI"], { stdio: "pipe" });
  cert = (await apple("POST", "certificates", {
    type: "certificates",
    attributes: { certificateType: "DISTRIBUTION", csrContent: run("cat", [f("peticion.csr")]) },
  })).data;
  writeFileSync(f("cert.cer"), Buffer.from(cert.attributes.certificateContent, "base64"));
  const crearPerfil = async (b) => {
    const p = (await apple("POST", "profiles", {
      type: "profiles",
      attributes: { name: `ONIX CI ${NUMERO} ${randomUUID().slice(0, 8)}`, profileType: "IOS_APP_STORE" },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: b.id } },
        certificates: { data: [{ type: "certificates", id: cert.id }] },
      },
    })).data;
    perfiles.push(p);
    return Buffer.from(p.attributes.profileContent, "base64");
  };
  const perfilApp = await crearPerfil(bundle);
  const perfilWidgets = await crearPerfil(widgets);

  // Llavero temporal
  const pass = randomUUID();
  llaverosAntes = run("security", ["list-keychains", "-d", "user"]).split("\n").map((l) => l.trim().replace(/^"|"$/g, "")).filter(Boolean);
  run("security", ["create-keychain", "-p", pass, llavero]);
  run("security", ["set-keychain-settings", "-lut", "3600", llavero]);
  run("security", ["unlock-keychain", "-p", pass, llavero]);
  run("security", ["import", f("llave.pem"), "-k", llavero, "-T", "/usr/bin/codesign"]);
  run("security", ["import", f("cert.cer"), "-k", llavero, "-T", "/usr/bin/codesign"]);
  run("security", ["set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", pass, llavero], { stdio: "pipe" });
  run("security", ["list-keychains", "-d", "user", "-s", llavero, ...llaverosAntes]);
  const huella = run("security", ["find-identity", "-v", "-p", "codesigning", llavero]).match(/\b[0-9A-F]{40}\b/)?.[0];
  if (!huella) throw new Error("El certificado no quedó utilizable en el llavero");

  // Firma, de dentro afuera
  mkdirSync(f("Payload"));
  const APP = f("Payload/App.app");
  run("ditto", [`${ARCHIVO}/Products/Applications/App.app`, APP]);
  const permisos = (id, mas = "") => {
    writeFileSync(f(`${id}.plist`), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>${TEAM}.${id}</string>
<key>com.apple.developer.team-identifier</key><string>${TEAM}</string>
<key>beta-reports-active</key><true/>
<key>get-task-allow</key><false/>${mas}
</dict></plist>
`);
    return ["--entitlements", f(`${id}.plist`), "--generate-entitlement-der"];
  };
  // Salud, y el llavero por el que la app pasa los datos a los widgets
  const COMUNES = `
<key>com.apple.developer.healthkit</key><true/>
<key>keychain-access-groups</key><array><string>${TEAM}.${ID}.compartido</string></array>`;
  const firmar = (ruta, extra = []) => {
    const id = run("plutil", ["-extract", "CFBundleIdentifier", "raw", join(ruta, "Info.plist")]).trim();
    writeFileSync(f("requisito.txt"), `designated => identifier "${id}" and anchor apple generic and certificate leaf[subject.OU] = "${TEAM}" and certificate 1[field.1.2.840.113635.100.6.2.1] /* exists */\n`);
    run("codesign", ["--force", "--sign", huella, "--keychain", llavero, "-r", f("requisito.txt"), "--timestamp=none", ...extra, ruta], { stdio: "pipe" });
  };
  const fw = join(APP, "Frameworks");
  for (const n of readdirSync(fw)) {
    if (!n.endsWith(".framework")) throw new Error(`No sé firmar ${n}`);
    firmar(join(fw, n));
  }
  const ext = join(APP, "PlugIns");
  for (const n of readdirSync(ext)) {
    if (n !== "Widgets.appex") throw new Error(`No sé firmar ${n}`);
    writeFileSync(join(ext, n, "embedded.mobileprovision"), perfilWidgets);
    firmar(join(ext, n), permisos(ID_WIDGETS, COMUNES));
  }
  writeFileSync(join(APP, "embedded.mobileprovision"), perfilApp);
  firmar(APP, permisos(ID, `${COMUNES}
<key>com.apple.developer.applesignin</key><array><string>Default</string></array>`));
  run("codesign", ["--verify", "--deep", "--strict", APP], { stdio: "pipe" });
  console.log("Firma correcta");

  // Subida
  run("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", f("Payload"), f("ONIX.ipa")]);
  writeFileSync(f(`AuthKey_${KEY_ID}.p8`), P8, { mode: 0o600 });
  const salida = run("xcrun", ["altool", "--upload-app", "-t", "ios", "-f", f("ONIX.ipa"), "--apiKey", KEY_ID, "--apiIssuer", ISSUER],
    { env: { ...process.env, API_PRIVATE_KEYS_DIR: dir }, stdio: ["ignore", "pipe", "inherit"] });
  console.log(salida);

  // El certificado no se borra hasta que Apple termina de procesar la versión
  for (let i = 0; i < 60; i++) {
    const v = (await apple("GET", `builds?filter[app]=${app.id}&filter[version]=${NUMERO}&limit=1`)).data[0]?.attributes.processingState;
    if (v === "VALID") return console.log(`Versión ${NUMERO} lista en TestFlight`);
    if (v === "INVALID" || v === "FAILED") throw new Error(`Apple no la acepta: ${v}`);
    await espera(20);
  }
  throw new Error("Apple sigue sin procesarla tras 20 minutos");
}

try { await main(); }
catch (e) { console.log(`::error::${e.message}\n${e.stderr ?? ""}`); process.exitCode = 1; }
finally { await limpiar(); }
