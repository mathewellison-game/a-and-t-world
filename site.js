// A & T World - landing site: parent accounts, child accounts and child log-in.
// Talks to Firebase over plain HTTPS (no third-party libraries). Nothing typed by anyone is ever put into the
// page as HTML - only as text - so nobody can inject code through a name.
"use strict";
// Always use the secure https:// address (the game won't start without it, and logins need it).
if (location.protocol === "http:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  location.replace("https://" + location.host + location.pathname + location.search + location.hash);
}

const CFG = {
  apiKey: "AIzaSyBeV1E7G2V5O80E2jAszzz1Fuvif2Yt3u8",
  projectId: "a-and-t-world",
  functions: "https://australia-southeast1-a-and-t-world.cloudfunctions.net/",
};
const AUTH = "https://identitytoolkit.googleapis.com/v1/accounts:";
const TOKEN_URL = "https://securetoken.googleapis.com/v1/token?key=";
const ALL_TABLES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const PARENT_KEY = "att.parent";   // parent refresh token (only if "keep me logged in")
const CHILD_KEY = "att.child";     // child session for the game (this browser tab only)
const MIN_PASSWORD = 10;
const SITE = "https://www.aandtworld.com/";

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- pages

let current = "home";
let previous = "home";
function show(id) {
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== id; });
  if (id !== current) { previous = current; current = id; }
  document.querySelectorAll(".msg").forEach((m) => { m.textContent = ""; m.classList.remove("good"); });
  const first = $(id).querySelector("input:not([type=checkbox])");
  if (first && window.matchMedia("(pointer: fine)").matches) first.focus();
  window.scrollTo(0, 0);
}
function say(id, text, good = false) {
  const m = $(id);
  m.textContent = text;
  m.classList.toggle("good", good);
}
async function busy(button, fn) {
  if (button.disabled) return;
  button.disabled = true;
  try { await fn(); } finally { button.disabled = false; }
}

// ---------------------------------------------------------------- talking to Firebase

async function post(url, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  let res;
  try {
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (e) {
    throw new Error("NETWORK");
  }
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (!res.ok) {
    const err = data && data.error;
    throw new Error((err && (err.message || err.status)) || "ERROR_" + res.status);
  }
  return data;
}

// a server function (createChild, childLogin ...)
async function call(name, data, token) {
  const r = await post(CFG.functions + name, { data }, token);
  return r.result;
}

function friendly(e) {
  const code = String((e && e.message) || e);
  if (code.startsWith("WEAK_PASSWORD") || code.startsWith("PASSWORD_DOES_NOT_MEET_REQUIREMENTS")) {
    return `Please choose a stronger password: at least ${MIN_PASSWORD} characters, mixing letters and numbers.`;
  }
  const map = {
    EMAIL_EXISTS: "There's already an account with that email. Try logging in instead.",
    INVALID_LOGIN_CREDENTIALS: "That email or password isn't right.",
    INVALID_PASSWORD: "That email or password isn't right.",
    EMAIL_NOT_FOUND: "That email or password isn't right.",
    INVALID_EMAIL: "That doesn't look like an email address.",
    MISSING_PASSWORD: "Please type a password.",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Too many tries. Please wait a few minutes and try again.",
    USER_DISABLED: "This account has been switched off.",
    TOKEN_EXPIRED: "Please log in again.",
    INVALID_REFRESH_TOKEN: "Please log in again.",
    INVALID_ID_TOKEN: "Please log in again.",
    CREDENTIAL_TOO_OLD_LOGIN_AGAIN: "For safety, please log out and in again, then try that once more.",
    NETWORK: "Can't reach the internet. Check the connection and try again.",
    OPERATION_NOT_ALLOWED: "Sign-in isn't switched on yet in Firebase.",
    CONFIGURATION_NOT_FOUND: "Sign-in isn't switched on yet in Firebase.",
    INTERNAL: "Something went wrong on our side. Please try again in a moment.",
  };
  if (map[code]) return map[code];
  // messages written by our own server code are already friendly
  if (/[a-z] [a-z]/.test(code)) return code;
  return "Something went wrong (" + code + "). Please try again.";
}

// ---------------------------------------------------------------- parent session

const parent = { idToken: "", refreshToken: "", uid: "", email: "", expires: 0, keep: false };

function takeTokens(d) {
  parent.idToken = d.idToken || d.id_token || parent.idToken;
  parent.refreshToken = d.refreshToken || d.refresh_token || parent.refreshToken;
  parent.uid = d.localId || d.user_id || parent.uid;
  if (d.email) parent.email = d.email;
  parent.expires = Date.now() + (parseInt(d.expiresIn || d.expires_in || "3600", 10) - 120) * 1000;
}

async function refreshParent() {
  const res = await fetch(TOKEN_URL + encodeURIComponent(CFG.apiKey), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(parent.refreshToken),
  }).catch(() => { throw new Error("NETWORK"); });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((d.error && d.error.message) || "TOKEN_EXPIRED");
  takeTokens(d);
}

