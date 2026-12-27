const state = {
  token: localStorage.getItem('ql_token') || '',
  user: JSON.parse(localStorage.getItem('ql_user') || 'null'),
  services: [],
  doctors: [],
  draftMedicines: [],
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

  document.body.classList.remove('role-customer', 'role-staff', 'role-doctor', 'role-pharmacist', 'role-admin');
  if (loggedIn) {
    const roleLabel = {
      customer: 'Patient',
      staff: 'Staff',
      doctor: 'Doctor',
      pharmacist: 'Medical',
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
  if (tab === 'medical') loadMedical();
  if (tab === 'appointments') {
    loadMyAppointments();
    loadMyPrescriptions();
  }
  if (tab === 'queue') {
    loadDoctorsAvailability();
    loadStaffQueue();
  }
  if (tab === 'doctor') loadDoctorDashboard();
  if (tab === 'pharmacy') loadPharmacyInbox();
  if (tab === 'admin') {
    loadAdminAnalytics();
    loadDoctorsAvailability();
    loadAdminServices();
    loadAdminMedical();
    loadAdminUsers();
    loadAuditLogs();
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
    state.services = data.services || [];
    renderServices(state.services, data.total || 0);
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
      $('bookDate').value = new Date().toISOString().slice(0, 10);
      $('bookModal').classList.remove('hidden');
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

// Doctor Availability (Staff, Admin, Doctor)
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

const renderDoctorAvailabilityList = (containerId, doctors) => {
  const wrap = $(containerId);
  if (!wrap) return;
  if (!doctors.length) {
    wrap.innerHTML = '<p class="muted">No active doctor accounts found.</p>';
    return;
  }

  const canEditAny = state.user && (state.user.role === 'staff' || state.user.role === 'admin');
  wrap.innerHTML = doctors
    .map((d) => {
      const badge = d.isAvailableNow
        ? '<span class="pill status-completed">Available Now</span>'
        : `<span class="pill status-no-show">Unavailable${d.nextAvailableAt ? ` · Comes: ${esc(d.nextAvailableAt)}` : ''}</span>`;
      return `
        <div style="border-bottom:1px solid var(--border); padding-bottom:0.65rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <div>
            <strong>${esc(d.name)}</strong> ${badge}
            <div class="muted" style="font-size:0.8rem;">
              ${esc(d.email)}${d.phone ? ` · ${esc(d.phone)}` : ''}${d.availabilityNote ? ` · Note: ${esc(d.availabilityNote)}` : ''}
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
      <div class="stat-card"><span class="stat-label">Rx Issued / Dispensed</span><strong>${esc(data.prescriptions.issued)} / ${esc(data.prescriptions.dispensed)}</strong></div>
      <div class="stat-card"><span class="stat-label">Low Stock Alerts</span><strong>${esc(data.lowStockMedicines.length)}</strong></div>
    `;
    if (lowEl) {
      lowEl.innerHTML = data.lowStockMedicines.length
        ? `<strong>Low Stock (≤ 10):</strong> ` +
          data.lowStockMedicines.map((m) => `${esc(m.name)} (${esc(m.stock)})`).join(', ')
        : 'All medicines have healthy stock levels (> 10).';
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const loadAuditLogs = async () => {
  const tbody = $('adminAuditBody');
  if (!tbody) return;
  try {
    const data = await api('/api/admin/audit-logs?limit=30');
    if (!data.logs.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">No audit events recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = data.logs
      .map(
        (l) => `
        <tr>
          <td style="font-size:0.78rem;">${esc(l.created_at)}</td>
          <td><span class="pill" style="font-size:0.7rem;">${esc(l.action)}</span></td>
          <td>${esc(l.actor_role || '-')}</td>
          <td style="font-size:0.8rem;">${esc(l.target_type)}</td>
          <td style="font-size:0.8rem;">${esc(l.details || '')}</td>
        </tr>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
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
        const badge = $('myDocAvailBadge');
        if (badge) {
          badge.className = `pill ${me.isAvailableNow ? 'status-completed' : 'status-no-show'}`;
          badge.textContent = me.isAvailableNow
            ? 'Available Now'
            : `Unavailable${me.nextAvailableAt ? ` · Comes: ${me.nextAvailableAt}` : ''}`;
        }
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
        return `
        <tr>
          <td><strong>#${esc(a.tokenNumber)}</strong><br><span class="pill" style="font-size:0.7rem;">${esc(a.visitType || 'OP')}</span></td>
          <td>${esc(a.customerId?.name || 'Customer')}<br><span class="muted" style="font-size:0.78rem;">${esc(a.customerId?.phone || '')}</span></td>
          <td>${esc(a.serviceId?.serviceName || 'Service')}</td>
          <td>
            <div class="btn-row" style="align-items:center;">
              <select data-assign-doc-select="${esc(a._id)}" aria-label="Assign doctor" style="min-width:155px; padding:0.3rem 0.45rem; font-size:0.8rem;">
                ${docOptions}
              </select>
              <button class="btn btn-outline btn-sm" data-assign-doc-btn="${esc(a._id)}">Assign</button>
            </div>
          </td>
          <td>${esc(a.appointmentDate)}<br><span class="muted" style="font-size:0.78rem;">${esc(a.timeSlot)}</span></td>
          <td><span class="pill status-${esc(a.status)}">${esc(a.status)}</span>${a.isCheckedIn ? '<br><span class="pill status-completed" style="font-size:0.68rem;">Checked In</span>' : ''}</td>
          <td>
            <div class="btn-row">
              ${!a.isCheckedIn && a.status === 'waiting' ? `<button class="btn btn-primary btn-sm" data-checkin-id="${esc(a._id)}">Check In</button>` : ''}
              <button class="btn btn-outline btn-sm" data-status-id="${esc(a._id)}" data-status="serving">Serving</button>
              <button class="btn btn-success btn-sm" data-status-id="${esc(a._id)}" data-status="completed">Done</button>
              <button class="btn btn-danger btn-sm" data-status-id="${esc(a._id)}" data-status="no-show">No-Show</button>
            </div>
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
              ${['customer', 'staff', 'doctor', 'pharmacist', 'admin']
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

// Auth modal helpers
const openAuthModal = (mode = 'login') => {
  $('authModal').classList.remove('hidden');
  setAuthMode(mode);
};

const setAuthMode = (mode) => {
  const isLogin = mode === 'login';
  $('authTitle').textContent = isLogin ? 'Sign In to QueueLess' : 'Create Account';
  $('loginForm').classList.toggle('hidden', !isLogin);
  $('registerForm').classList.toggle('hidden', isLogin);
  document.querySelectorAll('.switch-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.authMode === mode)
  );
};

// Event wiring
document.querySelectorAll('.nav-btn').forEach((btn) =>
  btn.addEventListener('click', () => switchTab(btn.dataset.tab))
);

$('openAuthBtn').addEventListener('click', () => {
  window.location.href = '/login';
});
$('closeAuthBtn').addEventListener('click', () => $('authModal').classList.add('hidden'));
$('closeBookBtn').addEventListener('click', () => $('bookModal').classList.add('hidden'));
$('logoutBtn').addEventListener('click', logout);

document.querySelectorAll('.switch-btn').forEach((btn) =>
  btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode))
);

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: $('loginEmail').value,
        password: $('loginPassword').value,
      }),
    });
    setSession(data.token, data.user);
    $('authModal').classList.add('hidden');
    $('loginForm').reset();
    showToast(`Welcome back, ${data.user.name}!`, 'success');
    loadServices();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

$('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: $('regName').value,
        email: $('regEmail').value,
        phone: $('regPhone').value,
        password: $('regPassword').value,
      }),
    });
    $('registerForm').reset();
    setAuthMode('login');
    showToast('Account created! Please log in.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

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

// Medical / Pharmacy (Public & Admin)
const loadMedical = async () => {
  const params = new URLSearchParams();
  if ($('medSearch').value.trim()) params.set('search_q', $('medSearch').value.trim());
  if ($('medCategory').value.trim()) params.set('category', $('medCategory').value.trim());
  if ($('medInStock').checked) params.set('inStock', 'true');

  try {
    const data = await api(`/api/medical?${params.toString()}`);
    const grid = $('medicalGrid');
    if (!data.medicines.length) {
      grid.innerHTML = '<div class="card"><p class="muted">No medicines found.</p></div>';
      return;
    }

    grid.innerHTML = data.medicines
      .map(
        (m) => `
        <div class="card">
          <h3>${esc(m.name)}</h3>
          <div class="meta-row">
            <span class="pill">${esc(m.category)}</span>
            <span class="pill ${m.stock > 0 ? 'status-completed' : 'status-no-show'}">${m.stock > 0 ? `In Stock: ${esc(m.stock)}` : 'Out of Stock'}</span>
          </div>
          <p style="font-size:0.86rem;"><strong>Dosage:</strong> ${esc(m.dosage)}</p>
          <p style="font-size:0.86rem;"><strong>Price:</strong> ₹${esc(Number(m.price).toFixed(2))}</p>
          ${m.description ? `<p class="muted" style="margin-top:0.35rem;">${esc(m.description)}</p>` : ''}
        </div>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const loadAdminMedical = async () => {
  try {
    const data = await api('/api/medical?limit=100');
    const wrap = $('adminMedicalList');
    if (!data.medicines.length) {
      wrap.innerHTML = '<p class="muted">No medicines added yet.</p>';
      return;
    }

    wrap.innerHTML = data.medicines
      .map(
        (m) => `
        <div style="border-bottom:1px solid var(--border); padding-bottom:0.65rem; display:flex; justify-content:space-between; gap:0.5rem; align-items:center;">
          <div>
            <strong>${esc(m.name)}</strong>
            <div class="muted" style="font-size:0.8rem;">${esc(m.category)} · ${esc(m.dosage)} · ₹${esc(Number(m.price).toFixed(2))} · Stock: ${esc(m.stock)}</div>
          </div>
          <div class="btn-row">
            <button class="btn btn-outline btn-sm" data-edit-med="${esc(m._id)}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del-med="${esc(m._id)}">Delete</button>
          </div>
        </div>`
      )
      .join('');

    wrap.querySelectorAll('[data-edit-med]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const m = data.medicines.find((item) => item._id === btn.dataset.editMed);
        if (!m) return;
        $('editMedId').value = m._id;
        $('admMedName').value = m.name;
        $('admMedCat').value = m.category;
        $('admMedDosage').value = m.dosage;
        $('admMedPrice').value = m.price;
        $('admMedStock').value = m.stock;
        $('admMedDesc').value = m.description || '';
        $('medFormTitle').textContent = 'Edit Medicine';
        $('admMedSubmitBtn').textContent = 'Save Medicine';
        $('admMedCancelBtn').classList.remove('hidden');
      })
    );

    wrap.querySelectorAll('[data-del-med]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this medicine?')) return;
        try {
          await api(`/api/admin/medical/${btn.dataset.delMed}`, { method: 'DELETE' });
          showToast('Medicine deleted.', 'success');
          loadAdminMedical();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const resetAdminMedicalForm = () => {
  $('adminMedicalForm').reset();
  $('editMedId').value = '';
  $('medFormTitle').textContent = 'Add Medicine (Medical)';
  $('admMedSubmitBtn').textContent = 'Add Medicine';
  $('admMedCancelBtn').classList.add('hidden');
};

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
      .map(
        (s) => `
        <button type="button" class="slot-btn ${s.available ? 'empty' : 'booked'}" data-pick-slot="${esc(s.timeSlot)}">
          ${esc(s.timeSlot)}<br>
          <span style="font-size:0.75rem; font-weight:500;">${s.available ? 'Empty' : `Booked (${esc(s.booked)})`}</span>
        </button>`
      )
      .join('');

    grid.querySelectorAll('[data-pick-slot]').forEach((btn) =>
      btn.addEventListener('click', () => {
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

$('medicalFilterForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loadMedical();
});
$('medResetBtn').addEventListener('click', () => {
  $('medicalFilterForm').reset();
  loadMedical();
});
$('adminMedicalForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('editMedId').value;
  const payload = {
    name: $('admMedName').value,
    category: $('admMedCat').value,
    dosage: $('admMedDosage').value,
    price: Number($('admMedPrice').value),
    stock: Number($('admMedStock').value),
    description: $('admMedDesc').value,
  };
  try {
    await api(id ? `/api/admin/medical/${id}` : '/api/admin/medical', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    showToast(id ? 'Medicine updated.' : 'Medicine added.', 'success');
    resetAdminMedicalForm();
    loadAdminMedical();
  } catch (err) {
    showToast(err.message, 'error');
  }
});
$('admMedCancelBtn').addEventListener('click', resetAdminMedicalForm);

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

// Digital Appointment Pass, Prescriptions, Doctor & Pharmacy workflows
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

const downloadPrescriptionFile = async (rxId) => {
  try {
    const res = await fetch(`/api/prescriptions/${rxId}/download`, {
      headers: state.token ? { Authorization: `Bearer ${state.token}` } : {},
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Download failed.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prescription-${rxId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Prescription downloaded.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const loadMyPrescriptions = async () => {
  try {
    const data = await api('/api/prescriptions/my');
    const wrap = $('myPrescriptionsList');
    if (!data.prescriptions.length) {
      wrap.innerHTML = '<div class="card"><p class="muted">No issued prescriptions yet.</p></div>';
      return;
    }
    wrap.innerHTML = data.prescriptions
      .map(
        (rx) => `
        <div class="card">
          <div class="appt-row">
            <div>
              <strong>ID: <code>${esc(rx._id)}</code></strong> · <span class="pill">${esc(rx.status)}</span>
              <p class="muted">Dr. ${esc(rx.doctorId?.name || '')} · Diagnosis: ${esc(rx.diagnosis)}</p>
            </div>
            <div class="btn-row">
              <button class="btn btn-outline btn-sm" data-dl-rx="${esc(rx._id)}">Download (.txt)</button>
              <button class="btn btn-outline btn-sm" onclick="window.print()">Print</button>
            </div>
          </div>
          <ul style="margin-top:0.5rem; padding-left:1.2rem; font-size:0.88rem;">
            ${rx.medicines.map((m) => `<li><strong>${esc(m.medicineName)}</strong> ${esc(m.strength || '')} — ${esc(m.dosage)}, ${esc(m.frequency)}, ${esc(m.duration)} (Qty: ${esc(m.quantity)}) ${esc(m.instructions || '')}</li>`).join('')}
          </ul>
        </div>`
      )
      .join('');
    wrap.querySelectorAll('[data-dl-rx]').forEach((btn) =>
      btn.addEventListener('click', () => downloadPrescriptionFile(btn.dataset.dlRx))
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

const loadDoctorDashboard = async () => {
  try {
    const [apptsData, rxData, medData] = await Promise.all([
      api('/api/doctor/appointments'),
      api('/api/doctor/prescriptions'),
      api('/api/medical?limit=100'),
      loadDoctorsAvailability(),
    ]);

    const medSel = $('rxMedSelect');
    medSel.innerHTML =
      '<option value="">-- Enter manually or pick --</option>' +
      (medData.medicines || []).map((m) => `<option value="${esc(m._id)}" data-name="${esc(m.name)}" data-dosage="${esc(m.dosage)}">${esc(m.name)} (Stock: ${esc(m.stock)})</option>`).join('');

    const apptWrap = $('doctorAppointmentsList');
    if (!apptsData.appointments.length) {
      apptWrap.innerHTML = '<p class="muted">No waiting or assigned patients right now.</p>';
    } else {
      apptWrap.innerHTML = apptsData.appointments
        .map(
          (a) => `
          <div class="patient-card" data-patient-card="${esc(a._id)}" data-patient-name="${esc(a.customerId?.name || 'Patient')}" data-patient-token="${esc(a.tokenNumber)}" data-patient-slot="${esc(a.appointmentDate)} · ${esc(a.timeSlot)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
              <strong>#${esc(a.tokenNumber)} — ${esc(a.customerId?.name || 'Patient')}</strong>
              <span class="pill status-${esc(a.status)}">${esc(a.status)}</span>
            </div>
            <div class="muted" style="font-size:0.8rem; margin-top:0.25rem;">${esc(a.appointmentDate)} · ${esc(a.timeSlot)} · ${esc(a.visitType || 'OP')}${a.isCheckedIn ? ' · Checked In' : ''}</div>
            <div class="btn-row" style="margin-top:0.55rem;">
              <button type="button" class="btn btn-primary btn-sm" data-write-rx="${esc(a._id)}">Prescribe &amp; Send</button>
              <button type="button" class="btn btn-success btn-sm" data-doc-done="${esc(a._id)}">Complete</button>
            </div>
          </div>`
        )
        .join('');

      const selectPatientForRx = (card) => {
        apptWrap.querySelectorAll('.patient-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        $('rxApptId').value = card.dataset.patientCard;
        const banner = $('selectedPatientBanner');
        banner.textContent = `Prescribing for: ${card.dataset.patientName} (Token #${card.dataset.patientToken} · ${card.dataset.patientSlot})`;
        banner.classList.add('active');
        $('doctorRxForm').classList.remove('hidden');
        $('rxDiagnosis').focus();
      };

      apptWrap.querySelectorAll('[data-patient-card]').forEach((card) =>
        card.addEventListener('click', (e) => {
          if (e.target.closest('[data-doc-done]')) return;
          selectPatientForRx(card);
        })
      );
      apptWrap.querySelectorAll('[data-doc-done]').forEach((btn) =>
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await api(`/api/doctor/appointments/${btn.dataset.docDone}/status`, {
              method: 'PUT',
              body: JSON.stringify({ status: 'completed' }),
            });
            showToast('Consultation marked completed.', 'success');
            loadDoctorDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        })
      );
    }

    const rxWrap = $('doctorPrescriptionsList');
    if (!rxData.prescriptions.length) {
      rxWrap.innerHTML = '<p class="muted">No prescriptions created yet.</p>';
    } else {
      rxWrap.innerHTML = rxData.prescriptions
        .map(
          (rx) => `
          <div style="border-bottom:1px solid var(--border); padding-bottom:0.65rem; display:flex; justify-content:space-between; gap:0.5rem; flex-wrap:wrap; align-items:center;">
            <div>
              <strong><code>${esc(rx._id)}</code></strong> · <span class="pill">${esc(rx.status)}</span>
              <div class="muted" style="font-size:0.8rem;">Patient: ${esc(rx.customerId?.name || '')} · ${esc(rx.diagnosis)}</div>
            </div>
            <div class="btn-row">
              ${rx.status === 'draft' ? `<button class="btn btn-success btn-sm" data-issue-rx="${esc(rx._id)}">Issue</button><button class="btn btn-danger btn-sm" data-del-rx="${esc(rx._id)}">Delete</button>` : ''}
              <button class="btn btn-outline btn-sm" data-dl-doc-rx="${esc(rx._id)}">Download</button>
            </div>
          </div>`
        )
        .join('');
      rxWrap.querySelectorAll('[data-issue-rx]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          try {
            await api(`/api/doctor/prescriptions/${btn.dataset.issueRx}/issue`, { method: 'PUT' });
            showToast('Prescription issued!', 'success');
            loadDoctorDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        })
      );
      rxWrap.querySelectorAll('[data-del-rx]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          try {
            await api(`/api/doctor/prescriptions/${btn.dataset.delRx}`, { method: 'DELETE' });
            showToast('Draft deleted.', 'success');
            loadDoctorDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        })
      );
      rxWrap.querySelectorAll('[data-dl-doc-rx]').forEach((btn) =>
        btn.addEventListener('click', () => downloadPrescriptionFile(btn.dataset.dlDocRx))
      );
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
};

$('closePassBtn').addEventListener('click', () => $('passModal').classList.add('hidden'));
$('refreshDocApptsBtn').addEventListener('click', loadDoctorDashboard);
if ($('refreshQueueAvailBtn')) $('refreshQueueAvailBtn').addEventListener('click', loadDoctorsAvailability);
if ($('refreshAdminAvailBtn')) $('refreshAdminAvailBtn').addEventListener('click', loadDoctorsAvailability);
if ($('refreshAnalyticsBtn')) $('refreshAnalyticsBtn').addEventListener('click', loadAdminAnalytics);
if ($('refreshAuditBtn')) $('refreshAuditBtn').addEventListener('click', loadAuditLogs);

if ($('myDocAvailForm')) {
  $('myDocAvailForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user || !state.user.id) return;
    try {
      const res = await api(`/api/doctors/${state.user.id}/availability`, {
        method: 'PUT',
        body: JSON.stringify({
          isAvailableNow: $('myDocAvailNow').checked,
          nextAvailableAt: $('myDocNextAt').value.trim(),
          availabilityNote: $('myDocAvailNote').value.trim(),
        }),
      });
      showToast(res.message, 'success');
      loadDoctorsAvailability();
    } catch (err) {
      showToast(err.message, 'error');
    }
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

$('rxMedSelect').addEventListener('change', () => {
  const opt = $('rxMedSelect').selectedOptions[0];
  if (opt && opt.value) {
    $('rxMedName').value = opt.dataset.name || '';
    $('rxDosage').value = opt.dataset.dosage || '';
  }
});

const renderDraftMedicines = () => {
  const wrap = $('rxDraftMedsList');
  if (!wrap) return;
  if (!state.draftMedicines.length) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = state.draftMedicines
    .map(
      (m, idx) => `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding:0.45rem 0.65rem; background:#f8fafc; border:1px solid var(--border); border-radius:6px; font-size:0.82rem;">
        <span><strong>${esc(m.medicineName)}</strong> ${esc(m.strength || '')} — ${esc(m.dosage)}, ${esc(m.frequency)}, ${esc(m.duration)}, Qty: ${esc(m.quantity)}</span>
        <button type="button" class="btn btn-danger btn-sm" data-remove-med="${idx}">Remove</button>
      </div>`
    )
    .join('');
  wrap.querySelectorAll('[data-remove-med]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.draftMedicines.splice(Number(btn.dataset.removeMed), 1);
      renderDraftMedicines();
    })
  );
};

const readCurrentMedInput = () => ({
  medicineId: $('rxMedSelect').value || null,
  medicineName: $('rxMedName').value.trim(),
  strength: $('rxStrength').value.trim(),
  dosage: $('rxDosage').value.trim(),
  frequency: $('rxFreq').value.trim(),
  duration: $('rxDuration').value.trim(),
  quantity: Number($('rxQty').value),
  instructions: $('rxInstructions').value.trim(),
});

const clearMedInputFields = () => {
  $('rxMedSelect').value = '';
  $('rxMedName').value = '';
  $('rxStrength').value = '';
  $('rxDosage').value = '';
  $('rxFreq').value = '';
  $('rxDuration').value = '';
  $('rxQty').value = '1';
  $('rxInstructions').value = '';
};

if ($('rxAddMedBtn')) {
  $('rxAddMedBtn').addEventListener('click', () => {
    const med = readCurrentMedInput();
    if (!med.medicineName || !med.dosage || !med.frequency || !med.duration || !med.quantity) {
      return showToast('Fill in medicine name, dosage, frequency, duration, and qty first.', 'error');
    }
    state.draftMedicines.push(med);
    clearMedInputFields();
    renderDraftMedicines();
    showToast(`Added ${med.medicineName} (${state.draftMedicines.length} in prescription).`, 'info');
  });
}

$('doctorRxForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const currentMed = readCurrentMedInput();
  const medicines = [...state.draftMedicines];
  if (currentMed.medicineName && currentMed.dosage && currentMed.frequency && currentMed.duration) {
    medicines.push(currentMed);
  }
  if (!medicines.length) {
    return showToast('Add at least one medicine before sending.', 'error');
  }
  const payload = {
    appointmentId: $('rxApptId').value.trim(),
    diagnosis: $('rxDiagnosis').value.trim(),
    consultationNotes: $('rxNotes').value.trim(),
    instructions: $('rxInstructions').value.trim(),
    medicines,
  };
  try {
    const created = await api('/api/doctor/prescriptions', { method: 'POST', body: JSON.stringify(payload) });
    const rxId = created.prescription._id;
    await api(`/api/doctor/prescriptions/${rxId}/issue`, { method: 'PUT' });
    showToast(`Prescription (${medicines.length} medicine(s)) sent to Medical!`, 'success');
    state.draftMedicines = [];
    renderDraftMedicines();
    $('doctorRxForm').reset();
    $('doctorRxForm').classList.add('hidden');
    $('selectedPatientBanner').textContent = 'Click a patient on the left to prescribe medicines.';
    $('selectedPatientBanner').classList.remove('active');
    loadDoctorDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

const loadPharmacyInbox = async () => {
  const wrap = $('pharmInboxList');
  if (!wrap) return;
  try {
    const data = await api('/api/pharmacist/prescriptions');
    if (!data.prescriptions.length) {
      wrap.innerHTML = '<p class="muted">No prescriptions received from doctors yet.</p>';
      return;
    }
    wrap.innerHTML = data.prescriptions
      .map(
        (rx) => `
        <div style="border-bottom:1px solid var(--border); padding-bottom:0.85rem;">
          <div class="appt-row">
            <div>
              <strong>Patient: ${esc(rx.customerId?.name || 'Patient')}</strong>
              <span class="pill ${rx.status === 'dispensed' ? 'status-completed' : 'status-serving'}" style="margin-left:0.4rem;">${esc(rx.status)}</span>
              <div class="muted" style="font-size:0.82rem;">Doctor: ${esc(rx.doctorId?.name || '')} · Diagnosis: ${esc(rx.diagnosis)} · ID: <code>${esc(rx._id)}</code></div>
            </div>
            <div class="btn-row">
              ${rx.status === 'issued' ? `<button type="button" class="btn btn-success btn-sm" data-inbox-dispense="${esc(rx._id)}">Dispense Medicines</button>` : ''}
              <button type="button" class="btn btn-outline btn-sm" data-inbox-dl="${esc(rx._id)}">Download (.txt)</button>
            </div>
          </div>
          <ul style="margin-top:0.45rem; padding-left:1.2rem; font-size:0.86rem;">
            ${rx.medicines.map((m) => `<li><strong>${esc(m.medicineName)}</strong> ${esc(m.strength || '')} — ${esc(m.dosage)}, ${esc(m.frequency)}, ${esc(m.duration)}, Qty: ${esc(m.quantity)} ${esc(m.instructions || '')}</li>`).join('')}
          </ul>
        </div>`
      )
      .join('');

    wrap.querySelectorAll('[data-inbox-dispense]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/pharmacist/prescriptions/${btn.dataset.inboxDispense}/dispense`, { method: 'PUT' });
          showToast('Medicines dispensed and stock updated!', 'success');
          loadPharmacyInbox();
        } catch (err) {
          showToast(err.message, 'error');
        }
      })
    );
    wrap.querySelectorAll('[data-inbox-dl]').forEach((btn) =>
      btn.addEventListener('click', () => downloadPrescriptionFile(btn.dataset.inboxDl))
    );
  } catch (err) {
    wrap.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
};

$('refreshPharmBtn').addEventListener('click', loadPharmacyInbox);

$('rxLookupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('pharmRxId').value.trim();
  const box = $('pharmRxResult');
  try {
    const data = await api(`/api/prescriptions/${encodeURIComponent(id)}`);
    const rx = data.prescription;
    box.innerHTML = `
      <div class="card">
        <div class="appt-row">
          <div>
            <h3>Prescription <code>${esc(rx._id)}</code></h3>
            <p class="muted">Patient: ${esc(rx.customerId?.name || '')} · Doctor: ${esc(rx.doctorId?.name || '')} · Status: <strong>${esc(rx.status)}</strong></p>
            <p><strong>Diagnosis:</strong> ${esc(rx.diagnosis)}</p>
          </div>
          <div class="btn-row">
            ${rx.status === 'issued' ? `<button id="dispenseNowBtn" class="btn btn-success">Dispense Medicines</button>` : ''}
            <button id="pharmDlBtn" class="btn btn-outline">Download (.txt)</button>
          </div>
        </div>
        <ul style="margin-top:0.65rem; padding-left:1.2rem;">
          ${rx.medicines.map((m) => `<li><strong>${esc(m.medicineName)}</strong> ${esc(m.strength || '')} — ${esc(m.dosage)}, ${esc(m.frequency)}, ${esc(m.duration)}, Qty: ${esc(m.quantity)} ${esc(m.instructions || '')}</li>`).join('')}
        </ul>
      </div>
    `;
    $('pharmDlBtn').addEventListener('click', () => downloadPrescriptionFile(rx._id));
    if ($('dispenseNowBtn')) {
      $('dispenseNowBtn').addEventListener('click', async () => {
        try {
          await api(`/api/pharmacist/prescriptions/${rx._id}/dispense`, { method: 'PUT' });
          showToast('Medicines dispensed and stock updated!', 'success');
          $('rxLookupForm').dispatchEvent(new Event('submit'));
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  } catch (err) {
    box.innerHTML = `<div class="card"><p class="muted">${esc(err.message)}</p></div>`;
  }
});

// Init — require login first for all users, then land each role on its own dashboard
if (!state.token || !state.user) {
  window.location.replace('/login');
} else {
  $('queueDate').value = new Date().toISOString().slice(0, 10);
  if ($('slotDate')) $('slotDate').value = new Date().toISOString().slice(0, 10);
  updateAuthUI();
  const ROLE_DEFAULT_TAB = {
    customer: 'services',
    staff: 'queue',
    doctor: 'doctor',
    pharmacist: 'pharmacy',
    admin: 'admin',
  };
  switchTab(ROLE_DEFAULT_TAB[state.user.role] || 'services');
}
