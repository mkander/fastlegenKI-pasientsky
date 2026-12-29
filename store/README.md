# Publisering i Chrome Web Store

Alt som trengs for å publisere utvidelsen **privat** i Chrome Web Store: pakke, bilder og
tekstene som skal limes inn i utviklerdashbordet
([chrome.google.com/webstore/devconsole](https://chrome.google.com/webstore/devconsole)).

| Fil | Brukes til |
|---|---|
| `../icons/icon128.png` | Butikkikon (128×128) |
| `skjermbilde-1-svar.png` | Skjermbilde 1 (1280×800): KI-svar i et meldingsvindu med fiktiv pasient |
| `skjermbilde-2-innstillinger.png` | Skjermbilde 2 (1280×800): avsender, API-nøkkel og samtykke |
| `promo-440x280.png` | Lite promobilde (440×280) |
| `skjermbilder.js` | Lager bildene på nytt (`node store/skjermbilder.js`, krever Playwright) |

## 1. Lag pakken

```bash
python3 pakk.py
```

Skriptet lager `dist/fastlegeki-pasientsky-<versjon>.zip`. Pakken har ikke `key`-feltet, fordi butikken
avviser det ved første opplasting. Skriptet stopper hvis noe butikken krever mangler.

## 2. Nytt element

1. Dashbordet → **Nytt element** → last opp zip-filen.
2. Under **Konto**: sett utgivernavn til *Helsekode* og bekreft e-postadressen. Butikken ber deg også
   oppgi om du er næringsdrivende (EUs DSA). Helsekode er et selskap, og da vises firmaets
   kontaktopplysninger på oppføringen.

## 3. Butikkoppføring

- **Språk:** norsk (bokmål)
- **Kategori:** Produktivitet
- **Butikkikon:** `icons/icon128.png`
- **Skjermbilder:** `skjermbilde-1-svar.png` og `skjermbilde-2-innstillinger.png`
- **Lite promobilde:** `promo-440x280.png`
- **Nettsted:** `https://helsekode.no/fastlegeki-pasientsky/`
- **Brukerstøtte:** `https://helsekode.no/fastlegeki-pasientsky/#brukerstotte`

**Sammendrag** hentes fra manifestet (maks 132 tegn).

**Beskrivelse** (lim inn):

```text
Verktøy for fastleger som bruker journalsystemet PasientSky.

• Journalnotat fra FastlegeKI: Trykk «Overfør tekst» i FastlegeKI, så fordeles notatet på journalfeltene i PasientSky (Anamnese, Kliniske funn, Vurdering og Behandlingsplan). Feltene finnes automatisk.
• KI-forslag til pasientmeldinger: Lag forslag til svar på e-konsultasjoner og nye meldinger med Claude fra Anthropic, med din egen hilsen. Et kort journalnotat legges på utklippstavlen. Du leser alltid gjennom og sender selv.
• Hurtigknapper og maler for vanlige svar, som «Resept sendt» og «Be om time».
• Hotstrings: skriv en kort kode, så byttes den ut med ferdig tekst. Kan også brukes med hurtigtaster.

Krav:
• Tilgang til PasientSky (og FastlegeKI for overføring av notater).
• Egen API-nøkkel fra Anthropic for KI-funksjonen. Legekontoret må ha databehandleravtale med Anthropic.

Personvern:
Utvidelsen har ingen egen server og ingen sporing. Pasienttekst sendes bare til Anthropic, og bare når du trykker «Generer svar». Overført journaltekst ligger kort i nettleseren og slettes automatisk.
Personvernerklæring: https://helsekode.no/fastlegeki-pasientsky/personvern/

Utvidelsen er laget av Helsekode og er ikke tilknyttet eller godkjent av PasientSky.
```

## 4. Personvernpraksis

**Ett formål:**

```text
Hjelper fastleger med å dokumentere konsultasjoner og svare pasienter i journalsystemet PasientSky: flytter notattekst fra FastlegeKI inn i journalfeltene, lager forslag til pasientmeldinger med Claude (Anthropic) og utvider brukerens egne tekstforkortelser.
```

**Begrunnelse for tillatelser** (én tekst per felt):

Begrunnelse for `storage`:

```text
Lagrer brukerens innstillinger: overskriftene i journalnotatet, maler for meldinger, tekstforkortelser, avsendernavn og brukerens egen API-nøkkel til Anthropic. Brukes også til å flytte notatteksten fra FastlegeKI-fanen til PasientSky-fanen. Overført tekst slettes etter én time og når Chrome startes på nytt, og en hentet pasientmelding slettes straks svaret er laget.
```

Begrunnelse for `clipboardWrite`:

```text
Når utvidelsen lager et forslag til svar til pasienten, lager den også et kort journalnotat. Notatet legges på utklippstavlen, slik at legen kan lime det inn i journalen. Maler med journalnotat bruker det samme.
```

Begrunnelse for `scripting`:

```text
Brukes til å slå på tekstforkortelser (hotstrings) på google.com og intercom.com når brukeren selv legger dem til under Innstillinger, i tillegg til PasientSky og FastlegeKI. Utvidelsen registrerer da skriptet for tekstforkortelser på det nettstedet. Chrome spør brukeren om tillatelse først. Brukes også til å lese legemiddellisten og Klinikk notat i PasientSky-fanen når brukeren henter i legemiddelgjennomgangen, eller åpner den med automatisk henting slått på.
```

Begrunnelse for `sidePanel`:

```text
Viser legemiddelgjennomgangen i et sidepanel ved siden av journalen, slik at legen kan se journalen mens gjennomgangen fylles ut.
```

Begrunnelse for vertstillatelse:

```text
pasientsky.no: fyller ut journalfeltene og viser KI-linjen ved meldinger i journalsystemet PasientSky.
fastlegen.com: leser notatet i FastlegeKI når brukeren trykker «Overfør tekst».
api.anthropic.com: sender brukerens forespørsel om et forslag til Claude, med brukerens egen API-nøkkel, og bare når brukeren ber om det med en knapp, eller åpner legemiddelgjennomgangen med automatisk vurdering slått på (avslått som standard).
client.pasientsky.forskrivning.no (valgfritt): leser legemiddellisten når brukeren henter i legemiddelgjennomgangen, eller åpner den med automatisk henting slått på.
www.dmp.no (valgfritt): laster ned offentlige interaksjonsdata (FEST) fra Direktoratet for medisinske produkter. Ingen brukerdata sendes.
google.com og intercom.com (valgfritt): tekstforkortelser i Gmail, Google-dokumenter og Intercom. Tilgangen gis aldri ved installasjon. Chrome spør først når brukeren selv legger til nettstedet for tekstforkortelser.
```

**Ekstern kode:** *Nei, jeg bruker ikke ekstern kode.* All kode ligger i pakken. Utvidelsen henter
bare data (svar fra Claude og interaksjonsdata fra DMP), aldri skript.

**Databruk** – kryss av for:

- **Personlig identifiserbar informasjon** (avsendernavnet, og navn som står i pasientmeldinger)
- **Helseinformasjon** (journaltekst og pasientmeldinger)
- **Autentiseringsinformasjon** (brukerens egen API-nøkkel til Anthropic)
- **Personlig kommunikasjon** (pasientmeldinger som sendes til Claude når brukeren ber om et forslag)
- **Nettstedsinnhold** (tekst som leses fra PasientSky og FastlegeKI)

Ikke kryss av for *brukeraktivitet*: tastetrykk leses bare lokalt for å kjenne igjen hotstring-koder.
De lagres ikke og sendes ingen steder.

**Bekreftelser** – kryss av for alle tre (selges ikke, brukes ikke til andre formål, brukes ikke til
kredittvurdering).

**Personvernerklæring:** `https://helsekode.no/fastlegeki-pasientsky/personvern/`

**Testveiledning** (la brukernavn og passord stå tomme; lim dette inn i «Ytterligere veiledning», maks 500 tegn):

```text
PasientSky er et lukket journalsystem med ekte pasientdata, så vi kan ikke gi testkonto. Innstillingene (høyreklikk på ikonet → Alternativer) virker uten innlogging og viser alle valg, også opplysningen om og samtykket til KI-funksjonen. Hotstrings kan testes på google.com: lag en hotstring, legg til google.com under «Aktive domener», gi tilgang og skriv koden i søkefeltet. Data sendes bare til api.anthropic.com, med brukerens egen API-nøkkel, når brukeren trykker «Generer svar».
```

## 5. Distribusjon

- **Synlighet:** *Privat*.
- **Hvem:** legg kollegenes Google-kontoer inn som testere under **Konto**. Du kan også knytte en
  Google-gruppe til utvidelsen, og da legger du til og fjerner folk i gruppen.
- Send til gjennomgang. Etter godkjenning får du en lenke til utvidelsen i butikken. Del den med
  kollegene. De må være logget inn i Chrome med kontoen du la inn.

## 6. Bytte fra utviklerversjonen

Butikkversjonen får en ny ID, så innstillingene følger ikke med av seg selv:

1. Åpne innstillingene i utviklerversjonen og trykk **Eksporter innstillinger**.
2. Installer fra butikken, åpne innstillingene og **importer** filen.
3. Fjern utviklerversjonen i `chrome://extensions`, ellers kjører begge i PasientSky.

## 7. Nye versjoner

1. Øk `version` i `manifest.json`.
2. Kjør `python3 pakk.py`.
3. Dashbordet → utvidelsen → **Pakke** → last opp ny pakke → send til gjennomgang.

Kollegene får den nye versjonen automatisk når den er godkjent.
