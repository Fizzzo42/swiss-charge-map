# Swiss Charge Map

Private map of current charging prices in Switzerland for a Tesla Model 3.

It shows:

- Tesla Superchargers with owner prices
- JOYA stations (formerly Swisscharge, GOFAST, MOVE and Energie 360°)
- eCarUp stations
- Other major Swiss networks such as Shell, Migrol, AVIA, Ionity, Fastned, Electra, PowerUp, EKZ, Eponet, Sintio, Lidl, Evlink and Porsche

## Data sources

- JOYA, eCarUp and other public chargers: [ich-tanke-strom.ch OCPI API](https://api.emobility-prod.prometheon.bfe.admin.ch/ocpi/) from the Swiss Federal Office of Energy. No API key is required.
- Tesla Supercharger locations: [supercharge.info](https://supercharge.info/)
- Tesla Supercharger prices: community file from [Niek/tesla-superchargers](https://github.com/Niek/tesla-superchargers), or live Tesla owner prices if you add `TESLA_ACCESS_TOKEN`

Tesla does not publish a public price API. Live Supercharger prices need a Tesla account token.

## Run locally

```bash
cp .env.example .env
# edit APP_PASSWORD
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) on this computer.

The hosted private URL is [https://swiss-charge-map.fizzzo42.workers.dev](https://swiss-charge-map.fizzzo42.workers.dev). It asks for the same password and works from a phone on mobile data.

For a production-style local run:

```bash
npm run build
npm start
```

Then open [http://127.0.0.1:8787](http://127.0.0.1:8787).

## Hosted updates

The public app serves a stored station snapshot. To refresh that snapshot after claiming the Cloudflare account:

```bash
npm run sync
npx wrangler kv key put snapshot --path data/snapshot.json --binding STATIONS --remote
npm run deploy
```

`Refresh` in the hosted app tries to rebuild live data. If that rebuild is too heavy for the free Worker, it keeps the stored snapshot.

## Optional Tesla token

1. Get a Tesla access token, for example with the instructions at [tesla-info.com/tesla-token.php](https://tesla-info.com/tesla-token.php).
2. Put it in `.env` as `TESLA_ACCESS_TOKEN=...`
3. Restart the app and press Refresh.

Keep the token private. It can access your Tesla account.

## Notes

- Prices are shown in CHF/kWh including VAT when the source provides excl.-VAT tariffs.
- Time-of-use prices use Europe/Zurich local time.
- JOYA subscription discounts are not applied; the map shows the published station tariff.
- Always confirm the price in the Tesla, JOYA or eCarUp app before charging.
