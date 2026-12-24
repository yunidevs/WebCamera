# ProMeetHub

Live video conversation platform — Social (free random calls) + Private (verified paid sessions).

## Stack

- **apps/web** — Next.js 15, Tailwind v4, TanStack Query, Zustand, RHF+Zod, livekit-client, socket.io-client
- **apps/api** — Express, Prisma/Postgres, Socket.IO, Redis, LiveKit tokens, JWT auth
- **apps/worker** — background jobs (request expiry, session auto-end, queue cleanup)
- **packages/{shared,types,validation,config}** — shared code

## Quick start

```bash
pnpm install
cp .env.example .env          # fill secrets
pnpm db:up                    # postgres + redis + livekit (docker compose)
pnpm --filter @promeethub/api exec prisma migrate dev
pnpm db:seed
pnpm dev                      # web :3000, api :4000, worker
```

Demo accounts (after seed): `admin@promeethub.dev / admin1234`, `alice@promeethub.dev / demo1234`, `bob@promeethub.dev / demo1234`, `carol@promeethub.dev / demo1234`.

## Architecture notes

- Money is integer credits server-side only; client never sends prices (spec §16.5).
- Immutable ledger in `wallet_transactions` with idempotency keys (spec §6.4).
- `PaymentProvider` / `MailProvider` / `VerificationProvider` abstractions — demo/manual implementations only; real integrations gated behind commercial/legal approval.
- LiveKit self-hosted in dev (`docker-compose`), LiveKit Cloud via env vars in prod.
- Private environment requires `UserVerification.status = VERIFIED` + `ageVerified`.

See `docs/` for module map and API surface.