async function parentToken() {
  if (!parent.idToken || Date.now() > parent.expires) await refreshParent();
  return parent.idToken;
}

async function lookupParent() {
  const d = await post(AUTH + "lookup?key=" + CFG.apiKey, { idToken: parent.idToken });
  const u = (d.users || [])[0] || {};
  parent.email = u.email || parent.email;
  return u.emailVerified === true;
}

function rememberParent() {
  try {
    if (parent.keep) localStorage.setItem(PARENT_KEY, parent.refreshToken);
    else localStorage.removeItem(PARENT_KEY);
  } catch (e) { /* private browsing */ }
}

function forgetParent() {
  Object.assign(parent, { idToken: "", refreshToken: "", uid: "", email: "", expires: 0 });
  try { localStorage.removeItem(PARENT_KEY); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------- parent pages

async function parentLogin() {
  const email = $("pl-email").value.trim();
  const pass = $("pl-pass").value;
  if (!email || !pass) return say("pl-msg", "Please type your email and password.");
  say("pl-msg", "Logging in...", true);
  try {
    const d = await post(AUTH + "signInWithPassword?key=" + CFG.apiKey, { email, password: pass, returnSecureToken: true });
    takeTokens(d);
    parent.keep = $("pl-keep").checked;
    $("pl-pass").value = "";
    if (!(await lookupParent())) {
      $("v-email").textContent = parent.email;
      showVerify();
      return;
    }
    rememberParent();
    await openDashboard();
  } catch (e) {
    say("pl-msg", friendly(e));
  }
}

async function forgotPassword() {
  const email = $("pl-email").value.trim();
  if (!email.includes("@")) return say("pl-msg", "Type your email address above first, then press Forgot password.");
  try {
    await post(AUTH + "sendOobCode?key=" + CFG.apiKey, { requestType: "PASSWORD_RESET", email });
  } catch (e) {
    if (String(e.message) === "NETWORK") return say("pl-msg", friendly(e));
  }
  // same answer either way, so nobody can use this to find out who has an account
  say("pl-msg", "If there's an account for that email, we've sent a link to reset the password.", true);
}

function strongEnough(p) {
  return p.length >= MIN_PASSWORD && /[A-Za-z]/.test(p) && /[0-9]/.test(p);
}

async function parentSignup() {
  const email = $("ps-email").value.trim();
  const pass = $("ps-pass").value;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return say("ps-msg", "Please type a real email address. We'll send a link to it to check it's yours.");
  if (!strongEnough(pass)) return say("ps-msg", `The password needs at least ${MIN_PASSWORD} characters, with letters and numbers.`);
  if (pass !== $("ps-pass2").value) return say("ps-msg", "The two passwords don't match.");
  if (!$("ps-agree").checked) return say("ps-msg", "Please tick the box to confirm you're the parent or guardian.");
  say("ps-msg", "Creating your account...", true);
  try {
    const d = await post(AUTH + "signUp?key=" + CFG.apiKey, { email, password: pass, returnSecureToken: true });
    takeTokens(d);
    parent.keep = false;
    $("ps-pass").value = "";
    $("ps-pass2").value = "";
    await sendVerifyEmail(parent.idToken);
    $("v-email").textContent = email;
    showVerify();
  } catch (e) {
    say("ps-msg", friendly(e));
  }
}

// Firebase's email link: afterwards its page offers a "Continue" button back to our site
async function sendVerifyEmail(token) {
  const body = { requestType: "VERIFY_EMAIL", idToken: token };
  if (location.hostname.endsWith("aandtworld.com")) body.continueUrl = SITE;
  await post(AUTH + "sendOobCode?key=" + CFG.apiKey, body);
}

// While the "check your email" page is open, keep checking quietly. Some mail services (like iCloud) open the
// link to scan it, which confirms the email before the parent clicks - then Firebase's page says the link has
// "expired". This way the parent is moved on automatically either way.
let verifyTimer = 0;
let verifyChecks = 0;
function showVerify() {
  show("verify");
  clearInterval(verifyTimer);
  verifyChecks = 0;
  verifyTimer = setInterval(async () => {
    if (current !== "verify" || ++verifyChecks > 180) {   // stop after 15 minutes or on leaving the page
      clearInterval(verifyTimer);
      return;
    }
    try {
      await refreshParent();
      if (await lookupParent()) {
        clearInterval(verifyTimer);
        rememberParent();
        await openDashboard();
        say("d-msg", "Email confirmed - welcome!", true);
      }
    } catch (e) { /* keep trying quietly */ }
  }, 5000);
}

async function verifiedNow() {
  say("v-msg", "Checking...", true);
  try {
    await refreshParent();          // a fresh pass carries the "verified" stamp the database checks
    if (!(await lookupParent())) {
      return say("v-msg", "Not verified yet. Click the link in the newest email (check junk too), then try again.");
    }
    rememberParent();
    await openDashboard();
  } catch (e) {
    say("v-msg", friendly(e));
  }
}

async function resendVerify() {
  try {
    await sendVerifyEmail(await parentToken());
    say("v-msg", "Sent! Use the newest email - older links stop working.", true);
  } catch (e) {
    say("v-msg", friendly(e));
  }
}

// ---------------------------------------------------------------- dashboard: the family's children

let kids = [];
let editing = null;

async function loadKids() {
  const token = await parentToken();
  const url = `https://firestore.googleapis.com/v1/projects/${CFG.projectId}/databases/(default)/documents/families/${parent.uid}/children?pageSize=50`;
  const res = await fetch(url, { headers: { Authorization: "Bearer " + token } }).catch(() => { throw new Error("NETWORK"); });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((d.error && (d.error.status || d.error.message)) || "ERROR_" + res.status);
  kids = (d.documents || []).map((doc) => {
    const f = doc.fields || {};
    const tables = ((f.tables && f.tables.arrayValue && f.tables.arrayValue.values) || []).map((v) => parseInt(v.integerValue, 10));
    return {
      cid: doc.name.split("/").pop(),
      name: (f.name && f.name.stringValue) || "?",
      tables,
      created: (f.createdAt && f.createdAt.timestampValue) || "",
    };
  }).sort((a, b) => a.created.localeCompare(b.created));
}

function tablesText(t) {
  if (t.length === ALL_TABLES.length) return "All times tables";
  return "Times tables: " + t.join(", ");
}

function drawKids() {
  const box = $("d-kids");
  box.replaceChildren();
  for (const k of kids) {
    const card = document.createElement("div");
    card.className = "kid-card";
    const h = document.createElement("h3");
    h.textContent = k.name;
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = tablesText(k.tables);
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = "Change settings";
    b.addEventListener("click", () => openEdit(k));
    card.append(h, t, b);
    box.append(card);
  }
  $("d-empty").hidden = kids.length > 0;
  $("d-add").open = kids.length === 0;
}

async function openDashboard() {
  $("d-email").textContent = parent.email;
  show("dashboard");
  try {
    await loadKids();
    drawKids();
  } catch (e) {
    say("d-msg", friendly(e));
  }
}

function makeTables(id, chosen) {
  const box = $(id);
  box.replaceChildren();
  for (const n of ALL_TABLES) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = n + "×";
    b.dataset.n = String(n);
    b.classList.toggle("on", chosen.includes(n));
    b.setAttribute("aria-pressed", String(chosen.includes(n)));
    b.addEventListener("click", () => {
      b.classList.toggle("on");
      b.setAttribute("aria-pressed", String(b.classList.contains("on")));
    });
    box.append(b);
  }
}
function readTables(id) {
  return [...$(id).querySelectorAll("button.on")].map((b) => parseInt(b.dataset.n, 10));
}
function setTables(id, which) {
  const pick = which === "all" ? ALL_TABLES : which === "easy" ? [2, 5, 10] : [];
  $(id).querySelectorAll("button").forEach((b) => {
    const on = pick.includes(parseInt(b.dataset.n, 10));
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
}

function pinProblem(a, b) {
  if (!/^[0-9]{4}$/.test(a)) return "The PIN must be exactly 4 numbers.";
  if (a !== b) return "The two PINs don't match.";
  return "";
}

async function addChild() {
  const name = $("a-name").value.trim();
  if (!/^[A-Za-z][A-Za-z0-9]{1,15}$/.test(name)) return say("a-msg", "Names are 2 to 16 letters or numbers, starting with a letter, no spaces.");
  const bad = pinProblem($("a-pin").value, $("a-pin2").value);
  if (bad) return say("a-msg", bad);
  const tables = readTables("a-tables");
  if (!tables.length) return say("a-msg", "Pick at least one times table.");
  say("a-msg", "Adding...", true);
  try {
    await call("createChild", { name, pin: $("a-pin").value, tables }, await parentToken());
    $("a-name").value = "";
    $("a-pin").value = "";
    $("a-pin2").value = "";
    await loadKids();
    drawKids();
    say("d-msg", `${name} is ready! They log in with "${name}" and their PIN.`, true);
  } catch (e) {
    say("a-msg", friendly(e));
  }
}

function openEdit(k) {
  editing = k;
  $("e-title").textContent = k.name;
  makeTables("e-tables", k.tables);
  $("e-pin").value = "";
  $("e-pin2").value = "";
  $("e-delete").textContent = "Delete this child";
  show("edit-child");
}

async function saveTables() {
  const tables = readTables("e-tables");
  if (!tables.length) return say("e-msg", "Pick at least one times table.");
  try {
    await call("updateChild", { cid: editing.cid, tables }, await parentToken());
    editing.tables = tables;
    say("e-msg", "Saved. They'll get these next time they play.", true);
  } catch (e) {
    say("e-msg", friendly(e));
  }
}

async function savePin() {
  const bad = pinProblem($("e-pin").value, $("e-pin2").value);
  if (bad) return say("e-msg", bad);
  try {
    await call("updateChild", { cid: editing.cid, pin: $("e-pin").value }, await parentToken());
    $("e-pin").value = "";
    $("e-pin2").value = "";
    say("e-msg", "PIN changed.", true);
  } catch (e) {
    say("e-msg", friendly(e));
  }
}

async function deleteChild() {
  const b = $("e-delete");
  if (b.dataset.sure !== "1") {
    b.dataset.sure = "1";
    b.textContent = "Press again to delete for good";
    return say("e-msg", `This deletes ${editing.name} and all their progress. It can't be undone.`);
  }
  b.dataset.sure = "";
  try {
    await call("deleteChild", { cid: editing.cid }, await parentToken());
    await openDashboard();
    say("d-msg", "Deleted.", true);
  } catch (e) {
    say("e-msg", friendly(e));
  }
}

function logOutParent() {
  forgetParent();
  show("home");
}

async function deleteAccount() {
  const b = $("d-delete");
  if (b.dataset.sure !== "1") {
    b.dataset.sure = "1";
    b.textContent = "Press again: delete everything";
    return say("d-msg", "This deletes your account, every child and all their progress. It can't be undone.");
  }
  say("d-msg", "Deleting...", true);
  try {
    const token = await parentToken();
    await call("deleteFamily", {}, token);
    await post(AUTH + "delete?key=" + CFG.apiKey, { idToken: token });
    forgetParent();
    b.dataset.sure = "";
    b.textContent = "Delete my account";
    show("home");
  } catch (e) {
    say("d-msg", friendly(e));
  }
}

// ---------------------------------------------------------------- children

// ---------------------------------------------------------------- phones

// The game is made for iPads, tablets and computers. iPads report themselves as a Mac with a touch screen, so they pass.
function isPhone() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPod/.test(ua)) return true;
  if (/Android/.test(ua) && /Mobile/.test(ua)) return true;
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const short = Math.min(screen.width || 9999, screen.height || 9999);
  return touch && short < 600;
}

async function childLogin() {
  const username = $("cl-name").value.trim();
  const pin = $("cl-pin").value;
  if (!username || !/^[0-9]{4}$/.test(pin)) return say("cl-msg", "Type your name and your 4-number PIN.");
  say("cl-msg", "Checking...", true);
  try {
    const r = await call("childLogin", { username, pin });
    const d = await post(AUTH + "signInWithCustomToken?key=" + CFG.apiKey, { token: r.token, returnSecureToken: true });
    const session = {
      idToken: d.idToken,
      refreshToken: d.refreshToken,
      expires: Date.now() + (parseInt(d.expiresIn || "3600", 10) - 120) * 1000,
      fid: r.fid,
      cid: r.cid,
      name: r.name,
      tables: r.tables,
    };
    sessionStorage.setItem(CHILD_KEY, JSON.stringify(session));
    $("cl-pin").value = "";
    $("co-name").textContent = r.name;
    show("child-ok");
  } catch (e) {
    $("cl-pin").value = "";
    say("cl-msg", friendly(e));
  }
}

function childLogout() {
  sessionStorage.removeItem(CHILD_KEY);
  $("cl-name").value = "";
  show("home");
}

// ---------------------------------------------------------------- start up

function wire() {
  document.querySelectorAll("[data-go]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      ev.preventDefault();
      const to = el.dataset.go;
      if (to === "dashboard") openDashboard();
      else if (to === "child-login" && isPhone()) show("phone");
      else show(to);
    });
  });
  document.querySelectorAll("[data-tables]").forEach((el) => {
    el.addEventListener("click", () => setTables(el.dataset.tables, el.dataset.set));
  });
  $("pv-back").addEventListener("click", () => show(previous === "privacy" ? "home" : previous));
  $("pl-go").addEventListener("click", (e) => busy(e.currentTarget, parentLogin));
  $("pl-forgot").addEventListener("click", (e) => busy(e.currentTarget, forgotPassword));
  $("ps-go").addEventListener("click", (e) => busy(e.currentTarget, parentSignup));
  $("v-done").addEventListener("click", (e) => busy(e.currentTarget, verifiedNow));
  $("v-again").addEventListener("click", (e) => busy(e.currentTarget, resendVerify));
  $("a-go").addEventListener("click", (e) => busy(e.currentTarget, addChild));
  $("e-save-tables").addEventListener("click", (e) => busy(e.currentTarget, saveTables));
  $("e-save-pin").addEventListener("click", (e) => busy(e.currentTarget, savePin));
  $("e-delete").addEventListener("click", (e) => busy(e.currentTarget, deleteChild));
  $("d-out").addEventListener("click", logOutParent);
  $("d-delete").addEventListener("click", (e) => busy(e.currentTarget, deleteAccount));
  $("cl-go").addEventListener("click", (e) => busy(e.currentTarget, childLogin));
  $("co-enter").addEventListener("click", () => {
    if (isPhone()) show("phone");
    else window.location.href = "play/";
  });
  $("co-out").addEventListener("click", childLogout);
  // Enter key submits each form
  const enter = (inputId, buttonId) => $(inputId).addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") $(buttonId).click();
  });
  enter("pl-pass", "pl-go");
  enter("ps-pass2", "ps-go");
  enter("cl-pin", "cl-go");
  enter("a-pin2", "a-go");
  // PIN boxes only take numbers
  ["cl-pin", "a-pin", "a-pin2", "e-pin", "e-pin2"].forEach((id) => $(id).addEventListener("input", (ev) => {
    ev.target.value = ev.target.value.replace(/[^0-9]/g, "").slice(0, 4);
  }));
  makeTables("a-tables", ALL_TABLES);
}

async function start() {
  wire();
  if (isPhone()) $("device-note").textContent = "Children play on an iPad, tablet or computer. Grown-ups can manage accounts here.";
  // a child already logged in on this tab (e.g. came back from the game)
  try {
    const c = JSON.parse(sessionStorage.getItem(CHILD_KEY) || "null");
    if (c && c.name) {
      $("co-name").textContent = c.name;
      show("child-ok");
      return;
    }
  } catch (e) { /* ignore */ }
  // a parent who ticked "keep me logged in"
  let saved = "";
  try { saved = localStorage.getItem(PARENT_KEY) || ""; } catch (e) { saved = ""; }
  if (saved) {
    parent.refreshToken = saved;
    parent.keep = true;
    try {
      await refreshParent();
      if (await lookupParent()) {
        await openDashboard();
        return;
      }
    } catch (e) {
      forgetParent();
    }
  }
  show("home");
}

start();
