/* Test av legemiddelgjennomgang i ekte Chromium med utvidelsen lastet.
 * Kjør: node tester/lmg.test.js   (krever playwright)
 * Alle pasienter og opplysninger er oppdiktet. Ingen nettverkskall går ut. */
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const K = require("../lmg-kjerne.js");
const ROT = path.join(__dirname, "..");
const DATA = {
  dato: "2026-12-23",
  stoffer: { warfarin: ["B01AA03"], ibuprofen: ["M01AE01"], metoprolol: ["C07AB02"], paracetamol: ["N02BE01"], kodein: ["R05DA04"], zopiklon: ["N05CF01"] },
  varer: { marevan: ["B01AA03"] },
  regler: [{ g: 1, a: ["B01AA03"], b: ["M01AE01"], k: "Økt blødningsrisiko", h: "Velg annet smertestillende", s: "" }]
};

/* ---------- ren logikk ---------- */
function logikk() {
  const m = (navn, type) => ({ navn, type: type || "fast" });
  assert.deepStrictEqual(K.finnAtc("Metoprololsuksinat", DATA).atc, ["C07AB02"]);
  assert.deepStrictEqual(K.finnAtc("Paracetamol, Kodein", DATA).atc, ["N02BE01", "R05DA04"]);
  const i = K.interaksjoner([m("Ibuprofen"), m("Marevan 2,5 mg"), m("Ukjentomab")], DATA);
  assert.strictEqual(i.funn.length, 1);
  assert.deepStrictEqual(i.ikkeSjekket, ["Ukjentomab"]);
  assert.strictEqual(K.interaksjoner([m("Ibuprofen")], null).tilgjengelig, false);
  assert.strictEqual(K.utenFnr("f. 01015012345 og 010150 12345, tlf 22334455"), "f. [fjernet] og [fjernet], tlf 22334455");
  const l = K.tolkLinjer("Faste:\nMarevan 2,5 mg\n- Metoprolol 50 mg\n\nVed behov\nIbux 400 mg");
  assert.deepStrictEqual(l.map((x) => x.type), ["fast", "fast", "behov"]);

  const sfm = (pasient, navn) => ({ kilde: "sfm", pasient, hoppet: 0, antallIFane: navn.length, items: navn.map((n) => m(n)) });
  const ov = (navn) => ({ kilde: "oversikt", pasient: "", hoppet: 0, antallIFane: null, items: navn.map((n) => m(n, "ukjent")) });
  assert.ok(K.samle([{ liste: sfm("A", ["Warfarin"]) }, { liste: sfm("B", ["Zopiklon"]) }]).valg, "to pasienter gir valg");
  const ulik = K.samle([{ liste: sfm("A", ["Warfarin", "Metoprolol"]) }, { liste: ov(["Zopiklon 5 mg", "Ibuprofen 400 mg"]), notat: "KOLS" }]);
  assert.strictEqual(ulik.notat, "", "notat fra annen pasient tas ikke med");
  const lik = K.samle([{ liste: sfm("A", ["Warfarin", "Metoprolol"]) }, { liste: ov(["Warfarin tablett 2,5 mg", "Metoprolol 50 mg"]), notat: "KOLS" }]);
  assert.strictEqual(lik.notat, "KOLS");
  assert.strictEqual(lik.varsler.length, 0);
  assert.ok(K.samle([]).feil);
}

