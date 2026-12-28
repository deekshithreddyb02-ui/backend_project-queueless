# QueueLess — Hospital OP Appointment & Queue Management System

A lean, production-ready **Node.js + Express + MongoDB Atlas** backend for managing hospital outpatient (OP/IP) appointments, live doctor availability schedules, and role-based queues.

## Tech Stack
- **Backend:** Node.js (CommonJS), Express `^4.21.2`
- **Database:** MongoDB Atlas (`dbName: 'queueless'`) via Mongoose `^8.9.5`
- **Auth & Security:** `bcryptjs`, `jsonwebtoken`, CSP/security headers, in-memory login rate limiter, secret-redacted request logging
- **Streams & Files:** `fs`, `Buffer`, `stream.Transform` (CSV export), `fs.createReadStream` (log streaming)
- **Frontend:** Vanilla HTML/CSS/JS served from `public/`
- **CI:** GitHub Actions (`.github/workflows/ci.yml`)

## Roles (3 Clean Roles)
- **Patient (`customer`):** Public registration default. Views doctors/OP clinics, books OP/IP tokens, tracks live wait time & Digital Pass, cancels waiting appointments.
- **Doctor (`doctor`):** Sees only own clinic & availability. Uses one-click **Available / Unavailable** buttons and a **Date & Time-Range Calendar** (auto-updates live status badge & auto-cancels overlapping waiting OPs with patient notifications). Views **Pending Patients** and calendar-filtered **Completed OP** history.
- **Admin (`admin`):** Full control over Analytics Summary, Doctors/OP Clinics CRUD, OP Queue (check-in, call next token, assign doctor, status updates, CSV export), Empty Slots & Walk-In Spot Booking, Doctor Availability, User Roles, and streamed logs.

## Project Structure
```text
├── server.js                              # Express entry point & DB startup
├── package.json                           # start, dev, check scripts
├── .env.example                           # Environment variable template
├── .github/workflows/ci.yml               # GitHub Actions CI pipeline
├── postman/QueueLess.postman_collection.json
├── public/
│   ├── login.html, js/login.js            # Unified email login + Patient-only signup
│   ├── index.html, js/app.js              # Role-based dashboard UI
│   └── css/styles.css                     # Modern responsive UI theme
└── src/
    ├── config/                            # db.js (MongoDB Atlas), seedAdmin.js (auto-seeding)
    ├── models/                            # User, Service, Appointment, Notification
    ├── controllers/                       # auth, user, service, appointment, report
    ├── routes/                            # auth, user, service, appointment, report
    ├── middleware/                        # auth, role, logger, error, securityHeaders, rateLimit
    └── utils/                             # fileLogger.js (async fs + Buffer)
```

## Setup & Scripts
1. `npm install`
2. Copy `.env.example` to `.env` and fill in `MONGO_URI` and `JWT_SECRET` (optional: `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD`).
3. `npm start` (or `npm run dev` with `nodemon`).
4. `npm run check` — runs syntax validation across `server.js`, `src/`, and `public/js/`.

## First-Run Bootstrap & Opt-In Demo Data
Startup initialization (`src/config/seedAdmin.js`) is **non-destructive**: it never changes existing users' roles, reactivates inactive accounts, resets passwords, or adds sample services to a non-empty database.
- **Initial Admin Bootstrap:** Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (plus optional `ADMIN_NAME`, `ADMIN_PHONE`). An admin is created **only** if no admin account exists yet.
- **Demo Data (Opt-In Only):** Set `SEED_DEMO_DATA=true` and `DEMO_PASSWORD=<your-password>` to create missing demo Patient/Doctor accounts and sample OP clinics on an empty database. Leave `SEED_DEMO_DATA=false` (default) in production.

## Key API Routes
- **Health:** `GET /api/health`
- **Auth:** `POST /api/auth/register` (Patient only), `POST /api/auth/login` (email auto-detects role)
- **Users & Availability:** `GET/PUT /api/users/me`, `GET /api/doctors/availability`, `PUT /api/doctors/:id/availability`, `PUT /api/doctors/:id/schedule`, `DELETE /api/doctors/:id/schedule/:entryId`, `GET /api/admin/users`, `PUT /api/admin/users/:id/role`, `DELETE /api/admin/users/:id`
- **Clinics:** `GET /api/services(/:id)`, `POST/PUT/DELETE /api/admin/services(/:id)`
- **Appointments & Queue:** `POST /api/appointments`, `GET /api/appointments/my`, `PUT /api/appointments/:id/cancel`, `GET /api/appointments/:id(/pass)`, `GET /api/doctor/appointments`, `PUT /api/doctor/appointments/:id/status`, `GET /api/staff/queue`, `PUT /api/staff/queue/next`, `PUT /api/staff/appointments/:id/check-in`, `PUT /api/staff/appointments/:id/assign-doctor`, `PUT /api/staff/appointments/:id/status`, `GET /api/admin/slots`, `POST /api/admin/appointments/spot`
- **Reports & Analytics (Admin):** `GET /api/staff/appointments/export` (CSV stream), `GET /api/admin/logs/:type` (log stream), `GET /api/admin/analytics`
