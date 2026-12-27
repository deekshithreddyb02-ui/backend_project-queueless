# QueueLess 2.0 — Implementation Plan

> **Tagline:** Scan. Consult. Collect. No unnecessary queues.
> **Core Concept:** One Patient ID, One Digital Appointment Pass, One Connected Hospital Journey.

## 1. Current Architecture Summary (Baseline Inspection)
- **Runtime:** Node.js `v26.14.0`, Express `4.21.2`, CommonJS modules
- **Primary DB:** MongoDB Atlas via Mongoose `8.9.5` (`User`, `Service`, `Appointment`, `Medicine`)
- **Relational DB (Module 2):** Built-in `node:sqlite` (`data/queueless.db`: `departments`, `counters` with PK/FK/CHECK constraints and `INNER JOIN`)
- **Auth & Security:** `bcryptjs`, `jsonwebtoken` (1-day stateless JWT), `roleMiddleware`, `dotenv`
- **File & Streams (Modules 6 & 7):** `utils/fileLogger.js` (`fs` + `Buffer` → `logs/requests.log`, `logs/errors.log`), `reportController.js` (Mongoose cursor → `Transform` CSV stream, `fs.createReadStream` log viewer)
- **Frontend:** Vanilla HTML/CSS/JS served from `public/` (`/`, `/login`)
- **Git Status:** Not a Git repository (left unchanged pending user approval)

## 2. Verified Issues Addressed in Phase 1
1. **Concurrent Token Race Condition:** Replaced `countDocuments() + 1` in `bookAppointment` and `bookSpotAppointment` with atomic `QueueCounter` (`findOneAndUpdate` + `$inc` + `upsert: true`).
2. **Concurrent `callNextToken` Double-Assignment:** Replaced `findOne()` + `.save()` with atomic `findOneAndUpdate({ status: 'waiting' }, { $set: { status: 'serving' } }, { sort: { tokenNumber: 1 }, new: true })`.
3. **Database Uniqueness Enforcement:** Added unique compound index `{ serviceId: 1, appointmentDate: 1, tokenNumber: 1 }` on `Appointment`.
4. **Query Filter Validation:** Validated `status` query filters against allowed enums and `role` against `['customer', 'staff', 'admin']`.
5. **Request Log Redaction:** Redacted sensitive query keys (`token`, `password`, `secret`, `qr`, `code`) in `loggerMiddleware.js`.
6. **Security Headers:** Added lightweight zero-dependency `securityHeadersMiddleware.js` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `X-Permitted-Cross-Domain-Policies`, `removeHeader('X-Powered-By')`).
7. **MongoDB Timeout Config:** Added `serverSelectionTimeoutMS: 10000` in `config/db.js` for clean failure handling.

## 3. Authoritative Database Boundaries
| Data Domain | Authoritative DB |
|---|---|
| Users, Patients, Doctors, Services, Appointments, Visits, CheckInPasses, QueueCounters, Consultations, Prescriptions, Pharmacy, Labs, Billing, Notifications, AuditLogs | **MongoDB Atlas (Mongoose)** |
| Physical hospital department & counter master mapping (Module 2 relational demo) | **SQLite (`node:sqlite`)** |
| Request & error operational logs (Modules 6 & 7) | **Filesystem (`logs/*.log`)** |

## 4. Proposed Folder Expansion (Phases 2–8)
- `models/`: Add `QueueCounter.js` (Phase 1), `HospitalVisit.js`, `CheckInPass.js`, `Consultation.js`, `Prescription.js`, `PrescriptionVersion.js`, `MedicineBatch.js`, `DispensingRecord.js`, `LabTest.js`, `LabReport.js`, `Invoice.js`, `Payment.js`, `Notification.js`, `AuditLog.js`
- `controllers/` & `routes/`: Add `checkInController.js`, `consultationController.js`, `prescriptionController.js`, `pharmacyController.js`, `labController.js`, `billingController.js`, `notificationController.js`, `analyticsController.js`
- `middleware/`: Add `securityHeadersMiddleware.js` (Phase 1), `rateLimitMiddleware.js` (lightweight in-memory), `auditMiddleware.js`
- `public/`: Add dedicated pages for `checkin.html`, `queue-display.html`, `doctor.html`, `pharmacy.html`, `lab.html`, `billing.html`, `analytics.html`

## 5. Phase-Wise Roadmap & Acceptance Criteria

| Phase | Scope | Acceptance Criteria |
|---|---|---|
| **Phase 1 — Audit & Stabilization** | Atomic `QueueCounter`, atomic `callNextToken`, compound index, query validation, security headers, log redaction | Concurrent booking test produces unique sequential tokens; concurrent `callNextToken` never double-assigns; regression suite passes |
| **Phase 2 — Digital Hospital Entry** | Unique `patientId`, `HospitalVisit`, `CheckInPass` (opaque QR token, expiry, replay protection), Reception check-in API & UI | Booking issues pass; check-in marks arrival once; replay/expired/cancelled QR returns 4xx |
| **Phase 3 — Smart Queue** | SSE/polling live updates, doctor availability, public waiting-room display (no PII), missed/reschedule/priority, in-app notifications | Public display shows only tokens/rooms; live updates reflect status changes |
| **Phase 4 — Doctor & Digital Prescription** | Doctor role, consultation notes/vitals, structured `Prescription` + immutable `PrescriptionVersion` amendments, verification QR, printable PDF view | Only doctors can issue prescriptions; amendments create new version; verification distinguishes valid/superseded/cancelled |
| **Phase 5 — Connected Pharmacy** | Pharmacist role, `MedicineBatch` (batch/expiry/reorder), safe atomic stock decrement, partial dispensing, collection pass | Negative stock prevented; expired batches blocked; partial dispensing recorded |
| **Phase 6 — Complete Hospital Journey** | Electronic Medical Records, Lab tests & reports, Billing/Invoices/Simulated payments, end-to-end journey summary | Full Book → Check-In → Wait → Consult → Prescribe → Dispense → Bill → Complete flow connected to one `HospitalVisit` |
| **Phase 7 — UI/UX & Analytics** | White/navy/teal responsive redesign, role dashboards, visual journey tracker, real DB-driven analytics & CSV export | Zero hardcoded metrics; date-range filtering works; keyboard & mobile accessible |
| **Phase 8 — Testing & Deployment** | Concurrency, security, regression tests, `API_DOCUMENTATION.md`, `SECURITY.md`, `DEPLOYMENT.md`, updated Postman collection | All tests pass; Ubuntu deployment guide complete |

## 6. Dependencies Policy
- **Phase 1:** Zero new packages (uses existing `express`, `mongoose`, `bcryptjs`, `jsonwebtoken`, `dotenv`, and Node built-ins).
- **Future Phases (ask approval before installing):** Optional lightweight QR generator (e.g., `qrcode`) if server-side PNG/SVG QR generation is desired over pure client-side JS, and PDF library (e.g., `pdfkit`) if server-side binary PDF download is desired over print-ready HTML/CSS PDF.
