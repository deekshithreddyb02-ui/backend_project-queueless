// Persistent isolated regression tests (no live database connection, zero external test packages).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const mongoose = require('mongoose');

const Appointment = require('../src/models/Appointment');
const Service = require('../src/models/Service');
const User = require('../src/models/User');
const seedDefaultAdmin = require('../src/config/seedAdmin');
const {
  bookAppointment,
  bookSpotAppointment,
  getAvailableSlots,
  updateAppointmentStatus,
  getDoctorAppointments,
} = require('../src/controllers/appointmentController');

const makeRes = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
};

const resetSeedEnv = () => {
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_NAME;
  delete process.env.ADMIN_PHONE;
  delete process.env.SEED_DEMO_DATA;
  delete process.env.DEMO_PASSWORD;
};

const makeSeedDbMock = (initialUsers = [], initialServices = []) => {
  const users = initialUsers.map((u) => ({ ...u }));
  const services = initialServices.map((s) => ({ ...s }));
  let userCreateCalls = 0;
  let serviceInsertCalls = 0;
  let userSaveCalls = 0;

  User.countDocuments = async (filter = {}) =>
    users.filter((u) => Object.entries(filter).every(([k, v]) => u[k] === v)).length;

  User.findOne = (filter = {}) => ({
    select() {
      return this;
    },
    async lean() {
      const found = users.find((u) => Object.entries(filter).every(([k, v]) => u[k] === v));
      if (!found) return null;
      return {
        ...found,
        save: () => {
          userSaveCalls += 1;
          throw new Error('Existing user must never be mutated on startup');
        },
      };
    },
  });

  User.create = async (doc) => {
    userCreateCalls += 1;
    const created = { _id: `u_${users.length}`, ...doc };
    users.push(created);
    return created;
  };

  Service.countDocuments = async () => services.length;
  Service.insertMany = async (docs) => {
    serviceInsertCalls += 1;
    services.push(...docs);
    return docs;
  };

  return {
    users,
    services,
    stats: () => ({ userCreateCalls, serviceInsertCalls, userSaveCalls }),
  };
};

let passed = 0;
const test = async (name, fn) => {
  resetSeedEnv();
  await fn();
  passed += 1;
  console.log(`PASS | ${name}`);
};

