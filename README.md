# New Year Carnival app

Token wallet, food ordering, kitchen queue, games, announcements and event guide for the party. The spec is [SPEC.md](SPEC.md); UX rules are [docs/ux-rules.md](docs/ux-rules.md).

## Run locally

```bash
docker run -d --name party-pg -e POSTGRES_PASSWORD=party -e POSTGRES_DB=party -p 5433:5432 postgres:17-alpine
cp .env.example .env   # set ADMIN_PASSWORD
npm install
npm run seed           # sample menu and guests (dev only)
npm run dev            # http://localhost:5000
```

Staff log in at `/staff/login`. Attendees log in by scanning the QR code from the desk (`/l/<secret>`).

## Checks

```bash
npm run check   # TypeScript
npm test        # approved-list import, player code signing
npm run e2e     # with `npm run dev` running: adjustments, ledger, dashboard, broadcasts, guide, login limits (dev DB only)
```

## Load test (before the party, never during)

```bash
BASE_URL=https://<domain> USERS=300 ORDERS=2 npm run loadtest
```

It checks in N walk-ins, logs each in with a live socket, and orders food while a bot works the kitchen queue, then prints p50/p95 per endpoint. Remove its guests afterwards with `psql "$DATABASE_URL" -f script/loadtest-cleanup.sql`. Measured locally (300 guests, 595 orders): placing an order p95 73 ms, no failures.

## Deploy (AWS)

One CDK stack in `infra/`: VPC (no NAT), RDS Postgres 17 Multi-AZ, ECS Fargate (2 tasks, ARM) behind an HTTPS load balancer, DNS and certificate in your Route 53 zone, alarms to an SNS topic. Needs Docker running and AWS credentials.

```bash
cd infra && npm install
npx cdk bootstrap                       # once per account and region
npm run deploy -- -c domainName=party.example.com -c hostedZoneId=Z123 -c hostedZoneName=example.com \
  [-c sparshUrl=https://... -c sparshEventId=... -c alertEmail=you@example.com]
```

- The admin password is generated: read it from the `AppSecretName` output's secret in Secrets Manager.
- To turn on Sparsh sync, put the grant into `SPARSH_GRANT` in that same secret, then force a new ECS deployment.
- `alertEmail` adds a $50 budget alert and lets you subscribe to the alarm topic.
- Freeze deploys from the afternoon of Dec 25: a deploy restarts tasks and drops live sockets (phones reconnect, but don't risk it).
- Paper fallback: on Dec 25 after the freeze, print Admin → People → Print balances. If the app goes down, the food desk serves from that list and tallies by hand.
- `npm run destroy` after the party keeps a final database snapshot.

## Layout

- `server/index.ts`: API, sessions, Sparsh sync, live updates (WebSocket + Postgres LISTEN/NOTIFY)
- `server/db.ts`: pool, transactions, `moveTokens` (the only way balances change)
- `server/schema.sql`: tables and money constraints, applied on startup
- `server/player.ts`: signed player QR codes (identity only, valid 60 s) and 5-character typed codes
- `server/import.ts`: CSV/XLSX approved-list parsing (SheetJS 0.20.3 from its CDN, not npm)
- `client/src/pages/`: attendee, desk (staff), kitchen, games (manager scanner + admin setup), broadcasts, guide and admin screens
- `script/`: seed, load test, end-to-end checks
- `Dockerfile`, `infra/`: container image and the AWS stack
- `client/src/components/`, `index.css`: copied from Sparsh