/* ---------- oppdiktede sider med samme oppbygning som PasientSky/SFM ---------- */
const rad = (o) => `<div class="grid-lib-item lib-bg-active"><td></td><td class="hide-column"></td><td class="hide-column"></td><td class="hide-column"></td>
<td>${o.varsel ? '<ba-ico-interaction><span class="icon-lib-interaction-severe-warning-unhandled"></span></ba-ico-interaction>' : ""}</td>
<td><span class="ingredient">${o.navn}</span></td><td class="info-column"><p>${o.form}</p></td><td class="info-column"><p>${o.styrke}</p></td>
<td class="info-column"><p>${o.bruk}</p></td><td class="info-column">${o.p ? '<div class="structured-dose">' + o.p.map((x) => `<div class="period">${x}</div>`).join("") + "</div>" : `<p>${o.dose}</p>`}</td>
<td></td><td><p>01.12.2026</p></td><td></td><td></td><td></td><td></td><td></td><td class="dropdown"><a>Vis detaljer</a></td></div>`;
const gruppe = (t, r) => `<div class="category-row-style"><span class="category-text-style">${t}</span></div><div>${r.map(rad).join("")}</div>`;
const h = (t) => `<div><span class="header-content">${t}</span></div>`;
// innerHTML ville fjernet <td> utenfor <tr>; Angular lager dem med createElement.
const bygg = (html) => `<script>
const d=new DOMParser().parseFromString(${JSON.stringify(html.replace(/<(\/?)td/g, "<$1x-td"))},"text/html");
(function k(fra,til){for(const n of fra.childNodes){if(n.nodeType!==1){til.append(n.cloneNode());continue}
const e=document.createElement(n.localName.replace("x-td","td"));for(const a of n.attributes)e.setAttribute(a.name,a.value);k(n,e);til.append(e)}})(d.body,document.body)</script>`;
const sfmSide = (navn, faste) => "<!DOCTYPE html><body>" + bygg(`<app-main-header-patient><div class="patient-container"><span>Pasient: ${navn}</span><span>Multidoselege: X</span></div></app-main-header-patient>
<sub-menu-drugs><ba-tab-button><div class="active"><a>Legemidler (${faste.length + 1})</a></div></ba-tab-button></sub-menu-drugs>
<div class="table general-table"><div class="sticky first-sticky"><div></div><div class="hide-column"></div><div class="hide-column"></div><div class="hide-column"></div><div></div>
${h("Legemiddel")}${h("Form")}${h("Styrke")}${h("Bruksområde")}<div><span><div class="header-content">Dosering</div><div class="structured-dose-header header-content"><div>M</div><div>F</div><div>E</div><div>K</div><div>N</div><div>D</div></div></span></div>
${h("(Seponering)")}${h("Resept")}${h("Status")}${h("Utlevert")}${h("Ref.")}${h("Sist")}${h("Sign.")}<div></div></div>
${gruppe("Fast", faste)}${gruppe("Behov", [{ navn: "Ibuprofen", form: "tablett", styrke: "400 mg", bruk: "MOT SMERTER", dose: "1 tablett inntil 3 ganger daglig" }])}</div>`);
const A = [
  { navn: "Warfarin", form: "tablett", styrke: "2,5 mg", bruk: "BLODFORTYNNENDE", p: [0, 0, 0, 2, 0, 0], varsel: true },
  { navn: "Metoprolol", form: "depottablett", styrke: "50 mg", bruk: "MOT HØYT BLODTRYKK", p: [1, 0, 0, 0, 0, 0] },
  { navn: "Zopiklon", form: "tablett", styrke: "7,5 mg", bruk: "FOR SØVN", dose: "1 tablett til natten" },
  { navn: "Paracetamol, Kodein", form: "tablett", styrke: "400 mg/30 mg", bruk: "MOT SMERTER", dose: "2 tabletter morgen" }];
const ehrSide = `<!DOCTYPE html><body><div class="patient-notes-wrapper"><div class="tab tab-clinic"><div class="patient-note"><textarea id="k"></textarea></div></div>
<div class="tab tab-personal" style="display:none"><div class="patient-note"><textarea id="p"></textarea></div></div></div>
<table class="table datagrid"><thead><tr><th>Legemiddel</th><th>Bruksområde</th><th>Dosering</th></tr></thead><tbody>
${A.map((m) => `<tr class="datatablerow"><td>${m.navn} ${m.form} ${m.styrke}</td><td>${m.bruk}</td><td>${m.dose || "1"}</td></tr>`).join("")}</tbody></table>
<script>k.value="KOLS. Hypertensjon. Kari Testesen 01015012345";p.value="HEMMELIG PRIVAT NOTAT"</script>`;

