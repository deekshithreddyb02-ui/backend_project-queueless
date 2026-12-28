const $ = (id) => document.getElementById(id);

const showToast = (msg, type = 'info') => {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
};

const clearToast = () => {
  $('toast').className = 'toast hidden';
};

const setMode = (mode) => {
  const isLogin = mode === 'login';
  clearToast();
  if (isLogin) {
    $('authTitle').textContent = 'Sign In';
    $('authSubtitle').textContent = 'Enter your email and password — we will automatically take you to your dashboard.';
  } else {
    $('authTitle').textContent = 'Create Patient Account';
    $('authSubtitle').textContent = 'Public registration creates a Patient account. Doctor and Admin roles are assigned by Admin.';
  }
  $('loginForm').classList.toggle('hidden', !isLogin);
  $('registerForm').classList.toggle('hidden', isLogin);
  document.querySelectorAll('.switch-btn').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.mode === mode)
  );
};

// Verify saved token before auto-redirecting to avoid expired-token redirect loops.
const savedToken = localStorage.getItem('ql_token');
if (savedToken && localStorage.getItem('ql_user')) {
  fetch('/api/users/me', { headers: { Authorization: `Bearer ${savedToken}` } })
    .then((res) => {
      if (res.ok) {
        window.location.replace('/');
      } else {
        localStorage.removeItem('ql_token');
        localStorage.removeItem('ql_user');
      }
    })
    .catch(() => {
      localStorage.removeItem('ql_token');
      localStorage.removeItem('ql_user');
    });
}

const params = new URLSearchParams(window.location.search);
if (params.get('mode') === 'register') {
  setMode('register');
} else {
  setMode('login');
}

const DEMO_ACCOUNTS = {
  customer: 'patient@queueless.demo',
  doctor: 'doctor@queueless.demo',
  admin: 'admin@queueless.demo',
};

document.querySelectorAll('.demo-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    const role = btn.dataset.demo;
    if (!DEMO_ACCOUNTS[role]) return;
    setMode('login');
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
    // Role is detected automatically on the backend from the account's email.
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: $('loginEmail').value.trim(),
        password: $('loginPassword').value,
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
    submitBtn.textContent = 'Login';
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
