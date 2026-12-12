// A & T World - the page the links in Firebase emails open (confirm email, reset password).
// Nothing is used up until a person presses the button, so mail scanners that open links can't spoil them.
"use strict";
// Always use the secure https:// address (the game won't start without it, and logins need it).
if (location.protocol === "http:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  location.replace("https://" + location.host + location.pathname + location.search + location.hash);
}

const API_KEY = "AIzaSyBeV1E7G2V5O80E2jAszzz1Fuvif2Yt3u8";
const AUTH = "https://identitytoolkit.googleapis.com/v1/accounts:";
const MIN_PASSWORD = 10;
const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode") || "";
const code = params.get("oobCode") || "";
// take the one-time code out of the address bar and browser history straight away
history.replaceState(null, "", window.location.pathname);

function show(id) {
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== id; });
}
function say(id, text, good = false) {
  $(id).textContent = text;
  $(id).classList.toggle("good", good);
}
function finish(title, text, ok = true) {
  $("done-title").textContent = title;
  $("done-text").textContent = text;
  document.querySelector("#done .star").textContent = ok ? "✅" : "⚠️";
  show("done");
}

async function post(endpoint, body) {
  let res;
  try {
    res = await fetch(AUTH + endpoint + "?key=" + API_KEY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error("NETWORK");
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((d.error && d.error.message) || "ERROR_" + res.status);
  return d;
}

function problem(e) {
  const c = String(e.message || e);
  if (c === "NETWORK") return "Can't reach the internet. Check the connection and try again.";
  if (c.startsWith("EXPIRED_OOB_CODE") || c.startsWith("INVALID_OOB_CODE")) {
    return "This link has expired or has already been used. If you've already confirmed, just log in. " +
      "Otherwise, log in and press \"Send the email again\".";
  }
  if (c.startsWith("WEAK_PASSWORD") || c.startsWith("PASSWORD_DOES_NOT_MEET_REQUIREMENTS")) {
    return `Please choose a stronger password: at least ${MIN_PASSWORD} characters, mixing letters and numbers.`;
  }
  if (c.startsWith("USER_DISABLED")) return "This account has been switched off.";
  return "Something went wrong (" + c + "). Please try again.";
}

async function confirmEmail() {
  const b = $("verify-go");
  b.disabled = true;
  say("verify-msg", "Confirming...", true);
  try {
    await post("update", { oobCode: code });
    finish("Email confirmed!", "Go back to A & T World and press \"I've clicked the link\", or log in as a grown-up.");
  } catch (e) {
    const msg = problem(e);
    if (String(e.message).includes("OOB_CODE")) finish("Link not working", msg, false);
    else say("verify-msg", msg);
  } finally {
    b.disabled = false;
  }
}

async function startReset() {
  try {
    // checks the link is good and shows which account it's for (doesn't change anything yet)
    const d = await post("resetPassword", { oobCode: code });
    $("reset-email").textContent = d.email || "your account";
    show("reset");
  } catch (e) {
    finish("Link not working", problem(e), false);
  }
}

async function saveNewPassword() {
  const p1 = $("reset-pass").value;
  if (p1.length < MIN_PASSWORD || !/[A-Za-z]/.test(p1) || !/[0-9]/.test(p1)) {
    return say("reset-msg", `The password needs at least ${MIN_PASSWORD} characters, with letters and numbers.`);
  }
  if (p1 !== $("reset-pass2").value) return say("reset-msg", "The two passwords don't match.");
  const b = $("reset-go");
  b.disabled = true;
  say("reset-msg", "Saving...", true);
  try {
    await post("resetPassword", { oobCode: code, newPassword: p1 });
    $("reset-pass").value = "";
    $("reset-pass2").value = "";
    finish("Password changed", "You can now log in with your new password.");
  } catch (e) {
    say("reset-msg", problem(e));
  } finally {
    b.disabled = false;
  }
}

$("verify-go").addEventListener("click", confirmEmail);
$("reset-go").addEventListener("click", saveNewPassword);
$("reset-pass2").addEventListener("keydown", (ev) => { if (ev.key === "Enter") saveNewPassword(); });

if (!code) {
  finish("Nothing to do here", "This page is for the links in A & T World emails.", false);
} else if (mode === "verifyEmail") {
  show("verify");
} else if (mode === "resetPassword") {
  startReset();
} else {
  finish("Link not recognised", "This link isn't one we can use. Please log in and try again.", false);
}
