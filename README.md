# 📈 Trading Journal

Trading journal web per il team: conti Live, Prop (a fasi), Backtest, payout,
storico dei conti bruciati, gruppi di operazioni e screenshot dei trade.

## Come funzionano i dati
- Ogni persona usa il sito con **i propri dati**, salvati solo nel proprio browser
  (localStorage + IndexedDB per le immagini). Nessun dato passa da un server.
- Cambiando browser o computer i dati non ci sono: usa **💾 Backup** e **📤 Ripristina**.
- Cancellare i dati di navigazione del sito cancella anche il journal: fai backup regolari.

## Pubblicazione (GitHub → Netlify)
1. Carica questa cartella in un repository GitHub (es. `trading-journal`).
2. Su Netlify: **Add new site → Import an existing project → GitHub** e scegli il repository.
3. Lascia vuoto il build command; la cartella da pubblicare è `.` (già impostata in `netlify.toml`).
4. Ogni modifica caricata su GitHub aggiorna il sito automaticamente.
