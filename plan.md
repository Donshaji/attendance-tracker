# CybLogger — Implementation Plan

> **Goal:** Convert CybLogger from a Vite + React prototype into a production attendance system with two faces:
> 1. **Admin Panel (web)** — manage employees, devices, shifts, and attendance reports.
> 2. **Punch App (PWA)** — turns an old Android device into a wall-mounted punch clock using RFID/NFC cards (fingerprint in a later phase).
>
> Status: planning. Owner: —. Last updated: 2026-12-10

---

## 1. Locked decisions (from discovery Q&A)

| Area | Decision | Notes |
| --- | --- | --- |
| Backend | Node 20 + Express + Prisma | Single API serving both frontends |
| Database | SQLite (dev) → **Postgres** (prod) | See **Risk R1** — SQLite cannot run on Vercel/Netlify serverless |
| Punch method | **RFID/NFC card tap** (primary), Employee ID + PIN (fallback), fingerprint (Phase 7) | See **Risk R2** |
| Hosting | Cloud — Vercel (frontends + API), Neon (Postgres) | |
| Kiosk app | **PWA** installed fullscreen on old Android | No Play Store, no APK build |
| Firebase | **Optional, opt-in** — enabled only by env vars | Client SDK scaffold in `src/lib/firebase.js`; see **§3.3** |
| Language | TypeScript everywhere | Current repo is JSX; convert as files are touched |
| UI | Tailwind + shadcn/ui + TanStack Query + React Router | |

---

## 2. Where the project stands today

| Path | What it is | Fate |
| --- | --- | --- |
| `src/pages/MainPage.jsx` | Kiosk-ish page: live clock + one text input | **Becomes the kiosk Idle screen** |
| `src/App.jsx`, `src/main.jsx` | Boilerplate root | Replaced by per-app entry points |
| `src/index.css`, `src/App.css` | Vite default dark-theme CSS, fights any design | **Delete**; replace with Tailwind base |
| `src/testdb/employee.json` | Local test employee data | Use as the fallback when Firebase credentials are absent |
| `src/assets/react.svg`, `public/vite.svg` | Vite branding | Delete / replace with app icon |
| `src/lib/firebase.js` | Optional, env-gated Firebase bootstrap (lazy-loaded) | **Keep** — inert until configured |
| `.env.example` | Firebase + local env template | **Keep**; copy to `.env.local` |
| `index.html` | Title "CybLogger" | Update manifest link and theme color |
| `README.md` | Vite boilerplate | Rewrite when structure lands |

**Two immediate gotchas found in the code:**
- `MainPage.jsx` uses Tailwind class names (`flex`, `rounded-2xl`, `bg-gray-100`…) but **Tailwind is not installed**, so the page is currently unstyled. Tailwind is part of Milestone 1.
- `index.css` / `App.css` apply a dark `color-scheme`, `place-items: center` on `body`, and `#root { max-width: 1280px }`. These must be removed or the admin panel layout will be broken.

---

## 3. Architecture

```
                 ┌─────────────────────────┐
   Employee      │  Android device (old)   │
   taps card ───►│  Kiosk PWA (fullscreen) │
                 │  + USB/BT RFID reader   │──┐
                 └─────────────────────────┘  │ HTTPS (batch, idempotent)
                                              ▼
                 ┌─────────────────────────┐     ┌──────────────────┐
   Admin ───────►│  Admin Panel (web)      │────►│  Express API     │──► Postgres (Neon)
   (browser)     │  React SPA              │     │  Prisma, JWT     │
                 └─────────────────────────┘     └───────┬──────────┘
                                                         │ nightly cron
                                                         ▼
                                                  AttendanceDay rollup

   Phase 7 only:
   Fingerprint terminal (ZKTeco etc.) ──HTTP push──► /api/ingest/zk
```

### 3.1 Repo structure (target)

Convert to a **pnpm workspace monorepo**. The API is deployed separately from the two SPAs, so separate packages are worth the small setup cost.

```
cyblogger/
├─ package.json                 # workspace root, scripts
├─ pnpm-workspace.yaml
├─ apps/
│  ├─ api/                      # Express + Prisma
│  │  ├─ prisma/schema.prisma
│  │  ├─ prisma/seed.ts
│  │  ├─ src/server.ts          # local dev entry
│  │  ├─ src/app.ts             # express app factory (testable)
│  │  ├─ src/routes/{auth,kiosk,admin,ingest,cron}.ts
│  │  ├─ src/services/attendance.ts   # IN/OUT inference, late, overtime
│  │  ├─ src/middleware/{auth,deviceAuth,rateLimit}.ts
│  │  └─ api/index.ts           # Vercel serverless handler
│  ├─ admin/                    # React SPA
│  └─ kiosk/                    # React SPA + PWA
├─ packages/
│  └─ shared/                   # zod schemas + TS types used by all three
├─ docs/                        # ADRs, hardware notes
└─ plan.md
```

