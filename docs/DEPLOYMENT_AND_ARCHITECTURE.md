# Vertex Global Tech — Business Management Web Application

**Tagline:** Global Vision. Vertex Precision.  
**Contact:** +91 96645 23986 | connectvertexglobal2209@gmail.com

---

## 1. Architecture Overview

- **Frontend:** Responsive HTML5, CSS3, and ES6+ JavaScript (`src/frontend/`) served via Google Apps Script `HtmlService`.
- **Backend:** Modular Google Apps Script V8 services (`src/backend/00_Config.gs` – `12_ReportsSettingsAndRouter.gs`) with a single unified RPC router (`apiCall`) and `doGet`/`doPost` handlers.
- **Database:** Google Sheets accessed strictly through `Repo` (`02_Repository.gs`), using 37 structured tables, batch reads/writes, `LockService` concurrency protection, `CacheService` read-through caching, and UUID/sequence-based IDs (never row numbers).
- **Document Storage:** Google Drive (`04_DriveService.gs`) with automatic folder hierarchy (`VERTEX_GLOBAL_TECH/01_CLIENTS/CLIENT_XXXXXX/...` and `02_COMPANY_DOCUMENTS` – `08_SYSTEM_EXPORTS`), SHA-256 checksums, and an outbox/retry pipeline (`Pending` → `Processing` → `Uploaded` → `Verified`).

### Google Apps Script Limitations & Scaling Path
- **Real-time Chat:** Google Apps Script does not support native WebSockets. `ChatService` uses efficient configurable polling (`chat_poll_interval_ms`, default `8000` ms) with incremental fetching (`sinceTimestamp`), unread counters, and idempotency keys. For high-volume real-time chat, swap `ChatService` / `Repo` to **Firebase Firestore** or **Cloud Run**.
- **Database Migration:** All business modules call `Repo.*` in `02_Repository.gs`. Migrating from Google Sheets to Firestore or Cloud SQL only requires replacing `02_Repository.gs`.

---

## 2. Deployment Instructions (Google Apps Script)

### Option A: Using `clasp` (Recommended)
1. Install Node.js and `clasp`: `npm install -g @google/clasp`
2. Authenticate: `clasp login`
3. Create a standalone Apps Script project: `clasp create --type webapp --title "Vertex Global Tech"`
4. Copy `.clasp.json.example` to `.clasp.json` and set your `scriptId`.
5. Push source files: `clasp push`

### Option B: Manual Apps Script Editor
1. Open [script.google.com](https://script.google.com) and create a new project.
2. Enable **Show "appsscript.json" manifest file in editor** in Project Settings and paste `src/appsscript.json`.
3. Create each `.gs` file from `src/backend/` and each `.html` file from `src/frontend/` (preserving the `frontend/` prefix in filenames, e.g., `frontend/Index`, `frontend/Styles`, `frontend/AppJS`, `frontend/PublicSiteJS`, `frontend/ClientPortalJS`, `frontend/AdminStaffJS`).

---

## 3. Initial Configuration & Triggers

1. **Script Properties** (Project Settings → Script Properties):
   - `VGT_BOOTSTRAP_ADMIN_PASS`: Set a strong initial password for the Super Admin (`connectvertexglobal2209@gmail.com`) before first run.
   - `VGT_SPREADSHEET_ID` *(optional)*: Existing Google Sheet ID. If omitted, `Repo.getSpreadsheet()` automatically creates `Vertex_Global_Tech_DB` and stores its ID in Script Properties.
   - `VGT_AUTH_PEPPER` *(auto-generated if omitted)*: Server-side password hashing pepper.
2. **Advanced Services:** Ensure **Drive API (v3)** is enabled (already declared in `src/appsscript.json`).
3. **Time-Driven Trigger:** In Apps Script Triggers, add a time-driven trigger (e.g., every 10 minutes) for `runMaintenanceJobs()` to process pending Drive upload retries and clean up expired sessions.
4. **Deploy as Web App:**
   - **Execute as:** `Me` (the deploying Google Workspace account)
   - **Who has access:** `Anyone` (authentication is enforced server-side via `Security.requireAuth` and session tokens).

---

## 4. Local Automated Test Verification

Run the end-to-end backend test suite locally using PowerShell + Microsoft Edge (headless):
```powershell
powershell -ExecutionPolicy Bypass -File tests\gas_mock_and_runner.ps1
```
Tests verify: schema seeding, 11 core services, admin login, client registration & duplicate email/phone prevention, MSA acceptance & PDF generation, cross-client isolation, RBAC enforcement, quotation-to-project automation, task lifecycle, chat isolation & idempotency, Drive outbox failure/retry recovery, invoicing/partial/full payments, support tickets, feedback, reports, system backup, and session revocation.
