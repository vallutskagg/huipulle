# Huipulle (Goal Tracker)

Huipulle on Expo + React Native -sovellus tavoitteiden seurantaan.

## Käynnistys paikallisesti

1. Asenna riippuvuudet:

```bash
npm install
```

2. Luo oma ympäristötiedosto:

```bash
cp .env.example .env.local
```

3. Täytä `.env.local`-tiedostoon Firebase-arvot.
4. Käynnistä sovellus:

```bash
npx expo start
```

## Miten pushaat projektin GitHubiin

### Ensimmäinen push (uusi repo)

```bash
git init
git branch -M main
git remote add origin https://github.com/<kayttaja>/<repo>.git
git add .
git commit -m "Initial commit"
git push -u origin main
```

Jos etärepossa on jo sisältöä:

```bash
git pull origin main --rebase
git push -u origin main
```

### Jatkopushit

```bash
git add .
git commit -m "Kuvaava viesti muutoksesta"
git push
```

## Tarkistuslista ennen `git add` / `git push`

1. Varmista, ettei oikeita avaimia ole kovakoodattu tiedostoihin.
2. Varmista, että `.env`-tiedostot eivät mene gitin seurantaan.
3. Aja pika-skannaus:

```bash
rg -n --hidden --glob '!node_modules/**' --glob '!.git/**' -e "BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}" .
```

Jos komento ei palauta osumia, tunnettuja salaisuuskuvioita ei löytynyt.

## API:n turvallinen käyttö (luottamuksen rakentaminen)

1. Firebase-konfiguraatio haetaan ympäristömuuttujista (`EXPO_PUBLIC_FIREBASE_*`), ei kovakoodatuista arvoista.
2. `EXPO_PUBLIC_*`-muuttujat ovat asiakkaalle näkyviä, joten niihin ei saa laittaa palvelinpuolen salaisuuksia.
3. Pidä oikeat salaisuudet vain palvelimella (esim. Cloud Functions tai muu backend).
4. Ota Firebase Security Rules käyttöön ja rajoita luku/kirjoitus käyttäjäkohtaisesti.
5. Dokumentoi data lyhyesti README:hen tai Privacy Policyyn:
   - mitä dataa tallennetaan
   - miksi dataa tallennetaan
   - miten käyttäjä voi pyytää datan poiston

## Sovelluksen esittelykuvat (README)

README-kuvat on varattu kansioon `docs/images/`.
Sopiva kuvakoko GitHubissa on `width="280"`, jotta kuvat eivät näy liian isoina.

<table>
  <tr>
    <td align="center">
      <img src="docs/images/01-etusivu-vaalea-teema.png" alt="Etusivu vaalea teema" width="280" /><br />
      <em>Kuva 1. Etusivu vaalealla teemalla.</em>
    </td>
    <td align="center">
      <img src="docs/images/02-etusivu-tumma-teema.png" alt="Etusivu tumma teema" width="280" /><br />
      <em>Kuva 2. Etusivu tummalla teemalla.</em>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/03-tavoitteet-aktiiviset-ja-deadlinet.png" alt="Tavoitteet aktiiviset ja deadlinet" width="280" /><br />
      <em>Kuva 3. Aktiiviset tavat ja deadlinet samalla näkymällä.</em>
    </td>
    <td align="center">
      <img src="docs/images/04-tavoitteet-countdownit.png" alt="Tavoitteet countdownit" width="280" /><br />
      <em>Kuva 4. Deadlinet ja countdownit tarkemmin.</em>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/05-raportit-yhteenveto.png" alt="Raportit yhteenveto" width="280" /><br />
      <em>Kuva 5. Raporttien yhteenveto: viikko, kuukausi, vuosi.</em>
    </td>
    <td align="center">
      <img src="docs/images/06-raportit-trendianalyysi-ja-paivanostot.png" alt="Raportit trendianalyysi ja päivänostot" width="280" /><br />
      <em>Kuva 6. Trendianalyysi ja päivänostot.</em>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/07-raportit-paivakalenteri.png" alt="Raportit päiväkalenteri" width="280" /><br />
      <em>Kuva 7. Päiväkalenteri toteumien väri-indikaattoreilla.</em>
    </td>
    <td align="center">
      <img src="docs/images/08-raportit-streakit-ja-saavutukset.png" alt="Raportit streakit ja saavutukset" width="280" /><br />
      <em>Kuva 8. Streakit ja saavutukset.</em>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/09-raportit-saavutukset-ja-jakaumat.png" alt="Raportit saavutukset ja jakaumat" width="280" /><br />
      <em>Kuva 9. Saavutukset, eniten toteutuneet ja vähiten toteutuneet.</em>
    </td>
    <td align="center">
      <img src="docs/images/10-ilmoitukset-tyypeittain.png" alt="Ilmoitukset tyypeittäin" width="280" /><br />
      <em>Kuva 10. Ilmoitusasetukset tyypeittäin.</em>
    </td>
  </tr>
</table>

Tiedostonimien ja kuvatekstien lista on myös tiedostossa `docs/images/README.md`.
