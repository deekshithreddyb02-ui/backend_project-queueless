# QueueLess — Academic Task Checklist (Modules 1–10)

## Baseline & Stabilization
- [x] Verify MongoDB Atlas & SQLite connectivity
- [x] Retain existing auth, RBAC, doctors/services, appointments, queue, medicine inventory, SQLite `departments`/`counters`, file logging, CSV streaming
- [x] Restore `countDocuments() + 1` token allocation matching the case study (retaining unique compound index & `11000` error handling)
- [x] Delete the 8 approved orphaned `@demo.local` / `Demo` records from `task-330`
- [x] Add `securityHeadersMiddleware.js` and query redaction in `loggerMiddleware.js`

## Roles & Digital Check-In
- [x] Add `doctor` and `pharmacist` roles to `models/User.js`
- [x] Add `PUT /api/admin/users/:id/role` for admin role provisioning
- [x] Add optional `doctorId` reference to `models/Service.js`
- [x] Add `isCheckedIn` & `checkInTime` to `models/Appointment.js`
- [x] Add `GET /api/appointments/:id/pass` (readable derived `patientId`, no QR package)
- [x] Add `PUT /api/staff/appointments/:id/check-in` with duplicate check-in (`409`) and cancelled/completed guard
- [x] Require `isCheckedIn: true` in `callNextToken`

## Digital Prescription & Pharmacy
- [x] Create `models/Prescription.js`, `controllers/prescriptionController.js`, `routes/prescriptionRoutes.js`
- [x] Implement draft CRUD, `issue` endpoint, and immutability after issuance
- [x] Implement `GET /api/prescriptions/:id/download` using `fs/promises`, `Buffer`, and `fs.createReadStream().pipe(res)`
- [x] Implement `PUT /api/pharmacist/prescriptions/:id/dispense` with stock checks and duplicate dispense guard

## Frontend Dashboards & Documentation
- [x] Patient pass modal & My Prescriptions view (with Print + `.txt` download)
- [x] Receptionist Check-In form & Check In button in OP Queue
- [x] Doctor Dashboard (assigned appointments, write/issue/delete draft prescription, complete consultation)
- [x] Pharmacy Dashboard (verify prescription by ID, dispense medicines)
- [x] Admin role selector in User Accounts table
- [x] Update `README.md`, `TASKS.md`, `DEMO_GUIDE.md`, and `TEST_REPORT.md`
- [x] Seed synthetic academic demo accounts (5 roles), clinics, medicines, and SQLite departments/counters
- [x] Final 30/30 regression verification passed on `countDocuments() + 1` build (`task-408`)