**Why not one Vite app with `/admin` and `/kiosk` routes?** The kiosk needs a service worker, manifest, fullscreen display mode and aggressive caching; the admin panel must *not* be installable or cached offline. Keeping them separate also lets the kiosk stay tiny and fast on weak hardware.

### 3.2 Critical risks to resolve before writing UI code

#### Risk R1 — SQLite + serverless hosting are incompatible
Vercel/Netlify functions have an ephemeral, read-only-ish filesystem. A SQLite file cannot be written to or persist there, and Neon is Postgres-only.

**Resolution (default in this plan):** use **Postgres** for both local dev (Docker or a Neon dev branch) and prod. The Prisma schema is written with `provider = "postgresql"` from day one.

**If you insist on SQLite:** the API must run on a single always-on host with a persistent volume (Render, Fly.io, Railway, or a VPS). Then the schema stays `provider = "sqlite"` and the frontends can still live on Vercel. Switching later is ~30 minutes of work, so this is not a one-way door — but do not promise "SQLite on Vercel", because it will lose data.

#### Risk R2 — "Fingerprint via external scanner" is not a browser feature
No browser exposes a native fingerprint scanner to a web page. WebAuthn is **not** usable as a shared-kiosk identifier (credentials are per-device and per-user, which defeats the purpose). The realistic paths are:

| Option | How it works | Kiosk host | Verdict |
| --- | --- | --- | --- |
| **A. Standalone fingerprint terminal** (ZKTeco, Suprema, eSSL) | Terminal enrolls and matches fingerprints itself; pushes punch records to `/api/ingest/zk` over HTTP or reads from its own DB via the vendor's push/ADMS protocol | Any Android device (unrelated) | **Recommended** — you already have to buy hardware, and it keeps biometrics off the phone |
| B. USB reader + vendor Web SDK (HID DigitalPersona 4500, SecuGen Hamster Pro 20) | Reader matches in a Windows host agent; page talks to `localhost` via the vendor's SDK/WebSocket | **Windows PC only** | Viable only if the kiosk is a Windows machine, not Android |
| C. Android sensor biometrics | Not usable for identification — only device-owner authentication | — | Reject |

**Plan consequence:** the *card-tap* path ships first (it is the thing a PWA does well). Fingerprint is a **Phase 7** integration with a hardware spike in Milestone 0, and the API accepts a generic `method: FINGERPRINT` punch from day one so no schema change is needed later.

#### Risk R3 — Old Android devices may be too old for Chrome
Web NFC requires Chrome on Android and a secure context; some 2015-era devices are stuck on old Chrome/Android. Mitigations, in order:
1. Test the target device in Milestone 0 (Chrome version, USB-OTG support, camera).
2. Use an **RFID reader in HID-keyboard mode** — it types the card ID like a keyboard, so it works in *any* browser with zero permissions. This is the primary implementation (see §6.2).
3. If Chrome is unusable, install **Fully Kiosk Browser** (WebView-based) which adds screen pinning, auto-start, wake-on-motion and keyboard-wedge handling.

### 3.3 Optional: Firebase mode

Firebase is supported as an **opt-in choice, never a requirement**. The app boots and runs exactly as planned without it. Enable it by filling `.env.local` (template in `.env.example`); the SDK is loaded lazily so it does not enter the initial bundle.

**What is already in the repo**

| File | Purpose |
| --- | --- |
| `src/lib/firebase.js` | `isFirebaseConfigured`, `getFirebase()`, `testFirebaseConnection()`, `getFirebaseInfo()`. Missing config = clean rejection, not a crash. Supports the Emulator Suite. |
| `.env.example` | The six `VITE_FIREBASE_*` values + emulator toggles. |
| `.gitignore` | Ignores `.env` and `.env.*` but keeps `.env.example` committed. |

```js
import { isFirebaseConfigured, testFirebaseConnection } from './lib/firebase'

if (isFirebaseConfigured) {
  const result = await testFirebaseConnection()
  console.log(result.ok ? `Firebase OK (${result.projectId})` : result.message)
}
```

> The `VITE_*` values are public by design — they end up in the JS bundle. Security must come from **Firebase Security Rules** and App Check, never from hiding these keys.

**Two ways to use it — pick one per project, do not half-do both**

| Mode | Shape | Use when |
| --- | --- | --- |
| **A. Firebase as the whole backend** | Kiosk + admin call Firestore directly; no Express; Firebase Auth for admins; Storage for photos | Small single-site deployment (< ~100 employees), fastest to ship, and you accept NoSQL query limits and vendor lock-in |
| **B. Firebase as a sidecar** (recommended) | Express + Postgres stay the source of truth; Firebase supplies Auth (email/password or Google) and Storage for employee photos | You keep SQL reporting/payroll queries and the Prisma schema above, and still get managed auth + file hosting |

**If you choose Mode A, these parts of the plan change**

