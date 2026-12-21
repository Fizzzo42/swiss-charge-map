# Swiss Charge Map

Public map of current EV charging prices in Switzerland for a Tesla Model 3.

It shows:

- Tesla Superchargers with owner prices
- JOYA stations (formerly Swisscharge, GOFAST, MOVE and Energie 360°)
- eCarUp stations
- Other major Swiss networks such as Shell, Migrol, AVIA, Ionity, Fastned, Electra, PowerUp, EKZ, Eponet, Sintio, Lidl, Evlink and Porsche

Anyone can open the map and read station data. There is no password.

The public site is [https://swiss-charge-map.coolsolutions.ch](https://swiss-charge-map.coolsolutions.ch).

## Data sources

- JOYA, eCarUp and other public chargers: [ich-tanke-strom.ch OCPI API](https://api.emobility-prod.prometheon.bfe.admin.ch/ocpi/) from the Swiss Federal Office of Energy. No API key is required.
- Tesla Supercharger locations: [supercharge.info](https://supercharge.info/)
- Tesla Supercharger prices: community file from [Niek/tesla-superchargers](https://github.com/Niek/tesla-superchargers), or live Tesla owner prices if you add `TESLA_ACCESS_TOKEN`

Tesla does not publish a public price API. Live Supercharger prices need a Tesla account token. That token is used only on the server while rebuilding a snapshot. It is not sent to the browser.

## Run locally

```bash
cp .env.example .env
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) on this computer.

For a production-style local run:

```bash
npm run build
npm start
```

Then open [http://127.0.0.1:8787](http://127.0.0.1:8787).

## Hosted updates

The public app serves a stored station snapshot from Workers KV. `GET /api/stations` and `GET /api/health` are public. `POST /api/refresh` rebuilds that snapshot and stays closed unless the request sends `Authorization: Bearer $REFRESH_SECRET`. The browser never has this secret.

To refresh the hosted snapshot from this computer:

```bash
npm run sync
npx wrangler kv key put snapshot --path data/snapshot.json --binding STATIONS --remote
```

Or, after `npx wrangler secret put REFRESH_SECRET`:

```bash
curl -X POST https://swiss-charge-map.coolsolutions.ch/api/refresh \
  -H "Authorization: Bearer $REFRESH_SECRET"
```

Deploy the Worker with:

```bash
npm run deploy
```

The Worker entrypoint is `worker/index.ts` (`main` in `wrangler.jsonc`). Static files come from `dist`.

## Optional Tesla token

1. Get a Tesla access token, for example with the instructions at [tesla-info.com/tesla-token.php](https://tesla-info.com/tesla-token.php).
2. Put it in `.env` as `TESLA_ACCESS_TOKEN=...` for local runs, or `npx wrangler secret put TESLA_ACCESS_TOKEN` for the Worker.
3. Rebuild the snapshot with `npm run sync` or an authorized `POST /api/refresh`.

Keep the token private. It can access your Tesla account.

## Notes

- Prices are shown in CHF/kWh including VAT when the source provides excl.-VAT tariffs.
- Time-of-use prices use Europe/Zurich local time.
- JOYA subscription discounts are not applied; the map shows the published station tariff.
- Always confirm the price in the Tesla, JOYA or eCarUp app before charging.
- Station responses contain public charger locations and tariffs only. They do not include account tokens or personal data.
