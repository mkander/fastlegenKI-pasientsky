/* Test av legemiddelgjennomgang i ekte Chromium med utvidelsen lastet.
 * Kjør: node tester/lmg.test.js   (krever playwright)
 * Alle pasienter og opplysninger er oppdiktet. Ingen nettverkskall går ut. */
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const zlib = require("zlib");
const path = require("path");
const assert = require("assert");
const K = require("../lmg-kjerne.js");
const FEST = require("../fest.js");
const ROT = path.join(__dirname, "..");
/* Oppdiktet utdrag i samme format som FEST-filen fra DMP. */
const stoff = (n, a) => `<Substans><Substans>${n}</Substans>${a ? `<Atc V="${a}" DN="x" />` : "<RefVirkestoff>ID_V1</RefVirkestoff>"}</Substans>`;
const ST = '<Status V="A" DN="Aktiv" />';
const prod = (t, n, a) => `<Oppf${t}><Id>x</Id>${ST}<${t} xmlns="y"><Atc V="${a}" DN="${n.split(" ")[0]}natrium" /><NavnFormStyrke>${n}</NavnFormStyrke></${t}></Oppf${t}>`;
const regel = (g, a, b, k, h) => `<OppfInteraksjon>${ST}<Interaksjon><Relevans V="${g}" DN="x" /><KliniskKonsekvens>${k}</KliniskKonsekvens><Handtering>${h}</Handtering>
<Substansgruppe><Navn>g</Navn>${a}</Substansgruppe><Substansgruppe>${b}</Substansgruppe></Interaksjon></OppfInteraksjon>`;
const FESTXML = (dato, konsekvens) => `\ufeff<?xml version="1.0"?><FEST><HentetDato>${dato}T10:00:00</HentetDato>
${prod("LegemiddelVirkestoff", "Warfarin tab 2,5 mg", "B01AA03")}${prod("LegemiddelMerkevare", "Marevan tab 2,5 mg", "B01AA03")}
${prod("LegemiddelVirkestoff", "Metoprolol depottab 50 mg", "C07AB02")}${prod("LegemiddelVirkestoff", "Ibuprofen tab 400 mg", "M01AE01")}
${prod("LegemiddelMerkevare", "Ibuprofen gel 5 %", "M02AA13")}${prod("LegemiddelVirkestoff", "Zopiklon tab 7,5 mg", "N05CF01")}
${prod("LegemiddelVirkestoff", "Paracetamol/Kodein tab 400 mg/30 mg", "N02AJ06")}${prod("LegemiddelMerkevare", "Levaxin tab 50 mikrog", "H03AA01").replace("Levaxinnatrium", "Levotyroksinnatrium")}
${prod("LegemiddelMerkevare", "Novothyral tab 75 mikrog", "H03AA03").replace("Novothyralnatrium", "Levotyroksin og liotyronin")}${prod("LegemiddelVirkestoff", "Rarstoff tab 1 mg", "V09XX01")}
${"<Fyll>x</Fyll>".repeat(90000)}
<OppfVirkestoff>${ST}<Virkestoff><Id>ID_V1</Id><Navn>Urtestoff</Navn></Virkestoff></OppfVirkestoff>
<OppfInteraksjon>${ST}<InteraksjonIkkeVurdert><Atc V="V09XX01" DN="x" /></InteraksjonIkkeVurdert></OppfInteraksjon>
${regel(1, stoff("Warfarin", "B01AA03"), stoff("Ibuprofen", "M01AE01") + stoff("Urtestoff"), konsekvens, "Velg annet &lt;smertestillende&gt;")}</FEST>`;
function zip(xml) {
  const d = zlib.deflateRawSync(Buffer.from(xml)), n = Buffer.from("fest251.xml");
  const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([l, n, d, c, n, e]);
}
const lesZip = (b) => FEST.les(FEST.xmlStrom(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));