- Replace Prisma/Postgres with Firestore collections mirroring §4: `employees`, `cards`, `devices`, `punches`, `attendanceDays`, `settings`.
- **`AttendanceDay` rollup moves client- or Cloud-Function-side.** Firestore cannot do the JOIN/aggregate work Postgres does; plan on a scheduled Cloud Function rather than a query.
- **Idempotency still needs `clientPunchId`**, enforced by a transaction: `db.runTransaction` reads `punches/{clientPunchId}` and creates only if absent. Firestore has no unique index, so this is application logic, not a schema constraint.
- **Card UID uniqueness** must be checked in a transaction against a `cardUids/{uid}` lookup doc — same reason.
- **Offline kiosk:** Firestore offline persistence queues writes, but `serverTimestamp()` resolves only when the write reaches the server, so device-clock skew handling from §6.3 still applies verbatim.
- **Reports** need composite indexes (`employeeId + date`, `punchedAt` ranges) declared in `firestore.indexes.json`; add them before the first report page is built or queries will fail in production.
- **Cron:** use Cloud Functions `onSchedule` instead of Vercel Cron.

**Minimum Security Rules to write before any real data (Mode A)**

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isAdmin() {
      return request.auth != null && request.auth.token.role == 'admin';
    }
    // Kiosks authenticate with a custom token carrying { deviceId }.
    function isPairedDevice() {
      return request.auth != null && request.auth.token.deviceId != null;
    }

    match /employees/{id}   { allow read: if isAdmin() || isPairedDevice(); allow write: if isAdmin(); }
    match /cards/{uid}      { allow read: if isAdmin() || isPairedDevice(); allow write: if isAdmin(); }
    match /devices/{id}     { allow read, write: if isAdmin(); allow update: if isPairedDevice() && id == request.auth.token.deviceId; }
    match /punches/{id}     { allow create: if isPairedDevice(); allow read, update: if isAdmin(); allow delete: if false; }
    match /attendanceDays/{id} { allow read: if isAdmin(); allow write: if false; } // Cloud Function only
    match /settings/{id}    { allow read: if isAdmin() || isPairedDevice(); allow write: if isAdmin(); }
  }
}
```

**Costs to accept:** Firestore bills per document read/write. A kiosk confirming a tap + admin dashboard refresh is 2–5 reads; at 200 employees × 4 punches/day plus dashboard polling this stays inside the free tier, but **polling a live dashboard on every open is the usual surprise bill**. Prefer on-demand queries over realtime listeners.

**Switch cost:** Mode B is additive (~1–2 days in M1/M4). Mode A is a rewrite of §4/§5 (~1.5–2 weeks) — decide before Milestone 1, not after M4.

---

## 4. Data model (Prisma sketch)

Store timestamps in **UTC**; derive calendar days in the organisation's timezone.

```prisma
model Organization {          // single row
  id            String   @id @default(cuid())
  name          String
  timezone      String   @default("Asia/Kolkata")
  workdayStart  String   @default("09:00")   // local HH:mm
  workdayEnd    String   @default("18:00")
  graceMinutes  Int      @default(10)
  halfDayHours  Float    @default(4)
  weeklyOff     Int[]    @default([0])       // 0 = Sunday
}

model User {                  // admin/manager logins only
  id           String   @id @default(cuid())
  email        String   @unique
  passwordHash String
  role         Role     @default(ADMIN)      // ADMIN | MANAGER | VIEWER
  active       Boolean  @default(true)
  createdAt    DateTime @default(now())
}

model Department {
  id        String     @id @default(cuid())
  name      String     @unique
  employees Employee[]
}

model Employee {
  id         String    @id @default(cuid())
  empCode    String    @unique        // what the employee types / prints on the card
  name       String
  phone      String?
  email      String?
  photoUrl   String?
  pinHash    String?                  // 4–6 digit fallback PIN
  department Department? @relation(fields: [departmentId], references: [id])
  departmentId String?
  active     Boolean   @default(true)
  joinedAt   DateTime  @default(now())
  cards      Card[]
  punches    Punch[]
  days       AttendanceDay[]
}

model Card {                  // RFID UID ⇄ employee
  id         String   @id @default(cuid())
  uid        String   @unique        // normalized hex/dec string from reader
  employee   Employee @relation(fields: [employeeId], references: [id])
  employeeId String
  active     Boolean  @default(true)
  assignedAt DateTime @default(now())
}

model Device {                // a kiosk installation
  id         String   @id @default(cuid())
  name       String
  location   String?
  deviceKey  String   @unique        // hashed at rest, rotated on revoke
  pairedAt   DateTime?
  revokedAt  DateTime?
  lastSeenAt DateTime?
  punches    Punch[]
}

