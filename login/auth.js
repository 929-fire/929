// Client-side login for the five predefined CMS accounts (no Firebase Authentication).
//
// Passwords are NOT stored here. Each account keeps only a salted SHA-256 hash, so the
// plain-text password never appears in the source. To change a password or add an account:
//   hash = SHA-256( "929fire-cms|" + email.toLowerCase() + "|" + password )   (hex)
// e.g. in a terminal:  printf '%s' '929fire-cms|name@929fire.org|NewPassword' | sha256sum
//
// IMPORTANT: everything in this file is visible to anyone who views the page source, so
// this is a convenience gate for a small team, not strong security (see README-CMS.md).
export const ACCOUNTS = [
  { email: "drin.wx@929fire.org",  name: "@drin.wx_admin",            avatar: "/assets/img/drin.webp",
    hash: "6d190cd329d1fc8216bea1ae363f8dc52c0e32f8fb7ef0b544627036a0113c85" },
  { email: "alpasan@929fire.org",  name: "Aliant Anthony M. Alpasan", avatar: "/assets/img/logo-192.png",
    hash: "22c95191cd6d25c121e58ee11a72e30a817831b4d07b5b2b1d882fb939de4fa2" },
  { email: "andaluz@929fire.org",  name: "Andaluz",                   avatar: "/assets/img/logo-192.png",
    hash: "fabd2f599acd84917e492c786d5f48564ade15c680f96fbde9387f01865bf6b5" },
  { email: "members@929fire.org",  name: "929 Members",               avatar: "/assets/img/logo-192.png",
    hash: "009b7123b99319f0c9093b82b73f3997a9a5fee520f94e7167d39923017d6fb0" },
  { email: "officers@929fire.org", name: "929 Officers",              avatar: "/assets/img/logo-192.png",
    hash: "3aa6914fb008aeebe5688a7b8f94d1ed22f7f5b12dcc09d29cb46bd270f8453a" }
];

const SESSION_KEY = "929_cms_session";
const LOCK_KEY = "929_cms_lock";
const SESSION_HOURS = 8;
const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 60;

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}

const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

export function lockRemaining() {
  const l = read(LOCK_KEY);
  return l && l.until > Date.now() ? Math.ceil((l.until - Date.now()) / 1000) : 0;
}

// Resolves to { ok: true, user } or { ok: false, reason, wait? }
export async function login(email, password) {
  const wait = lockRemaining();
  if (wait) return { ok: false, reason: "locked", wait };

  const e = String(email || "").trim().toLowerCase();
  let match = null;
  if (e && password) {
    const h = await sha256(`929fire-cms|${e}|${password}`);
    match = ACCOUNTS.find(a => a.email === e && a.hash === h) || null;
  }
  if (!match) {
    const l = read(LOCK_KEY) || { fails: 0, until: 0 };
    l.fails = (l.until && l.until <= Date.now() ? 0 : l.fails) + 1;
    if (l.fails >= MAX_ATTEMPTS) { l.until = Date.now() + LOCK_SECONDS * 1000; l.fails = 0; }
    write(LOCK_KEY, l);
    return l.until > Date.now() ? { ok: false, reason: "locked", wait: LOCK_SECONDS } : { ok: false, reason: "invalid" };
  }
  try { localStorage.removeItem(LOCK_KEY); } catch { /* ignore */ }
  const user = { email: match.email, name: match.name, avatar: match.avatar };
  write(SESSION_KEY, { ...user, exp: Date.now() + SESSION_HOURS * 3600 * 1000 });
  return { ok: true, user };
}

export function currentUser() {
  const s = read(SESSION_KEY);
  if (!s || s.exp < Date.now()) return null;
  const acc = ACCOUNTS.find(a => a.email === s.email);
  return acc ? { email: acc.email, name: acc.name, avatar: acc.avatar } : null;
}

export function logout() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}
