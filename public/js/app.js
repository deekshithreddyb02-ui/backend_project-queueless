let parsedUser = null;
try {
  parsedUser = JSON.parse(localStorage.getItem('ql_user') || 'null');
} catch {
  localStorage.removeItem('ql_user');
}

const state = {
  token: localStorage.getItem('ql_token') || '',
  user: parsedUser,
  services: [],
  doctors: [],
  doctorCompletedAppts: [],
  docPageSize: 20,
  docPendingOffset: 0,
  docCompletedOffset: 0,
  svcOffset: 0,
  svcLimit: 6,
};

const $ = (id) => document.getElementById(id);

const esc = (str) =>
  String(str ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));

let toastTimer;
const showToast = (msg, type = 'info') => {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4000);
};

const api = async (path, options = {}) => {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && state.token && !path.startsWith('/api/auth/')) {
    logout();
  }

  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
};

const setSession = (token, user) => {
  state.token = token;
  state.user = user;
  localStorage.setItem('ql_token', token);
  localStorage.setItem('ql_user', JSON.stringify(user));
  updateAuthUI();
};

const logout = () => {
  state.token = '';
  state.user = null;
  localStorage.removeItem('ql_token');
  localStorage.removeItem('ql_user');
  window.location.replace('/login');
};

const updateAuthUI = () => {
  const loggedIn = Boolean(state.token && state.user);
  $('openAuthBtn').classList.toggle('hidden', loggedIn);
  $('logoutBtn').classList.toggle('hidden', !loggedIn);
  $('userBadge').classList.toggle('hidden', !loggedIn);

  document.body.classList.remove('role-customer', 'role-doctor', 'role-admin');
  if (loggedIn) {
    const roleLabel = {
      customer: 'Patient',
      doctor: 'Doctor',
      admin: 'Admin',
    }[state.user.role] || state.user.role;
    $('userBadge').textContent = `${state.user.name} · ${roleLabel}`;
    document.body.classList.add(`role-${state.user.role}`);
  }

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const reqAuth = btn.dataset.auth === 'true';
    const roles = btn.dataset.roles ? btn.dataset.roles.split(',') : null;
    if (reqAuth) {
      btn.classList.toggle('hidden', !loggedIn);
    } else if (roles) {
      btn.classList.toggle('hidden', !(loggedIn && roles.includes(state.user.role)));
    }
  });
};

const switchTab = (tab) => {
  document.querySelectorAll('.nav-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === tab)
  );
  document.querySelectorAll('.tab-panel').forEach((p) =>
    p.classList.toggle('hidden', p.id !== `tab-${tab}`)
  );

  if (tab === 'services') loadServices();
  if (tab === 'appointments') {
    loadMyAppointments();
  }
  if (tab === 'queue') {
    loadDoctorsAvailability();
    loadStaffQueue();
  }
  if (tab === 'doctor') loadDoctorDashboard();
  if (tab === 'admin') {
    loadAdminAnalytics();
    loadDoctorsAvailability();
    loadAdminServices();
    loadAdminUsers();
  }
  if (tab === 'profile') loadProfile();
};

// Services (Public)
const loadServices = async () => {
  const params = new URLSearchParams({
    limit: String(state.svcLimit),
    offset: String(state.svcOffset),
    order_by: $('svcOrderBy').value,
    order: $('svcOrder').value,
  });
  if ($('svcSearch').value.trim()) params.set('search_q', $('svcSearch').value.trim());
  if ($('svcDepartment').value.trim()) params.set('department', $('svcDepartment').value.trim());

  try {
    const data = await api(`/api/services?${params.toString()}`);
    let services = data.services || [];
    let total = data.total || 0;
    // Hide other doctors when logged in as a doctor (show only own clinic/OP).
    if (state.user && state.user.role === 'doctor') {
      services = services.filter(
        (s) => String(s.doctorId?._id || s.doctorId || '') === String(state.user.id)
      );
      total = services.length;
    }
    state.services = services;
    renderServices(state.services, total);
    populateServiceSelect(state.services);
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const populateServiceSelect = (services) => {
  const select = $('queueServiceId');
  const current = select.value;
  select.innerHTML =
    '<option value="">All Doctors / Clinics</option>' +
    services.map((s) => `<option value="${esc(s._id)}">${esc(s.serviceName)}</option>`).join('');
  select.value = current;

  const slotSelect = $('slotServiceId');
  if (slotSelect) {
    const slotCurrent = slotSelect.value;
    slotSelect.innerHTML =
      '<option value="">Select Doctor / OP</option>' +
      services.map((s) => `<option value="${esc(s._id)}">${esc(s.serviceName)} (${esc(s.department)})</option>`).join('');
    slotSelect.value = slotCurrent;
  }
};

const APP_TIMEZONE = 'Asia/Kolkata';
const getAppToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
};

const VALID_STATUS_TRANSITIONS = {
  waiting: ['serving', 'completed', 'no-show'],
  serving: ['completed', 'no-show'],
  completed: [],
  cancelled: [],
  'no-show': [],
};

const loadBookModalSlots = async () => {
  const serviceId = $('bookServiceId').value;
  const appointmentDate = $('bookDate').value;
  const select = $('bookTimeSlot');
  if (!serviceId || !appointmentDate || !select) return;
  select.innerHTML = '<option value="">Loading 10-min slots...</option>';
  try {
    const data = await api(
      `/api/appointments/slots?serviceId=${encodeURIComponent(serviceId)}&appointmentDate=${encodeURIComponent(appointmentDate)}`
    );
    const slots = data.slots || [];
    select.innerHTML = slots
      .map((s) => {
        const suffix = s.available ? ' (10 min · Available)' : s.isPast ? ' (Past)' : ' (Reserved)';
        return `<option value="${esc(s.timeSlot)}" ${s.available ? '' : 'disabled'}>${esc(s.timeSlot)}${suffix}</option>`;
      })
      .join('');
    const firstOpen = slots.find((s) => s.available);
    select.value = firstOpen ? firstOpen.timeSlot : '';
  } catch (err) {
    select.innerHTML = '<option value="">Failed to load slots</option>';
    showToast(err.message, 'error');
  }
};

const renderServices = (services, total) => {
  const grid = $('servicesGrid');
  if (!services.length) {
    grid.innerHTML = '<div class="card"><p class="muted">No active doctors or OP clinics found.</p></div>';
    $('servicesPager').innerHTML = '';
    return;
  }

  const canBook = !state.user || state.user.role === 'customer';
  grid.innerHTML = services
    .map(
      (s) => `
      <div class="card">
        <h3>${esc(s.serviceName)}</h3>
        <div class="meta-row">
          <span class="pill">${esc(s.department)}</span>
          <span class="pill">${esc(s.estimatedTimeMinutes)} min est.</span>
        </div>
        <p class="muted" style="margin-bottom:0.4rem;"><strong>Specifications:</strong> ${esc(s.description)}</p>
        <p style="font-size:0.84rem;"><strong>Specialization:</strong> ${esc(s.department)} · <strong>Room:</strong> ${esc(s.officeLocation)}</p>
        ${
          canBook
            ? `<button class="btn btn-primary btn-sm" style="margin-top:0.85rem;" data-book-id="${esc(s._id)}" data-book-name="${esc(s.serviceName)}">Book OP Token</button>`
            : ''
        }
      </div>`
    )
    .join('');

  grid.querySelectorAll('[data-book-id]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!state.token) {
        window.location.href = '/login';
        return;
      }
      $('bookServiceId').value = btn.dataset.bookId;
      $('bookServiceInfo').textContent = `Doctor / OP: ${btn.dataset.bookName}`;
      const today = getAppToday();
      $('bookDate').min = today;
      $('bookDate').value = today;
      $('bookModal').classList.remove('hidden');
      loadBookModalSlots();
    })
  );

  const pager = $('servicesPager');
  const prevDisabled = state.svcOffset === 0 ? 'disabled' : '';
  const nextDisabled = state.svcOffset + state.svcLimit >= total ? 'disabled' : '';
  pager.innerHTML = `
    <button id="svcPrev" class="btn btn-outline btn-sm" ${prevDisabled}>Previous</button>
    <span class="muted" style="align-self:center;">Showing ${state.svcOffset + 1}-${Math.min(state.svcOffset + services.length, total)} of ${total}</span>
    <button id="svcNext" class="btn btn-outline btn-sm" ${nextDisabled}>Next</button>
  `;
  $('svcPrev').addEventListener('click', () => {
    state.svcOffset = Math.max(0, state.svcOffset - state.svcLimit);
    loadServices();
  });
  $('svcNext').addEventListener('click', () => {
    state.svcOffset += state.svcLimit;
    loadServices();
  });
};