model Punch {                 // immutable raw event
  id          String    @id @default(cuid())
  clientPunchId String   @unique      // UUID generated on the kiosk → idempotent sync
  employee    Employee  @relation(fields: [employeeId], references: [id])
  employeeId  String
  device      Device?   @relation(fields: [deviceId], references: [id])
  deviceId    String?
  method      PunchMethod             // CARD | PIN | FINGERPRINT | MANUAL
  direction   Direction               // IN | OUT | AUTO (inferred)
  punchedAt   DateTime                // best-known event time (UTC)
  receivedAt  DateTime  @default(now())
  deviceClockSkewSeconds Int @default(0)
  suspect     Boolean   @default(false) // clock skew / offline replay
  createdByUserId String?             // for manual corrections
  @@index([employeeId, punchedAt])
  @@index([receivedAt])
}

model AttendanceDay {         // derived, rebuildable
  id            String   @id @default(cuid())
  employee      Employee @relation(fields: [employeeId], references: [id])
  employeeId    String
  date          DateTime @db.Date
  firstIn       DateTime?
  lastOut       DateTime?
  workedMinutes Int      @default(0)
  lateMinutes   Int      @default(0)
  overtimeMinutes Int    @default(0)
  status        DayStatus @default(ABSENT) // PRESENT | LATE | HALF_DAY | ABSENT | LEAVE | WEEKLY_OFF | HOLIDAY
  isManual      Boolean  @default(false)
  computedAt    DateTime @default(now())
  @@unique([employeeId, date])
}

model Holiday { id String @id @default(cuid())  date DateTime @db.Date  name String @@unique([date]) }

model AuditLog {
  id String @id @default(cuid())
  actorUserId String?
  action String
  entity String
  entityId String
  before Json?
  after Json?
  createdAt DateTime @default(now())
}
```

**Rules encoded in `services/attendance.ts`**
- A punch is `AUTO`-direction unless the previous punch that day was IN and the gap ≤ 16 h → then OUT.
- Punches within **60 s** of the previous punch for the same employee are treated as a repeat scan (ignored), not a second punch.
- `late` = firstIn − workdayStart − graceMinutes, clamped at 0.
- `workedMinutes` = Σ(OUT − IN) pairs, capped at 16 h/day.
- `overtime` = workedMinutes − (workdayEnd − workdayStart), clamped at 0.
- Night shifts that cross midnight are anchored to the **shift start date**; keep this configurable but not exposed in MVP.
- Every rebuild of `AttendanceDay` is idempotent, so a nightly cron can recompute a rolling window (yesterday → today) and repair any drift.

---

## 5. API surface

All endpoints under `/api`. JSON only. Validation with zod (`packages/shared`).

### 5.1 Auth (admin panel)
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/login` | Email + password → httpOnly `SameSite=Strict` session cookie |
| POST | `/auth/logout` | Clear cookie |
| GET | `/auth/me` | Current user + role |

Rate limit: 5 attempts / 15 min / IP+email, then 15-minute lockout. Argon2id hashes.

### 5.2 Kiosk
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/kiosk/pair` | Admin-generated 6-digit code + device name → `deviceKey` (shown once) |
| POST | `/kiosk/punches` | **Batch** array of punches, header `X-Device-Key`; idempotent on `clientPunchId`; returns per-item result (`ACCEPTED`, `DUPLICATE`, `UNKNOWN_CARD`, `INACTIVE_EMPLOYEE`) |
| GET | `/kiosk/lookup?uid=` | Card UID → `{ name, empCode, photoUrl, active }` for the confirmation screen (cached 5 min) |
| POST | `/kiosk/heartbeat` | Updates `lastSeenAt`, returns server time + config |

`deviceKey` is only valid after pairing; revoking a device immediately rejects its batches.

### 5.3 Admin
| Method | Path | Purpose |
| --- | --- | --- |
| CRUD | `/employees` (+ `/:id/cards`, `/:id/pin`, `/:id/photo`) | Employee management |
| CRUD | `/departments`, `/shifts`, `/holidays` | Org config |
| GET/POST | `/devices`, `/devices/:id/revoke`, `/devices/:id/pairing-code` | Kiosk fleet |
| GET | `/attendance?from=&to=&employeeId=&status=` | Day rows |
| POST | `/attendance/manual` | Manual punch/correction (audited) |
| PATCH | `/attendance/:employeeId/:date` | Set status / times manually (audited) |
| GET | `/reports/summary?month=` | Per-employee totals for payroll |
| GET | `/reports/daily?date=` | Who is in/out right now |
| GET | `/exports/attendance.csv?from=&to=` | Payroll-ready CSV |
| GET/PATCH | `/settings` | Organization row |
| CRUD | `/users` | Admin/manager accounts (ADMIN only) |
| GET | `/audit-logs` | Filterable history |

### 5.4 Device ingestion (Phase 7)
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/ingest/zk` | ZKTeco ADMS/HTTP push (`SN`, `table=ATTLOG`, `PIN\tTIME\t...`) — signed by `X-Device-Key` of a `Device` row with `kind = TERMINAL` |
| GET | `/cron/rollup` | Nightly `AttendanceDay` recompute (Vercel Cron, protected by `CRON_SECRET`) |

