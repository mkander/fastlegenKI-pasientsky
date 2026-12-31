# FastlegeKI → PasientSky overføring

Chrome-utvidelse som overfører notattekst fra **FastlegeKI** til journalfeltene i
**PasientSky**. Teksten deles automatisk i 4 deler ut fra overskrifter du selv
konfigurerer, og hver del legges i sitt felt i PasientSky.

I tillegg kan utvidelsen **generere KI-forslag til meldinger** (svar på
e-konsultasjoner og utgående meldinger) direkte i PasientSky med Claude API,
og **utvide hotstrings til tekst** på valgfrie domener (se egne seksjoner).

Alle innstillinger — API-nøkkel, hotstrings, hurtigknapper, koblinger —
lagres i `chrome.storage.sync` og følger Chrome-profilen din automatisk
mellom maskiner. Kun runtime-tilstand (overført tekst, lær-modus, triggere)
er lokal per maskin. Innstillingene kan også eksporteres/importeres som JSON.

## Hvordan det virker

1. **Kilde (FastlegeKI):** En flytende knapp **«Overfør tekst»** som hovrer
   nederst til venstre inni notatfeltet (`#responseBox`). Ved klikk trykker
   utvidelsen FastlegeKI sin egen **«Kopier»**-knapp (`#copyBtn`), som legger
   hele notatet korrekt på utklippstavlen, og bruker den teksten. Teksten
   deles på de konfigurerte overskriftene, og delene lagres. (Reserve: leser
   utklippstavlen, deretter notatfeltet direkte.)
2. **Mål (PasientSky):** Når teksten er overført fra FastlegeKI, fylles
   journalfeltene automatisk — uten at du må koble dem (se under). Etterpå
   viser PasientSky en bekreftelse på hva som havnet hvor, f.eks.
   «Limte inn 4 felt: Anamnese → Anamnese, Funn → Kliniske funn, …». Står du
   i FastlegeKI når utfyllingen skjer, vises den når du bytter fane.

### Automatisk feltgjenkjenning (standard fra 1.10.0)

Journalnotatet i PasientSky har en fast etikett over hvert felt
(`.SOAP-field-label`: «Anamnese», «Kliniske funn», «Vurdering»,
«Behandlingsplan»). Utvidelsen finner etikettene i alle frames, parer hver
med skrivefeltet rett under, og fordeler delene slik:

1. **Manuell kobling** (hvis du har en) går foran. Etiketten fra den brukes
   også når PasientSky-framen har fått ny adresse.
2. **Navn:** overskriften matches mot etiketten — likt navn, vanlige synonymer
   (Funn/US/Objektivt → Kliniske funn, Plan/Tiltak → Behandlingsplan,
   Sykehistorie/Subjektivt → Anamnese, Diagnose → Vurdering) eller ord som
   inngår (Plan ⊂ Behandlingsplan).
3. **Rekkefølge:** overskrifter uten navnetreff fylles i samme rekkefølge som
   feltene, men bare når notatet har nøyaktig like mange felt som det er
   overskrifter.

Sikkerhet: skrivebeskyttede og skjulte notater hoppes over. Er flere notater
åpne samtidig, velges notatet der markøren sist sto; ellers fylles ingenting,
og du får beskjed om å klikke i riktig notat og velge **«Lim inn tekst»** i
popupen. Finner utvidelsen ingen journalfelt, vises en feilmelding og panelet
nede til venstre med **«Koble felt manuelt»**. Les alltid gjennom før lagring.

Automatisk gjenkjenning kan slås av i innstillingene. Da brukes bare manuell
kobling, som før.

### Manuell kobling (reserve)

Fungerer ikke gjenkjenningen (f.eks. hvis PasientSky endrer journalvisningen),
kan feltene kobles manuelt: popup → **«Koble journalfelt manuelt»** og klikk
på felt 1, 2, 3 og 4. Utvidelsen husker dem (robust selektor + kjennetegn +
hvilken frame de ligger i). Innholdsskriptet kjører i alle frames, så felter
inne i iframes treffes også.

## Installasjon (utviklermodus)

1. Åpne `chrome://extensions`
2. Slå på **Utviklermodus** (øverst til høyre)
3. Klikk **Last inn upakket** og velg denne mappen
4. (Valgfritt) Åpne **Innstillinger** for å sette de virkelige overskriftene