/* ---------- ren logikk ---------- */
async function logikk() {
  const DATA = await lesZip(zip(FESTXML("2026-12-23", "Økt blødningsrisiko")));
  const m = (navn, type) => ({ navn, type: type || "fast" });
  const l1 = (navn, form, styrke) => Object.assign(m(navn), { form, styrke });
  const atc = (...x) => K.finnAtc(l1(...x), DATA).atc.join();
  assert.strictEqual(DATA.dato, "2026-12-23");
  assert.strictEqual(DATA.regler[0].h, "Velg annet <smertestillende>");
  assert.strictEqual(atc("Paracetamol, Kodein", "tab", "400 mg, 30 mg"), "N02AJ06");
  assert.strictEqual(atc("Kodein, Paracetamol", "tab", ""), "N02AJ06");
  assert.strictEqual(atc("Marevan (Warfarin)", "tab", "2,5 mg"), "B01AA03");
  assert.strictEqual(atc("Ibuprofen", "gel", "5 %"), "M02AA13", "formen skiller gel fra tablett");
  assert.strictEqual(atc("Metoprolol depottab 100 mg x 1"), "C07AB02");
  assert.strictEqual(atc("Levotyroksin", "tab", "50 mikrog"), "H03AA01", "saltnavn gjenkjennes, kombinasjon gir ikke treff");
  assert.strictEqual(atc("Ukjentomab", "inj", "1 mg"), "");
  const i = K.interaksjoner([l1("Ibuprofen", "tab", "400 mg"), m("Marevan 2,5 mg"), m("Ukjentomab"), m("Rarstoff")], DATA);
  assert.strictEqual(i.funn.length, 1);
  assert.deepStrictEqual([i.ikkeSjekket, i.ikkeVurdert], [["Ukjentomab"], ["Rarstoff"]]);
  assert.deepStrictEqual(DATA.regler[0].b, ["M01AE01", "n:urtestoff"]);
  assert.strictEqual(K.interaksjoner([m("Ibuprofen")], null).tilgjengelig, false);
  const tomt = { meds: [m("Marevan 2,5 mg"), m("Ukjentomab")], tiltak: [], konsultert: [], vurdert: [], interaksjoner: [], stotte: [] };
  const sok = (meds) => K.notat(Object.assign({}, tomt, { meds, sok: K.interaksjoner(meds, DATA) }));
  assert.match(sok(tomt.meds), /Interaksjonssøk \(FEST 2026-12-23\): ingen treff\. Ikke sjekket: Ukjentomab\./);
  assert.match(sok([m("Ukjentomab")]), /ingen av legemidlene ble gjenkjent/);
  assert.ok(!K.notat(Object.assign({}, tomt, { sok: K.interaksjoner(tomt.meds, null) })).includes("Interaksjonssøk"), "ikke søkt gir ingen påstand");
  // Et notat skal henge sammen: samme legemiddel, prøver og utsatte punkter.
  const til = (o) => Object.assign({ valg: "uendret", gjelder: "legemiddel", legemidler: [], grunner: [], tekst: "X." }, o);
  const henger = (tiltak, o) => Object.assign({}, tomt, { behov: "x", samstemt: true, sok: K.interaksjoner(tomt.meds, DATA), tiltak }, o);
  const vars = (...a) => K.krav(henger(...a)).skurrer.join("\n");
  const delt = [til({ legemidler: ["Marevan 2,5 mg"], valg: "utfores" }), til({ legemidler: ["Marevan", "Ukjentomab"] })];
  assert.deepStrictEqual(K.motsigelser(delt), ["Marevan 2,5 mg"]);
  assert.match(vars(delt), /Marevan 2,5 mg har fått ulike svar/);
  assert.deepStrictEqual(K.motsigelser([delt[0], til({ legemidler: ["Marevan"], gjelder: "kontroll" }), til({ legemidler: ["Marevan"], valg: "nei" })]), []);
  const sen = (tekst) => [til({ valg: "senere", tekst })];
  assert.match(vars(sen("Reduksjon til 5 mg pga. fall.")), /1 punkt under «Vurderes senere» mangler tidspunkt/);
  for (const x of ["Vurderes neste kontroll.", "Kontroll om ett år.", "Kontroll om 3 måneder."]) assert.ok(!/tidspunkt/.test(vars(sen(x))), x);
  assert.ok(!/tidspunkt/.test(vars(sen("Fall."), { oppfolging: "Om 4 uker." })));
  const fire = ["Marevan 2,5 mg", "Metoprolol", "Levaxin", "Zopiklon"].map((x) => m(x));
  const feilI = (o, t) => K.krav(henger(t || [], Object.assign({ meds: fire, oppfolging: "Om 4 uker." }, o))).skurrer;
  assert.deepStrictEqual(feilI({ behov: "78 år med fire faste legemidler, hjerteinfarkt for 12 år siden.", alder: "78" }), []);
  assert.match(feilI({ behov: "68 år med 5 faste legemidler.", alder: "78" }).join(), /68 år\) er en annen[\s\S]*sier 5 faste legemidler, men 4/);
  assert.match(feilI({ meds: fire.slice(1) }).join(), /krever minst 4/);
  const u = (tekst) => [til({ valg: "utfores", tekst })];
  // Listen har merkenavn med virkestoff i parentes, teksten bruker gjerne bare virkestoffet.
  const navn = { interaksjoner: [{ a: "Marevan (Warfarin)", b: "Ibux (Ibuprofen)", grad: 2, med: true, tekst: "x" }] };
  assert.deepStrictEqual(feilI(navn, u("Ibuprofen seponeres pga. blødningsfare med warfarin.")), []);
  assert.match(feilI(navn, u("Ibuprofen seponeres pga. magesmerter.")).join(), /er ikke besvart/);
  assert.deepStrictEqual(K.motsigelser([til({ legemidler: ["Marevan (Warfarin) 2,5 mg"], valg: "utfores" }), til({ legemidler: ["Warfarin"] })]), ["Marevan (Warfarin) 2,5 mg"]);
  assert.deepStrictEqual(K.motsigelser([til({ legemidler: ["Paracetamol, Kodein"], valg: "utfores" }), til({ legemidler: ["Paracetamol"] })]), []);
  assert.strictEqual(K.motsigelser([til({ legemidler: ["Paracetamol, Kodein"], valg: "utfores" }), til({ legemidler: ["Kodein/paracetamol"] })]).length, 1);
  // Notatet Claude skriver, kontrolleres mot det legen har bestemt.
  const best = [til({ legemidler: ["Zopiklon"], valg: "utfores", tekst: "Zopiklon trappes ned til 3,75 mg." }), til({ legemidler: ["Marevan"], tekst: "Marevan beholdes." }), til({ legemidler: ["Metoprolol"], valg: "senere", tekst: "Metoprolol vurderes om 2 uker." })];
  const svarC = { behov: "78 år med fire faste legemidler.", oppfolging: [{ naar: "Innen fire uker", hva: "INR og blodtrykk" }],
    vurdering: [{ tema: "Fallfare", tekst: "Zopiklon trappes ned pga. fall.", beslutninger: [1] }, { tema: "Blødning", tekst: "Marevan fortsetter pga. slagrisiko. Kombinasjonen med ibuprofen (FEST: bør unngås) følges med INR.", beslutninger: [2] }] };
  const samlet = (o, t) => K.kontrollSamlet(henger(best, Object.assign({ meds: fire, alder: "78", oppfolging: "INR om 4 uker. BT om 4 uker. INR om 4 uker.", interaksjoner: [{ a: "Marevan", b: "Ibuprofen", grad: 1 }] }, o)), Object.assign({}, svarC, t), "78 3,75 4");
  const tekst2 = (x) => ({ vurdering: [svarC.vurdering[0], { tema: "Blødning", tekst: x, beslutninger: [2] }] });
  assert.deepStrictEqual(samlet({}), []);
  assert.match(samlet({}, tekst2("Følges med INR.")).join(), /Ikke omtalt i vurderingen: Marevan\.[\s\S]*Interaksjon som ikke er omtalt: Marevan \+ Ibuprofen/);
  assert.match(samlet({}, tekst2("Marevan reduseres, og ibuprofen brukes sjelden.")).join(), /Marevan endres, men du har valgt å beholde/);
  assert.match(samlet({}, tekst2("Marevan og ibuprofen fortsetter. Zopiklon videreføres.")).join(), /Zopiklon beholdes, men du har valgt å endre/);
  assert.match(samlet({}, tekst2("Marevan 5 mg fortsetter med ibuprofen.")).join(), /Tall som ikke står i grunnlaget: 5\./);
  assert.match(samlet({}, tekst2("Marevan og ibuprofen kan ikke vurderes uten INR.")).join(), /i stedet for hva som er vurdert: Blødning/);
  assert.match(samlet({}, { oppfolging: [{ naar: "Innen 3 måneder", hva: "INR og kalium" }] }).join(), /Mangler i Oppfølging: 4 uke, blodtrykk\.[\s\S]*Lagt til i Oppfølging uten at du har bestemt det: 3 måned, kalium\./);
  assert.match(samlet({}, { oppfolging: [] }).join(), /Mangler i Oppfølging/);
  assert.match(samlet({ oppfolging: "" }).join(), /Lagt til i Oppfølging/);
  assert.match(samlet({}, { behov: "87 år med fem faste legemidler. Pasienten opplyser god effekt, og prøver er bestilt." }).join(), /«Pasienten opplyser»[\s\S]*«god effekt»[\s\S]*«prøver er bestilt»[\s\S]*Alderen i behovet[\s\S]*fem faste/);
  assert.match(samlet({ friOppfolging: true }, { oppfolging: [{ naar: "", hva: "INR kontrolleres" }] }).join(), /mangler tidspunkt/);
  assert.match(samlet({}, { vurdering: [svarC.vurdering[1]] }).join(), /Ikke omtalt i vurderingen: Zopiklon\./, "endringer må begrunnes i vurderingen");
  const kort = [til({ legemidler: ["Zopiklon"], valg: "utfores", tekst: "Zopiklon trappes ned.", risiko: "fallfare ved zopiklon" })];
  assert.match(K.notat(henger(kort)), /1\. Zopiklon trappes ned\. Begrunnelse: fallfare ved zopiklon\./);
  assert.match(K.samlet(henger(kort), svarC), /1\. Zopiklon trappes ned\.\n/);
  const ns = K.samlet(henger(best, { alder: "78", ansvarlig: "Test Lege" }), svarC);
  assert.match(ns, /^Legemiddelgjennomgang \(LMG\)\nBehov: 78 år.*\nVurdering:\n- Fallfare: Zopiklon.*\n- Blødning: .*\nTiltak \(prioritert\):\n1\. Zopiklon trappes ned til 3,75 mg\.\nVurderes senere:\n- Metoprolol.*\nOppfølging: Innen fire uker: INR og blodtrykk\.\n/);
  assert.ok(!/Vurdert:|beholdes uendret/.test(ns));
  const beh = (o) => til(Object.assign({ kategori: "Bivirkning", legemidler: ["Metoprolol"], tekst: "Metoprolol videreføres uendret." }, o));
  assert.match(feilI({}, [beh({}), beh({ grunner: ["nylig vurdert"] })]).join("\n"), /Metoprolol står i 2 forslag[\s\S]*Uten begrunnelse for at det ikke endres: Metoprolol\./);
  assert.deepStrictEqual(feilI({}, [beh({ grunner: ["nylig vurdert"] })]), []);
  const bt = (o) => feilI(Object.assign({ behov: "Hypertensjon." }, o)).join();
  assert.strictEqual(bt({}) + bt({ blodtrykk: "140/80" }), "", "blodtrykk som ikke er fylt ut, skal ikke presse fram en måling");
  assert.match(bt({ behov: "Ukjent blodtrykk og ukjent nyrefunksjon.", blodtrykk: "140/80", egfr: "60" }), /men det er fylt ut[\s\S]*men eGFR er fylt ut/);
  const kog = (konsultert, o) => K.trengerAndre(Object.assign({ behov: "Kognitiv svikt.", konsultert }, o));
  assert.deepStrictEqual([kog(["pasienten"]), kog(["pasienten", "pårørende"]), kog(["pasienten"], { andreVurdert: true }), kog(["pasienten"], { behov: "KOLS" })], [true, false, false, false]);
  const plan = (o) => K.notat(henger([beh({})], Object.assign({ oppfolging: "BT om 4 uker." }, o)));
  assert.match(plan({}), /Tiltak: Legemidlene endres ikke nå\. Oppfølging er planlagt, se under\.\n/);
  assert.match(plan({ bestilt: true }), /Kontrollene under Oppfølging er bestilt eller satt opp\./);
  assert.match(plan({ oppfolging: "", bestilt: true }), /Tiltak: Legemidlene endres ikke nå\.\n/);
  assert.match(feilI({}, u("Metoprolol bør reduseres.")).join(), /skrevet som et råd/);
  assert.match(feilI({}, u("Metoprolol reduseres etter avsluttet kur.")).join(), /er betinget/);
  assert.deepStrictEqual(feilI({ oppfolging: "" }, u("Metoprolol reduseres.")), []);
  assert.match(K.krav(henger(u("Metoprolol reduseres."), { oppfolging: "" })).varsler.join(), /Oppfølging er tom/);
  const par = { interaksjoner: [{ a: "Warfarin", b: "Ibuprofen tab", grad: 1, med: true, tekst: "x" }] };
  assert.match(feilI(par, u("Metoprolol reduseres.")).join(), /Warfarin \+ Ibuprofen tab er ikke besvart/);
  assert.deepStrictEqual(feilI(par, u("Ibuprofen seponeres pga. blødningsfare med warfarin.")), []);
  const blandet = [til({ tekst: "A beholdes.", grunner: ["god effekt og tåles godt"] }), til({ gjelder: "kontroll", tekst: "B tas ikke nå.", grunner: ["tatt nylig"] })];
  assert.match(K.notat(henger(blandet)), /beholdes uendret:\n- A beholdes\. Begrunnelse: god effekt og tåles godt\.\nVurdert, ikke aktuelt nå:\n- B tas ikke nå\. Begrunnelse: tatt nylig\./);
  assert.match(K.notat(henger(blandet, { kilder: ["journal"] })), /tåles godt ut fra kildene\./);
  assert.ok(!K.grunner(blandet[1]).some((g) => /tåles|risiko/.test(g)));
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
  assert.ok(K.sammeNavn("Testesen, Kari", "Kari Anne Testesen") && !K.sammeNavn("Kari Testesen", "Ola Testesen") && !K.sammeNavn("", "") && !K.sammeNavn("Kari", "Kari Testesen"));
  const hode = { navn: "Testesen Kari", alder: "78", kjonn: "Kvinne" };
  const medHode = (p) => K.samle([{ hode }, { liste: sfm(p, ["Warfarin"]), notat: "KOLS" }]);
  assert.strictEqual(medHode("Kari Testesen").alder, "78");
  const feilHode = medHode("Ola Prøvesen");
  assert.deepStrictEqual([feilHode.alder, feilHode.kjonn, feilHode.notat, feilHode.pasient], ["", "", "", "Ola Prøvesen"], "alder fra annen pasient brukes ikke");
  assert.ok(K.samle([{ hode }]).feil);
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
${gruppe("Fast", faste)}${gruppe("Behov", [{ navn: "Ibuprofen", form: "tab", styrke: "400 mg", bruk: "MOT SMERTER", dose: "1 tablett inntil 3 ganger daglig" }])}</div>`);
const A = [
  { navn: "Warfarin", form: "tab", styrke: "2,5 mg", bruk: "BLODFORTYNNENDE", p: [0, 0, 0, 2, 0, 0], varsel: true },
  { navn: "Metoprolol", form: "depottab", styrke: "50 mg", bruk: "MOT HØYT BLODTRYKK", p: [1, 0, 0, 0, 0, 0] },
  { navn: "Zopiklon", form: "tab", styrke: "7,5 mg", bruk: "FOR SØVN", dose: "1 tablett til natten" },
  { navn: "Paracetamol, Kodein", form: "tab", styrke: "400 mg, 30 mg", bruk: "MOT SMERTER", dose: "2 tabletter morgen" }];
const ehrSide = `<!DOCTYPE html><body><div class="patient-notes-wrapper"><div class="tab tab-clinic"><div class="patient-note"><textarea id="k"></textarea></div></div>
<div class="tab tab-personal" style="display:none"><div class="patient-note"><textarea id="p"></textarea></div></div></div>
<table class="table datagrid"><thead><tr><th>Legemiddel</th><th>Bruksområde</th><th>Dosering</th></tr></thead><tbody>
${A.map((m) => `<tr class="datatablerow"><td>${m.navn} ${m.form} ${m.styrke}</td><td>${m.bruk}</td><td>${m.dose || "1"}</td></tr>`).join("")}</tbody></table>
<script>k.value="KOLS. Hypertensjon. Kari Testesen 01015012345";p.value="HEMMELIG PRIVAT NOTAT"</script>`;

async function nettleser() {
  // Kopi av utvidelsen med de valgfrie tilgangene gitt på forhånd.
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), "flk-"));
  for (const f of fs.readdirSync(ROT)) if (/\.(js|html|css)$/.test(f)) fs.copyFileSync(path.join(ROT, f), path.join(ext, f));
  fs.cpSync(path.join(ROT, "icons"), path.join(ext, "icons"), { recursive: true });
  const man = JSON.parse(fs.readFileSync(path.join(ROT, "manifest.json"), "utf8"));
  const nye = ["https://client.pasientsky.forskrivning.no/*", "https://www.dmp.no/*"];
  assert.ok(nye.every((x) => man.optional_host_permissions.includes(x) && !man.host_permissions.includes(x)), "tilgangen er valgfri");
  man.host_permissions.push(...nye);
  man.optional_host_permissions = man.optional_host_permissions.filter((x) => !nye.includes(x));
  fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(man));
  // Testfilen er liten: senk minstekravet til antall oppføringer.
  const f = path.join(ext, "fest.js");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("min || 5000", "min || 1"));

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "flkp-")), {
    channel: "chromium", headless: true, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext]
  });
  const feil = [];
  try {
    let bruker = "Kari Testesen", sendt = null, kall = 0, lest = [], funn = [], uendretSendt = [], skrevet = [], skrivFeil = false, vent = 0, etag = "1", hentet = 0;
    let festfil = zip(FESTXML("2026-12-23", "Økt blødningsrisiko"));
    await ctx.route(/^https?:/, (r) => {
      const u = new URL(r.request().url());
      const html = (b) => r.fulfill({ contentType: "text/html; charset=utf-8", body: b });
      if (u.host === "portal.pasientsky.no") return html(`<!DOCTYPE html><body><div class="selected-patient"><div class="selected-patient-title"><div class="title-container"><div class="selected-patient-link">${bruker.split(" ").reverse().join(" ")}</div></div>
        <span class="selected-patient-description">${bruker === "Kari Testesen" ? "K78 010150-12345" : "M66 010160-12345"} | <span>-<div class="pd-name">LEGE</div></span></span></div></div><iframe src="https://psno-ehr-fe.svc.pasientsky.no/a.html" width="400" height="600"></iframe>
        <iframe src="https://client.pasientsky.forskrivning.no/x" width="900" height="600"></iframe>
        <div style="display:none"><iframe src="https://client.pasientsky.forskrivning.no/skjult"></iframe></div>`);
      if (u.host === "psno-ehr-fe.svc.pasientsky.no") return html(ehrSide);
      if (u.host === "client.pasientsky.forskrivning.no") return html(u.pathname === "/skjult" ? sfmSide("Skjult Annenpasient", A.slice(0, 2)) : sfmSide(bruker, bruker === "Kari Testesen" ? A : A.slice(1)));
      if (u.host === "www.dmp.no") {
        if (r.request().method() === "GET") hentet++;
        return r.fulfill({ headers: { etag }, body: r.request().method() === "GET" ? festfil : "" });
      }
      if (u.host === "api.anthropic.com") {
        if (r.request().postData().includes("# NOTAT")) {
          lest.push(r.request().postData());
          return r.fulfill({ json: { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ funn }) }] } });
        }
        const svar = (x) => r.fulfill({ json: { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(Object.assign({ frarades: [], mangler: [] }, x)) }] } });
        const melding = JSON.parse(r.request().postData()).messages[0].content;
        if (melding.includes("# OPPFØLGING LEGEN HAR BESTEMT")) {
          skrevet.push(r.request().postData());
          if (skrivFeil) return r.fulfill({ status: 500, json: { error: { message: "nede" } } });
          const o = melding.split("# OPPFØLGING LEGEN HAR BESTEMT\n")[1].split("\n")[0];
          const linjer = melding.split("# BESLUTNINGER\n")[1].split("\n\n")[0].split("\n");
          return void setTimeout(() => svar({ behov: "78 år med fire faste legemidler, KOLS og fallfare.",
            vurdering: linjer.map((l, i) => ({ tema: "Problem " + (i + 1), tekst: "SAMLET: " + l.replace(/^\d+\. /, "").split(" | ")[0], beslutninger: [+l.split(".")[0]] }))
              .concat({ tema: "Blødning", tekst: "Warfarin og ibuprofen (FEST: bør unngås) brukes sjelden sammen.", beslutninger: [] }),
            oppfolging: o === "(tomt)" ? [] : [{ naar: "", hva: o }] }), vent);
        }
        if (melding.includes("# BESLUTNING\nIngen legemidler endres nå.")) {
          uendretSendt.push(r.request().postData());
          return svar({ behov: "78 år med fire faste legemidler, KOLS og fallfare.",
            vurdering: [{ tema: "Blødning", tekst: "Warfarin videreføres som blodfortynnende. Kombinasjonen med ibuprofen (FEST: bør unngås) brukes sjelden, og blødningsfaren følges med INR.", beslutninger: [] },
              { tema: "Søvn og fallfare", tekst: "Zopiklon fortsetter fordi brå stopp kan gi forverring. Pasienten ønsker dette.", beslutninger: [] },
              { tema: "Øvrige", tekst: "Metoprolol og paracetamol/kodein fortsetter som før.", beslutninger: [] }],
            oppfolging: [{ naar: "Innen 2 uker", hva: "INR og blødning" }], frarades: ["Ibuprofen sammen med warfarin gir høy blødningsfare."], mangler: ["INR"] });
        }
        sendt = r.request().postData(); kall++;
        return r.fulfill({ json: { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ behov: "78 år med fem legemidler og fallfare.",
          forslag: [{ legemidler: ["Zopiklon"], kategori: "Risikolegemiddel", alvorlighet: "høy", funn: "Fallfare <b>x</b>", begrunnelse: "Svimmel.", senere: "Nedtrapping av zopiklon pga. svimmelhet.", tiltak: "Zopiklon trappes ned pga. svimmelhet. Halver dosen i to uker, og ta deretter tabletten annenhver kveld i to uker før den stoppes.", oppfolging: "Søvn og fall om 4 uker.", uendret: "Zopiklon videreføres uendret, vurdert opp mot fallfare.", oppfolgingUendret: "Falltest om 6 uker", gjelder: "legemiddel", risiko: "fallfare ved zopiklon" },
            { legemidler: ["Metoprolol"], kategori: "Kontroll/prøver", alvorlighet: "lav", funn: "Puls", begrunnelse: "", senere: "Kontroll av puls.", tiltak: "Puls kontrolleres.", oppfolging: "EKG om 1 uke", uendret: "Puls kontrolleres ikke nå.", oppfolgingUendret: "", gjelder: "kontroll", risiko: "bradykardi" }],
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

    // «Bare hent» sender ingenting.
    await p.click("#hent");
    await p.waitForFunction(() => document.querySelectorAll(".med").length);
    assert.strictEqual(kall, 0);
    assert.ok(!(await p.locator("#medDel").evaluate((d) => d.open)), "listen er lukket når alle typer er kjent");
    assert.deepStrictEqual([await p.inputValue("#alder"), await p.inputValue("#kjonn")], ["78", "Kvinne"]);
    assert.match(await p.textContent("#medTittel"), /4 faste, 1 ved behov/);
    assert.strictEqual(await p.locator(".med").count(), 5);
    assert.match(await p.textContent("#pasient"), /Kari Testesen – 5 legemidler/);
    const t = await p.textContent("#meds");
    assert.match(t, /Warfarin tab 2,5 mgK: 2 · BLODFORTYNNENDEForskrivningsmodulen varsler/);
    assert.deepStrictEqual(await p.locator(".med select").evaluateAll((s) => s.map((x) => x.value)), ["fast", "fast", "fast", "fast", "behov"]);
    assert.strictEqual(await p.locator("#hentVarsler .boks").count(), 0, await p.textContent("#hentVarsler"));
    assert.match(await p.inputValue("#sykdommer"), /^KOLS/);
    assert.ok(!(await p.content()).includes("HEMMELIG"));
    assert.match(await p.textContent("#ix"), /Bør unngåsWarfarin \+ Ibuprofen/);
    assert.strictEqual(hentet, 1);
    assert.match(await p.textContent("#krav"), /Vurdering av behov; Iverksatte tiltak/);

    // Hele gjennomgangen med færrest mulig klikk.
    let klikk = 0;
    const kl = async (s) => { klikk++; await p.click(s); };
    await kl("#hentVurder");
    await p.waitForSelector("#tiltak .kort");
    assert.match(sendt, /Alder: 78/);
    assert.strictEqual(kall, 1);
    assert.ok(!/Testesen|Kari|01015012345|HEMMELIG|Skjult/.test(sendt), "navn, fnr og privat notat sendes ikke");
    assert.ok(/KOLS/.test(sendt) && /Warfarin/.test(sendt) && /ødningsrisiko/.test(sendt));
    assert.strictEqual(await p.locator("#tiltak b").count(), 2, "HTML fra modellen tolkes ikke");
    assert.ok(!(await p.inputValue("#notat")).includes("Zopiklon"), "forslag er ikke med før legen velger");

    assert.match(await p.inputValue("#notat"), /Behov: 78 år/);
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.screenshot({ path: process.env.BILDE + ".forslag.png" }); }
    await p.keyboard.press("1");
    await p.keyboard.press("4");
    assert.deepStrictEqual(await p.locator('#tiltak [aria-pressed="true"]').allTextContents(), ["Utføres", "Utelat"]);
    assert.strictEqual(await p.inputValue("#oppfolging"), "Søvn og fall om 4 uker.", "bare oppfølging av det som utføres");
    assert.match(await p.inputValue("#notat"), /Behov: 78 år/, "behovet fra Claude står i notatet straks");
    assert.ok(!/behov/.test(await p.textContent("#gjenstar")), "og gjenstår ikke");
    await kl("#bekreft");
    assert.match(await p.textContent("#gjenstar"), /^Klar til å kopieres/);
    const n = await p.inputValue("#notat");
    for (const x of ["Behov: 78 år med fem legemidler", "Risiko som er vurdert: fallfare ved zopiklon.\n", "Gjennomført: på legekontoret med pasienten", "Vurdert: indikasjon", "Oppfølging: Søvn og fall", "Konsultert: pasienten", "samstemt", "1. Zopiklon trappes ned", "Warfarin + Ibuprofen: Økt blødningsrisiko", "Ansvarlig: Test Lege", "Interaksjonssøk (FEST 2026-12-23): 1 treff (1 bør unngås).", "FEST interaksjonssøk"]) assert.ok(n.includes(x), x + "\n" + n);
    assert.ok(!n.includes("Puls") && !n.includes("Testesen"));
    assert.ok(!/Mangler for/.test(await p.textContent("#krav")));
    assert.ok(!n.includes("nyrefunksjon"), "nyrefunksjon uten eGFR er ikke vurdert");
    assert.match(await p.textContent("#krav"), /eGFR eller kreatinin er ikke fylt ut/);
    // Kopieres det før Claude er ferdig, venter panelet på det samlede notatet.
    funn = [{ problem: "Det står ikke når <b>søvn</b> følges opp.", fra: "Søvn og fall om 4 uker", til: "Søvn og fall på time om 4 uker" }, { problem: "Uklart.", fra: "finnes ikke i notatet", til: "x" }];
    await p.evaluate(() => { window.kopiert = []; document.addEventListener("copy", () => window.kopiert.push(document.activeElement.value)); });
    vent = 400;
    await p.keyboard.press("Control+Enter");
    assert.match(await p.textContent("#kopiStatus"), /kopieres når det er klart/);
    await p.waitForSelector("#kopiStatus .ok");
    vent = 0;
    assert.strictEqual(klikk, 2, "på kontoret med pasienten er standard");
    const ns = await p.inputValue("#notat");
    assert.strictEqual((await p.evaluate(() => window.kopiert)).pop(), ns);
    for (const x of ["Vurdering:\n- Problem 1: SAMLET: Utføres: Zopiklon trappes ned", "Tiltak (prioritert):\n1. Zopiklon trappes ned pga. svimmelhet. Halver dosen", "Oppfølging: Søvn og fall om 4 uker.\nGjennomført: på legekontoret", "Konsultert: pasienten\nGrunnlag: 5 legemidler", "Beslutningsstøtte: Interaksjonssøk (FEST 2026-12-23): 1 treff (1 bør unngås). KI-utkast (Claude), vurdert av lege\nAnsvarlig: Test Lege"]) assert.ok(ns.includes(x), x + "\n" + ns);
    assert.strictEqual(skrevet.length, 1);
    assert.ok(!/Testesen|Kari|01015012345|Test Lege|HEMMELIG|Puls/.test(skrevet[0]), "navn og utelatte forslag sendes ikke");
    console.log("\n" + ns + "\n");
    // Claude leser det ferdige notatet uten klikk, og en retting går inn i notatet.
    assert.ok(!/ikke besvart|ikke omtalt/.test(await p.textContent("#krav")), await p.textContent("#krav"));
    await p.waitForSelector("#sjekk .boks");
    assert.strictEqual(lest.length, 1);
    assert.ok(lest[0].includes("LEGENS BESLUTNINGER\\nUtføres: Zopiklon trappes ned"));
    assert.ok(!/Testesen|Kari|01015012345|Test Lege|HEMMELIG/.test(lest[0]), "navn sendes ikke");
    assert.strictEqual(await p.textContent("#gjenstar"), "Klar til å kopieres · 2 ting å se på");
    assert.strictEqual(await p.locator("#sjekk b").count(), 0);
    assert.strictEqual(await p.locator("#sjekk button").count(), 1, "bare rettinger som treffer ett sted kan settes inn");
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.locator("#notat").scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.BILDE + ".sjekk.png" }); }
    funn = [];
    await p.click("#sjekk button");
    assert.match(await p.inputValue("#notat"), /Oppfølging: Søvn og fall på time om 4 uker\./);
    assert.strictEqual(await p.locator("#sjekk .boks").count(), 0);
    await p.waitForFunction(() => document.querySelector("#gjenstar").textContent === "Klar til å kopieres · ingen merknader");
    assert.strictEqual(lest.length, 2);
    // Legens egne rettelser overskrives ikke når noe annet endres.
    await p.fill("#notat", "Min tekst");
    await p.locator("#steder button", { hasText: "Telefon" }).click();
    assert.strictEqual(await p.inputValue("#notat"), "Min tekst");
    await p.locator("#krav button", { hasText: "Bruk nytt notat" }).click();
    assert.match(await p.inputValue("#notat"), /Gjennomført: på telefon/);
    assert.strictEqual(skrevet.length, 1, "de formelle opplysningene krever ikke ny tekst fra Claude");
    await p.locator("#steder button").first().click();
    // Svarer ikke Claude, brukes notatet som er satt sammen av feltene.
    skrivFeil = true;
    await p.locator("#ix input").first().check();
    await p.waitForSelector("#skrivNytt");
    assert.match(await p.textContent("#krav"), /fikk ikke skrevet notatet: nede/);
    assert.match(await p.inputValue("#notat"), /- Warfarin \+ Ibuprofen: .*Vurdert, ingen tiltak nødvendig\./);
    skrivFeil = false;
    await p.click("#skrivNytt");
    await p.waitForFunction(() => /SAMLET/.test(document.querySelector("#notat").value));
    assert.match(skrevet.at(-1), /Legen har vurdert at det ikke trengs tiltak/);
    await p.locator("#ix input").first().uncheck();
    // «Bestilt» gjelder bare oppfølgingen som sto der da legen krysset av.
    await p.check("#bestilt");
    assert.match(await p.inputValue("#notat"), /er bestilt eller satt opp/);
    // Nedsatt kognisjon: legen tar stilling til om andre må spørres.
    await p.locator("#sykdommer").evaluate((e) => { e.value += " Kognitiv svikt."; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await p.click("#krav button");
    assert.match(await p.inputValue("#notat"), /Konsultert: pasienten\. Det er vurdert som ikke nødvendig/);
    assert.strictEqual(await p.locator("#krav button").count(), 0);
    await p.locator("#sykdommer").evaluate((e) => { e.value = e.value.replace(" Kognitiv svikt.", ""); });
    await p.locator("#egfr").evaluate((e) => { e.value = "64"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    assert.match(await p.inputValue("#notat"), /Vurdert: .*nyrefunksjon/);
    // Utsatte tiltak får egen tekst, og teksten legen har rettet, står.
    const senere = p.locator("#tiltak .valgknapp", { hasText: "Senere" }).first();
    await senere.click();
    assert.match(await p.inputValue("#notat"), /Vurderes senere:\n- Nedtrapping av zopiklon/);
    await p.locator("#tiltak .valgknapp", { hasText: "Utføres" }).first().click();
    assert.match(await p.inputValue("#notat"), /1\. Zopiklon trappes ned/);
    // Legen beholder medisinen: vurderingen og begrunnelsen står i notatet, og
    // en rettet beslutning følger ikke med over.
    const valg = (n, i) => p.locator("#tiltak .valgknapp", { hasText: n }).nth(i || 0).click();
    await p.locator("#tiltak textarea").first().fill("Zopiklon seponeres i dag.");
    await valg("Uendret");
    assert.match(await p.textContent("#gjenstar"), /^Klar til å kopieres/, "begrunnelse er frivillig");
    await p.keyboard.press("a"); await p.keyboard.press("c");
    const nu = await p.inputValue("#notat");
    assert.match(nu, /Tiltak: Legemidlene endres ikke nå\. Oppfølging er planlagt, se under\.\nVurdert, beholdes uendret:\n- Zopiklon videreføres uendret, vurdert opp mot fallfare\. Begrunnelse: nylig vurdert, pasientens ønske etter samtale\./);
    assert.ok(!nu.includes("seponeres i dag"));
    assert.ok(!nu.includes("bestilt eller satt opp"), "ny oppfølging er ikke bestilt");
    assert.match(nu, /Oppfølging: Falltest om 6 uker\./, "kontroll følger med når legemiddelet beholdes");
    // En prøve får egne begrunnelser og eget avsnitt.
    await valg("Ikke nå");
    assert.deepStrictEqual(await p.locator(".grunner").nth(1).locator("button").allTextContents(), ["A tatt nylig", "B ikke nødvendig nå", "C følges opp av spesialist"]);
    await p.keyboard.press("a"); await p.keyboard.press("d");
    assert.match(await p.inputValue("#notat"), /Vurdert, ikke aktuelt nå:\n- Puls kontrolleres ikke nå\. Begrunnelse: tatt nylig\./);
    await valg("Utelat", 1);
    assert.match(await p.textContent("#gjenstar"), /^Klar til å kopieres/);
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.screenshot({ path: process.env.BILDE + ".uendret.png" }); }
    // Ikke aktuelt: risikoen går ut av behovet også.
    await valg("Utelat");
    assert.ok(!/fallfare/i.test((await p.inputValue("#notat")).split("\n")[1].replace("fallfare.", "")), "risikoen er borte");
    await valg("Utføres");
    assert.match(await p.inputValue("#notat"), /1\. Zopiklon seponeres i dag/);
    // Reseptfornyelse: ett klikk, og notatet sier ikke at pasienten er med.
    await valg("Uendret");
    await p.locator("#steder button", { hasText: "Reseptfornyelse" }).click();
    const nr = await p.inputValue("#notat");
    for (const x of ["Gjennomført: ved reseptfornyelse, uten pasienten til stede", "Konsultert: ingen, vurdert av legen", "Kilder: journal, epikriser, legens kjennskap til pasienten", "ikke samstemt med pasienten"]) assert.ok(nr.includes(x), x + "\n" + nr);
    assert.ok(!nr.includes("etterlevelse"));
    // Bekreftelsen gjaldt en annen tekst, så påstanden om andre må bekreftes på nytt.
    assert.ok(!nr.includes("innhente opplysninger") && await p.isVisible("#andreOrd"));
    assert.match(await p.textContent("#krav"), /Kryss av bekreftelsen på nytt/);
    await p.uncheck("#bekreft"); await p.check("#bekreft");
    assert.match(await p.inputValue("#notat"), /Konsultert: ingen, vurdert av legen ut fra kildene\. Det er vurdert som ikke nødvendig å innhente opplysninger fra andre\n/);
    assert.ok(!/på nytt/.test(await p.textContent("#krav")));
    assert.match(await p.textContent("#gjenstar"), /^Klar til å kopieres/);
    assert.match(await p.textContent("#listeOrd"), /kontrollert mot kildene/);
    assert.match(await p.textContent("#krav"), /begrunnet med samtale/, "motsigelse varsles");
    await p.locator(".grunner button", { hasText: "etter samtale" }).click();
    assert.strictEqual(await p.locator(".grunner button", { hasText: "etter samtale" }).count(), 0);
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.locator("#bekreft").scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.BILDE + ".resept.png" }); }
    // Har legen likevel snakket med pasienten, gjelder det vanlige.
    await p.check('#konsultert input[value="pasienten"]');
    assert.ok(await p.isHidden("#andreOrd"));
    assert.match(await p.inputValue("#notat"), /Konsultert: pasienten\nKilder: journal[\s\S]*legemiddellisten er samstemt[\s\S]*etterlevelse/);
    await p.locator("#steder button").first().click();
    assert.ok(!(await p.inputValue("#notat")).includes("Kilder:"));
    assert.ok(await p.isHidden("#kilder"));
    await p.locator("#steder button", { hasText: "Hjemmebesøk" }).click();
    assert.match(await p.textContent("#krav"), /ikke brukes i forbindelse med sykebesøk/);
    await p.locator("#steder button").first().click();
    await valg("Utføres");
    // Tall i et tekstfelt er tekst, og egen oppfølging overskrives ikke.
    await p.locator("#tiltak .valgknapp", { hasText: "Utelat" }).nth(1).click();
    await p.fill("#oppfolging", ""); await p.type("#oppfolging", "BT om 1 uke");
    await p.locator("#tiltak .valgknapp", { hasText: "Utføres" }).nth(1).click();
    assert.strictEqual(await p.inputValue("#oppfolging"), "BT om 1 uke");
    assert.ok((await p.inputValue("#notat")).includes("2. Puls"));
    assert.strictEqual(await p.locator("#kopiStatus .feil").count(), 0);
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.screenshot({ path: process.env.BILDE, fullPage: true }); }
    console.log("\n" + n + "\n");

    // Ingen endringer: ett klikk fra tomt panel gir ferdig notat på utklippstavlen.
    lest = []; funn = [];
    await p.click("#tom");
    assert.strictEqual(await p.locator(".med").count(), 0);
    await p.evaluate(() => { window.kopiert = []; document.addEventListener("copy", () => window.kopiert.push(document.getSelection().toString() || document.activeElement.value)); });
    await p.click("#ingen");
    await p.waitForSelector("#ferdigStatus .ok");
    const nf = await p.inputValue("#ferdig");
    for (const x of ["Behov: 78 år med fire faste", "Gjennomført: på legekontoret med pasienten til stede\nKonsultert: pasienten", "samstemt", "KI-utkast (Claude), vurdert av lege", "Vurdering:\n- Blødning: Warfarin videreføres", "Tiltak: Legemidlene endres ikke nå. Oppfølging er planlagt, se under.", "- Øvrige: Metoprolol", "Oppfølging: Innen 2 uker: INR og blødning.", "Ansvarlig: Test Lege"]) assert.ok(nf.includes(x), x + "\n" + nf);
    assert.strictEqual((await p.evaluate(() => window.kopiert)).pop(), nf);
    const vf = await p.textContent("#ferdigVarsler");
    assert.match(vf, /Vurder endring likevel: Ibuprofen[\s\S]*Teksten sier «Pasienten ønsker»[\s\S]*Sjekk gjerne i journalen: INR/);
    assert.ok(!/Testesen|Kari|01015012345|HEMMELIG|Test Lege/.test(uendretSendt.concat(lest).join()), "navn sendes ikke");
    await p.waitForFunction(() => /Gjennomlest uten merknader/.test(document.querySelector("#ferdigVarsler").textContent));
    assert.ok(await p.isHidden("#kopier") && await p.isHidden("#tiltak"), "bare ett notat vises");
    if (process.env.BILDE) { await p.setViewportSize({ width: 400, height: 900 }); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: process.env.BILDE + ".ingen.png", fullPage: true }); }
    // Legen kan rette teksten, og endrede opplysninger varsles.
    await p.fill("#ferdig", nf + "\nTillegg.");
    await p.keyboard.press("Control+Enter");
    await p.waitForFunction(() => /Tillegg\.$/.test(window.kopiert.at(-1)));
    await p.locator("#steder button", { hasText: "Telefon" }).click();
    assert.match(await p.textContent("#ferdigStatus"), /Opplysningene er endret/);
    assert.ok((await p.inputValue("#ferdig")).endsWith("Tillegg."), "legens tekst overskrives ikke");
    await p.click("#ferdigLukk");
    assert.ok(await p.isVisible("#kopier"));
    // Er en annen pasient åpnet, hentes den først.
    bruker = "Ola Prøvesen";
    await ps.reload(); await ps.waitForTimeout(500);
    await p.click("#ingen");
    await p.waitForSelector("#ferdigStatus .ok");
    assert.match(await p.textContent("#pasient"), /^Ola/);
    assert.match(uendretSendt.at(-1), /Alder: 66/);
    assert.match(await p.inputValue("#ferdig"), /Gjennomført: på legekontoret/);
    bruker = "Kari Testesen";
    await ps.reload(); await ps.waitForTimeout(500);
    await p.click("#hent");
    await p.waitForFunction(() => document.querySelector("#pasient").textContent.startsWith("Kari"));

    // Ny pasient i PasientSky: varsel ved kopiering, og alt tømmes ved ny henting.
    bruker = "Ola Prøvesen";
    await ps.reload(); await ps.waitForTimeout(500);
    await p.click("#kopier");
    await p.waitForSelector("#kopiStatus .feil");
    assert.match(await p.textContent("#kopiStatus"), /PasientSky viser nå Prøvesen Ola/);
    await p.click("#hent");
    await p.waitForFunction(() => document.querySelector("#pasient").textContent.startsWith("Ola"));
    assert.strictEqual(await p.inputValue("#behov"), "");
    assert.strictEqual(await p.locator("#tiltak .kort").count(), 0);
    assert.deepStrictEqual([await p.inputValue("#alder"), await p.inputValue("#kjonn")], ["66", "Mann"]);

    // Automatikk: av gjør Alt+M ingenting i et åpent panel. På henter og vurderer
    // én gang per pasient.
    const altL = async () => {
      await sw.evaluate(async (f) => { const t = await chrome.tabs.get(f); await chrome.runtime.sendMessage({ action: "flkLmgAapnet", vindu: t.windowId }).catch(() => {}); }, fane);
      await p.waitForTimeout(700);
    };
    await altL();
    assert.strictEqual(kall, 1, "ingenting sendes når automatikken er av");
    await sw.evaluate(() => chrome.storage.sync.set({ settings: { senderName: "Test Lege", lmgEnabled: true, lmgAuto: true } }));
    await p.waitForTimeout(200);
    await altL(); await altL();
    assert.strictEqual(kall, 2);
    bruker = "Kari Testesen";
    await ps.reload(); await ps.waitForTimeout(500);
    await altL();
    assert.strictEqual(kall, 3);
    assert.match(await p.textContent("#pasient"), /^Kari/);
    await p.reload(); await p.waitForSelector("#tiltak .kort");
    assert.strictEqual(kall, 4, "vurderer når panelet åpnes");
    await sw.evaluate(() => chrome.storage.sync.set({ settings: { senderName: "Test Lege", lmgEnabled: true } }));
    const lagret = JSON.stringify(await sw.evaluate(async () => [await chrome.storage.local.get(null), await chrome.storage.sync.get(null)]));
    assert.ok(!/Warfarin|KOLS|Testesen/.test(lagret), "ingen pasientopplysninger lagres");

    // FEST: samme utgave lastes ikke ned igjen, ny utgave tas i bruk av seg selv,
    // og en ødelagt fil erstatter aldri den gamle.
    const pafall = async () => {
      await p.evaluate(async () => {
        const c = await caches.open("flk-fest-v1"), n = "https://www.dmp.no/flk-utdrag";
        const d = await (await c.match(n)).json(); d.sjekket = 0;
        await c.put(n, new Response(JSON.stringify(d)));
      });
      await p.reload(); await p.waitForTimeout(700);
      await p.click("#limInn summary"); await p.fill("#limTekst", "Marevan 2,5 mg\nIbuprofen tab 400 mg"); await p.click("#limLegg");
      return p.textContent("#ix");
    };
    assert.match(await pafall(), /2026-12-23/);
    assert.strictEqual(hentet, 1);
    etag = "2"; festfil = zip(FESTXML("2027-01-15", "Ny tekst fra DMP"));
    assert.match(await pafall(), /2027-01-15[\s\S]*Ny tekst fra DMP/);
    assert.strictEqual(hentet, 2);
    etag = "3"; festfil = Buffer.from("ikke en zip");
    assert.match(await pafall(), /2027-01-15[\s\S]*Ny tekst fra DMP/);
    assert.match(await p.textContent("#festStatus"), /Klarte ikke å oppdatere[\s\S]*2027-01-15/);
    assert.deepStrictEqual(feil, []);
  } finally { await ctx.close(); }
}

logikk().then(() => { console.log("Logikk: bestått"); return nettleser(); }).then(() => console.log("Nettleser: bestått"), (e) => { console.error(e); process.exit(1); });