---

## 6. Kiosk PWA (the Android punching app)

### 6.1 Screens
| # | Screen | Content / behaviour |
| --- | --- | --- |
| 1 | **Idle** | Big clock + date, org name, "Tap your card", connection dot (online / N queued), admin exit affordance (long-press top-left 3 s) |
| 2 | **ID entry** (fallback) | Numeric keypad → Employee ID → PIN pad (6 digits, auto-submit) |
| 3 | **Confirm** (optional, card path) | Photo + name + "IN" or "OUT" + time, auto-submits in 1.5 s (configurable) |
| 4 | **Success** | Large name, direction badge, time, "Welcome / Goodbye", auto-dismiss 4 s, sound + vibration |
| 5 | **Error** | Unknown / inactive card, duplicate scan, device not paired, locked — with *why*, never a raw error |
| 6 | **Pairing** | Shows 6-digit code to type into the admin panel |
| 7 | **Admin exit** | PIN prompt → device settings (sync, revoke, diagnostics) |

Hardware details: keep everything landscape-friendly, minimum 48 px touch targets, no text below 18 px, high contrast for a screen behind glass, and no hover states.

### 6.2 Card input — two implementations behind one interface
```ts
interface CardSource { start(onUid: (uid: string) => void): () => void } // returns stop()
```
1. **Keyboard-wedge (`HidCardSource`)** — default. A cheap USB/BT RFID reader enumerates as a keyboard and types `0123456789\r`. Implement a buffer that flushes on `Enter` or after 120 ms of silence; require ≥ 6 chars; ignore input unless the kiosk is on the Idle/Error screen. **Works on any browser and Android version.**
2. **Web NFC (`NfcCardSource`)** — optional upgrade for devices that support it. `new NDEFReader()`, HTTPS only, Chrome Android only; read `serialNumber` as the UID. Feature-detect and fall back silently.

Normalise UIDs (uppercase hex, strip separators) in **one** shared function so the admin panel and both sources agree.

### 6.3 Offline behaviour (non-negotiable for a punch clock)
- Punch is written to IndexedDB with `clientPunchId = crypto.randomUUID()` and `deviceAt = Date.now()`, then the UI confirms **immediately** ("saved, will sync").
- Background sync loop: `online` event + every 30 s; batches of 50; exponential backoff to 5 min; never drop unacked punches.
- Server returns per-item status; failures marked for retry, permanent failures surfaced in the kiosk diagnostics screen.
- Clock skew: on heartbeat, compare `deviceAt` vs server time. If |skew| > 5 min, set `suspect = true` on queued punches and warn the admin — but **always record both times**; never silently trust the device clock.
- Cap the queue at 5,000 punches (weeks of backlog), then require sync.

### 6.4 PWA & kiosk lockdown
- `vite-plugin-pwa`: precache the app shell (`registerType: 'autoUpdate'`), network-first for API calls, never cache `/api/kiosk/punches` responses.
- Manifest: `display: "fullscreen"`, `orientation: "landscape"`, maskable icons, `theme_color`, `start_url: "/"`. Kiosk app is a **separate** deploy from the admin panel.
- Keep the screen awake with the **Screen Wake Lock API** (re-acquire on `visibilitychange`, as Android revokes it when backgrounded).
- Auto-reload the app daily at 03:00 local time (avoids memory leaks in week-old WebViews).
- Device-side setup guide (write `docs/kiosk-setup.md`): install Chrome → install PWA → enable Android **screen pinning** → disable auto-rotate, notifications, and battery optimisation for Chrome → pair device → verify on Wi-Fi.
- Fallback: **Fully Kiosk Browser** if the device's Chrome is unusable (R3).

---

## 7. Admin panel (web)

### 7.1 Pages
| Route | Page | MVP? |
| --- | --- | --- |
| `/login` | Email/password | ✅ |
| `/` | Dashboard: today's headcount, currently in, late today, punches/hour chart, kiosk health | ✅ |
| `/employees` | Table (search, dept filter, active toggle), bulk CSV import | ✅ |
| `/employees/:id` | Profile, photo, PIN reset, **card assignment**, punch history | ✅ |
| `/attendance` | Day grid (employee × day, month view), inline correction | ✅ |
| `/devices` | Kiosk list, status/last-seen, generate pairing code, revoke | ✅ |
| `/departments` | Simple CRUD | ✅ |
| `/settings` | Org name, timezone, workday, grace, half-day hours, weekly offs | ✅ |
| `/users` | Admins/managers/roles | ✅ |
| `/reports` | Monthly summary, late/absent/overtime; CSV export | ✅ |
| `/holidays` | Holiday calendar | Phase 2 |
| `/audit-logs` | Change history | Phase 2 |
| `/shifts` | Multiple shifts per employee | Phase 2 |
| `/leave` | Leave requests/approvals | Phase 3 |