## Førstegangsoppsett

1. **Innstillinger** (høyreklikk på utvidelsen → Alternativer, eller via popup):
   Skriv inn de 4 faktiske overskriftene i notatet, i samme rekkefølge som
   feltene i PasientSky. Standard er `OVERSKRIFT1`–`OVERSKRIFT4`.
2. Ingen feltkobling trengs — journalfeltene finnes automatisk. (Manuell
   kobling via popupen er reserve, se over.)

## Daglig bruk

1. I FastlegeKI: trykk **«Overfør tekst»** (knappen inni notatfeltet).
2. Bytt til PasientSky-fanen – feltene fylles automatisk, og en bekreftelse
   viser hvilket felt hver del havnet i.
3. Var journalnotatet ikke åpent ennå: åpne det, og velg **«Lim inn tekst»**
   i popupen.

## KI-generert svar på e-konsultasjon (Claude)

Når en dialog med en pasient er åpen i PasientSky, kan utvidelsen hente
pasientens melding, generere et forslag til svar i en fast, personlig legestil
(med ditt navn i hilsenen), skrive
det rett inn i svarfeltet, og legge et helt kort journalnotat på
utklippstavlen (klart til å limes inn i journalen).

### Oppsett (én gang)

1. **Avsender:** Skriv inn navnet ditt (og eventuelt legekontoret) under
   Innstillinger → **Avsender**. Det brukes i hilsenen nederst i meldingene
   («Hilsen Kari Nordmann / Kystveien Legesenter»), og KI-en omtaler deg ved
   fornavn. Uten navn lager utvidelsen ingen meldinger — den ber deg fylle
   det ut først.
2. **API-nøkkel:** Åpne Innstillinger og lim inn en Anthropic API-nøkkel
   (opprettes på `console.anthropic.com`). Velg modell — standard er
   Claude Opus 5.5. Nøkkelen synkroniseres med Chrome-profilen din
   (se seksjonen om synkronisering).
3. **Bekreft personvernopplysningen:** kryss av for «Jeg har lest dette og
   vil bruke KI-funksjonen» under KI-generert svar. Boksen forklarer hva som
   sendes til Anthropic. Uten avkrysning sendes ingenting.
4. **Ingen kobling nødvendig** (fra 1.11.0, se «Automatisk gjenkjenning av
   meldingsfelt» under). Første gang du trykker «Generer svar» i en dialog,
   ber utvidelsen deg klikke én gang på pasientens melding; det huskes.
   Finner den ikke svarfeltet, kan dialogen kobles manuelt: popup →
   **«Koble dialog for KI-svar»**, klikk på pasientens melding og deretter i
   svarfeltet.

### Daglig bruk

1. Åpne dialogen. En liten linje med stikkordfelt og **«✨ Generer svar»**
   vises over svarfeltet.
2. Skriv eventuelt stikkord/føring (f.eks. `resept sendt, kort` eller
   `sykmeld 1 uke, kjent ryggplage`) — feltet kan stå tomt.
3. Trykk **Generer svar** (eller Enter i stikkordfeltet). Svaret skrives inn i
   svarfeltet og journalnotatet legges på utklippstavlen. Hvis automatisk
   kopiering ikke er mulig, vises en egen **«Kopier notat»**-knapp.
4. Les gjennom, juster ved behov, og send. Forslaget er nettopp det — et
   forslag; det medisinske ansvaret ligger hos legen.

Selve prompten (rolle, skrivestil, norsk medisinsk kontekst, røde flagg osv.)
ligger innebygd i `background.js`.

### Utgående meldinger (ny melding med emnefelt)

1. Finnes automatisk når emnefeltet er merket «Emne» (eller «Tittel»). Ellers:
   koble én gang via popup → **«Koble ny melding for KI»**, klikk i emnefeltet
   og deretter i tekstfeltet.
2. I «ny melding»-visningen viser KI-linjen i tillegg **hurtigknapper** og en
   **«🧪 Prøvesvar»**-knapp. Generering fyller både emne og tekst, og
   journalnotatet legges på utklippstavlen.
