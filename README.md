# Huipulle

Huipulle on Expo + React Native -sovellus tavoitteiden, streakien ja rutiinien seurantaan.
Sovellus auttaa näkemään etenemisen päivittäin, viikoittain, kuukausittain ja vuositasolla.

## Ominaisuudet

- Päivittäiset tavat, deadlinet ja countdownit samassa näkymässä
- Edistymisrengas, streakit ja päivän motivaatio
- Raportit: trendit, päiväkalenteri, saavutukset ja koontikortit
- Ilmoitukset tyypeittäin (päivittäinen, viikoittainen, kuukausittainen, vuosittainen)
- Vaalea ja tumma teema

## Kuvia sovelluksesta

Kuvat löytyvät kansiosta `docs/images/`.

| Etusivu vaalea | Etusivu tumma |
|---|---|
| <img src="docs/images/01-etusivu-vaalea-teema.png" alt="Etusivu vaalea teema" width="280" /> | <img src="docs/images/02-etusivu-tumma-teema.png" alt="Etusivu tumma teema" width="280" /> |
| *Kuva 1. Etusivu vaalealla teemalla.* | *Kuva 2. Etusivu tummalla teemalla.* |

| Tavoitteet | Tavoitteet ja countdownit |
|---|---|
| <img src="docs/images/03-tavoitteet-aktiiviset-ja-deadlinet.png" alt="Aktiiviset ja deadlinet" width="280" /> | <img src="docs/images/04-tavoitteet-countdownit.png" alt="Countdownit" width="280" /> |
| *Kuva 3. Aktiiviset tavat ja deadlinet samalla näkymällä.* | *Kuva 4. Deadlinet ja countdownit tarkemmin.* |

| Raportit yhteenveto | Raportit trendianalyysi |
|---|---|
| <img src="docs/images/05-raportit-yhteenveto.png" alt="Raportit yhteenveto" width="280" /> | <img src="docs/images/06-raportit-trendianalyysi-ja-paivanostot.png" alt="Trendianalyysi ja päivänostot" width="280" /> |
| *Kuva 5. Raporttien yhteenveto: viikko, kuukausi, vuosi.* | *Kuva 6. Trendianalyysi ja päivänostot.* |

| Päiväkalenteri | Streakit ja saavutukset |
|---|---|
| <img src="docs/images/07-raportit-paivakalenteri.png" alt="Päiväkalenteri" width="280" /> | <img src="docs/images/08-raportit-streakit-ja-saavutukset.png" alt="Streakit ja saavutukset" width="280" /> |
| *Kuva 7. Päiväkalenteri toteumien väri-indikaattoreilla.* | *Kuva 8. Streakit ja saavutukset.* |

| Saavutukset ja jakaumat | Ilmoitukset |
|---|---|
| <img src="docs/images/09-raportit-saavutukset-ja-jakaumat.png" alt="Saavutukset ja jakaumat" width="280" /> | <img src="docs/images/10-ilmoitukset-tyypeittain.png" alt="Ilmoitukset tyypeittäin" width="280" /> |
| *Kuva 9. Saavutukset, eniten toteutuneet ja vähiten toteutuneet.* | *Kuva 10. Ilmoitusasetukset tyypeittäin.* |

## Käynnistys paikallisesti

1. Asenna riippuvuudet.

```bash
npm install
```

2. Luo ympäristötiedosto.

PowerShell:

```powershell
Copy-Item .env.example .env.local
```

macOS/Linux:

```bash
cp .env.example .env.local
```

3. Täytä `.env.local`-tiedostoon Firebase-arvot.
4. Käynnistä sovellus.

```bash
npx expo start
```

## Tietoturva lyhyesti

- Firebase-konfiguraatio luetaan ympäristömuuttujista (`EXPO_PUBLIC_FIREBASE_*`)
- `EXPO_PUBLIC_*` arvot ovat clientissä näkyviä, joten niihin ei laiteta salaisia avaimia
- Varsinaiset salaisuudet pidetään vain backendissä

## GitHub-push ohjeet

Erillinen selkeä ohje löytyy tiedostosta:
[`docs/git-push-ohjeet.md`](docs/git-push-ohjeet.md)