### 7.2 Behaviour notes
- **Card assignment is the highest-friction real-world task.** Design for it: on the employee page, a "Read card" mode listens for keyboard-wedge input (the admin plugs the same reader into their PC, or types the UID printed on the card). Reuse `packages/shared` UID normalisation. Show an explicit conflict error if the UID is already assigned.
- Live "who's in" view polls `/reports/daily` every 30 s (or SSE later). Do not use websockets in MVP.
- All destructive/backdated actions go through an `AuditLog` write and a confirmation dialog.
- CSV import format documented: `empCode,name,department,phone,email,cardUid`.
- Responsive but desktop-first; tables need sticky headers and virtualisation beyond ~500 employees.
- Empty states, loading skeletons, and `toast` errors everywhere — this is the main "quality feel" work.

### 7.3 Component/stack specifics
- React Router v7 (data router), TanStack Query v5 (cache + retries), `react-hook-form` + zod resolver, `date-fns` + `date-fns-tz`.
- shadcn/ui components copied into `apps/admin/src/components/ui` (not a dependency — avoids upgrade churn).
- Charts: `recharts`.
- Table: TanStack Table.
- No global state library; query cache + URL params are enough for MVP.

---

## 8. Security & compliance

| Concern | Control |
| --- | --- |
| Admin auth | Argon2id password hashes, httpOnly + Secure + SameSite=Strict cookie, 8-hour sessions, rate-limited login, optional TOTP (Phase 2) |
| Roles | `ADMIN` (everything), `MANAGER` (attendance + reports, no settings/users), `VIEWER` (read-only) — enforced server-side per route |
| Kiosk identity | Paired `deviceKey` (random 32 bytes, stored hashed), device-scoped, revocable, rotated on re-pair |
| Punch integrity | Server sets `receivedAt`; device time kept separately; idempotency via `clientPunchId`; per-device rate limit |
| Anti-buddy-punching | Card + optional photo capture at punch (Phase 2), anomaly report (same card on two devices within 2 min), manager review queue |
| Biometrics | **Never store fingerprint images or templates.** The terminal matches locally and sends only its employee identifier. Document this in `docs/privacy.md` |
| PII | Photos and phone numbers are personal data; restrict exports to MANAGER+, log every export in `AuditLog` |
| Transport | HTTPS only; HSTS; no mixed content (required for Web NFC anyway) |
| Secrets | Vercel env vars; never in the repo; `.env` gitignored |
| Backups | Neon PITR + weekly `pg_dump` to object storage (retention 90 days) |
| Data retention | Punch records kept 24 months (configurable); a cron purges older rows after payroll export |

> ⚠️ If you operate in India (DPDP Act), the EU (GDPR), or Illinois (BIPA), biometric attendance has consent and notice requirements. Because the design keeps templates on the terminal, exposure is limited, but you still need written employee consent and a privacy notice.

---

## 9. Deployment (Vercel + Neon)

**Three Vercel projects from one monorepo** (or one project with rewrites — three is simpler):

| Project | Root | Output | Env |
| --- | --- | --- | --- |
| `at-admin` | `apps/admin` | static SPA | `VITE_API_URL` |
| `at-kiosk` | `apps/kiosk` | static SPA + SW | `VITE_API_URL` |
| `at-api` | `apps/api` | serverless function (`api/index.ts` → Express app) | `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CRON_SECRET` |

- **Neon:** use the **pooled** connection string for runtime (`?pgbouncer=true&connection_limit=1`) and the direct string for `prisma migrate deploy`. Serverless + Postgres needs pooling or you will exhaust connections.
- **Migrations:** run `prisma migrate deploy` in the build step (`apps/api/package.json` → `"build": "prisma generate && prisma migrate deploy"`). Keep destructive migrations manual.
- **Cron:** `vercel.json` → `/api/cron/rollup` daily at 00:30 org-local (Hobby has limited cron slots; one job is enough).
- **Health check:** `GET /api/health` → DB ping; add an uptime monitor.
- **Cold starts:** keep the Express app lean, no top-level SDK initialisation, Prisma client instantiated once per lambda.
- **Custom domains + HTTPS:** required for PWA install and Web NFC.
- **Kiosk network:** the device only needs outbound HTTPS. No port forwarding, no VPN.
- **Internet outage:** the kiosk keeps queueing; admin panel is unusable — acceptable, documented.

**Alternative if SQLite is mandatory (R1):** move only `at-api` to Render/Fly with a persistent volume; frontends stay on Vercel.

---

## 10. Milestones

Estimates assume one developer, no design hand-off.