3. **Prøvesvar**: lim inn prøvesvar/røntgensvar i panelet — fødselsnummer
   fjernes automatisk før sending — og KI-en lager emne, melding med
   forklaring/plan og journalnotat.

### Legemiddelgjennomgang (fra 1.14.0, avslått som standard)

Slås på under Innstillinger → **Legemiddelgjennomgang**. Åpnes som sidepanel
fra popupen eller med `Alt+M`.

Korteste vei: `Alt+M`, **Hent og vurder**, `1`–`4` for hvert forslag, ett
klikk for hvordan gjennomgangen er gjort, ett for å bekrefte, og `Ctrl+Enter`
for å kopiere. Med «Hent og vurder automatisk» i innstillingene (fra 1.15.0, av
som standard) starter `Alt+M` alt, også for neste pasient når panelet er åpent.

1. **Hent og vurder** henter fra journalen og spør Claude i samme steg. Klinikk
   notat sendes da uten at legen har sett over det; **Bare hent** sender ingenting.
   Hentingen leser legemiddellisten i forskrivningsmodulen (SFM,
   `client.pasientsky.forskrivning.no`) med fast/behov/kur, og Klinikk notat i
   PasientSky. Er SFM ikke åpen, brukes oversikten ved siden av Klinikk notat;
   da må type velges for hånd. Fanen ved siden av Klinikk notat leses aldri.
   Legemidler kan også limes inn. Alder og kjønn leses fra pasientlinjen øverst i
   PasientSky, og brukes bare når navnet er det samme som i SFM.
   **Ingen endringer: skriv og kopier notat** øverst er for når alle legemidlene
   beholdes. Ett klikk henter journalen ved behov, og Claude skriver kort om behovet,
   hvorfor legemidler med risiko og interaksjoner beholdes, og en plan. Legemidler
   uten særskilt risiko samles på én linje. Prøvesvar Claude ikke ser, men som kan
   endre valg eller dose, vises til legen i panelet og ikke i notatet.
   Notatet kopieres, og kan rettes i panelet. Panelet sier fra når teksten
   påstår noe som ikke står i grunnlaget, når et legemiddel ikke er omtalt, og når
   Claude mener noe likevel bør endres. Klikket er legens bekreftelse på det som
   står under knappen. Standard er på kontoret med pasienten til stede.
2. **Interaksjoner** slås opp lokalt i FEST. Legemidler som ikke gjenkjennes,
   vises som «Ikke sjekket». Resultatet av søket står alltid i
   notatet, også uten treff. «Bør unngås» og «forholdsregler» navngis alltid, og legen
   kan krysse av for at de er vurdert uten tiltak.
3. **Claude** gir forslag legen må ta stilling til ett for ett: utføres,
   senere, uendret eller utelat. «Uendret» står i notatet som vurdert, med
   en frivillig begrunnelse fra legen (tast `A`–`D`). For prøver og nye legemidler
   heter valget «Ikke nå» og har egne begrunnelser. «Utelat» tar det ikke med.
   Behovet nevner de to eller tre viktigste risikoene fra forslagene. Resten besvares i vurderingen. Oppfølging fylles
   ut fra forslagene som utføres, og med kontroller for legemidler som beholdes.
   Claude samler alt om ett legemiddel i ett forslag. Panelet varsler hvis samme
   legemiddel likevel får ulike svar, eller noe utsettes uten tidspunkt.
   Kontrollene i punkt 4 hindrer aldri kopiering, og er ingen
   garanti for at notatet godtas av Helfo. Tiltak skrives som
   beslutninger, med egen tekst når de utsettes. Nyrefunksjon står bare som
   vurdert når eGFR eller kreatinin er fylt ut. Claude skriver også teksten om behov. Den
   går rett inn i notatet, og legen kan rette den.
   **Reseptfornyelse** er for gjennomganger uten pasienten til stede. Notatet
   oppgir da kildene (journal, epikriser, legens kjennskap til pasienten), at ingen
   er konsultert, og at listen ikke er samstemt med pasienten. Legen bekrefter i samme
   avkrysning som ellers at det ikke er nødvendig å innhente opplysninger fra andre.
   Merknad B8 i normaltariffen sier at 2ld kan brukes uten pasienten til stede. Etterlevelse krysses
   ikke av automatisk. Kildene leses ikke av utvidelsen; legen bekrefter dem.
   Fra 1.23.0 foreslår Claude nye prøver bare ved en konkret grunn hos pasienten, og
   aldri bare fordi et svar mangler. Svar som kan endre valg eller dose, listes i
   panelet som noe legen kan sjekke i journalen.
