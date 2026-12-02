import { login, currentUser, lockRemaining } from "./auth.js";

const form = document.getElementById("login-form");
const msg = document.getElementById("login-msg");
const btn = form.querySelector("button[type=submit]");
const pass = document.getElementById("password");
let timer = null;

if (currentUser()) location.replace("/cms/");   // already signed in

document.getElementById("toggle-pass").addEventListener("click", e => {
  const show = pass.type === "password";
  pass.type = show ? "text" : "password";
  e.currentTarget.textContent = show ? "Hide" : "Show";
  e.currentTarget.setAttribute("aria-pressed", String(show));
});

function say(text) { msg.textContent = text; msg.classList.add("is-shown"); }

function startLockCountdown() {
  clearInterval(timer);
  const tick = () => {
    const s = lockRemaining();
    if (!s) { clearInterval(timer); btn.disabled = false; msg.classList.remove("is-shown"); return; }
    btn.disabled = true;
    say(`Too many failed attempts. Please try again in ${s} second${s > 1 ? "s" : ""}.`);
  };
  tick(); timer = setInterval(tick, 1000);
}
if (lockRemaining()) startLockCountdown();

form.addEventListener("submit", async e => {
  e.preventDefault();
  if (lockRemaining()) return startLockCountdown();
  if (!window.crypto || !crypto.subtle) return say("This page must be opened over https (or localhost) to sign in.");
  btn.disabled = true; btn.textContent = "Signing in…";
  const res = await login(form.elements.email.value, form.elements.password.value);
  if (res.ok) { location.replace("/cms/"); return; }
  btn.textContent = "Sign In";
  if (res.reason === "locked") return startLockCountdown();
  btn.disabled = false;
  say("Incorrect email or password.");
  pass.select();
});
