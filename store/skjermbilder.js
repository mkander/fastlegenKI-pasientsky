// Skjermbilder til Chrome Web Store (1280×800) og lite promobilde (440×280).
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const EXT = path.resolve(__dirname, "..");
const OUT = __dirname;
const DEMO = `<!doctype html><html lang="no"><head><meta charset="utf-8"><style>
  body{margin:0;font:15px/1.5 "Segoe UI",Roboto,system-ui,sans-serif;background:#eef1f5;color:#1d2430}
  .top{background:#fff;border-bottom:1px solid #dfe4ea;padding:14px 32px;font-weight:600;color:#4a5566}
  .top small{font-weight:400;color:#7a8596;margin-left:10px}
  .wrap{max-width:1040px;margin:24px auto;display:grid;grid-template-columns:1fr 1.25fr;gap:24px}
  .card{background:#fff;border:1px solid #dfe4ea;border-radius:10px;padding:18px 22px}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#7a8596;margin:0 0 10px}
  .subj{font-weight:600;margin-bottom:8px}
  #msg{white-space:pre-wrap}
  .meta{color:#7a8596;font-size:13px;margin-bottom:12px}
  textarea{width:100%;box-sizing:border-box;height:300px;border:1px solid #cfd6e0;border-radius:8px;padding:12px;font:inherit;resize:none}
  .pad{height:64px}
</style></head><body>
  <div class="top">Meldinger <small>Eksempel på meldingsvindu med fiktiv pasient</small></div>
  <div class="wrap">
    <div class="card"><h2>Melding fra pasient</h2><div class="meta">Ola Testesen · i dag 08:12</div>
      <div class="subj">Fornyelse av astmamedisin</div>
      <div id="msg">Hei!

Jeg holder på å gå tom for Ventoline og trenger ny resept. Har brukt den litt oftere enn vanlig nå i høst, særlig når jeg går tur i kulda.

Hilsen Ola</div></div>
    <div class="card"><h2>Svar</h2><div class="pad"></div><textarea id="svar"></textarea></div>
  </div></body></html>`;
const SVAR = "Hei Ola!\n\nTakk for meldingen. Jeg har fornyet resepten på Ventoline, så du kan hente den på apoteket.\n\nSiden du bruker den oftere enn før, vil jeg gjerne se deg til en kontroll av astmaen om tre måneder. Bestill gjerne time via Helsenorge. Blir du tungpustet selv med medisinen, ta kontakt tidligere.\n\nHilsen Kari Nordmann\nLegesenteret";

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "flk-")), {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  await ctx.route(/pasientsky\.no/, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: DEMO }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent("serviceworker");
  await new Promise((r) => setTimeout(r, 2500));
  await sw.evaluate(({ SVAR }) => { self.fetch = async () => { await new Promise((r) => setTimeout(r, 300));
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ svar: SVAR, journalnotat: "E-konsultasjon: ønsker fornyet Ventoline, økt forbruk i høst. Resept fornyet. Kontroll astma om 3 mnd." }) }] }), { status: 200 }); }; }, { SVAR });
  const key = "https://app.pasientsky.no/meldinger";
  await sw.evaluate((key) => new Promise((r) => chrome.storage.sync.set({
    ai: { apiKey: "sk-ant-demo", model: "claude-opus-5-5", consent: true },
    settings: { headings: ["Anamnese", "Kliniske funn", "Vurdering", "Behandlingsplan"], senderName: "Kari Nordmann", senderOffice: "Legesenteret" },
    dialogMap: { message: { key, selector: "#msg", attrs: { tag: "div", id: "msg", classes: [] } },
                 reply: { key, selector: "#svar", attrs: { tag: "textarea", id: "svar", classes: [] } } } }, r)), key);

  // 1) KI-svar i meldingsvinduet
  let page = await ctx.newPage(); await page.goto(key); await page.waitForTimeout(1500);
  await page.fill("#flk-ai-stikkord", "resept fornyet, kontroll om 3 mnd");
  await page.click("#flk-ai-generate"); await page.waitForTimeout(1500);
  await page.mouse.move(5, 5);
  await page.screenshot({ path: path.join(OUT, "skjermbilde-1-svar.png") });
  await page.close();

  // 2) Innstillinger: avsender og KI
  const id = sw.url().split("/")[2];
  page = await ctx.newPage(); await page.goto(`chrome-extension://${id}/options.html`); await page.waitForTimeout(800);
  await page.addStyleTag({ content: "body{zoom:1.1} .sticky-save{position:static}" });
  await page.evaluate(() => { const h = document.getElementById("sigPreview"); window.scrollTo(0, h.getBoundingClientRect().top * 1.1 + window.scrollY - 150); });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, "skjermbilde-2-innstillinger.png") });
  await page.close();

  // 3) Lite promobilde 440×280
  page = await ctx.newPage(); await page.setViewportSize({ width: 440, height: 280 });
  const svg = fs.readFileSync(path.join(EXT, "icons/icon.svg"), "utf8").replace("<svg ", '<svg width="92" height="92" ');
  await page.setContent(`<body style="margin:0;width:440px;height:280px;background:#f5f4ef;font-family:'Segoe UI',Roboto,system-ui,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 36px;box-sizing:border-box;color:#16201d">
    ${svg}<div style="font-size:27px;font-weight:700;margin-top:18px;letter-spacing:-.01em">FastlegeKI → PasientSky</div>
    <div style="font-size:16px;color:#3f4a46;margin-top:6px">Journalnotat, KI-svar og hotstrings for fastleger</div></body>`);
  await page.screenshot({ path: path.join(OUT, "promo-440x280.png") });
  await ctx.close();
  console.log("ok");
})().catch((e) => { console.error(e); process.exit(2); });