4. **Journalnotatet** skrives av Claude i én omgang når alle forslagene er besvart
   (fra 1.22.0). Behov, vurdering og oppfølging er ordnet etter klinisk problem, med
   risiko, interaksjon, beslutning og begrunnelse samlet, og hver kontroll står én
   gang per tidspunkt. Tiltakene sier bare hva som endres,
   og begrunnelsen står i vurderingen. De settes inn ordrett slik legen har bestemt dem, og de
   formelle opplysningene (gjennomført, konsultert, grunnlag, interaksjonssøk,
   ansvarlig) settes inn av panelet. Skrivingen starter av seg selv. Kopieres det før
   teksten er klar, venter panelet og kopierer når den er det. Notatet kan rettes i
   panelet, og rettelsene overskrives ikke uten et klikk. «Ingen endringer» gir samme
   notatform.
   Panelet varsler når teksten avviker fra beslutningene: legemidler eller interaksjoner
   som ikke er omtalt, legemidler som omtales motsatt av det som er valgt, tall som ikke
   står i grunnlaget, og prøver eller tidspunkter som mangler eller er lagt til i
   Oppfølging. Claude leser også notatet gjennom mot beslutningene. Kontrollene er faste
   regler og kan overse feil, så legen må lese notatet. Svarer ikke Claude, eller er
   Claude ikke brukt, settes notatet sammen av feltene som før. Panelet varsler også når
   behov, konsulterte eller tiltak mangler (kravene til takst 2ld), når alder eller antall
   faste legemidler i behovet ikke stemmer, når tiltak er skrevet som råd eller er
   betinget, når oppfølging mangler, og ved nedsatt kognisjon når bare
   pasienten er spurt.

**Interaksjonsdataene oppdateres uten ny versjon av utvidelsen.** Når panelet
åpnes, spør `fest.js` DMP høyst én gang i døgnet om FEST-filen er endret, og
laster den i så fall ned fra `www.dmp.no`. Er filen ødelagt eller har uventet
innhold, brukes forrige utgave videre, med varsel.

**Sikring mot pasientforveksling:** skjulte journalvinduer leses ikke, flere
åpne journaler gir et valg, listene i SFM og journalen sammenlignes, panelet
tømmes når en annen pasient hentes, og kopiering varsler hvis PasientSky viser
en annen pasient. Ingen pasientopplysninger lagres.

Filer: `lmg-les.js` (lesing), `lmg-kjerne.js` (logikk), `fest.js`
(interaksjonsdata), `lmg.html/.css/.js` (panelet). Test:
`node tester/lmg.test.js` (krever Playwright).

### eKontakt via Helsenorge

Meldinger kan også sendes som eKontakt via Helsenorge. Ny melding («Emne» +
tekstfelt) og reseptfornyelse («Forespørsel om reseptfornyelse» +
legemiddelliste + «Beskjed») finnes automatisk; svar likeså når svarfeltet er
merket «Svar»/«Beskjed» (pasientmeldingen kobles da med ett klikk ved første
«Generer svar»). Manuell kobling via popupen er reserve:

1. **Ny melding:** åpne en eKontakt, popup → **«Koble eKontakt – ny melding
   (Helsenorge)»**, klikk i emnefeltet og deretter i tekstfeltet.
2. **Svar:** popup → **«Koble eKontakt – svar (Helsenorge)»**. Klikk på
   pasientens melding, deretter i svarfeltet.
3. **Reseptfornyelse:** åpne en reseptfornyelse fra Helsenorge, popup →
   **«Koble reseptfornyelse – svar (Helsenorge)»**. Klikk på legemiddellisten
   under «Forespørsel om reseptfornyelse», deretter i «Beskjed»-feltet.
   Svar-knapperaden vises da i reseptfornyelser. KI-en får bare
   legemiddellisten (ikke navn/dato), merket som forespørsel om
   reseptfornyelse, og svarhurtigknappene (f.eks. «Resept sendt») virker.