(async () => {
  const fakeSvcId = new mongoose.Types.ObjectId().toString();
  const fakeCustId = new mongoose.Types.ObjectId().toString();
  const fakeDocId = new mongoose.Types.ObjectId().toString();
  const fakeApptId = new mongoose.Types.ObjectId().toString();

  // --- A. Stable Tie-Breaker & Bounded Pagination in getDoctorAppointments ---
  const captured = {};
  const tiedRows = [
    { _id: 'a1', appointmentDate: '2099-01-01', tokenNumber: 1 },
    { _id: 'a2', appointmentDate: '2099-01-01', tokenNumber: 1 },
  ];

  await test('getDoctorAppointments uses unique _id tie-breaker for pending sort', async () => {
    Service.find = () => ({ select: async () => [{ _id: fakeSvcId }] });
    Appointment.find = (filter) => {
      captured.filter = filter;
      const chain = {
        populate() { return chain; },
        sort(s) { captured.sort = s; return chain; },
        skip(n) { captured.skip = n; return chain; },
        limit(n) { captured.limit = n; return chain; },
        async lean() { return tiedRows; },
      };
      return chain;
    };
    Appointment.countDocuments = async () => 25;

    const res = makeRes();
    await getDoctorAppointments(
      { user: { role: 'doctor', userId: fakeDocId }, query: { statusGroup: 'pending' } },
      res,
      (e) => { throw e; }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(captured.sort, { appointmentDate: 1, tokenNumber: 1, _id: 1 });
    assert.deepStrictEqual(captured.filter.status, { $in: ['waiting', 'serving'] });
    assert.strictEqual(captured.limit, 50);
    assert.strictEqual(captured.skip, 0);
    assert.strictEqual(res.body.total, 25);
    assert.strictEqual(res.body.hasMore, true);
  });

  await test('getDoctorAppointments uses unique _id tie-breaker for completed sort & clamps bounds', async () => {
    const res = makeRes();
    await getDoctorAppointments(
      { user: { role: 'doctor', userId: fakeDocId }, query: { status: 'completed', limit: '999', offset: '-5' } },
      res,
      (e) => { throw e; }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(captured.sort, { appointmentDate: -1, tokenNumber: 1, _id: 1 });
    assert.strictEqual(captured.limit, 100);
    assert.strictEqual(captured.skip, 0);
  });

  await test('getDoctorAppointments rejects invalid appointmentDate (400)', async () => {
    const res = makeRes();
    await getDoctorAppointments(
      { user: { role: 'doctor', userId: fakeDocId }, query: { appointmentDate: 'bad-date' } },
      res,
      (e) => { throw e; }
    );
    assert.strictEqual(res.statusCode, 400);
  });

  // --- B. Coalesced Doctor Queue Refresh in public/js/app.js (No Drop, No Overlap) ---
  await test('refreshDoctorQueueOnly serializes requests and refreshes latest state without dropping updates', async () => {
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
    const refreshStart = appJs.indexOf('const refreshDoctorQueueOnly = async () =>');
    const refreshEnd = appJs.indexOf('const loadDoctorDashboard = async () =>');
    assert.ok(refreshStart > -1 && refreshEnd > refreshStart, 'Could not locate refreshDoctorQueueOnly block in app.js');
    const snippet = `let doctorQueueInFlight = false;\nlet doctorQueuePendingRefresh = false;\n${appJs.slice(refreshStart, refreshEnd)}`;

    const calls = [];
    let activeCalls = 0;
    let maxConcurrent = 0;
    let releaseFirst;

    const sandbox = {
      state: { token: 'tok', user: { role: 'doctor' }, docCompletedOffset: 0 },
      fetchDoctorQueues: async () => {
        activeCalls += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCalls);
        const capturedOffset = sandbox.state.docCompletedOffset;
        calls.push(capturedOffset);
        if (calls.length === 1) {
          await new Promise((resolve) => { releaseFirst = resolve; });
        }
        activeCalls -= 1;
      },
    };
    vm.createContext(sandbox);
    const { refreshDoctorQueueOnly } = vm.runInContext(`${snippet}\n;({ refreshDoctorQueueOnly })`, sandbox);

    const p1 = refreshDoctorQueueOnly();
    // Simulate user changing pagination offset twice while poll #1 is still in flight.
    sandbox.state.docCompletedOffset = 20;
    const p2 = refreshDoctorQueueOnly();
    sandbox.state.docCompletedOffset = 40;
    const p3 = refreshDoctorQueueOnly();

    assert.strictEqual(maxConcurrent, 1, 'Must never overlap requests');
    releaseFirst();
    await Promise.all([p1, p2, p3]);

    assert.strictEqual(maxConcurrent, 1, 'Requests must remain strictly serialized');
    assert.deepStrictEqual(calls, [0, 40], 'Must follow up with latest requested offset (40) after in-flight request completes');
  });

  // --- C. Shared Valid-Slot & Past-Slot Validation + Status Transitions ---
  Service.findOne = async () => ({ _id: fakeSvcId, doctorId: fakeDocId, isActive: true });
  User.findOne = async () => ({ _id: fakeCustId, isActive: true });

  await test('Shared validation rejects invalid 10-min slot identically on bookAppointment & bookSpotAppointment', async () => {
    const r1 = makeRes();
    await bookAppointment(
      { user: { userId: fakeCustId }, body: { serviceId: fakeSvcId, appointmentDate: '2099-01-01', timeSlot: '09:05 AM' } },
      r1,
      (e) => { throw e; }
    );
    const r2 = makeRes();
    await bookSpotAppointment(
      { body: { customerId: fakeCustId, serviceId: fakeSvcId, appointmentDate: '2099-01-01', timeSlot: '09:05 AM' } },
      r2,
      (e) => { throw e; }
    );
    assert.strictEqual(r1.statusCode, 400);
    assert.strictEqual(r2.statusCode, 400);
    assert.strictEqual(r1.body.message, r2.body.message);
  });

  await test('Shared validation rejects past date identically on bookAppointment & bookSpotAppointment', async () => {
    const r1 = makeRes();
    await bookAppointment(
      { user: { userId: fakeCustId }, body: { serviceId: fakeSvcId, appointmentDate: '2020-01-01', timeSlot: '09:00 AM' } },
      r1,
      (e) => { throw e; }
    );
    const r2 = makeRes();
    await bookSpotAppointment(
      { body: { customerId: fakeCustId, serviceId: fakeSvcId, appointmentDate: '2020-01-01', timeSlot: '09:00 AM' } },
      r2,
      (e) => { throw e; }
    );
    assert.strictEqual(r1.statusCode, 400);
    assert.strictEqual(r2.statusCode, 400);
    assert.strictEqual(r1.body.message, r2.body.message);
  });

  await test('getAvailableSlots enforces Asia/Kolkata past-slot detection', async () => {
    Appointment.find = () => ({ select: async () => [] });
    const pastRes = makeRes();
    await getAvailableSlots({ query: { serviceId: fakeSvcId, appointmentDate: '2020-01-01' } }, pastRes, (e) => { throw e; });
    assert.strictEqual(pastRes.statusCode, 200);
    assert.strictEqual(pastRes.body.timezone, 'Asia/Kolkata');
    assert.strictEqual(pastRes.body.availableCount, 0);
    assert.ok(pastRes.body.slots.every((s) => s.isPast && !s.available));
  });

  await test('updateAppointmentStatus blocks terminal transitions and allows valid ones', async () => {
    for (const [fromStatus, toStatus, expected] of [
      ['cancelled', 'serving', 400],
      ['cancelled', 'completed', 400],
      ['completed', 'no-show', 400],
      ['waiting', 'serving', 200],
      ['serving', 'completed', 200],
    ]) {
      Appointment.findById = async () => ({
        _id: fakeApptId,
        status: fromStatus,
        assignedDoctorId: fakeDocId,
        save: async function () { return this; },
      });
      const res = makeRes();
      await updateAppointmentStatus(
        { params: { id: fakeApptId }, body: { status: toStatus }, user: { role: 'admin', userId: fakeDocId } },
        res,
        (e) => { throw e; }
      );
      assert.strictEqual(res.statusCode, expected);
    }
  });

  // --- D. Non-Destructive Startup Seeding (seedAdmin.js) ---
  await test('Seed: no env vars does nothing on empty DB (no default creds or sample data)', async () => {
    const db = makeSeedDbMock();
    await seedDefaultAdmin();
    assert.strictEqual(db.users.length, 0);
    assert.strictEqual(db.services.length, 0);
    assert.deepStrictEqual(db.stats(), { userCreateCalls: 0, serviceInsertCalls: 0, userSaveCalls: 0 });
  });

  await test('Seed: first-run bootstrap creates 1 admin when env vars set and no admin exists', async () => {
    const db = makeSeedDbMock();
    process.env.ADMIN_EMAIL = 'owner@example.com';
    process.env.ADMIN_PASSWORD = 'StrongTestPassword!1';
    process.env.ADMIN_NAME = 'Clinic Owner';
    await seedDefaultAdmin();
    assert.strictEqual(db.users.length, 1);
    assert.strictEqual(db.users[0].role, 'admin');
    assert.strictEqual(db.users[0].isActive, true);
    assert.notStrictEqual(db.users[0].passwordHash, 'StrongTestPassword!1');
    assert.strictEqual(db.services.length, 0);
  });

  await test('Seed: repeated startup leaves existing inactive admin completely untouched', async () => {
    const db = makeSeedDbMock([
      { _id: 'a1', email: 'owner@example.com', role: 'admin', isActive: false, passwordHash: 'custom-hash' },
    ]);
    process.env.ADMIN_EMAIL = 'owner@example.com';
    process.env.ADMIN_PASSWORD = 'DifferentPassword!2';
    await seedDefaultAdmin();
    await seedDefaultAdmin();
    assert.strictEqual(db.users[0].isActive, false);
    assert.strictEqual(db.users[0].passwordHash, 'custom-hash');
    assert.deepStrictEqual(db.stats(), { userCreateCalls: 0, serviceInsertCalls: 0, userSaveCalls: 0 });
  });

  await test('Seed: existing non-admin matching ADMIN_EMAIL is not promoted', async () => {
    const db = makeSeedDbMock([
      { _id: 'u1', email: 'owner@example.com', role: 'customer', isActive: true, passwordHash: 'keep-me' },
    ]);
    process.env.ADMIN_EMAIL = 'owner@example.com';
    process.env.ADMIN_PASSWORD = 'StrongTestPassword!1';
    await seedDefaultAdmin();
    assert.strictEqual(db.users[0].role, 'customer');
    assert.strictEqual(db.users[0].passwordHash, 'keep-me');
    assert.strictEqual(db.stats().userCreateCalls, 0);
  });

  await test('Seed: opt-in SEED_DEMO_DATA=true with DEMO_PASSWORD seeds missing data once', async () => {
    const db = makeSeedDbMock();
    process.env.SEED_DEMO_DATA = 'true';
    process.env.DEMO_PASSWORD = 'TestDemoPassword!1';
    await seedDefaultAdmin();
    await seedDefaultAdmin();
    assert.strictEqual(db.users.length, 2);
    assert.strictEqual(db.services.length, 2);
    assert.strictEqual(db.stats().userCreateCalls, 2);
    assert.strictEqual(db.stats().serviceInsertCalls, 1);
  });

  await test('Seed: opt-in SEED_DEMO_DATA=true leaves existing modified demo users & services untouched', async () => {
    const db = makeSeedDbMock(
      [
        { _id: 'd1', email: 'doctor@queueless.demo', role: 'customer', isActive: false, passwordHash: 'mod-doc' },
        { _id: 'p1', email: 'patient@queueless.demo', role: 'customer', isActive: false, passwordHash: 'mod-pat' },
      ],
      [{ _id: 's1', serviceName: 'Existing Clinic' }]
    );
    process.env.SEED_DEMO_DATA = 'true';
    process.env.DEMO_PASSWORD = 'AnotherDemoPassword!9';
    await seedDefaultAdmin();
    assert.strictEqual(db.users[0].role, 'customer');
    assert.strictEqual(db.users[0].isActive, false);
    assert.strictEqual(db.users[0].passwordHash, 'mod-doc');
    assert.strictEqual(db.users[1].passwordHash, 'mod-pat');
    assert.strictEqual(db.services.length, 1);
    assert.deepStrictEqual(db.stats(), { userCreateCalls: 0, serviceInsertCalls: 0, userSaveCalls: 0 });
  });

  await test('Seed: SEED_DEMO_DATA=true without DEMO_PASSWORD creates 0 demo users', async () => {
    const db = makeSeedDbMock();
    process.env.SEED_DEMO_DATA = 'true';
    await seedDefaultAdmin();
    assert.strictEqual(db.users.length, 0);
    assert.strictEqual(db.services.length, 2);
  });

  console.log(`\nALL ${passed} REGRESSION TESTS PASSED`);
})();
