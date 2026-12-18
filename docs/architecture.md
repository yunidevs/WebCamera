# VYNK Architecture

## Request flow

```
Browser (Next.js :3000)
  ├─ REST ──► apps/api (Express :4000) ──► Postgres (Prisma)
  └─ Socket.IO ──► apps/api (same HTTP server) ──► Redis (matching queue)
                          │
                          └─ LiveKit tokens ──► LiveKit server (:7880)

apps/worker ──► Postgres + Redis (periodic maintenance jobs)
```

## Modules (apps/api/src/modules)

| Module | Responsibility |
|---|---|
| auth | register/login/logout/refresh/forgot/reset/verify-email, JWT cookies |
| profiles | profile + preferences CRUD, public discovery |
| blocks | block/unblock, `areBlocked()` used by matching/requests |
| reports | user reports → moderation cases |
| calls | LiveKit token issuance, session end, history |
| wallets | balance + immutable ledger (`ledger.ts`) |
| payments | credit packages, demo purchases, webhook stub, admin packages |
| verification | age/identity submissions, admin review |
| creators | creator profiles, availability, admin approvals |
| privateSessions | requests → accept/reject → reserve → session → settle billing |
| notifications | in-app notification list |
| admin | metrics, cases/actions, user status, audit logs, commission |
| analytics | aggregate product metrics |

## Key invariants

- **Ledger**: `wallet_transactions` rows are append-only; balances change only inside `postTransaction`/`settleCharge`/`refund` transactions with unique `idempotencyKey`.
- **Reservations**: `wallet.pending` tracks reserved credits; released on cancel/settle remainder.
- **Private sessions**: credits reserved on accept, billed `ceil(elapsed_minutes) * rate`, capped at reservation; 70/30 creator/platform split via `PLATFORM_COMMISSION_PERCENT`.
- **Matching**: Redis set `matching:queue` + per-user hash `matchmeta:{id}`; FIFO pairing with block exclusion.
- **Access control**: `requireAuth` (JWT cookie) + `requireRole`; private routes additionally check `UserVerification`.

## Socket events

Defined in `packages/shared` (`SOCKET_EVENTS`). Auth via `vynk_at` cookie on handshake. Rooms: `user:{id}`, `session:{id}`, `psession:{id}`.

## Environment separation

- Social: `/social/*`, free, any verified-email user.
- Private: `/private/*`, requires verified adult (`ageVerified`), creator must be `VERIFIED` + `isAvailable`.