**Alt+E** åpner ny eKontakt fra hvor som helst i PasientSky, også mens du
skriver i et felt. Utvidelsen sender samme handling som PasientSky selv bruker
(ingen menyklikk), så det virker uavhengig av hvor menyen ligger.

eKontakt åpnes uten pasient. Har PasientSky en aktiv pasient, viser skjemaet
knappen **«Bruk aktiv pasient»** – den trykkes automatisk når eKontakt er åpnet
med Alt+E. Det er altså PasientSky selv som bestemmer hvem som er aktiv
pasient; sjekk likevel alltid mottakeren før du sender. Uten aktiv pasient
vises ingen knapp, og du velger pasient i skjemaet.

Alt+E overstyrer Chromes egen Alt+E-meny og PasientSkys egen Alt+E (Epikrise,
elektronisk) inne i PasientSky. AltGr+E (€) påvirkes ikke. På Mac: Option+E.

KI-linjen, hurtigknappene og prøvesvar-panelet virker som for PasientSky:
utgående eKontakt fyller emne og tekst, svar fyller svarfeltet. Hurtigknappene
deles — «Svar»-visning brukes ved svar, «Utgående» ved ny melding.
Stikkordfeltet tømmes etter hver vellykkede generering og når vinduet lukkes.

**Plassering av KI-linjen:** PasientSky-vinduer (som eKontakt) er iframer som
ofte er for små til linjen. Ligger feltene i et slikt vindu, tegnes linjen i
hovedvinduet rett over feltet, alltid på én linje, mens utfyllingen skjer i
vinduet. Ellers tegnes den ved feltet som før.

PasientSky lukker slike vinduer ved klikk utenfor dem («click was not inside
me») og når de mister fokus. `early.js` lastes før PasientSky sin kode og
fanger derfor klikk på KI-linjen før PasientSky ser dem, og kjører knappens
handling direkte. Knappene tar ikke fokus (markøren blir stående i
tekstfeltet), og når du klikker i stikkord- eller prøvesvarfeltet, stoppes
PasientSky sin «vinduet mistet fokus»-beskjed.

### Automatisk gjenkjenning av meldingsfelt (fra 1.11.0)

Når ingen manuell kobling passer, ser KI-linjen selv etter:

| Visning | Kjennetegn | Fylles |
|---------|-----------|--------|
| Ny melding / eKontakt | emnefelt («Emne»/«Tittel», eller name/id/formcontrolname med «subject») fulgt av et tekstfelt – uansett hva tekstfeltet heter | emne + tekst |
| Reseptfornyelse | «Forespørsel om reseptfornyelse», listen under, «Beskjed»-felt | Beskjed (KI-en får bare listen) |
| Svar (dialog, Helsenorge) | tekstfelt merket «Svar»/«Beskjed» (etikett eller plassholder, f.eks. «Skriv svar…») | svarfeltet |
| Helsenorge-svar: pasientmeldingen (fra 1.13.3) | Helsenorge-meldingen (`.textXhtml`) i samme vindu som svarfeltet – den nærmeste over feltet | – (KI-en får hele meldingen) |

«Merket» betyr etikett, plassholder, aria-label eller kort tekst rett foran
feltet. Journalfeltene regnes aldri som meldingsfelt.

En Helsenorge-melding leses alltid i sin helhet: et klikk eller en eldre
kobling som treffer ett avsnitt i meldingen (f.eks. `div.textXhtml > div`),
gjelder hele meldingen.

Rekkefølge: manuell kobling for ny melding → reseptfornyelse → emnefelt →
manuell svarkobling → svarfelt. Et emnefelt betyr altså alltid ny melding,
også om en svarkobling passer i samme vindu. Unntaket er et emne som er
forhåndsutfylt med «SV:»/«Re:» (svarskjema).

**Hvorfor ble visningen tolket slik?** Hold musa over «Generer»-knappen.
Da vises f.eks. «Gjenkjent som: Ny melding – fant emnefelt (automatisk)» eller
«Gjenkjent som: Svar – manuell kobling (Helsenorge-svar)».

