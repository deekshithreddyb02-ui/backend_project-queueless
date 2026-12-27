# QueueLess — Hospital OP Appointment, Check-In & Digital Prescription System

Second-year Term 2 **Backend Development Fundamentals** academic project built strictly with **Modules 1–10**: Node.js, Express.js, MongoDB Atlas (Mongoose), built-in SQLite (`node:sqlite`), `bcryptjs`, `jsonwebtoken`, `dotenv`, `fs`, `path`, `Buffer`, and `stream`.

> **Token Allocation:** Restored to `countDocuments() + 1` to match the submitted case study, backed by a unique compound index `(serviceId, appointmentDate, tokenNumber)` and HTTP `409` duplicate-key handling in `errorMiddleware.js`. (`models/QueueCounter.js` is retained unused without dropping any collection.)

See [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) for synthetic demo accounts and step-by-step viva instructions, and [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for verification results.

## Folder Structure
```text
├── server.js                        # Application entry point
├── package.json                     # Dependencies & npm scripts
├── src/
│   ├── config/                      # db.js (MongoDB), sqlite.js (SQLite)
│   ├── models/                      # Mongoose schemas (User, Service, Appointment, Medicine, Prescription, QueueCounter)
│   ├── controllers/                 # Business logic controllers
│   ├── routes/                      # Modular Express routers
│   ├── middleware/                  # auth, role, logger, securityHeaders, error
│   └── utils/                       # fileLogger.js (async fs + Buffer)
├── public/
│   ├── index.html, login.html       # HTML pages
│   ├── css/styles.css               # Stylesheet
│   └── js/app.js, login.js          # Frontend scripts
├── docs/                            # DEMO_GUIDE.md, IMPLEMENTATION_PLAN.md, TASKS.md, TEST_REPORT.md
├── postman/                         # QueueLess.postman_collection.json
├── data/                            # queueless.db (SQLite, gitignored)
├── logs/                            # requests.log & errors.log (gitignored)
└── prescriptions/                   # Generated .txt prescriptions (gitignored)
```

## Setup

1. Install dependencies: `npm install`
2. Configure `.env` (`PORT=5001`, `MONGO_URI`, `JWT_SECRET`) — see `.env.example`.
3. Start server: `npm start` (or `npm run dev` with `nodemon`).
4. Open **http://localhost:5001** (dedicated login page: **http://localhost:5001/login**).

## Syllabus Modules Covered (1–10)

| Module | Topic | Implementation |
|---|---|---|
| 1 | Node.js & Express.js Fundamentals | `server.js`, modular `routes/` & `controllers/`, 404 fallback |
| 2 | SQLite & Relational DB | `config/sqlite.js` (`departments` & `counters`, PK/FK/UNIQUE/CHECK, parameterized queries, `INNER JOIN`) |
| 3 | RESTful APIs & Validation | Manual controller validation, query/path params, HTTP status codes, Postman collection |
| 4 | Authentication & User Management | `authController.js`, `authMiddleware.js`, `bcryptjs`, JWT |
| 5 | Middleware, RBAC & Error Handling | `roleMiddleware.js`, `loggerMiddleware.js` (redacts secrets), `errorMiddleware.js` |
| 6 | File Handling, Async & Buffers | `utils/fileLogger.js` + `prescriptionController.js` (`fs/promises`, `Buffer`, safe filenames) |
| 7 | Streams & Data Processing | `reportController.js` (CSV `Transform` stream + log stream) + prescription `.txt` download stream |
| 8 | MongoDB & Mongoose Integration | `config/db.js`, `models/User.js`, `Service.js`, `Appointment.js`, `Medicine.js`, `Prescription.js`, `QueueCounter.js` |
| 9 | MongoDB CRUD & Query APIs | `search_q`, `department`, `status`, `visitType`, `order_by`, `order`, `limit`, `offset` |
| 10 | Secure MongoDB APIs & Integration | Protected CRUD combining JWT, `bcryptjs`, RBAC (5 roles), ownership checks, file/stream ops |

## Roles
- `customer` — Patient (public registration default; books OP/IP, views pass, tracks queue, views/downloads prescriptions)
- `staff` — Receptionist (checks in patients by Appointment ID, manages OP queue, calls next checked-in patient, exports CSV)
- `doctor` — Doctor (views assigned appointments, writes/issues digital prescriptions, completes consultations)
- `pharmacist` — Pharmacist (verifies issued prescriptions by ID, checks stock, dispenses medicines safely)
- `admin` — Administrator (manages users & roles, doctors/OP clinics, medicines, SQLite departments/counters, logs)

## Original Case Study vs Hospital Extension
- **Original Case Study:** Auth (`register`/`login`), User profile CRUD, Service CRUD & queries, Appointment booking/cancellation, Staff queue & status updates, Postman collection.
- **Hospital Check-In & Digital Prescription Extension:** Roles `doctor` & `pharmacist`, `Appointment.isCheckedIn` / `checkInTime`, `Service.doctorId`, `PUT /api/staff/appointments/:id/check-in`, `GET /api/appointments/:id/pass`, `Medicine` inventory, `Prescription` CRUD + `.txt` streaming download + pharmacist dispensing, SQLite `departments`/`counters`, file logging & CSV streaming.

## Postman Collection
Import `postman/QueueLess.postman_collection.json` (`baseUrl` set to `http://localhost:5001`).
