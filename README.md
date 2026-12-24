# 📈 Trading Journal (team)

Trading journal con accesso tramite username e password. Ogni profilo vede solo i propri dati,
salvati online su Netlify (Netlify Blobs) e disponibili da qualsiasi dispositivo.

## File
- `index.html` — l'app
- `crea-utente.html` — pagina per creare/modificare/rimuovere i profili (genera le password cifrate)
- `netlify/functions/api.mjs` — server: login e salvataggio dei dati per utente
- `netlify.toml`, `package.json`, `package-lock.json` — configurazione Netlify

## Configurazione (una volta sola)
1. Carica tutti i file su GitHub (Netlify ripubblica da solo).
2. Apri `https://IL-TUO-SITO.netlify.app/crea-utente.html`, crea i profili e genera il segreto.
3. Su Netlify → **Site configuration → Environment variables** aggiungi:
   - `JOURNAL_USERS` = il JSON generato dalla pagina profili
   - `JOURNAL_SECRET` = il segreto generato (non cambiarlo più)
4. **Deploys → Trigger deploy → Deploy site**.

## Aggiungere / togliere un profilo
Apri `crea-utente.html`, incolla il valore attuale di `JOURNAL_USERS`, aggiungi o rimuovi,
copia il nuovo valore su Netlify e rifai **Trigger deploy**. Rimuovere un profilo o cambiargli
la password chiude subito le sue sessioni aperte; i suoi dati restano salvati.

## Sicurezza
- Password cifrate (PBKDF2-SHA256, 210.000 iterazioni); mai salvate in chiaro.
- Sessioni firmate, valide 30 giorni. Dopo 8 tentativi errati il profilo si blocca per 15 minuti.
- Ogni richiesta è verificata sul server: un utente non può leggere o scrivere i dati di un altro.
