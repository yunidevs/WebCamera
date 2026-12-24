# ProMeetHub Architecture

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
| calls | LiveKit token issuance, session end, history, VAPID web-push subscriptions |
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
- **Access control**: `requireAuth` (JWT cookie) + `requireRole`; private routes additionally check `UserVerification`. Access JWTs last 15 minutes; HttpOnly refresh cookies and hashed refresh records last 30 days and rotate when renewed. `/auth/me` restores the profile and permissions during app startup. Logout revokes refresh and current access tokens and clears both cookies.
- **Auth cookies and deployment**: cookies use `SameSite=Lax` in development and `SameSite=None; Secure` in production to support separately hosted web/API origins. API CORS must list the exact frontend origin in `WEB_ORIGIN` or `EXTRA_ORIGINS` and allow credentials; the web API URL must point to the HTTPS API origin. Deploy frontend and API on the same registrable site (for example `app.example.com` and `api.example.com`) with HTTPS, since browsers—especially Safari/iOS—may restrict cross-site cookies. Keep localhost hostnames consistent in development; do not mix `localhost` and `127.0.0.1`.
- **Call notifications**: authenticated devices save Web Push subscriptions in `WebPushSubscription`; incoming direct calls are sent with VAPID and stale endpoints are removed. Push delivery requires `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `API_PUBLIC_URL` (the public API origin, used for uploaded caller photos). Generate a VAPID key pair with `pnpm --filter @promeethub/api exec web-push generate-vapid-keys`, configure both keys on the API, and apply Prisma migrations. Browsers request notification permission only after the user opts in; unsupported browsers cannot receive push notifications.
- **Call media quality**: LiveKit remains responsible for WebRTC signaling/media. The web client samples call statistics and gradually updates camera constraints and sender bitrate; devices that cannot apply constraints retain the current capture profile. Push notifications only open the call page—users must still join the active call and grant camera/microphone access.

## Socket events

Defined in `packages/shared` (`SOCKET_EVENTS`). Auth via `promeethub_at` cookie on handshake. Rooms: `user:{id}`, `session:{id}`, `psession:{id}`.

## Environment separation

- Social: `/social/*`, free, any verified-email user.
- Private: `/private/*`, requires verified adult (`ageVerified`), creator must be `VERIFIED` + `isAvailable`.
