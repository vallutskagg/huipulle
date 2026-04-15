# GitHub push -ohjeet

## Ensimmäinen push (uusi repo)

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

## Jatkopushit

```bash
git add .
git commit -m "Kuvaava viesti muutoksesta"
git push
```

## Tarkistus ennen pushia

1. Varmista, ettei oikeita avaimia ole kovakoodattu tiedostoihin.
2. Varmista, että `.env`-tiedostot eivät mene gitin seurantaan.
3. Aja salaisuuskuvioiden pika-skannaus:

```bash
rg -n --hidden --glob '!node_modules/**' --glob '!.git/**' -e "BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}" .
```