I svarvisninger må KI-en vite hvilken tekst som er pasientens melding. Er den
ikke koblet, gir «Generer svar» beskjed om å klikke på meldingen (ingenting
sendes før det). Klikket huskes og gjelder alle dialoger av samme type.
Klikk i skrivefelt telles ikke, og etter ett minutt gir utvidelsen opp.
Pasientmeldingen hentes aldri fra et skjult (lukket) vindu.

**Koblinger tåler ny vindusadresse:** PasientSky-vinduer er iframer som kan få
ny adresse (f.eks. med dialog-ID) hver gang. Koblinger, både manuelle og
ettklikks, gjelder nå for alle vinduer av samme type (ID-er i adressen
ignoreres), også for journalfeltene.

Kan slås av i innstillingene («Finn meldingsfeltene automatisk»).

### Hurtigknapper

Konfigurerbare i innstillingene, med visning (svar/utgående/begge) og type:
**Mal** (emne/tekst/journalnotat ferdig skrevet, settes inn umiddelbart) eller
**KI-stikkord** (fast stikkord sendes til Claude, merket ✨).

Maler kan bruke `{signatur}` (hilsen med navn og legekontor fra
**Avsender**), `{navn}` og `{legekontor}`. Standardmalene slutter med
`{signatur}`, så de passer for alle som bruker utvidelsen.

- **Undermeny:** knapper uten undermeny vises direkte på linjen i valgt
  rekkefølge. Knapper med samme undermeny-navn (f.eks. «Prøvesvar») samles i
  én nedtrekksknapp som åpnes ved hover eller klikk. Undermenyene og valgene
  i dem sorteres alfabetisk (norsk: æ, ø, å til slutt), og vises bare i
  visninger der de har innhold. Menyen åpnes mot siden med mest plass, og
  har den flere valg enn det er plass til, kan du scrolle i den.
- **Ikon:** velges automatisk ut fra ord i etiketten og teksten (f.eks.
  resept → 💊, prøve → 🧪, time/kontroll → 📅, sykmelding → 🛌, henvisning →
  📨, normal/alt fint → ✅), lokalt og uten API-kall. Skriv inn et eget ikon i
  innstillingene for å overstyre. Undermenyer får ikon ut fra navnet.
- Ved oppgradering til 1.7.0 legges knapper som tidligere lå i ⋯-menyen i
  undermenyen «Flere», så linjen ser lik ut til du sorterer dem selv.

## Hotstrings (tekstutvidelse)

Skriv en kode (f.eks. `mvh`) i et tekstfelt og trykk mellomrom/enter/tab —
koden byttes ut med teksten du har definert i innstillingene. Plassholdere:
`{dato}` (dagens dato), `{kursor}` (markørposisjon; skilletegnet slukes),
og `{signatur}`, `{navn}` og `{legekontor}` fra **Avsender**.
Backspace rett etter en utvidelse gjenoppretter koden. Aldri aktiv i
passordfelt.

- **Utløser:** hver hotstring kan settes til «Etter mellomrom/enter/tab»
  (standard) eller «Umiddelbart» — da byttes koden ut straks siste tegn er
  skrevet, uten skilletegn. Koden må stå som eget ord. Start gjerne slike
  koder med et prefiks (`,mvh`, `#us`), så de ikke utløses midt i vanlige
  ord; innstillingene advarer hvis en umiddelbar kode gjør en lengre kode
  uoppnåelig.
- **Hurtigtast:** hver hotstring kan i tillegg få en tastekombinasjon, f.eks.
  `Numpad1`, `F8` eller `Ctrl+Shift+M`. Teksten settes inn ved markøren
  (erstatter ev. markert tekst) når du står i et tekstfelt — ellers virker
  tasten som vanlig. Tastene gjenkjennes på fysisk tast, så numpad skilles
  fra tallraden og virker også med NumLock av. Numpad- og F-taster kan
  brukes alene; bokstaver/tall krever Ctrl eller Alt (`Ctrl+Alt+bokstav`
  gir advarsel, siden det er AltGr på norsk tastatur). Samme hurtigtast kan
  ikke brukes to ganger. Hurtigtaster virker på de samme domenene som
  hotstrings.
