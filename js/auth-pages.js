import { doc, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  auth,
  db,
  isFirebaseConfigured,
  logOut,
  registerWithEmail,
  sendVerification,
  signInWithEmail,
  signInWithGoogle,
  upsertUserProfile,
  userIsAdmin,
  usesPasswordLogin,
  waitForUser,
  profilePhotoForUser,
  cachedIsAdmin
} from "./firebase.js";
import { siteConfirm } from "./confirm-dialog.js";

const page = document.body.dataset.authPage || "";
const notice = document.getElementById("configNotice");
const errorBox = document.getElementById("authError");
const okBox = document.getElementById("authOk");
const googleBtn = document.getElementById("googleBtn");
const emailForm = document.getElementById("emailForm");

if (!isFirebaseConfigured() && notice) {
  notice.classList.remove("hidden");
  if (googleBtn) googleBtn.disabled = true;
}

if (page === "login" && okBox && new URLSearchParams(location.search).get("deleted") === "1") {
  okBox.textContent = "Your account was deleted. You can register again anytime.";
  okBox.classList.remove("hidden");
  history.replaceState({}, "", "login.html");
}

function setAuthLoading(on, message = "") {
  const overlay = document.getElementById("authLoading");
  const text = document.getElementById("authLoadingText");
  if (text && message) text.textContent = message;
  if (overlay) {
    overlay.classList.toggle("hidden", !on);
    overlay.hidden = !on;
  }
  document.body.classList.toggle("auth-busy", on);
  emailForm?.querySelectorAll("input, button, select").forEach((el) => {
    el.disabled = on;
  });
  document.getElementById("verifiedBtn") && (document.getElementById("verifiedBtn").disabled = on);
  document.getElementById("resendBtn") && (document.getElementById("resendBtn").disabled = on);
  if (googleBtn) googleBtn.disabled = on || !isFirebaseConfigured();
}

function setButtonLoading(btn, on, label) {
  if (!btn) return;
  if (on) {
    if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
    btn.classList.add("is-loading");
    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner"></span>${label || "Please wait…"}`;
    return;
  }
  btn.classList.remove("is-loading");
  btn.disabled = false;
  if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
}

function showError(err) {
  setAuthLoading(false);
  if (!errorBox) return;
  const code = err?.code || "";
  if (code === "auth/unauthorized-domain") {
    const host = window.location.hostname || "(unknown host)";
    errorBox.innerHTML = `This site host is not allowed for Google sign-in: <strong>${host}</strong>.<br>
      In Firebase Console → Authentication → Settings → Authorized domains, add <strong>${host}</strong>
      (and <code>127.0.0.1</code> if you use that address). Then try again.`;
  } else {
    errorBox.textContent = err.message || "Something went wrong.";
  }
  errorBox.classList.remove("hidden");
  okBox?.classList.add("hidden");
}

function showOk(message) {
  if (!okBox) return;
  okBox.textContent = message;
  okBox.classList.remove("hidden");
  errorBox?.classList.add("hidden");
}

async function enterPortal(user, message = "Opening your dashboard…") {
  setAuthLoading(true, message);
  const cached = cachedIsAdmin(user.uid);
  const adminP = cached !== null ? Promise.resolve(cached) : userIsAdmin(user);
  upsertUserProfile(user, { light: true }).catch(() => {});
  const admin = await adminP;
  window.location.replace(admin ? "admin.html" : "student.html");
}

googleBtn?.addEventListener("click", async () => {
  errorBox?.classList.add("hidden");
  setButtonLoading(googleBtn, true, "Connecting to Google…");
  setAuthLoading(true, "Connecting to Google…");
  try {
    const cred = await signInWithGoogle();
    setAuthLoading(true, "Opening your dashboard…");
    await enterPortal(cred.user);
  } catch (err) {
    setButtonLoading(googleBtn, false);
    showError(err);
  }
});

emailForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBox?.classList.add("hidden");
  const email = emailForm.email.value.trim();
  const password = emailForm.password.value;
  const submitBtn = emailForm.querySelector('button[type="submit"]');
  try {
    if (page === "register") {
      const name = emailForm.name.value.trim();
      const confirm = emailForm.confirm.value;
      if (password !== confirm) {
        showError(new Error("Passwords do not match."));
        return;
      }
      setButtonLoading(submitBtn, true, "Creating account…");
      setAuthLoading(true, "Creating your account…");
      const cred = await registerWithEmail(email, password, name);
      if (db) {
        await setDoc(
          doc(db, "users", cred.user.uid),
          {
            email: cred.user.email,
            name: name || cred.user.displayName || "",
            photoURL: profilePhotoForUser({
              email: cred.user.email,
              displayName: name,
              providerData: [{ providerId: "password" }]
            }),
            role: "student",
            emailVerified: false,
            lastLoginAt: serverTimestamp()
          },
          { merge: true }
        );
      }
      setAuthLoading(false);
      setButtonLoading(submitBtn, false);
      showOk("Account created. Check your inbox and verify your email before logging in.");
      emailForm.classList.add("hidden");
      googleBtn?.classList.add("hidden");
      return;
    }
    setButtonLoading(submitBtn, true, "Signing in…");
    setAuthLoading(true, "Signing you in…");
    const cred = await signInWithEmail(email, password);
    if (usesPasswordLogin(cred.user) && !cred.user.emailVerified) {
      setAuthLoading(true, "Redirecting to verification…");
      window.location.replace("verify-email.html");
      return;
    }
    await enterPortal(cred.user, "Opening your dashboard…");
  } catch (err) {
    setButtonLoading(submitBtn, false);
    showError(err);
  }
});

document.getElementById("resendBtn")?.addEventListener("click", async () => {
  try {
    if (!auth?.currentUser) {
      showError(new Error("Sign in first, then resend the verification email."));
      return;
    }
    await sendVerification(auth.currentUser);
    showOk("Verification email sent. Check your inbox (and spam).");
  } catch (err) {
    showError(err);
  }
});

document.getElementById("verifiedBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("verifiedBtn");
  try {
    setButtonLoading(btn, true, "Checking…");
    setAuthLoading(true, "Checking verification…");
    if (!auth?.currentUser) {
      window.location.replace("login.html");
      return;
    }
    await auth.currentUser.reload();
    if (!auth.currentUser.emailVerified) {
      setButtonLoading(btn, false);
      showError(new Error("Email is not verified yet. Open the link in your inbox first."));
      return;
    }
    await enterPortal(auth.currentUser);
  } catch (err) {
    setButtonLoading(btn, false);
    showError(err);
  }
});

document.getElementById("verifyLogout")?.addEventListener("click", async () => {
  const ok = await siteConfirm({
    title: "Return to login?",
    message: "This will sign you out. You can sign in again after verifying your email.",
    confirmLabel: "Sign out",
    cancelLabel: "Stay here",
    danger: true
  });
  if (!ok) return;
  logOut().then(() => (location.href = "login.html"));
});

if (page === "verify") {
  waitForUser().then((user) => {
    if (!user) window.location.replace("login.html");
  });
}

if ((page === "login" || page === "register") && isFirebaseConfigured()) {
  setAuthLoading(true, "Checking your session…");
  waitForUser()
    .then(async (user) => {
      if (!user) {
        setAuthLoading(false);
        return;
      }
      if (usesPasswordLogin(user) && !user.emailVerified) {
        setAuthLoading(false);
        if (page === "login") window.location.replace("verify-email.html");
        return;
      }
      await enterPortal(user, "Opening your dashboard…");
    })
    .catch(() => setAuthLoading(false));
}
