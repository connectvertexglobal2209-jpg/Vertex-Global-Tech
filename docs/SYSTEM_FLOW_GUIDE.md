# Vertex Global Tech — Complete System Flow Guide

This guide explains the exact step-by-step flow of how the **Vertex Global Tech** platform works from first visit to project delivery, billing, and automated follow-ups.

---

## End-to-End Flow Diagram

```mermaid
flowchart TD
    A["Visitor Opens Public Site"] --> B["Choose Language (EN / HI / GU)"]
    B --> C["Browse Services, Pricing & Catalog"]
    C --> D["One-Time Client Registration"]
    D --> E["Email OTP Verification"]
    E --> F["Sign Master Service Agreement (Branded PDF)"]
    F --> G["Client Portal Unlocked (Permanent Client ID)"]
    G --> H["Submit New Service Inquiry + Add-Ons + Live Total"]
    H --> I["Admin Reviews & Sends Branded Quotation PDF"]
    I --> J["Client Approves Quote"]
    J --> K["Auto Payment Terms Applied (100% / 50% Advance)"]
    K --> L["Branded Invoice PDF Issued + Email Notification"]
    L --> M["Project, Milestones, Tasks & Live Chat Launched"]
    M --> N["Meetings (Mon-Sat 7-10 AM / 7-11 PM IST)"]
    M --> O["Support Tickets, Feedback & Document Vault"]
    O --> P["Daily Auto Maintenance: Reminders & Backups"]
```

---

## Step-by-Step System Flow

### 1. Public Website & Navigation
- **Pages**: Home, About, Services, Catalog, Pricing, Contact, Privacy Policy, Terms & Conditions, Login, and Register.
- **Language Switcher**: Instant translation across **English (`en`)**, **Hindi (`hi`)**, and **Gujarati (`gu`)** powered by `I18nJS.html`.
- **Mobile Experience**: Hardened hamburger menu toggle, scrollable drawer, enlarged touch targets (`.btn-icon`), and a floating **WhatsApp button** (`+91 96645 23986`).
- **Share Preview**: Open Graph tags (`og-share.jpg`, 1200×630) for clean previews on WhatsApp and social media.

### 2. One-Time Client Onboarding
1. Client registers once with business details and optional **Brand Logo**.
2. System creates a permanent **Client ID** (e.g., `VGT-XXXX`) and auto-creates organized folders in **Google Drive**.
3. Client verifies their **6-digit Email OTP**.
4. Client signs the **Master Service Agreement v1.0** (includes branded **Vertex Global Tech** logo header) once on the signature pad.
5. Every future inquiry, quotation, invoice, and project auto-links to this Client ID and signed agreement.

### 3. Services, Official Pricing & Dynamic Add-Ons
When a client opens **New Service Inquiry**:
1. Selects a **Service** (e.g., Website, App, UI/UX, ERP, Social Media, Meta Ads, Google Ads, Marketplace, WhatsApp API, SEO/AEO/GEO).
2. Selects a **Plan** (official plans loaded from `02_Repository.gs`).
3. Checks any optional **Add-Ons** (dynamically loaded per service).
4. Sees the **Estimated Total** update instantaneously.
5. Submits the inquiry — selected Add-Ons and total are automatically attached to the inquiry for the Admin.

#### Official Services & Plans Configured
| Service | Plans |
| :--- | :--- |
| **SEO, AEO & GEO** | India (`₹30,000/yr`), International (`₹40,000/yr`) |
| **WhatsApp API & Automation** | Starter (`₹3,999/mo`), Growth (`₹6,999/mo`), Premium (`₹9,999/mo`) |
| **Meta Ads** | Management Only (`₹2,000/mo`), All-Inclusive (`₹8,000/mo`) |
| **Google Ads** | Starter (`₹17,000/mo`), Growth (`₹25,000/mo`), Pro Scaling (`₹45,000/mo`) + 15-Day Trials (`₹10k`, `₹15k`, `₹25k`) |
| **Social Media Management** | IG+FB (`₹8,000/mo`), Multi-Platform (`₹10,000/mo`), Daily Posting (`₹16,000–₹20,000/mo`) + Automation Add-Ons (`₹1,000`, `₹3,000`) |
| **Application Development** | Basic (`₹70k–₹90k`), Standard (`₹1L–₹1.4L`), Professional (`₹1.6L–₹2.2L`) + 6 Add-Ons |
| **UI/UX Development** | App & Website (Basic, Standard, Professional) + 14 Add-Ons |
| **Marketplace Management** | 12 individual platforms + 5 combo packages + Add-Ons |

### 4. Quotations, Payment Terms & Branded Invoices
1. Admin reviews the inquiry and generates a **Quotation PDF** (branded with logo header, tagline, contact details).
2. Client receives an email + in-app notification and approves the quotation.
3. **Automatic Payment Terms** (`07_CatalogAndSalesService.gs`):
   - **100% Advance Before Commencement**: SEO/AEO/GEO, Social Media Management, Meta Ads, Google Ads.
   - **50% Advance / 50% On Completion**: Engineering & project services (Website, App, UI/UX, ERP, etc.).
4. System generates a **Branded Invoice PDF** (`10_FinanceService.gs`) with logo header, GSTIN fields, due date, and payment terms, saved straight to the client's Google Drive folder.

### 5. Meeting Scheduling Rules
- Available **Monday – Saturday** only (Sundays blocked).
- Allowed IST time windows:
  - **Morning**: `7:00 AM – 10:00 AM`
  - **Evening**: `7:00 PM – 11:00 PM`
- Out-of-window bookings are rejected immediately with a clear toast showing valid timings.

### 6. Project Delivery, Chat & Notifications
- Approved quotes launch **Projects**, **Milestones**, and **Tasks**.
- Built-in **Client–Admin Chat** and **Internal Staff Chat**.
- **Support Tickets**, **Feedback**, and **Document Vault** inside the portal.
- Every major event triggers **both** an in-app notification **and** an email via `MailApp.sendEmail` (`11_SupportFeedbackNotifyService.gs`).

### 7. Security, Backups & Daily Automation
- **Security**: Hashed session tokens, RBAC permissions, HTML escaping (`App.esc`), `referrer` & `X-Content-Type-Options: nosniff` meta headers, audit logs.
- **Daily Time-Driven Trigger** (`12_ReportsSettingsAndRouter.gs`):
  - Sends pending/overdue **payment reminders**.
  - Retries queued **Google Drive uploads**.
  - Cleans up **expired sessions**.
- **One-Click Backup**: Admin can trigger `system.backup` anytime to save a timestamped JSON snapshot to Google Drive.