async function nettleser() {
  // Kopi av utvidelsen med SFM-tilgangen gitt på forhånd og testdata for FEST.
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), "flk-"));
  for (const f of fs.readdirSync(ROT)) if (/\.(js|html|css)$/.test(f)) fs.copyFileSync(path.join(ROT, f), path.join(ext, f));
  fs.cpSync(path.join(ROT, "icons"), path.join(ext, "icons"), { recursive: true });
  const man = JSON.parse(fs.readFileSync(path.join(ROT, "manifest.json"), "utf8"));
  const sfmOpp = "https://client.pasientsky.forskrivning.no/*";
  assert.ok(man.optional_host_permissions.includes(sfmOpp) && !man.host_permissions.includes(sfmOpp));
  man.host_permissions.push(sfmOpp);
  man.optional_host_permissions = man.optional_host_permissions.filter((x) => x !== sfmOpp);
  fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(man));
  fs.writeFileSync(path.join(ext, "fest-interaksjoner.json"), JSON.stringify(DATA));

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "flkp-")), {
    channel: "chromium", headless: true, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext]
  });
  const feil = [];
  try {
    let bruker = "Kari Testesen", sendt = null;
    await ctx.route(/^https?:/, (r) => {
      const u = new URL(r.request().url());
      const html = (b) => r.fulfill({ contentType: "text/html; charset=utf-8", body: b });
      if (u.host === "portal.pasientsky.no") return html(`<!DOCTYPE html><body><iframe src="https://psno-ehr-fe.svc.pasientsky.no/a.html" width="400" height="600"></iframe>
        <iframe src="https://client.pasientsky.forskrivning.no/x" width="900" height="600"></iframe>
        <div style="display:none"><iframe src="https://client.pasientsky.forskrivning.no/skjult"></iframe></div>`);
      if (u.host === "psno-ehr-fe.svc.pasientsky.no") return html(ehrSide);
      if (u.host === "client.pasientsky.forskrivning.no") return html(u.pathname === "/skjult" ? sfmSide("Skjult Annenpasient", A.slice(0, 2)) : sfmSide(bruker, bruker === "Kari Testesen" ? A : A.slice(1)));
      if (u.host === "api.anthropic.com") {
        sendt = r.request().postData();
        return r.fulfill({ json: { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({
          forslag: [{ legemidler: ["Zopiklon"], kategori: "Risikolegemiddel", alvorlighet: "høy", funn: "Fallfare <b>x</b>", begrunnelse: "Svimmel.", tiltak: "Zopiklon trappes ned pga. svimmelhet." },
            { legemidler: ["Metoprolol"], kategori: "Kontroll/prøver", alvorlighet: "lav", funn: "Puls", begrunnelse: "", tiltak: "Puls kontrolleres." }],
          mangler: ["eGFR"] }) }] } });
      }
      return r.abort();
    });
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
    const id = new URL(sw.url()).host;
    const ps = await ctx.newPage();
    await ps.goto("https://portal.pasientsky.no/");
    await ps.waitForTimeout(500);
    const fane = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://portal.pasientsky.no/*" }))[0].id);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => feil.push(String(e)));
    await p.goto(`chrome-extension://${id}/lmg.html?fane=${fane}`);
    await p.waitForSelector("#av:not([hidden])");
    assert.ok(await p.isHidden("#alt"), "avslått som standard");
    await sw.evaluate(() => chrome.storage.sync.set({ settings: { senderName: "Test Lege", lmgEnabled: true }, ai: { apiKey: "test", consent: true } }));
    await p.waitForSelector("#alt:not([hidden])");

    await p.click("#hent");
    await p.waitForSelector(".med");
    assert.strictEqual(await p.locator(".med").count(), 5);
    assert.match(await p.textContent("#pasient"), /Kari Testesen – 5 legemidler/);
    const t = await p.textContent("#meds");
    assert.match(t, /Warfarin tablett 2,5 mgK: 2 · BLODFORTYNNENDEForskrivningsmodulen varsler/);
    assert.deepStrictEqual(await p.locator(".med select").evaluateAll((s) => s.map((x) => x.value)), ["fast", "fast", "fast", "fast", "behov"]);
    assert.strictEqual(await p.locator("#hentVarsler .boks").count(), 0, await p.textContent("#hentVarsler"));
    assert.match(await p.inputValue("#sykdommer"), /^KOLS/);
    assert.ok(!(await p.content()).includes("HEMMELIG"));
    assert.match(await p.textContent("#ix"), /Bør unngåsWarfarin \+ Ibuprofen/);
    assert.match(await p.textContent("#krav"), /Vurdering av behov; Hvem som er konsultert; Iverksatte tiltak/);

    await p.fill("#plager", "svimmel");
    await p.click("#ki");
    await p.waitForSelector("#tiltak .kort");
    assert.ok(!/Testesen|Kari|01015012345|HEMMELIG|Skjult/.test(sendt), "navn, fnr og privat notat sendes ikke");
    assert.ok(/KOLS/.test(sendt) && /Warfarin/.test(sendt) && /ødningsrisiko/.test(sendt));
    assert.strictEqual(await p.locator("#tiltak b").count(), 2, "HTML fra modellen tolkes ikke");
    assert.ok(!(await p.inputValue("#notat")).includes("Zopiklon"), "forslag er ikke med før legen velger");

    await p.locator("#tiltak select").first().selectOption("utfores");
    await p.fill("#behov", "Svimmel, 5 legemidler.");
    await p.check('#konsultert input[value="pasienten"]');
    await p.check("#samstemt");
    await p.locator("#ix input").check();
    await p.fill("#oppfolging", "BT om 4 uker");
    const n = await p.inputValue("#notat");
    for (const x of ["Behov: Svimmel, 5 legemidler.", "Konsultert: pasienten", "samstemt", "1. Zopiklon trappes ned", "Warfarin + Ibuprofen: Økt blødningsrisiko", "Ansvarlig: Test Lege", "FEST interaksjonsdata (2026-12-23)"]) assert.ok(n.includes(x), x + "\n" + n);
    assert.ok(!n.includes("Puls") && !n.includes("Testesen"));
    assert.ok(!/Mangler for/.test(await p.textContent("#krav")));
    await p.click("#kopier");
    await p.waitForSelector("#kopiStatus .ok");
    assert.strictEqual(await p.locator("#kopiStatus .feil").count(), 0);
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.screenshot({ path: process.env.BILDE, fullPage: true }); }
    console.log("\n" + n + "\n");

    // Ny pasient i PasientSky: varsel ved kopiering, og alt tømmes ved ny henting.
    bruker = "Ola Prøvesen";
    await ps.reload(); await ps.waitForTimeout(500);
    await p.click("#kopier");
    await p.waitForSelector("#kopiStatus .feil");
    assert.match(await p.textContent("#kopiStatus"), /PasientSky viser nå Ola Prøvesen/);
    await p.click("#hent");
    await p.waitForFunction(() => document.querySelector("#pasient").textContent.startsWith("Ola"));
    assert.strictEqual(await p.inputValue("#behov"), "");
    assert.strictEqual(await p.locator("#tiltak .kort").count(), 0);
    const lagret = JSON.stringify(await sw.evaluate(async () => [await chrome.storage.local.get(null), await chrome.storage.sync.get(null)]));
    assert.ok(!/Warfarin|KOLS|Testesen/.test(lagret), "ingen pasientopplysninger lagres");
    assert.deepStrictEqual(feil, []);
  } finally { await ctx.close(); }
}

logikk();
console.log("Logikk: bestått");
nettleser().then(() => console.log("Nettleser: bestått"), (e) => { console.error(e); process.exit(1); });
