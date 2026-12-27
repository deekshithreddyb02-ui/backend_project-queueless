const $ = (id) => document.getElementById(id);

const ROLE_META = {
  customer: {
    label: 'Patient',
    subtitle: 'Book OP appointments, view your digital pass, and download prescriptions.',
  },
  doctor: {
    label: 'Doctor',
    subtitle: 'View assigned appointments, check-in status, and issue digital prescriptions.',
  },
  pharmacist: {
    label: 'Medical',
    subtitle: 'Verify issued prescriptions by ID, check stock, and dispense medicines.',
  },
  staff: {
    label: 'Staff',
    subtitle: 'Check in patients by Appointment ID, manage queues, and export CSV reports.',
  },
  admin: {
    label: 'Admin',
    subtitle: 'Manage doctors, empty slots, spot bookings, medicines, and user roles.',
  },
};

let selectedRole = 'customer';

const showToast = (msg, type = 'info') => {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
};

const clearToast = () => {
  $('toast').className = 'toast hidden';
};

const selectRole = (role) => {
  if (!ROLE_META[role]) return;
  selectedRole = role;
  document.querySelectorAll('.role-chip').forEach((chip) =>
    chip.classList.toggle('active', chip.dataset.role === role)
  );
  $('authTitle').textContent = `${ROLE_META[role].label} Sign In`;
  $('authSubtitle').textContent = ROLE_META[role].subtitle;
  $('loginSubmitBtn').textContent = `Login as ${ROLE_META[role].label}`;
  clearToast();
};

const setMode = (mode) => {
  const isLogin = mode === 'login';
  clearToast();
  if (isLogin) {
    selectRole(selectedRole);
  } else {
    $('authTitle').textContent = 'Create Patient Account';
    $('authSubtitle').textContent = 'Public registration creates a Patient account. Staff, Doctor, Medical, and Admin roles are assigned by Admin.';
  }
  $('loginForm').classList.toggle('hidden', !isLogin);
  $('registerForm').classList.toggle('hidden', isLogin);
  document.querySelectorAll('.switch-btn').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.mode === mode)
  );
};

// Redirect home if already signed in.
if (localStorage.getItem('ql_token') && localStorage.getItem('ql_user')) {
  window.location.replace('/');
}

const params = new URLSearchParams(window.location.search);
if (params.get('role') && ROLE_META[params.get('role')]) {
  selectRole(params.get('role'));
}
if (params.get('mode') === 'register') {
  setMode('register');
} else {
  selectRole(selectedRole);
}

document.querySelectorAll('.role-chip').forEach((chip) =>
  chip.addEventListener('click', () => selectRole(chip.dataset.role))
);

const DEMO_ACCOUNTS = {
  customer: 'patient@queueless.demo',
  doctor: 'doctor@queueless.demo',
  pharmacist: 'pharmacist@queueless.demo',
  staff: 'reception@queueless.demo',
  admin: 'admin@queueless.demo',
};

document.querySelectorAll('.demo-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    const role = btn.dataset.demo;
    if (!DEMO_ACCOUNTS[role]) return;
    selectRole(role);
    $('loginEmail').value = DEMO_ACCOUNTS[role];
    $('loginPassword').value = 'DemoPass@123';
    $('loginForm').requestSubmit();
  })
);

document.querySelectorAll('.switch-btn').forEach((btn) =>
  btn.addEventListener('click', () => setMode(btn.dataset.mode))
);

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearToast();
  const submitBtn = $('loginSubmitBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Signing in...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: $('loginEmail').value.trim(),
        password: $('loginPassword').value,
        expectedRole: selectedRole,
      }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.message || `Login failed (${res.status})`);
    }

    localStorage.setItem('ql_token', data.token);
    localStorage.setItem('ql_user', JSON.stringify(data.user));
    showToast(`Welcome, ${data.user.name}! Redirecting...`, 'success');
    window.location.replace(data.redirectTo || '/');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = `Login as ${ROLE_META[selectedRole].label}`;
  }
});

$('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearToast();
  const submitBtn = $('registerSubmitBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating account...';

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('regName').value.trim(),
        email: $('regEmail').value.trim(),
        phone: $('regPhone').value.trim(),
        password: $('regPassword').value,
      }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.message || `Registration failed (${res.status})`);
    }

    const email = $('regEmail').value.trim();
    $('registerForm').reset();
    selectedRole = 'customer';
    setMode('login');
    $('loginEmail').value = email;
    showToast('Patient account created! Please log in with your password.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create Patient Account';
  }
});