| # | Milestone | Deliverables | Est. |
| --- | --- | --- | --- |
| **M0** | **Hardware & platform spike** | Test target Android device (Chrome version, OTG, wake lock, PWA install). Buy/borrow 1 RFID reader (HID mode) + 3 test cards. Confirm fingerprint route (§R2) and get a quote for a ZKTeco-class terminal. Fill `docs/hardware.md` with the actual models. **Gate: do not build UI until a card tap reaches a dummy endpoint from the real device.** | 2–3 d |
| **M1** | **Monorepo foundation** | pnpm workspaces, TS configs, ESLint/Prettier shared, Tailwind + shadcn in both apps, Express app factory, Prisma schema + first migration, seed script, `/api/health`, login + sessions, Docker Compose Postgres for local dev. Delete Vite boilerplate CSS/assets. | 4–5 d |
| **M2** | **Punch pipeline** | Employee/Card/Device models, UID normalisation + lookup, kiosk pairing flow, batched idempotent `POST /kiosk/punches`, device auth middleware, per-device rate limit, unit tests for dedupe and direction inference. | 4 d |
| **M3** | **Kiosk PWA MVP** | Screens 1/3/4/5/6, HID card source + manual ID/PIN fallback, success/error states, pairing screen, manifest + service worker, install on the real device, `docs/kiosk-setup.md`. | 5 d |
| **M4** | **Admin panel core** | Login, dashboard, employees CRUD + card assignment + CSV import, departments, devices (pair/revoke), settings, users. Audit log writes. | 7–8 d |
| **M5** | **Attendance engine & reports** | Direction inference, repeat-scan suppression, AttendanceDay rollup + nightly cron, month grid with corrections, monthly summary, CSV export. | 5 d |
| **M6** | **Kiosk hardening** | IndexedDB queue + backoff + diagnostics, clock-skew detection, wake lock, daily reload, kiosk lockdown checklist, 72-hour soak test with network drops. | 3–4 d |
| **M7** | **Fingerprint integration** | Whichever option M0 selected: `/ingest/zk` parser + terminal mapping UI, or the Windows Web-SDK bridge. Cross-check that terminal punches and card punches merge into one timeline without duplicates. | 5–8 d |
| **M8** | **Cloud deploy & hardening** | Vercel + Neon, migrations in CI, cron, backups, uptime monitor, load test (2,000 punches/day), security review checklist, operations runbook. | 3 d |

**MVP = M1–M5 (~5–6 weeks).** A usable pilot (M0–M4) lands in about 3–4 weeks.

### Definition of done for the pilot
- [ ] Employee taps a real card on the real device → punch appears in the admin panel within 2 s.
- [ ] Unplug the Wi-Fi for 30 minutes, punch 10 times, reconnect → all 10 punches sync exactly once, with correct device timestamps.
- [ ] Unknown card shows a friendly error and writes nothing.
- [ ] Revoking a device in the admin panel blocks its punches within one batch (≥ 30 s).
- [ ] Admin can add an employee, assign a card, and see them in today's headcount without touching the database.
- [ ] Monthly CSV opens in Excel with correct hours, late minutes and statuses.
- [ ] A second admin cannot read another org's data (single-tenant, but assert the guard exists).
- [ ] `prisma migrate deploy` from a clean database reproduces the whole schema.
- [ ] Restoring a Neon backup into a scratch branch produces an identical dashboard.

---

## 11. Testing strategy

| Layer | Tool | What must be covered |
| --- | --- | --- |
| Unit | Vitest | UID normalisation, direction inference, dedupe window, late/overtime math, timezone day boundaries (DST-free in IST but still test) |
| API integration | Vitest + Supertest + a throwaway Postgres (Docker or Neon branch) | Auth, RBAC, pairing, idempotent batches, revocation, corrections + audit |
| E2E | Playwright | Admin login → create employee → assign card → see attendance; kiosk: simulate keyboard-wedge input (Playwright can type) → success screen |
| Manual | Checklist in `docs/kiosk-setup.md` | Real device: install, pin, offline queue, wake lock, reboot recovery, screen burn-in check |
| Load | k6 (or autocannon) | 50 concurrent devices, 5,000 punches/min burst |

**Deliberately not tested:** the fingerprint terminal firmware (vendor black box) — instead test our parser against captured payload samples in `docs/fixtures/`.

---

## 12. Migration checklist (concrete first PRs)

- [ ] `chore: initialize pnpm workspace` — root `package.json`, `pnpm-workspace.yaml`, shared TS/eslint config, move `apps/kiosk` from the current `src/`.
- [ ] `feat(kiosk): port MainPage to IdleScreen` — keep the live-clock effect, replace the single text input with the card/ID entry state machine, add Tailwind.
- [ ] `chore: remove Vite boilerplate` — delete `src/App.css`, `src/assets/react.svg`, `src/testdb/employee.json`, `public/vite.svg`; rewrite `index.html` (title, `theme-color`, manifest).
- [ ] `feat(api): scaffold express + prisma` — `app.ts`, `server.ts`, `api/index.ts`, `schema.prisma`, `seed.ts`, health route.
- [ ] `feat(firebase): optional adapter` — decide Mode A/B from §3.3; if B, add `firebase-auth` as an Express auth strategy alongside JWT, and Firebase Storage behind the `/employees/:id/photo` upload route.
- [ ] `feat(db): employee/card/device/punch models` + first migration.
- [ ] `feat(kiosk): HID card reader + punch queue`.
- [ ] `feat(admin): login, layout, employees`.
- [ ] `ci: typecheck, lint, test, prisma validate` on PRs; `prisma migrate deploy` on main.
- [ ] `docs: rewrite README, add docs/kiosk-setup.md, docs/hardware.md, docs/privacy.md`.