// Customer Appointments
const loadMyAppointments = async () => {
  const status = $('myStatusFilter').value;
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  try {
    const data = await api(`/api/appointments/my${query}`);
    const list = $('myAppointmentsList');
    if (!data.appointments.length) {
      list.innerHTML = '<div class="card"><p class="muted">No OP bookings yet.</p></div>';
      return;
    }

    list.innerHTML = data.appointments
      .map(
        (a) => `
        <div class="card appt-row">
          <div style="display:flex; align-items:center; gap:1rem;">
            <div class="token-box"><span class="token-label">Token</span>${esc(a.tokenNumber)}</div>
            <div>
              <h3>${esc(a.serviceId?.serviceName || 'Service')}</h3>
              <p class="muted">${esc(a.appointmentDate)} · ${esc(a.timeSlot)} · ${esc(a.serviceId?.officeLocation || '')}</p>
              <span class="pill" style="display:inline-block; margin-top:0.35rem; margin-right:0.3rem;">${esc(a.visitType || 'OP')}</span>
              <span class="pill status-${esc(a.status)}" style="display:inline-block; margin-top:0.35rem;">${esc(a.status)}</span>
              ${a.isCheckedIn ? '<span class="pill status-completed" style="display:inline-block; margin-left:0.3rem;">Checked In</span>' : ''}
              ${
                a.status === 'waiting'
                  ? `<span class="muted" style="font-size:0.82rem; margin-left:0.45rem;">Est. wait: ~${esc(a.estimatedWaitMinutes ?? 0)} min (${esc(a.waitingAhead ?? 0)} ahead)</span>`
                  : ''
              }
            </div>
          </div>
          <div class="btn-row">
            <button class="btn btn-outline btn-sm" data-pass-id="${esc(a._id)}">View Pass</button>
            ${
              a.status === 'waiting'
                ? `<button class="btn btn-danger btn-sm" data-cancel-id="${esc(a._id)}">Cancel</button>`
                : ''
            }
          </div>
        </div>`
      )
      .join('');

    list.querySelectorAll('[data-pass-id]').forEach((btn) =>
      btn.addEventListener('click', () => openPassModal(btn.dataset.passId))
    );

    list.querySelectorAll('[data-cancel-id]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/appointments/${btn.dataset.cancelId}/cancel`, { method: 'PUT' });
          showToast('Appointment cancelled.', 'success');
          loadMyAppointments();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// Doctor Availability (Admin & Doctor)
const populateDoctorDropdowns = (doctors) => {
  const admDocSel = $('admSvcDoctorId');
  if (admDocSel) {
    const cur = admDocSel.value;
    admDocSel.innerHTML =
      '<option value="">-- Unassigned (assign per appointment) --</option>' +
      doctors.map((d) => `<option value="${esc(d._id)}">${esc(d.name)} (${esc(d.email)})</option>`).join('');
    admDocSel.value = cur;
  }
};

const getEffectiveDoctorStatus = (doctor) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const schedule = Array.isArray(doctor?.availabilitySchedule) ? doctor.availabilitySchedule : [];

  const activeEntry = schedule.find(
    (e) => e.date === today && e.fromTime <= nowHHMM && nowHHMM <= e.toTime
  );

  if (activeEntry) {
    return {
      isAvailableNow: activeEntry.status === 'available',
      nextAvailableAt: activeEntry.status === 'unavailable' ? formatTime12(activeEntry.toTime) : '',
      note: activeEntry.note || doctor?.availabilityNote || '',
      fromSchedule: true,
      windowLabel: `${formatTime12(activeEntry.fromTime)} – ${formatTime12(activeEntry.toTime)}`,
    };
  }

  return {
    isAvailableNow: Boolean(doctor?.isAvailableNow),
    nextAvailableAt: doctor?.nextAvailableAt || '',
    note: doctor?.availabilityNote || '',
    fromSchedule: false,
    windowLabel: '',
  };
};

const renderDoctorAvailabilityList = (containerId, doctors) => {
  const wrap = $(containerId);
  if (!wrap) return;
  if (!doctors.length) {
    wrap.innerHTML = '<p class="muted">No active doctor accounts found.</p>';
    return;
  }

  const canEditAny = state.user && state.user.role === 'admin';
  wrap.innerHTML = doctors
    .map((d) => {
      const eff = getEffectiveDoctorStatus(d);
      const badge = eff.isAvailableNow
        ? `<span class="pill status-completed">Available Now${eff.fromSchedule ? ` (${esc(eff.windowLabel)})` : ''}</span>`
        : `<span class="pill status-no-show">Unavailable${eff.nextAvailableAt ? ` · Until ${esc(eff.nextAvailableAt)}` : ''}</span>`;
      return `
        <div style="border-bottom:1px solid var(--border); padding-bottom:0.65rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <div>
            <strong>${esc(d.name)}</strong> ${badge}
            <div class="muted" style="font-size:0.8rem;">
              ${esc(d.email)}${d.phone ? ` · ${esc(d.phone)}` : ''}${eff.note ? ` · Note: ${esc(eff.note)}` : ''}
            </div>
          </div>
          ${
            canEditAny
              ? `<div class="btn-row" style="align-items:center;">
                  <label class="checkbox-row" style="font-size:0.8rem;">
                    <input type="checkbox" data-doc-avail-check="${esc(d._id)}" ${d.isAvailableNow ? 'checked' : ''} /> Now
                  </label>
                  <input type="text" data-doc-next-at="${esc(d._id)}" value="${esc(d.nextAvailableAt || '')}" placeholder="Comes at (e.g. 3:00 PM)" style="width:165px; padding:0.32rem 0.5rem; font-size:0.8rem;" />
                  <input type="text" data-doc-note="${esc(d._id)}" value="${esc(d.availabilityNote || '')}" placeholder="Note" style="width:130px; padding:0.32rem 0.5rem; font-size:0.8rem;" />
                  <button type="button" class="btn btn-primary btn-sm" data-save-doc-avail="${esc(d._id)}">Save</button>
                </div>`
              : ''
          }
        </div>`;
    })
    .join('');

  wrap.querySelectorAll('[data-save-doc-avail]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const id = btn.dataset.saveDocAvail;
      const isAvailableNow = wrap.querySelector(`[data-doc-avail-check="${id}"]`).checked;
      const nextAvailableAt = wrap.querySelector(`[data-doc-next-at="${id}"]`).value.trim();
      const availabilityNote = wrap.querySelector(`[data-doc-note="${id}"]`).value.trim();
      try {
        const res = await api(`/api/doctors/${id}/availability`, {
          method: 'PUT',
          body: JSON.stringify({ isAvailableNow, nextAvailableAt, availabilityNote }),
        });
        showToast(res.message, 'success');
        loadDoctorsAvailability();
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );
};

const loadAdminAnalytics = async () => {
  const grid = $('adminAnalyticsGrid');
  const lowEl = $('adminLowStockList');
  if (!grid) return;
  try {
    const data = await api('/api/admin/analytics');
    grid.innerHTML = `
      <div class="stat-card"><span class="stat-label">Today's OP / IP</span><strong>${esc(data.appointments.total)} (${esc(data.appointments.opCount)}/${esc(data.appointments.ipCount)})</strong></div>
      <div class="stat-card"><span class="stat-label">Waiting / Serving</span><strong>${esc(data.appointments.waiting)} / ${esc(data.appointments.serving)}</strong></div>
      <div class="stat-card"><span class="stat-label">Completed / No-Show</span><strong>${esc(data.appointments.completed)} / ${esc(data.appointments.noShow)}</strong></div>
      <div class="stat-card"><span class="stat-label">Doctors Available</span><strong>${esc(data.doctors.availableNow)} / ${esc(data.doctors.total)}</strong></div>
    `;
    if (lowEl) lowEl.textContent = '';
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const syncMyDoctorBadge = (me) => {
  const badge = $('myDocAvailBadge');
  if (!badge || !me) return;
  const eff = getEffectiveDoctorStatus(me);
  badge.className = `pill ${eff.isAvailableNow ? 'status-completed' : 'status-no-show'}`;
  if (eff.isAvailableNow) {
    badge.textContent = eff.fromSchedule ? `Available Now (${eff.windowLabel})` : 'Available Now';
  } else {
    badge.textContent = eff.nextAvailableAt
      ? `Unavailable · Until ${eff.nextAvailableAt}`
      : 'Unavailable';
  }
};

const loadDoctorsAvailability = async () => {
  try {
    const data = await api('/api/doctors/availability');
    state.doctors = data.doctors || [];
    populateDoctorDropdowns(state.doctors);
    renderDoctorAvailabilityList('queueDoctorsAvailability', state.doctors);
    renderDoctorAvailabilityList('adminDoctorsAvailability', state.doctors);
    if (state.user && state.user.role === 'doctor') {
      const me = state.doctors.find((d) => d._id === state.user.id);
      if (me && $('myDocAvailForm')) {
        $('myDocAvailNow').checked = Boolean(me.isAvailableNow);
        $('myDocNextAt').value = me.nextAvailableAt || '';
        $('myDocAvailNote').value = me.availabilityNote || '';
        syncMyDoctorBadge(me);
        renderDoctorScheduleList(me.availabilitySchedule || []);
      }
    }
    return state.doctors;
  } catch (err) {
    showToast(err.message, 'error');
    return [];
  }
};

// Staff Queue
const loadStaffQueue = async () => {
  const params = new URLSearchParams({ order: 'ASC' });
  if ($('queueServiceId').value) params.set('serviceId', $('queueServiceId').value);
  if ($('queueDate').value) params.set('appointmentDate', $('queueDate').value);
  if ($('queueVisitType').value) params.set('visitType', $('queueVisitType').value);
  if ($('queueStatus').value) params.set('status', $('queueStatus').value);

  try {
    if (!state.doctors.length) {
      await loadDoctorsAvailability();
    }
    const data = await api(`/api/staff/queue?${params.toString()}`);
    const summaryEl = $('queueSummary');
    if (data.summary) {
      summaryEl.classList.remove('hidden');
      summaryEl.innerHTML = `
        <div class="stat-card"><span class="stat-label">Total</span><strong>${esc(data.summary.total)}</strong></div>
        <div class="stat-card"><span class="stat-label">Waiting</span><strong>${esc(data.summary.waiting)}</strong></div>
        <div class="stat-card"><span class="stat-label">Serving</span><strong>${esc(data.summary.serving)}</strong></div>
        <div class="stat-card"><span class="stat-label">Completed</span><strong>${esc(data.summary.completed)}</strong></div>
        <div class="stat-card"><span class="stat-label">Cancelled</span><strong>${esc(data.summary.cancelled)}</strong></div>
        <div class="stat-card"><span class="stat-label">No-Show</span><strong>${esc(data.summary.noShow)}</strong></div>
      `;
    } else {
      summaryEl.classList.add('hidden');
    }

    const tbody = $('queueTableBody');
    if (!data.queue.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="muted">No queued appointments match this filter.</td></tr>';
      return;
    }

    tbody.innerHTML = data.queue
      .map((a) => {
        const currentDocId = a.assignedDoctorId?._id || a.serviceId?.doctorId || '';
        const docOptions =
          '<option value="">-- Unassigned --</option>' +
          state.doctors
            .map(
              (d) =>
                `<option value="${esc(d._id)}" ${String(currentDocId) === String(d._id) ? 'selected' : ''}>${esc(d.name)}${d.isAvailableNow ? ' (Available)' : d.nextAvailableAt ? ` (${esc(d.nextAvailableAt)})` : ' (Away)'}</option>`
            )
            .join('');
        const allowedNext = VALID_STATUS_TRANSITIONS[a.status] || [];
        const isTerminal = allowedNext.length === 0;
        const actionButtons = [
          !a.isCheckedIn && a.status === 'waiting'
            ? `<button class="btn btn-primary btn-sm" data-checkin-id="${esc(a._id)}">Check In</button>`
            : '',
          allowedNext.includes('serving')
            ? `<button class="btn btn-outline btn-sm" data-status-id="${esc(a._id)}" data-status="serving">Serving</button>`
            : '',
          allowedNext.includes('completed')
            ? `<button class="btn btn-success btn-sm" data-status-id="${esc(a._id)}" data-status="completed">Done</button>`
            : '',
          allowedNext.includes('no-show')
            ? `<button class="btn btn-danger btn-sm" data-status-id="${esc(a._id)}" data-status="no-show">No-Show</button>`
            : '',
        ].filter(Boolean).join('');

        return `
        <tr>
          <td><strong>#${esc(a.tokenNumber)}</strong><br><span class="pill" style="font-size:0.7rem;">${esc(a.visitType || 'OP')}</span></td>
          <td>${esc(a.customerId?.name || 'Customer')}<br><span class="muted" style="font-size:0.78rem;">${esc(a.customerId?.phone || '')}</span></td>
          <td>${esc(a.serviceId?.serviceName || 'Service')}</td>
          <td>
            <div class="btn-row" style="align-items:center;">
              <select data-assign-doc-select="${esc(a._id)}" aria-label="Assign doctor" ${isTerminal ? 'disabled' : ''} style="min-width:155px; padding:0.3rem 0.45rem; font-size:0.8rem;">
                ${docOptions}
              </select>
              ${isTerminal ? '' : `<button class="btn btn-outline btn-sm" data-assign-doc-btn="${esc(a._id)}">Assign</button>`}
            </div>
          </td>
          <td>${esc(a.appointmentDate)}<br><span class="muted" style="font-size:0.78rem;">${esc(a.timeSlot)}</span></td>
          <td><span class="pill status-${esc(a.status)}">${esc(a.status)}</span>${a.isCheckedIn ? '<br><span class="pill status-completed" style="font-size:0.68rem;">Checked In</span>' : ''}</td>
          <td>
            ${actionButtons ? `<div class="btn-row">${actionButtons}</div>` : '<span class="muted" style="font-size:0.8rem;">No actions</span>'}
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-assign-doc-btn]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const apptId = btn.dataset.assignDocBtn;
        const doctorId = tbody.querySelector(`[data-assign-doc-select="${apptId}"]`).value || null;
        try {
          const res = await api(`/api/staff/appointments/${apptId}/assign-doctor`, {
            method: 'PUT',
            body: JSON.stringify({ doctorId }),
          });
          showToast(res.message, 'success');
          loadStaffQueue();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );

    tbody.querySelectorAll('[data-checkin-id]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/staff/appointments/${btn.dataset.checkinId}/check-in`, { method: 'PUT' });
          showToast(res.message, 'success');
          loadStaffQueue();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );

    tbody.querySelectorAll('[data-status-id]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/staff/appointments/${btn.dataset.statusId}/status`, {
            method: 'PUT',
            body: JSON.stringify({ status: btn.dataset.status }),
          });
          showToast(`Status updated to ${btn.dataset.status}.`, 'success');
          loadStaffQueue();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// Admin
const loadAdminServices = async () => {
  try {
    const data = await api('/api/services?limit=100');
    populateServiceSelect(data.services || []);
    const wrap = $('adminServicesList');
    if (!data.services.length) {
      wrap.innerHTML = '<p class="muted">No active services yet.</p>';
      return;
    }

    wrap.innerHTML = data.services
      .map(
        (s) => `
        <div style="border-bottom:1px solid var(--border); padding-bottom:0.65rem; display:flex; justify-content:space-between; gap:0.5rem; align-items:center;">
          <div>
            <strong>${esc(s.serviceName)}</strong>
            <div class="muted" style="font-size:0.8rem;">${esc(s.department)} · ${esc(s.officeLocation)} · ${esc(s.estimatedTimeMinutes)} min${s.doctorId?.name ? ` · Dr: ${esc(s.doctorId.name)}` : ' · No linked doctor'}</div>
          </div>
          <div class="btn-row">
            <button class="btn btn-outline btn-sm" data-edit-svc="${esc(s._id)}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del-svc="${esc(s._id)}">Delete</button>
          </div>
        </div>`
      )
      .join('');

    wrap.querySelectorAll('[data-edit-svc]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const s = data.services.find((item) => item._id === btn.dataset.editSvc);
        if (!s) return;
        $('editServiceId').value = s._id;
        $('admSvcName').value = s.serviceName;
        $('admSvcDept').value = s.department;
        $('admSvcLocation').value = s.officeLocation;
        $('admSvcDesc').value = s.description;
        $('admSvcTime').value = s.estimatedTimeMinutes;
        if ($('admSvcDoctorId')) $('admSvcDoctorId').value = s.doctorId?._id || s.doctorId || '';
        $('admSvcActive').checked = s.isActive;
        $('admSvcActiveWrap').classList.remove('hidden');
        $('serviceFormTitle').textContent = 'Edit Doctor / OP Clinic';
        $('admSvcSubmitBtn').textContent = 'Save OP Clinic';
        $('admSvcCancelEditBtn').classList.remove('hidden');
      })
    );

    wrap.querySelectorAll('[data-del-svc]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this service?')) return;
        try {
          await api(`/api/admin/services/${btn.dataset.delSvc}`, { method: 'DELETE' });
          showToast('Service deleted.', 'success');
          loadAdminServices();
          loadServices();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const resetAdminServiceForm = () => {
  $('adminServiceForm').reset();
  $('editServiceId').value = '';
  $('admSvcActiveWrap').classList.add('hidden');
  $('serviceFormTitle').textContent = 'Add Doctor / OP Clinic';
  $('admSvcSubmitBtn').textContent = 'Create OP Clinic';
  $('admSvcCancelEditBtn').classList.add('hidden');
};

const loadAdminUsers = async () => {
  const params = new URLSearchParams({ limit: '50' });
  if ($('admUserRole').value) params.set('role', $('admUserRole').value);
  if ($('admUserSearch').value.trim()) params.set('search_q', $('admUserSearch').value.trim());

  try {
    const data = await api(`/api/admin/users?${params.toString()}`);
    if (!$('admUserRole').value || $('admUserRole').value === 'customer') {
      const spotCust = $('spotCustomerId');
      if (spotCust) {
        const cur = spotCust.value;
        const customers = data.users.filter((u) => u.isActive && u.role === 'customer');
        spotCust.innerHTML =
          '<option value="">Select Customer</option>' +
          customers.map((u) => `<option value="${esc(u._id)}">${esc(u.name)} (${esc(u.phone)})</option>`).join('');
        spotCust.value = cur;
      }
    }
    const tbody = $('adminUsersBody');
    tbody.innerHTML = data.users
      .map(
        (u) => `
        <tr>
          <td>${esc(u.name)}</td>
          <td>${esc(u.email)}</td>
          <td>${esc(u.phone)}</td>
          <td>
            <select data-role-user="${esc(u._id)}" aria-label="Change role">
              ${['customer', 'doctor', 'admin']
                .map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`)
                .join('')}
            </select>
          </td>
          <td>${u.isActive ? 'Active' : '<span class="muted">Inactive</span>'}</td>
          <td>
            ${
              u.isActive
                ? `<button class="btn btn-danger btn-sm" data-deactivate-id="${esc(u._id)}">Deactivate</button>`
                : '-'
            }
          </td>
        </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-role-user]').forEach((sel) =>
      sel.addEventListener('change', async () => {
        try {
          await api(`/api/admin/users/${sel.dataset.roleUser}/role`, {
            method: 'PUT',
            body: JSON.stringify({ role: sel.value }),
          });
          showToast(`Role updated to ${sel.value}.`, 'success');
          loadAdminUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );

    tbody.querySelectorAll('[data-deactivate-id]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/users/${btn.dataset.deactivateId}`, { method: 'DELETE' });
          showToast('User deactivated.', 'success');
          loadAdminUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// Profile
const loadProfile = async () => {
  try {
    const data = await api('/api/users/me');
    $('profEmail').value = data.user.email;
    $('profRole').value = data.user.role;
    $('profName').value = data.user.name;
    $('profPhone').value = data.user.phone;
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// Event wiring
document.querySelectorAll('.nav-btn').forEach((btn) =>
  btn.addEventListener('click', () => switchTab(btn.dataset.tab))
);

$('openAuthBtn').addEventListener('click', () => {
  window.location.href = '/login';
});
$('closeBookBtn').addEventListener('click', () => $('bookModal').classList.add('hidden'));
$('logoutBtn').addEventListener('click', logout);

$('serviceFilterForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.svcOffset = 0;
  loadServices();
});

$('svcResetBtn').addEventListener('click', () => {
  $('svcSearch').value = '';
  $('svcDepartment').value = '';
  $('svcOrderBy').value = 'serviceName';
  $('svcOrder').value = 'ASC';
  state.svcOffset = 0;
  loadServices();
});

$('bookDate').addEventListener('change', loadBookModalSlots);

$('bookForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/appointments', {
      method: 'POST',
      body: JSON.stringify({
        serviceId: $('bookServiceId').value,
        visitType: $('bookVisitType').value,
        appointmentDate: $('bookDate').value,
        timeSlot: $('bookTimeSlot').value,
      }),
    });
    $('bookModal').classList.add('hidden');
    showToast(`Booked! Your token number is #${data.appointment.tokenNumber}.`, 'success');
    switchTab('appointments');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

$('myStatusFilter').addEventListener('change', loadMyAppointments);
$('refreshMyBtn').addEventListener('click', loadMyAppointments);

$('queueFilterForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loadStaffQueue();
});

$('callNextBtn').addEventListener('click', async () => {
  const serviceId = $('queueServiceId').value;
  const appointmentDate = $('queueDate').value;
  if (!serviceId || !appointmentDate) {
    return showToast('Select a doctor/OP clinic and date before calling the next token.', 'error');
  }
  try {
    const data = await api('/api/staff/queue/next', {
      method: 'PUT',
      body: JSON.stringify({ serviceId, appointmentDate }),
    });
    showToast(data.message, 'success');
    loadStaffQueue();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

$('exportCsvBtn').addEventListener('click', async () => {
  const params = new URLSearchParams();
  if ($('queueServiceId').value) params.set('serviceId', $('queueServiceId').value);
  if ($('queueDate').value) params.set('appointmentDate', $('queueDate').value);
  if ($('queueVisitType').value) params.set('visitType', $('queueVisitType').value);
  if ($('queueStatus').value) params.set('status', $('queueStatus').value);

  try {
    const res = await fetch(`/api/staff/appointments/export?${params.toString()}`, {
      headers: state.token ? { Authorization: `Bearer ${state.token}` } : {},
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Export failed.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'op-appointments.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('OP appointments CSV downloaded.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

$('adminServiceForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('editServiceId').value;
  const payload = {
    serviceName: $('admSvcName').value,
    department: $('admSvcDept').value,
    officeLocation: $('admSvcLocation').value,
    description: $('admSvcDesc').value,
    estimatedTimeMinutes: Number($('admSvcTime').value),
    doctorId: $('admSvcDoctorId') ? ($('admSvcDoctorId').value || null) : undefined,
  };
  if (id) payload.isActive = $('admSvcActive').checked;

  try {
    await api(id ? `/api/admin/services/${id}` : '/api/admin/services', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    showToast(id ? 'Service updated.' : 'Service created.', 'success');
    resetAdminServiceForm();
    loadAdminServices();
    loadServices();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

$('admSvcCancelEditBtn').addEventListener('click', resetAdminServiceForm);
$('admUserFilterBtn').addEventListener('click', loadAdminUsers);

$('profileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/users/me', {
      method: 'PUT',
      body: JSON.stringify({
        name: $('profName').value,
        phone: $('profPhone').value,
      }),
    });
    state.user = { ...state.user, name: data.user.name, phone: data.user.phone };
    localStorage.setItem('ql_user', JSON.stringify(state.user));
    updateAuthUI();
    showToast('Profile updated.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Admin Empty Slots & Spot Booking
const loadAvailableSlots = async () => {
  const serviceId = $('slotServiceId').value;
  const appointmentDate = $('slotDate').value;
  if (!serviceId || !appointmentDate) {
    return showToast('Select a doctor and date to view empty slots.', 'error');
  }

  try {
    const data = await api(`/api/admin/slots?serviceId=${encodeURIComponent(serviceId)}&appointmentDate=${encodeURIComponent(appointmentDate)}`);
    const grid = $('slotsGrid');
    grid.innerHTML = data.slots
      .map((s) => {
        const label = s.available ? 'Empty (10 min)' : s.isPast ? 'Past' : 'Reserved';
        return `
        <button type="button" class="slot-btn ${s.available ? 'empty' : 'booked'}" data-pick-slot="${esc(s.timeSlot)}" ${s.available ? '' : 'disabled'}>
          ${esc(s.timeSlot)}<br>
          <span style="font-size:0.75rem; font-weight:500;">${label}</span>
        </button>`;
      })
      .join('');

    const spotSelect = $('spotTimeSlot');
    if (spotSelect) {
      spotSelect.innerHTML = data.slots
        .map((s) => {
          const suffix = s.available ? ' (Available)' : s.isPast ? ' (Past)' : ' (Reserved)';
          return `<option value="${esc(s.timeSlot)}" ${s.available ? '' : 'disabled'}>${esc(s.timeSlot)}${suffix}</option>`;
        })
        .join('');
      const firstOpen = data.slots.find((s) => s.available);
      spotSelect.value = firstOpen ? firstOpen.timeSlot : '';
    }

    grid.querySelectorAll('[data-pick-slot]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        $('spotTimeSlot').value = btn.dataset.pickSlot;
        grid.querySelectorAll('.slot-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
      })
    );
    showToast(`${data.availableCount} of ${data.totalSlots} slots are empty.`, 'info');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

$('slotCheckForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loadAvailableSlots();
});
$('spotBookForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const serviceId = $('slotServiceId').value;
  const appointmentDate = $('slotDate').value;
  const customerId = $('spotCustomerId').value;
  const timeSlot = $('spotTimeSlot').value;
  const visitType = $('spotVisitType').value;

  if (!serviceId || !appointmentDate || !customerId) {
    return showToast('Select doctor, date, and customer for spot booking.', 'error');
  }

  try {
    const data = await api('/api/admin/appointments/spot', {
      method: 'POST',
      body: JSON.stringify({ customerId, serviceId, appointmentDate, timeSlot, visitType }),
    });
    showToast(data.message, 'success');
    loadAvailableSlots();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Digital Appointment Pass, Doctor & Availability workflows
const openPassModal = async (appointmentId) => {
  try {
    const data = await api(`/api/appointments/${appointmentId}/pass`);
    const p = data.pass;
    $('passContent').innerHTML = `
      <p><strong>Appointment ID:</strong> <code>${esc(p.appointmentId)}</code></p>
      <p><strong>Patient ID:</strong> ${esc(p.patientId)}</p>
      <p><strong>Patient:</strong> ${esc(p.patientName)}</p>
      <p><strong>Doctor:</strong> ${esc(p.doctorName)} (${esc(p.department)})</p>
      <p><strong>Room:</strong> ${esc(p.consultationRoom)}</p>
      <p><strong>Date / Time:</strong> ${esc(p.appointmentDate)} · ${esc(p.appointmentTime)}</p>
      <p><strong>Token #:</strong> #${esc(p.tokenNumber)} (${esc(p.visitType)})</p>
      <p><strong>Status:</strong> ${esc(p.status)} ${p.isCheckedIn ? '· Checked In' : '· Not Checked In'}</p>
    `;
    $('passModal').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const renderPager = (containerId, offset, count, total, limit, onPrev, onNext) => {
  const pager = $(containerId);
  if (!pager) return;
  if (total <= limit && offset === 0) {
    pager.innerHTML = total ? `<span class="muted" style="font-size:0.8rem;">Showing ${total} of ${total}</span>` : '';
    return;
  }
  const start = total ? offset + 1 : 0;
  const end = Math.min(offset + count, total);
  const prevDisabled = offset <= 0 ? 'disabled' : '';
  const nextDisabled = offset + count >= total ? 'disabled' : '';
  pager.innerHTML = `
    <button type="button" class="btn btn-outline btn-sm" data-pager-prev ${prevDisabled}>Previous</button>
    <span class="muted" style="align-self:center; font-size:0.8rem;">Showing ${start}-${end} of ${total}</span>
    <button type="button" class="btn btn-outline btn-sm" data-pager-next ${nextDisabled}>Next</button>
  `;
  const prevBtn = pager.querySelector('[data-pager-prev]');
  const nextBtn = pager.querySelector('[data-pager-next]');
  if (prevBtn) prevBtn.addEventListener('click', onPrev);
  if (nextBtn) nextBtn.addEventListener('click', onNext);
};

const renderCompletedOpList = (completedAppts = state.doctorCompletedAppts || [], total = completedAppts.length) => {
  const wrap = $('completedOpList');
  if (!wrap) return;
  const dateFilter = $('completedOpDate') ? $('completedOpDate').value : '';
  state.doctorCompletedAppts = completedAppts;

  if ($('docCompletedCount')) $('docCompletedCount').textContent = String(total);

  if (!completedAppts.length) {
    wrap.innerHTML = `<p class="muted">${dateFilter ? `No completed OPs on ${esc(dateFilter)}.` : 'No completed OPs yet.'}</p>`;
    renderPager('doctorCompletedPager', 0, 0, 0, state.docPageSize, () => {}, () => {});
    return;
  }

  wrap.innerHTML = completedAppts
    .map(
      (a) => `
      <div class="patient-card" style="cursor:default;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <strong>#${esc(a.tokenNumber)} — ${esc(a.customerId?.name || 'Patient')}</strong>
          <span class="pill status-completed">completed</span>
        </div>
        <div class="muted" style="font-size:0.8rem; margin-top:0.25rem;">${esc(a.appointmentDate)} · ${esc(a.timeSlot)} · ${esc(a.visitType || 'OP')}${a.serviceId?.serviceName ? ` · ${esc(a.serviceId.serviceName)}` : ''}</div>
      </div>`
    )
    .join('');

  renderPager(
    'doctorCompletedPager',
    state.docCompletedOffset,
    completedAppts.length,
    total,
    state.docPageSize,
    () => {
      state.docCompletedOffset = Math.max(0, state.docCompletedOffset - state.docPageSize);
      refreshDoctorQueueOnly();
    },
    () => {
      state.docCompletedOffset += state.docPageSize;
      refreshDoctorQueueOnly();
    }
  );
};

let doctorQueueInFlight = false;
let doctorQueuePendingRefresh = false;

const renderDoctorPendingQueue = (pendingAppts, total) => {
  if ($('docPendingCount')) $('docPendingCount').textContent = String(total);

  const apptWrap = $('doctorAppointmentsList');
  if (!apptWrap) return;

  if (!pendingAppts.length) {
    apptWrap.innerHTML = '<p class="muted">No pending patients right now.</p>';
    renderPager('doctorPendingPager', 0, 0, 0, state.docPageSize, () => {}, () => {});
    return;
  }

  apptWrap.innerHTML = pendingAppts
    .map(
      (a) => `
      <div class="patient-card" style="cursor:default;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <strong>#${esc(a.tokenNumber)} — ${esc(a.customerId?.name || 'Patient')}</strong>
          <span class="pill status-${esc(a.status)}">${esc(a.status)}</span>
        </div>
        <div class="muted" style="font-size:0.8rem; margin-top:0.25rem;">${esc(a.appointmentDate)} · ${esc(a.timeSlot)} · ${esc(a.visitType || 'OP')}${a.isCheckedIn ? ' · Checked In' : ''}</div>
        <div class="btn-row" style="margin-top:0.55rem;">
          <button type="button" class="btn btn-success btn-sm" data-doc-done="${esc(a._id)}">Complete</button>
        </div>
      </div>`
    )
    .join('');

  apptWrap.querySelectorAll('[data-doc-done]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/doctor/appointments/${btn.dataset.docDone}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'completed' }),
        });
        showToast('Consultation marked completed.', 'success');
        refreshDoctorQueueOnly();
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );

  renderPager(
    'doctorPendingPager',
    state.docPendingOffset,
    pendingAppts.length,
    total,
    state.docPageSize,
    () => {
      state.docPendingOffset = Math.max(0, state.docPendingOffset - state.docPageSize);
      refreshDoctorQueueOnly();
    },
    () => {
      state.docPendingOffset += state.docPageSize;
      refreshDoctorQueueOnly();
    }
  );
};

const fetchDoctorQueues = async () => {
  const pendingParams = new URLSearchParams({
    statusGroup: 'pending',
    limit: String(state.docPageSize),
    offset: String(state.docPendingOffset),
  });
  const completedParams = new URLSearchParams({
    status: 'completed',
    limit: String(state.docPageSize),
    offset: String(state.docCompletedOffset),
  });
  const dateFilter = $('completedOpDate') ? $('completedOpDate').value : '';
  if (dateFilter) completedParams.set('appointmentDate', dateFilter);

  const [pendingData, completedData] = await Promise.all([
    api(`/api/doctor/appointments?${pendingParams.toString()}`),
    api(`/api/doctor/appointments?${completedParams.toString()}`),
  ]);

  // If the current page became empty after completions/cancellations, step back once.
  if (pendingData.appointments.length === 0 && state.docPendingOffset > 0 && pendingData.total > 0) {
    state.docPendingOffset = Math.max(0, state.docPendingOffset - state.docPageSize);
    return fetchDoctorQueues();
  }
  if (completedData.appointments.length === 0 && state.docCompletedOffset > 0 && completedData.total > 0) {
    state.docCompletedOffset = Math.max(0, state.docCompletedOffset - state.docPageSize);
    return fetchDoctorQueues();
  }

  renderDoctorPendingQueue(pendingData.appointments || [], pendingData.total ?? (pendingData.appointments || []).length);
  renderCompletedOpList(completedData.appointments || [], completedData.total ?? (completedData.appointments || []).length);
};

const refreshDoctorQueueOnly = async () => {
  if (!state.token || !state.user || state.user.role !== 'doctor') return;
  if (doctorQueueInFlight) {
    doctorQueuePendingRefresh = true;
    return;
  }
  doctorQueueInFlight = true;
  try {
    do {
      doctorQueuePendingRefresh = false;
      try {
        await fetchDoctorQueues();
      } catch (err) {
        // Keep silent on background poll to avoid disrupting doctor's active work.
      }
    } while (doctorQueuePendingRefresh && state.token && state.user && state.user.role === 'doctor');
  } finally {
    doctorQueueInFlight = false;
  }
};

const loadDoctorDashboard = async () => {
  try {
    await Promise.all([
      fetchDoctorQueues(),
      loadDoctorsAvailability(),
    ]);
  } catch (err) {
    showToast(err.message, 'error');
  }
};

$('closePassBtn').addEventListener('click', () => $('passModal').classList.add('hidden'));
$('refreshDocApptsBtn').addEventListener('click', loadDoctorDashboard);
if ($('completedOpDate')) {
  $('completedOpDate').addEventListener('change', () => {
    state.docCompletedOffset = 0;
    refreshDoctorQueueOnly();
  });
}
if ($('clearCompletedDateBtn')) {
  $('clearCompletedDateBtn').addEventListener('click', () => {
    if ($('completedOpDate')) $('completedOpDate').value = '';
    state.docCompletedOffset = 0;
    refreshDoctorQueueOnly();
  });
}
if ($('refreshQueueAvailBtn')) $('refreshQueueAvailBtn').addEventListener('click', loadDoctorsAvailability);
if ($('refreshAdminAvailBtn')) $('refreshAdminAvailBtn').addEventListener('click', loadDoctorsAvailability);
if ($('refreshAnalyticsBtn')) $('refreshAnalyticsBtn').addEventListener('click', loadAdminAnalytics);

const updateMyDoctorAvailability = async (isAvailableNow) => {
  if (!state.user || !state.user.id) return;
  try {
    const res = await api(`/api/doctors/${state.user.id}/availability`, {
      method: 'PUT',
      body: JSON.stringify({
        isAvailableNow,
        nextAvailableAt: $('myDocNextAt').value.trim(),
        availabilityNote: $('myDocAvailNote').value.trim(),
      }),
    });
    showToast(res.message, isAvailableNow ? 'success' : 'info');
    loadDoctorDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

if ($('docSetAvailableBtn')) {
  $('docSetAvailableBtn').addEventListener('click', () => updateMyDoctorAvailability(true));
}
if ($('docSetUnavailableBtn')) {
  $('docSetUnavailableBtn').addEventListener('click', () => updateMyDoctorAvailability(false));
}

const formatTime12 = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return hhmm || '';
  let h = parseInt(m[1], 10);
  const mins = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${mins} ${suffix}`;
};

const renderDoctorScheduleList = (schedule) => {
  const wrap = $('docScheduleList');
  if ($('docScheduleCount')) $('docScheduleCount').textContent = String((schedule || []).length);
  if (!wrap) return;
  if (!schedule.length) {
    wrap.innerHTML = '<div class="sched-empty">No date/time availability windows added yet. Pick a date and time range above to add one.</div>';
    return;
  }
  wrap.innerHTML = schedule
    .map(
      (entry) => `
      <div class="sched-item ${entry.status === 'available' ? 'is-available' : ''}">
        <div>
          <strong style="font-size:0.9rem;">${esc(entry.date)}</strong>
          <div class="muted" style="font-size:0.8rem;">${esc(formatTime12(entry.fromTime))} – ${esc(formatTime12(entry.toTime))}</div>
          <div style="margin-top:0.3rem; display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
            <span class="pill ${entry.status === 'available' ? 'status-completed' : 'status-no-show'}">${esc(entry.status)}</span>
            ${entry.note ? `<span class="muted" style="font-size:0.78rem;">${esc(entry.note)}</span>` : ''}
          </div>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-del-sched="${esc(entry._id)}">Remove</button>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('[data-del-sched]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!state.user || !state.user.id) return;
      try {
        const res = await api(`/api/doctors/${state.user.id}/schedule/${btn.dataset.delSched}`, { method: 'DELETE' });
        showToast(res.message, 'success');
        renderDoctorScheduleList(res.availabilitySchedule || []);
        loadDoctorsAvailability();
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );
};

if ($('docScheduleForm')) {
  $('docScheduleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user || !state.user.id) return;
    try {
      const res = await api(`/api/doctors/${state.user.id}/schedule`, {
        method: 'PUT',
        body: JSON.stringify({
          date: $('docSchedDate').value,
          fromTime: $('docSchedFrom').value,
          toTime: $('docSchedTo').value,
          status: $('docSchedStatus').value,
          note: $('docSchedNote').value.trim(),
        }),
      });
      showToast(res.message, res.cancelledAppointmentsCount > 0 ? 'info' : 'success');
      $('docSchedNote').value = '';
      renderDoctorScheduleList(res.availabilitySchedule || []);
      await loadDoctorDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

if ($('myDocAvailForm')) {
  $('myDocAvailForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const me = state.doctors.find((d) => d._id === state.user?.id);
    const currentAvail = me ? Boolean(me.isAvailableNow) : $('myDocAvailNow').checked;
    await updateMyDoctorAvailability(currentAvail);
  });
}

$('checkInForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api(`/api/staff/appointments/${encodeURIComponent($('checkInApptId').value.trim())}/check-in`, { method: 'PUT' });
    showToast(res.message, 'success');
    $('checkInForm').reset();
    loadStaffQueue();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Auto-refresh doctor's pending/completed queues every 10s without touching availability form inputs.
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  const docTab = $('tab-doctor');
  if (state.user && state.user.role === 'doctor' && docTab && !docTab.classList.contains('hidden')) {
    refreshDoctorQueueOnly();
  }
}, 10000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const docTab = $('tab-doctor');
  if (state.user && state.user.role === 'doctor' && docTab && !docTab.classList.contains('hidden')) {
    refreshDoctorQueueOnly();
  }
});

// Re-evaluate live doctor status badge every 30s so schedule windows flip automatically.
setInterval(() => {
  if (!state.doctors.length) return;
  renderDoctorAvailabilityList('queueDoctorsAvailability', state.doctors);
  renderDoctorAvailabilityList('adminDoctorsAvailability', state.doctors);
  if (state.user && state.user.role === 'doctor') {
    const me = state.doctors.find((d) => d._id === state.user.id);
    if (me) syncMyDoctorBadge(me);
  }
}, 30000);

// Init — require login first, sync user from DB, then land each role on its own dashboard
if (!state.token || !state.user) {
  window.location.replace('/login');
} else {
  const todayStr = getAppToday();
  $('queueDate').value = todayStr;
  if ($('slotDate')) $('slotDate').value = todayStr;
  if ($('docSchedDate')) $('docSchedDate').value = todayStr;
  updateAuthUI();
  const ROLE_DEFAULT_TAB = {
    customer: 'services',
    doctor: 'doctor',
    admin: 'admin',
  };
  api('/api/users/me')
    .then((data) => {
      if (data && data.user) {
        state.user = { ...state.user, ...data.user, id: data.user._id || data.user.id };
        localStorage.setItem('ql_user', JSON.stringify(state.user));
        updateAuthUI();
      }
      switchTab(ROLE_DEFAULT_TAB[state.user.role] || 'services');
    })
    .catch(() => {
      switchTab(ROLE_DEFAULT_TAB[state.user.role] || 'services');
    });
}
