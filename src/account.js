// On-device profiles for the static exhibition. Nothing is sent to a server.
const SESSION = 'sonic.session.v1';
const prefix = 'sonic.listener.v1:';
const keyFor = (name) => prefix + name.normalize('NFKC').toLowerCase();
const get = (id) => document.getElementById(id);
const read = (key) => JSON.parse(localStorage.getItem(key));
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const hex = (bytes) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');

async function verifier(password, salt) {
  const encode = new TextEncoder();
  const source = await crypto.subtle.importKey('raw', encode.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encode.encode(salt), iterations: 600000
  }, source, 256);
  return hex(new Uint8Array(bits));
}

export async function authenticate(name, password, creating) {
  name = name.trim();
  if (!/^[\p{L}\p{N}_.-]{2,24}$/u.test(name)) return '2–24 letters, numbers or . _ -';
  if (creating && (password.length < 8 || !password.trim())) return '8 characters minimum';
  const key = keyFor(name);
  const existing = read(key);
  if (creating && existing) return 'Name taken';
  if (!creating && !existing) return 'No such account';
  const salt = existing?.salt ?? hex(crypto.getRandomValues(new Uint8Array(16)));
  const digest = await verifier(password, salt);
  if (!creating && digest !== existing.digest) return 'Incorrect password';
  if (creating) {
    if (read(key)) return 'Name taken';
    write(key, { name, salt, digest });
  }
  write(SESSION, { name: existing?.name ?? name, until: Date.now() + 7 * 86400000 });
  return '';
}

export function currentListener() {
  try {
    const session = read(SESSION);
    if (session?.until > Date.now() && typeof session.name === 'string') {
      const listener = read(keyFor(session.name));
      if (listener?.name === session.name) return listener;
    }
  } catch { /* Private browsing or cleared storage. */ }
  return null;
}

export function rememberPattern(index, colors = []) {
  const listener = currentListener();
  if (!listener) return;
  try {
    write(keyFor(listener.name), { ...listener, pattern: index, colors });
  } catch { /* A full storage quota must not interrupt play. */ }
}

export function bindAccount() {
  const dialog = get('account');
  const profile = get('profile');
  const title = get('account-title');
  const info = get('account-info');
  const form = get('credentials');
  const name = get('username');
  const password = get('password');
  const reveal = get('reveal');
  const submit = get('submit-account');
  const toggle = get('switch-account');
  const error = get('account-error');
  const signOut = get('sign-out');
  const guest = get('guest');
  let creating = false;
  let preview = false;

  function showPassword(show) {
    password.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-pressed', String(show));
    reveal.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }

  function mode(create) {
    dialog.scrollTop = 0;
    creating = create;
    title.textContent = submit.firstElementChild.textContent = create ? 'Sign up' : 'Sign in';
    toggle.textContent = create ? 'Sign in' : 'Sign up';
    password.autocomplete = create ? 'new-password' : 'current-password';
    password.placeholder = create ? 'At least 8 characters' : '';
    password.value = error.textContent = '';
    showPassword(false);
  }

  function open() {
    const user = currentListener();
    mode(false);
    form.hidden = !!user;
    signOut.hidden = !user;
    guest.hidden = true;
    info.hidden = true;
    if (user) {
      title.textContent = user.name;
      if (document.body.classList.contains('is-playing')) {
        info.textContent = 'On this device';
        info.hidden = false;
      }
    } else if (!crypto.subtle) {
      guest.hidden = false;
      form.hidden = true;
      title.textContent = 'Guest';
      info.hidden = false;
      info.textContent = 'Login & mic need HTTPS.';
    }
    dialog.showModal();
    fit();
    title.focus({ preventScroll: true });
  }

  function updateProfile() {
    const user = currentListener();
    profile.setAttribute('aria-label', user ? 'Account: ' + user.name : 'Sign in');
    profile.classList.toggle('signed-in', !!user);
  }

  function fit(event) {
    const view = window.visualViewport;
    if (!view || !dialog.open) return;
    dialog.style.setProperty('--view-height', view.height + 'px');
    dialog.style.setProperty('--view-top', view.offsetTop + 'px');
    if (event?.type !== 'scroll' && document.activeElement?.matches('input')) {
      document.activeElement.scrollIntoView({ block: 'center' });
    }
  }

  profile.addEventListener('click', open);
  get('account-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    form.reset();
    showPassword(false);
    updateProfile();
    profile.focus({ preventScroll: true });
  });
  dialog.addEventListener('cancel', (e) => { if (submit.disabled) e.preventDefault(); });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  toggle.addEventListener('click', () => {
    mode(!creating);
    (name.value ? password : name).focus();
  });
  reveal.addEventListener('click', () => showPassword(password.type === 'password'));
  form.addEventListener('input', () => { error.textContent = ''; });
  form.addEventListener('focusin', fit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = toggle.disabled = get('account-close').disabled = true;
    submit.setAttribute('aria-busy', 'true');
    error.textContent = '';
    try {
      const message = await authenticate(name.value, password.value, creating);
      if (message) {
        error.textContent = message;
        error.scrollIntoView({ block: 'nearest' });
      } else {
        preview = false;
        dialog.close();
      }
    } catch {
      error.textContent = 'Storage blocked. Try preview.';
      guest.hidden = false;
    } finally {
      submit.disabled = toggle.disabled = get('account-close').disabled = false;
      submit.removeAttribute('aria-busy');
    }
  });
  signOut.addEventListener('click', () => {
    localStorage.removeItem(SESSION);
    location.reload();
  });
  guest.addEventListener('click', () => {
    preview = true;
    dialog.close();
  });
  window.visualViewport?.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('scroll', fit);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === SESSION) location.reload();
  });
  updateProfile();
  if (!currentListener()) open();
  return () => {
    if (dialog.open) return false;
    if (currentListener() || preview) return true;
    open();
    return false;
  };
}