> The existing `src/testdb/employee.json` is empty — nothing to migrate. Treat `prisma/seed.ts` as its replacement (10 fake employees, 3 cards, 1 kiosk, 2 weeks of punches) so the dashboard is never empty during development.

---

## 13. Open questions (need answers before M4)

1. **Exact hardware.** Which RFID reader and fingerprint terminal? Confirm reader output format (keyboard-wedge vs serial) and card frequency (125 kHz vs 13.56 MHz MIFARE — affects UID length).
2. **How many employees / kiosks?** Drives plan limits and whether the month grid needs virtualisation.
3. **Payroll export format.** Do you need a specific CSV/Excel layout for an existing payroll tool?
4. **Shift model.** Single fixed shift in MVP, or multiple shifts and overnight shifts from day one?
5. **Approval workflow.** Does anyone approve/sign off monthly attendance, or is the CSV final?
6. **Photo capture at punch?** Strong anti-buddy-punching control, but adds camera permissions, storage and privacy work.
7. **Who are the admins?** How many accounts, and do managers need a separate limited view?
8. **Retention & consent.** How long must punch records be kept, and is written employee consent obtainable?
9. **Firebase: which mode?** §3.3 Mode A (Firebase as the whole backend) or Mode B (Firebase for auth + photos only), or none. This must be answered before Milestone 1 because Mode A replaces Postgres.

---

## 14. Post-MVP backlog (explicitly out of scope now)

- Leave requests and approvals, comp-off.
- Multiple shifts, rotation, overtime approval.
- Payroll integration (API/SFTP) instead of CSV.
- Manager mobile app / self-service "my attendance" view.
- Geofenced mobile punch (would undercut the kiosk model — decide deliberately).
- Multi-tenant (one deployment serving several companies).
- Real-time SSE/websocket dashboard.
- Visitor/contractor management.
- WhatsApp/email daily attendance digest.

---

## Appendix A — Environment variables

```bash
# apps/api
DATABASE_URL="postgresql://...neon.tech/attendance?sslmode=require&pgbouncer=true&connection_limit=1"
DIRECT_URL="postgresql://...neon.tech/attendance?sslmode=require"
JWT_SECRET="<32+ random bytes>"
CRON_SECRET="<random>"
ORG_TIMEZONE="Asia/Kolkata"
CORS_ORIGINS="https://at-admin.vercel.app,https://at-kiosk.vercel.app"

# apps/admin, apps/kiosk
VITE_API_URL="https://at-api.vercel.app/api"

# Optional Firebase — omit all six to run without Firebase
VITE_FIREBASE_API_KEY=""
VITE_FIREBASE_AUTH_DOMAIN=""
VITE_FIREBASE_PROJECT_ID=""
VITE_FIREBASE_STORAGE_BUCKET=""
VITE_FIREBASE_MESSAGING_SENDER_ID=""
VITE_FIREBASE_APP_ID=""
VITE_FIREBASE_USE_EMULATORS="false"
VITE_FIREBASE_EMULATOR_HOST="127.0.0.1"
```

## Appendix B — Kiosk punch payload (contract between app and API)

```jsonc
// POST /api/kiosk/punches   header: X-Device-Key
{
  "deviceId": "dev_01H...",
  "punches": [
    {
      "clientPunchId": "8f14e45f-ceea-467f-a8d9-2b1f0f1c9d21",
      "method": "CARD",              // CARD | PIN | FINGERPRINT
      "cardUid": "04A2B3C4D5",       // for method CARD
      "empCode": null,               // for method PIN
      "pin": null,                   // for method PIN (never logged)
      "direction": "AUTO",
      "deviceAt": "2026-12-10T04:12:33.512Z"
    }
  ]
}

// 200 response — one result per item, same order
{
  "results": [
    { "clientPunchId": "8f14e45f-...", "status": "ACCEPTED", "punchId": "p_01H...", "employee": { "name": "Asha R.", "photoUrl": "..." }, "direction": "IN", "punchedAt": "2026-12-10T04:12:31.000Z" }
  ],
  "serverTime": "2026-12-10T04:12:35.001Z",
  "skewSeconds": 2
}
```

## Appendix C — Tech versions to pin

React 19 · Vite 7 · TypeScript 5.7+ · Express 5 · Prisma 6 · Node 20 LTS · Tailwind v4 · TanStack Query v5 · React Router v7 · Vitest 2 · Playwright 1.48+ · pnpm 9
