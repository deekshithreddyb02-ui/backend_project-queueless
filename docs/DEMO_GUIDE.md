# QueueLess — Academic Demonstration Guide (Term 2 BDF)

**Tagline:** Scan. Consult. Collect. No unnecessary queues.
**Course:** Backend Development Fundamentals (Year II, Term II) — Modules 1–10

## 1. Project Overview
QueueLess solves two real-world hospital outpatient (OP) problems using a syllabus-aligned Node.js/Express backend:
1. **Long physical queues** — online OP/IP booking from home, digital appointment pass verification at reception check-in, and virtual queue tracking with estimated wait times.
2. **Unreadable handwritten prescriptions** — structured digital prescriptions created by doctors, downloadable as streamed `.txt` files (Modules 6 & 7), and verified/dispensed by pharmacists with stock checks.

## 2. Technology Stack (No Extra Packages)
- **Runtime & Framework:** Node.js (`v26.14.0`), Express.js (`4.21.2`)
- **Databases:** MongoDB Atlas (Mongoose `8.9.5`) + built-in SQLite (`node:sqlite`, `data/queueless.db`)
- **Auth & Config:** `bcryptjs`, `jsonwebtoken`, `dotenv`
- **Node Built-ins:** `fs`, `fs/promises`, `path`, `Buffer`, `stream` (`Transform`, `createReadStream`)
- **Dev & Testing:** `nodemon`, Postman (`postman/QueueLess.postman_collection.json`)
- **Frontend:** HTML, CSS, Vanilla JavaScript (`public/`)

## 3. Starting the Server Locally
```bash
npm install
# Configure .env (PORT=5001, MONGO_URI, JWT_SECRET) — see .env.example
npm start
```
- **App URL:** http://localhost:5001
- **Login Page:** http://localhost:5001/login
- **Health Check:** http://localhost:5001/api/health

## 4. Synthetic Academic Demonstration Accounts
Created via `POST /api/auth/register` with role updates for non-patient roles (synthetic data only; do not use real credentials):

| Role | Email | Demo Password | Purpose |
|---|---|---|---|
| **Patient (`customer`)** | `patient@queueless.demo` | `DemoPass@123` | Book OP/IP, view digital pass, track wait time, view/download prescriptions |
| **Receptionist (`staff`)** | `reception@queueless.demo` | `DemoPass@123` | Check in patients by Appointment ID, manage queue, call next checked-in token, export CSV |
| **Doctor (`doctor`)** | `doctor@queueless.demo` | `DemoPass@123` | View assigned appointments, write/issue digital prescriptions, complete consultation |
| **Pharmacist (`pharmacist`)** | `pharmacist@queueless.demo` | `DemoPass@123` | Verify issued prescription by ID, check stock, dispense medicines |
| **Admin (`admin`)** | `admin@queueless.demo` | `DemoPass@123` | Manage users/roles, doctors/OP clinics, medicines, SQLite departments/counters, logs |

## 5. Step-by-Step Viva Demonstration (Browser)
1. **Patient Login** (`/login` → `patient@queueless.demo`):
   - Browse **Doctors / OP** (specifications, specialization, room, avg wait time).
   - Browse **Medical** (available medicines, dosage, price, stock).
   - Click **Book OP Token** → choose OP/IP, date, time slot → note token number.
   - Open **My OP Bookings** → click **View Pass** and copy the **Appointment ID**.
2. **Receptionist Login** (`reception@queueless.demo`):
   - Open **OP Queue** → paste Appointment ID into **Patient Check-In** → click **Check In Patient**.
   - Confirm duplicate check-in returns `409 Conflict`.
   - Click **Call Next Token** → patient status moves to `serving`.
   - Click **Export CSV** to demonstrate Module 7 streaming.
3. **Doctor Login** (`doctor@queueless.demo`):
   - Open **Doctor** tab → click **Write Rx** on the serving appointment.
   - Enter diagnosis, select a medicine from the catalog, save **Draft**, then click **Issue**.
   - Click **Complete** on the appointment.
4. **Patient View & Download** (`patient@queueless.demo`):
   - Open **My OP Bookings** → scroll to **My Prescriptions** → copy the **Prescription ID**, click **Download (.txt)** (Modules 6 & 7 stream), and **Print**.
5. **Pharmacist Login** (`pharmacist@queueless.demo`):
   - Open **Pharmacy** tab → paste **Prescription ID** → click **Verify Prescription**.
   - Click **Dispense Medicines** → stock decrements safely and status becomes `dispensed`.
6. **Admin Login** (`admin@queueless.demo`):
   - Open **Admin** tab → view **Empty Time Slots**, test **Walk-In Spot OP**, manage doctors/medicines, and update user roles.

## 6. Postman Demonstration
Import `postman/QueueLess.postman_collection.json` (`baseUrl` = `http://localhost:5001`). It contains 10 folders matching every module and endpoint (Authentication, User Management, Doctor and Service Management, Appointment Management, Hospital Check-In, Queue Management, Digital Prescription, Pharmacy and Medicine Inventory, SQLite Operations, File Handling and Streams).

## 7. Known Academic Limitations
- **Token allocation:** Uses `countDocuments() + 1` as specified in the case study. Under simultaneous requests, two bookings can read the same count; MongoDB's unique compound index on `(serviceId, appointmentDate, tokenNumber)` rejects duplicates with HTTP `409`.
- **Stateless JWT:** Deactivating a user blocks future logins, while already-issued JWTs remain valid until expiry (`1d`).
- **Prescription dispensing:** Whole-prescription academic dispensing without batch/expiry tracking or partial dispensing.
- **No external services:** No real SMS, email, payment gateway, QR scanner, PDF library, or biometric/ABHA integrations.