- Lagringsformat: `hs.<kode>` er ren tekst for standardvalg, og et objekt
  `{ text, trigger: "instant", hotkey }` ellers. **Oppdater alle maskiner**
  til 1.9.0 — en eldre innstillingsside forstår ikke objektformatet.

Aktive domener styres i innstillingene (standard: pasientsky.no og
fastlegen.com). I tillegg kan du velge google.com og intercom.com (gjelder også
underdomener, f.eks. mail.google.com og app.intercom.com). De krever en
engangs-tillatelse per maskin — Chrome spør når du legger til domenet, og på
andre maskiner vises en «Gi tilgang»-knapp i innstillingene.

Utvidelsen ber ikke om tilgang til alle nettsteder, fordi det gir en grundigere
og tregere gjennomgang i Chrome Web Store. Et nytt domene legges inn i
`optional_host_permissions` i `manifest.json` (som `https://*.domene.no/*`) og
krever en ny versjon. Innstillingene leser listen derfra.

## Personvern

Utvidelsen har ingen egen server og ingen sporing. Helsekode, som lager den,
mottar ingen data. Personvernerklæringen ligger på
<https://helsekode.no/fastlegeki-pasientsky/personvern/>.

- **Til Anthropic** sendes bare det som trengs for et KI-forslag, og bare når
  du ber om det. Unntak: legemiddelgjennomgang kan settes til å vurdere når panelet
  åpnes, og når du har brukt Claude der, sendes også det ferdige notatet til
  gjennomlesing uten et ekstra trykk (uten pasientnavn, fødselsnummer og legens navn).
  For meldinger gjelder: pasientens melding (eller innlimt materiale), stikkordene og
  avsendernavnet. Det sendes direkte fra nettleseren med din egen API-nøkkel.
- **Overført journaltekst** fra FastlegeKI ligger bare i nettleserens lokale
  lagring. Den slettes etter én time og når Chrome startes på nytt.
- **Hentet pasientmelding** slettes fra lagringen straks svaret er laget.
- **Innstillinger** (inkludert API-nøkkel og maler) synkroniseres med
  Chrome-profilen din via Google, slik Chrome gjør med andre utvidelser.

Legekontoret er behandlingsansvarlig for pasientopplysningene og må ha
databehandleravtale med Anthropic.

## Dele utvidelsen med kolleger

Utvidelsen deles privat via Chrome Web Store: bare Google-kontoene du legger
inn, kan installere den, og de får nye versjoner automatisk. Slik publiserer
du, med alle tekster og bilder butikken ber om: se [`store/README.md`](store/README.md).

Utvidelsen er ikke knyttet til én lege. Hver kollega:

1. Installerer utvidelsen fra lenken i butikken, i sin egen Chrome-profil.
2. Fyller ut **Avsender** med sitt eget navn og legekontor.
3. Legger inn en API-nøkkel, krysser av for personvernopplysningen og
   setter egne overskrifter.

Ikke del en eksportert innstillingsfil uten videre: den inneholder
API-nøkkelen din, og avsendernavnet ditt følger med og overskriver
kollegaens ved import.

## Synkronisering mellom maskiner – feilsøking

Synkroniseringen bruker `chrome.storage.sync`, som er adskilt **per
utvidelses-ID**. Manifestet inneholder derfor en fast `key`, slik at
utvidelsen får samme ID uansett hvilken mappe den lastes fra. Sjekkliste hvis
innstillinger ikke dukker opp på den andre maskinen:

1. **Samme utvidelses-ID:** `chrome://extensions` skal vise identisk ID på
   begge maskinene (versjon 1.2.2+ med `key` i manifestet gir alltid samme ID).
2. **Samme versjon av utvidelsen** på begge maskinene (trykk ↻ etter å ha
   hentet ny kode).
3. **Chrome-synkronisering på:** Innstillinger → Synkronisering → «Utvidelser»
   må være med (standard ved «Synkroniser alt»).
4. Gi det litt tid — Chrome synkroniserer vanligvis innen sekunder, men kan
   bruke noen minutter.

**Merk ved oppgradering til 1.2.2:** fast `key` betyr ny utvidelses-ID, og
lagringen under den gamle ID-en blir liggende igjen. Innstillingene fremstår
derfor som nullstilt én gang. Gjør slik på maskinen med riktig oppsett:
eksporter innstillingene (JSON) **før** du oppdaterer, oppdater og trykk ↻,
og importer filen etterpå. Den andre maskinen trenger bare oppdatering —
innstillingene kommer via sync.

## Innstillinger

- **Avsender (navn og legekontor):** Brukes i hilsenen i KI-meldinger og i
  `{signatur}`/`{navn}`/`{legekontor}` i maler og hotstrings. Siden viser hvordan
  hilsenen blir. Ved oppgradering fra før 1.12.0 fylles feltene ut med
  signaturen som tidligere lå fast i utvidelsen, og maler som endte med den,
  får `{signatur}` i stedet. **Oppdater alle maskiner** til 1.12.0 — en eldre
  versjon setter inn `{signatur}` som tekst og kan slette avsenderen hvis du
  lagrer innstillingene der.
- **Overskrifter (Felt 1–4):** Teksten deles på disse. Kolon, markdown (`**`, `#`)
  og store/små bokstaver ignoreres ved sammenligning. Tomme deler skrives ikke
  (eksisterende innhold i feltet overskrives ikke med tom tekst).
- **Ta med overskriftslinjen:** Avgjør om selve overskriften limes inn sammen med
  innholdet.
- **Finn journalfeltene automatisk:** På som standard. Innstillingssiden viser
  hvilke felt som ble brukt ved siste utfylling.
- **Kildefelt:** CSS-selektor for feltet i FastlegeKI (standard `#responseBox`).
  Brukes til plassering av knappen og som reserve.
- **«Kopier»-knapp:** CSS-selektor for FastlegeKI sin kopier-knapp (standard
  `#copyBtn`). «Overfør tekst» trykker den og bruker teksten den kopierer.

## Filer

| Fil | Rolle |
|-----|-------|
| `manifest.json` | MV3-manifest, matcher og content scripts |
| `util.js` | Felles hjelpere (deling, selektorer, journalfelt-gjenkjenning, fylling, toast) |
| `source.js` | FastlegeKI: «Overfør tekst»-knapp (bruker FastlegeKI sin «Kopier») |
| `copyhook.js` | FastlegeKI (sidens egen kontekst): fanger teksten «Kopier» legger på utklippstavlen |
| `destination.js` | PasientSky: automatisk feltgjenkjenning, lær-felt-modus (reserve) + innliming (alle frames), samlet bekreftelse i toppvinduet |
| `icons.js` | Automatisk ikon og norsk alfabetisk sortering for hurtigknapper (linjen og innstillingene) |
| `dialog.js` | PasientSky: KI-linje for svar og utgående melding (PasientSky og eKontakt/Helsenorge), automatisk gjenkjenning av meldingsfelt, ettklikks-kobling av pasientmelding, hurtigknapper, prøvesvar-panel; linjen tegnes i hovedvinduet for felt i iframe-vinduer |
| `early.js` | PasientSky (toppvindu, lastes først): hindrer at eKontakt-vinduet lukkes når du klikker i KI-linjen |
| `ekontakt.js` | PasientSky: Alt+E åpner ny eKontakt via PasientSkys handlingskanal og trykker «Bruk aktiv pasient» |
| `hotstrings.js` | Tekstutvidelse, registreres dynamisk på domenene i domenelisten |
| `background.js` | Service worker: Claude API-kall, innebygd prompt, migrering, hotstring-registrering |
| `options.html` / `options.js` | Innstillinger |
| `popup.html` / `popup.js` | Hurtigknapper fra verktøylinjen |
| `ui.css` | Stiler for knapp, panel og toast |
| `icons/` | Utvidelsens ikon (`icon.svg` er kilden til PNG-ene) |
| `pakk.py` | Lager zip til Chrome Web Store (uten `key`), og sjekker butikkens krav |
| `store/` | Publiseringsguide, butikktekster, skjermbilder og promobilde |

## Tilpasning av domener

Utvidelsen matcher `https://*.fastlegen.com` og `https://*.pasientsky.no`.
Kjører du FastlegeKI eller PasientSky på andre domener (f.eks. via Helsenett),
legg dem til under `host_permissions` og `content_scripts.matches` i
`manifest.json`. Domener for hotstrings: se Hotstrings over.
