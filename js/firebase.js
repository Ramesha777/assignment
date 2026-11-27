import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  updatePassword,
  updateEmail,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, deleteDoc, doc, getDoc, getDocs, getFirestore, query, serverTimestamp, setDoc, where } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { get, getDatabase, onValue, push, ref as rtdbRef, remove, set, update } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { deleteObject, getStorage, listAll, ref as storageRef } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

let app = null;
let auth = null;
let db = null;
let rtdb = null;
let storage = null;

if (isFirebaseConfigured()) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
  try {
    rtdb = getDatabase(app);
  } catch {
    rtdb = null;
  }
}

export { auth, db, rtdb, storage, isFirebaseConfigured };

export function usesPasswordLogin(user) {
  return Boolean(user?.providerData?.some((p) => p.providerId === "password"));
}

export function nameFromEmail(email) {
  const local = String(email || "").split("@")[0].replace(/[._+\-]+/g, " ").trim();
  if (!local) return "User";
  return local.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function accountName(person) {
  const named = String(person?.displayName || person?.name || "").trim();
  if (named) return named;
  return nameFromEmail(person?.email);
}

export function profilePhotoForUser(user) {
  const email = String(user?.email || "student").trim().toLowerCase();
  const name = accountName(user);
  const url = String(user?.photoURL || "").trim();
  if (url && !url.includes("dicebear.com")) {
    return url;
  }
  return `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}&backgroundColor=1c3554,2c5e4a,4a3f2a&textColor=ffffff&fontSize=42`;
}

export function applyProfilePhoto(img, user) {
  if (!img || !user) return;
  img.src = profilePhotoForUser(user);
  img.alt = accountName(user);
  img.referrerPolicy = "no-referrer";
}

function adminCacheKey(uid) {
  return `edumateIsAdmin:${uid}`;
}

export function cachedIsAdmin(uid) {
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(adminCacheKey(uid));
    if (!raw) return null;
    const [flag, at] = raw.split(":");
    if (!at || Date.now() - Number(at) > 8 * 60 * 1000) return null;
    return flag === "1";
  } catch {
    return null;
  }
}

export function setAdminCache(uid, isAdmin) {
  if (!uid) return;
  try {
    sessionStorage.setItem(adminCacheKey(uid), `${isAdmin ? "1" : "0"}:${Date.now()}`);
  } catch {
    /* ignore */
  }
}

function superCacheKey(uid) {
  return `edumateIsSuper:${uid}`;
}

export function setSuperCache(uid, isSuper) {
  if (!uid) return;
  try {
    sessionStorage.setItem(superCacheKey(uid), `${isSuper ? "1" : "0"}:${Date.now()}`);
  } catch {
    /* ignore */
  }
  if (isSuper) setAdminCache(uid, true);
}

export function cachedIsSuper(uid) {
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(superCacheKey(uid));
    if (!raw) return null;
    const [flag, at] = raw.split(":");
    if (!at || Date.now() - Number(at) > 8 * 60 * 1000) return null;
    return flag === "1";
  } catch {
    return null;
  }
}

export async function userIsSuperAdmin(user, { skipCache = false } = {}) {
  if (!user || !db) return false;
  if (!skipCache) {
    const cached = cachedIsSuper(user.uid);
    if (cached !== null) return cached;
  }
  const snap = await getDoc(doc(db, "admins", user.uid));
  const ok = snap.exists() && snap.data()?.superAdmin === true;
  setSuperCache(user.uid, ok);
  return ok;
}

export async function ensureSuperAdminExists(user) {
  if (!db || !user) return false;
  const mine = await getDoc(doc(db, "admins", user.uid));
  if (!mine.exists()) return false;
  if (mine.data()?.superAdmin === true) {
    setSuperCache(user.uid, true);
    return true;
  }
  const all = await getDocs(collection(db, "admins"));
  if (all.docs.some((d) => d.data()?.superAdmin === true)) return false;
  await setDoc(mine.ref, { superAdmin: true, superAdminSince: serverTimestamp() }, { merge: true });
  await setDoc(doc(db, "users", user.uid), { role: "superadmin" }, { merge: true });
  setSuperCache(user.uid, true);
  return true;
}

export async function userIsAdmin(user, { skipCache = false } = {}) {
  if (!user || !db) return false;
  if (!skipCache) {
    const cached = cachedIsAdmin(user.uid);
    if (cached !== null) return cached;
  }
  const snap = await getDoc(doc(db, "admins", user.uid));
  const ok = snap.exists();
  setAdminCache(user.uid, ok);
  return ok;
}

function requireRtdb() {
  if (!rtdb) throw new Error("Realtime Database is not enabled. Create it in Firebase Console and set databaseURL in js/firebase-config.js.");
}

export async function setRtdbAdminAccess(uid, enabled) {
  if (!rtdb || !uid) return;
  if (enabled) {
    await set(rtdbRef(rtdb, `admins/${uid}`), true);
    const setup = await get(rtdbRef(rtdb, "adminSetup"));
    if (!setup.exists()) {
      await set(rtdbRef(rtdb, "adminSetup"), { createdBy: uid, createdAt: Date.now() });
    }
    return;
  }
  await remove(rtdbRef(rtdb, `admins/${uid}`));
}

export async function ensureChatThread(uid, student = {}) {
  requireRtdb();
  if (!uid) return;
  const photoURL = student.photoURL || profilePhotoForUser(student);
  const snap = await get(rtdbRef(rtdb, `chatThreads/${uid}`));
  if (snap.exists()) {
    const patch = {};
    const email = student.email || "";
    const name = student.name || student.displayName || accountName(student);
    if (email) patch.studentEmail = email;
    if (name) patch.studentName = name;
    if (photoURL) patch.studentPhotoURL = photoURL;
    if (Object.keys(patch).length) await update(rtdbRef(rtdb, `chatThreads/${uid}`), patch);
    return;
  }
  await set(rtdbRef(rtdb, `chatThreads/${uid}`), {
    studentUid: uid,
    studentEmail: student.email || "",
    studentName: student.name || student.displayName || accountName(student),
    studentPhotoURL: photoURL || "",
    lastMessage: "",
    lastAt: Date.now()
  });
}

export function listenChatThread(uid, callback) {
  if (!rtdb || !uid) {
    callback(null);
    return () => {};
  }
  return onValue(
    rtdbRef(rtdb, `chatThreads/${uid}`),
    (snap) => callback(snap.exists() ? { id: uid, ...snap.val() } : null),
    () => callback(null)
  );
}

export function listenChatThreads(callback) {
  if (!rtdb) {
    callback([]);
    return () => {};
  }
  return onValue(
    rtdbRef(rtdb, "chatThreads"),
    (snap) => {
      const val = snap.val() || {};
      const list = Object.entries(val)
        .map(([id, c]) => ({ id, ...c }))
        .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
      callback(list);
    },
    () => callback([])
  );
}

export function listenChatMessages(uid, callback) {
  if (!rtdb || !uid) {
    callback([]);
    return () => {};
  }
  return onValue(
    rtdbRef(rtdb, `chatMessages/${uid}`),
    (snap) => {
      const val = snap.val() || {};
      const list = Object.entries(val)
        .map(([id, m]) => ({ id, ...m }))
        .filter((m) => m.type !== "payment")
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      callback(list);
    },
    () => callback([])
  );
}

export async function sendChatMessage({ chatUid, senderId, senderRole, senderName = "", text = "", fileMeta = null, student = null }) {
  requireRtdb();
  if (!chatUid || !senderId) return;
  const trimmed = String(text || "").trim();
  if (!trimmed && !fileMeta) return;
  const payload = {
    text: trimmed || (fileMeta ? `Sent a file: ${fileMeta.fileName}` : ""),
    senderId,
    senderRole,
    senderName: senderName || "",
    type: fileMeta ? "file" : "text",
    createdAt: Date.now()
  };
  if (fileMeta) {
    payload.fileUrl = fileMeta.fileUrl || "";
    payload.fileName = fileMeta.fileName || "";
    payload.fileContentType = fileMeta.fileContentType || "";
    payload.filePath = fileMeta.filePath || "";
  }
  await push(rtdbRef(rtdb, `chatMessages/${chatUid}`), payload);
  const prevSnap = await get(rtdbRef(rtdb, `chatThreads/${chatUid}`));
  const prev = prevSnap.exists() ? prevSnap.val() : {};
  const thread = {
    studentUid: chatUid,
    lastMessage: fileMeta ? `📎 ${fileMeta.fileName}` : trimmed,
    lastAt: Date.now(),
    lastSenderId: senderId,
    lastSenderRole: senderRole
  };
  if (senderRole === "student") {
    thread.adminUnread = Number(prev.adminUnread || 0) + 1;
  } else {
    thread.studentUnread = Number(prev.studentUnread || 0) + 1;
  }
  if (student) {
    thread.studentEmail = student.email || "";
    thread.studentName = student.name || student.displayName || accountName(student);
    thread.studentPhotoURL = student.photoURL || profilePhotoForUser(student);
  }
  await update(rtdbRef(rtdb, `chatThreads/${chatUid}`), thread);
}

export async function markChatThreadRead(chatUid, role) {
  if (!rtdb || !chatUid) return;
  const field = role === "admin" ? "adminUnread" : "studentUnread";
  await update(rtdbRef(rtdb, `chatThreads/${chatUid}`), { [field]: 0 }).catch(() => {});
}

export async function deleteRtdbChat(uid) {
  if (!rtdb || !uid) return;
  await Promise.all([
    remove(rtdbRef(rtdb, `chatThreads/${uid}`)).catch(() => {}),
    remove(rtdbRef(rtdb, `chatMessages/${uid}`)).catch(() => {})
  ]);
}

export async function purgeFirestoreChats() {
  if (!db) return 0;
  const chatsSnap = await getDocs(collection(db, "chats"));
  for (const chatDoc of chatsSnap.docs) {
    const messagesSnap = await getDocs(collection(db, "chats", chatDoc.id, "messages"));
    await Promise.all(messagesSnap.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(chatDoc.ref).catch(() => {});
  }
  return chatsSnap.size;
}

export async function ensureAdminBootstrap(user) {
  if (!db || !user) return;
  try {
    if (sessionStorage.getItem("edumateAdminSetup") === "1") return;
  } catch {
    /* ignore */
  }
  const setupRef = doc(db, "settings", "adminSetup");
  const setup = await getDoc(setupRef);
  if (setup.exists()) {
    try {
      sessionStorage.setItem("edumateAdminSetup", "1");
    } catch {
      /* ignore */
    }
    return;
  }
  await setDoc(doc(db, "admins", user.uid), {
    email: user.email || "",
    name: user.displayName || "",
    superAdmin: true,
    createdAt: serverTimestamp()
  });
  setSuperCache(user.uid, true);
  await setDoc(setupRef, {
    createdBy: user.uid,
    createdAt: serverTimestamp()
  });
  await setRtdbAdminAccess(user.uid, true).catch(() => {});
  try {
    sessionStorage.setItem("edumateAdminSetup", "1");
  } catch {
    /* ignore */
  }
}

export async function upsertUserProfile(user, { light = false } = {}) {
  if (!db || !user) return;
  if (light) {
    try {
      if (sessionStorage.getItem(`edumateProfile:${user.uid}`) === "1") return;
    } catch {
      /* ignore */
    }
  }
  await ensureAdminBootstrap(user);
  const admin = await userIsAdmin(user);
  const superAdmin = admin ? await userIsSuperAdmin(user) : false;
  const role = superAdmin ? "superadmin" : admin ? "admin" : "student";
  const userRef = doc(db, "users", user.uid);
  const existing = await getDoc(userRef);
  const existingData = existing.exists() ? existing.data() : {};
  const name = String(existingData.name || "").trim() || accountName({ displayName: user.displayName, email: user.email });
  const photoURL = profilePhotoForUser({ ...user, displayName: name, email: user.email });
  try {
    const patch = {};
    if (!user.displayName && name) patch.displayName = name;
    if (usesPasswordLogin(user) && user.photoURL !== photoURL) patch.photoURL = photoURL;
    if (Object.keys(patch).length) await updateProfile(user, patch);
  } catch {
    /* ignore profile update errors */
  }
  const profile = {
    email: user.email || existingData.email || "",
    name,
    photoURL,
    emailVerified: Boolean(user.emailVerified),
    lastLoginAt: serverTimestamp()
  };
  if (!existing.exists()) {
    await setDoc(userRef, {
      ...profile,
      phone: "",
      whatsapp: "",
      role
    });
  } else {
    await setDoc(userRef, { ...profile, role }, { merge: true });
  }
  if (admin) await setRtdbAdminAccess(user.uid, true).catch(() => {});
  try {
    sessionStorage.setItem(`edumateProfile:${user.uid}`, "1");
  } catch {
    /* ignore */
  }
}

export async function loadStudentProfile(uid) {
  if (!db || !uid) return null;
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function saveStudentProfileDetails({ name, email, phone, whatsapp, currentPassword = "" } = {}) {
  if (!auth?.currentUser || !db) throw new Error("Not signed in.");
  const user = auth.currentUser;
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();
  const cleanWhatsapp = String(whatsapp || "").trim();
  if (!cleanName) throw new Error("Name is required.");
  if (!cleanEmail) throw new Error("Email is required.");

  if (usesPasswordLogin(user) && cleanEmail !== String(user.email || "").toLowerCase()) {
    if (!currentPassword) throw new Error("Enter your current password to change email.");
    const cred = EmailAuthProvider.credential(user.email || "", currentPassword);
    await reauthenticateWithCredential(user, cred);
    await updateEmail(user, cleanEmail);
  } else if (!usesPasswordLogin(user) && cleanEmail !== String(user.email || "").toLowerCase()) {
    throw new Error("Email for Google accounts is managed by Google and cannot be changed here.");
  }

  try {
    await updateProfile(user, { displayName: cleanName });
  } catch {
    /* ignore */
  }

  await setDoc(
    doc(db, "users", user.uid),
    {
      name: cleanName,
      email: usesPasswordLogin(user) ? cleanEmail : user.email || cleanEmail,
      phone: cleanPhone,
      whatsapp: cleanWhatsapp,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  return {
    name: cleanName,
    email: auth.currentUser?.email || cleanEmail,
    phone: cleanPhone,
    whatsapp: cleanWhatsapp
  };
}

export async function clearStudentProfileField(field) {
  if (!auth?.currentUser || !db) throw new Error("Not signed in.");
  if (field !== "phone" && field !== "whatsapp") throw new Error("Only phone or WhatsApp can be cleared.");
  await setDoc(doc(db, "users", auth.currentUser.uid), { [field]: "", updatedAt: serverTimestamp() }, { merge: true });
}

export function verificationContinueUrl() {
  const host = window.location.hostname;
  const origin = window.location.origin;
  if (host === "localhost" || host.endsWith(".firebaseapp.com") || host.endsWith(".web.app")) {
    return `${origin}/login.html`;
  }
  return `https://${firebaseConfig.authDomain}/`;
}

export async function sendVerification(user) {
  if (!user) throw new Error("Not signed in.");
  try {
    await sendEmailVerification(user, {
      url: verificationContinueUrl(),
      handleCodeInApp: false
    });
  } catch (err) {
    if (err?.code === "auth/unauthorized-continue-uri") {
      await sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

export async function signInWithGoogle() {
  if (!auth) throw new Error("Firebase is not configured. See FIREBASE_SETUP.md.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

export async function signInWithEmail(email, password) {
  if (!auth) throw new Error("Firebase is not configured. See FIREBASE_SETUP.md.");
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerWithEmail(email, password, displayName) {
  if (!auth) throw new Error("Firebase is not configured. See FIREBASE_SETUP.md.");
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName) {
    await updateProfile(cred.user, { displayName });
  }
  await sendVerification(cred.user);
  return cred;
}

export function logOut() {
  if (!auth) return Promise.resolve();
  return signOut(auth);
}

async function deleteQueryDocs(q) {
  const snap = await getDocs(q);
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  return snap.size;
}

async function deleteStorageFolder(path) {
  if (!storage) return;
  try {
    const folder = storageRef(storage, path);
    const listed = await listAll(folder);
    await Promise.all(listed.items.map((item) => deleteObject(item).catch(() => {})));
    await Promise.all(listed.prefixes.map((p) => deleteStorageFolder(p.fullPath)));
  } catch {
    /* folder may not exist */
  }
}

export async function reauthenticateForDelete(password = "") {
  if (!auth?.currentUser) throw new Error("Not signed in.");
  const user = auth.currentUser;
  if (usesPasswordLogin(user)) {
    if (!password) throw new Error("Enter your password to confirm deletion.");
    const cred = EmailAuthProvider.credential(user.email || "", password);
    await reauthenticateWithCredential(user, cred);
    return;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  await reauthenticateWithPopup(user, provider);
}

export async function changePasswordWithCurrent(currentPassword, newPassword) {
  if (!auth?.currentUser) throw new Error("Not signed in.");
  const user = auth.currentUser;
  if (!usesPasswordLogin(user)) {
    throw new Error("Password change is only available for email/password accounts. Use Google account settings for Google sign-in.");
  }
  const current = String(currentPassword || "");
  const next = String(newPassword || "");
  if (!current) throw new Error("Enter your current password.");
  if (next.length < 6) throw new Error("New password must be at least 6 characters.");
  if (current === next) throw new Error("New password must be different from the current password.");
  const cred = EmailAuthProvider.credential(user.email || "", current);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, next);
}

export async function deleteStudentAccount() {
  if (!auth?.currentUser || !db) throw new Error("Not signed in.");
  const user = auth.currentUser;
  const uid = user.uid;
  if (await userIsAdmin(user)) {
    throw new Error("Admin accounts cannot be deleted from the student portal.");
  }

  const userSnap = await getDoc(doc(db, "users", uid));
  const referralCode = String(userSnap.exists() ? userSnap.data().referralCode || "" : "")
    .trim()
    .toUpperCase();

  const submissionSnap = await getDocs(query(collection(db, "submissions"), where("studentUid", "==", uid)));
  for (const d of submissionSnap.docs) {
    const files = d.data().files || [];
    for (const f of files) {
      if (f.path) {
        try {
          await deleteObject(storageRef(storage, f.path));
        } catch {
          /* ignore missing file */
        }
      }
    }
    await deleteDoc(d.ref);
  }

  const turnitinSnap = await getDocs(query(collection(db, "turnitinChecks"), where("studentUid", "==", uid)));
  for (const d of turnitinSnap.docs) {
    const data = d.data() || {};
    const paths = [];
    if (data.file?.path) paths.push(data.file.path);
    for (const report of data.reports || []) {
      if (report?.path) paths.push(report.path);
    }
    for (const path of paths) {
      try {
        await deleteObject(storageRef(storage, path));
      } catch {
        /* ignore missing file */
      }
    }
    await deleteDoc(d.ref);
  }

  await deleteQueryDocs(query(collection(db, "assignments"), where("studentUid", "==", uid)));
  await deleteQueryDocs(query(collection(db, "deadlineWarnings"), where("studentUid", "==", uid))).catch(() => {});
  await deleteRtdbChat(uid);
  const alertSnap = await getDocs(collection(db, "userAlerts", uid, "items"));
  await Promise.all(alertSnap.docs.map((d) => deleteDoc(d.ref)));

  await deleteDoc(doc(db, "ratings", uid)).catch(() => {});
  await deleteQueryDocs(query(collection(db, "feedback"), where("studentUid", "==", uid)));
  await deleteDoc(doc(db, "paymentReveals", uid)).catch(() => {});
  await deleteDoc(doc(db, "referralUsages", uid)).catch(() => {});
  if (referralCode) {
    await deleteDoc(doc(db, "referralCodes", referralCode)).catch(() => {});
  }
  await deleteDoc(doc(db, "users", uid)).catch(() => {});

  await deleteStorageFolder(`submissions/${uid}`);
  await deleteStorageFolder(`turnitin/${uid}`);
  await deleteStorageFolder(`chats/${uid}`);

  await deleteUser(user);
}

export async function waitForUser() {
  if (!auth) return null;
  if (typeof auth.authStateReady === "function") {
    await auth.authStateReady();
    return auth.currentUser;
  }
  if (auth.currentUser) return auth.currentUser;
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      resolve(user);
    });
  });
}

export async function ensureVerified(user, { reload = false } = {}) {
  if (!user || !auth) return false;
  if (reload) await user.reload();
  const fresh = auth.currentUser || user;
  if (usesPasswordLogin(fresh) && !fresh.emailVerified) {
    window.location.replace("verify-email.html");
    return false;
  }
  return true;
}

export async function redirectIfWrongRole(user, expected) {
  if (!user) {
    window.location.replace("login.html");
    return false;
  }
  if (!(await ensureVerified(user))) return false;
  const cached = cachedIsAdmin(user.uid);
  let admin;
  if (cached !== null) {
    admin = cached;
    ensureAdminBootstrap(user).catch(() => {});
  } else {
    await ensureAdminBootstrap(user);
    admin = await userIsAdmin(user);
  }
  if (expected === "admin" && !admin) {
    window.location.replace("student.html");
    return false;
  }
  if (expected === "student" && admin) {
    window.location.replace("admin.html");
    return false;
  }
  return true;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatTime(ts) {
  if (!ts) return "";
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  return date.toLocaleString();
}

export function looksLikeImageUrl(url) {
  const u = String(url || "").trim();
  if (!u) return false;
  if (/^data:image\//i.test(u)) return true;
  if (!/^https?:\/\//i.test(u)) return false;
  return /\.(png|jpe?g|gif|webp|svg|bmp)(\?|$)/i.test(u) || /qr|image|upload|firebasestorage|googleusercontent|imgur|cloudinary/i.test(u) || true;
}

export function qrImageHtml(url, maxWidth = 220) {
  const u = String(url || "").trim();
  if (!u || !looksLikeImageUrl(u)) return "";
  return `<img class="qr-image" src="${escapeHtml(u)}" alt="Payment QR code" style="max-width:${maxWidth}px;width:100%;height:auto;display:block;margin-top:10px;border-radius:10px;background:#fff;padding:8px">`;
}

export function paymentQrFromText(text) {
  const match = String(text || "").match(/QR:\s*(\S+)/i);
  return match ? match[1] : "";
}

export function isImageFile(name = "", contentType = "") {
  return /^image\//i.test(contentType) || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name);
}

export function adminNameColor(idOrName) {
  const s = String(idOrName || "admin");
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash * 33 + s.charCodeAt(i)) >>> 0;
  const palette = ["#c2255c", "#9c36b5", "#4263eb", "#1c7ed6", "#0c8599", "#2b8a3e", "#e67700", "#d9480f", "#5f3dc4", "#087f5b"];
  return palette[hash % palette.length];
}

export function chatBubbleHtml(m, currentUid = "") {
  const mine = Boolean(currentUid) && m.senderId === currentUid;
  const isAdminMsg = m.senderRole === "admin";
  const cls = m.type === "payment" ? "payment" : mine ? "mine" : "theirs";
  const name = String(m.senderName || "").trim();
  const role = isAdminMsg ? "Admin" : m.senderRole === "student" ? "Student" : "";
  const adminColor = isAdminMsg ? adminNameColor(m.senderId || name) : "";
  let who;
  if (mine) {
    who = "You";
  } else if (isAdminMsg) {
    const named = escapeHtml(name || "Admin");
    who = name
      ? `<span class="chat-admin-name" style="color:${adminColor}">${named}</span> · Admin`
      : `<span class="chat-admin-name" style="color:${adminColor}">Admin</span>`;
  } else {
    who = escapeHtml([name, role].filter(Boolean).join(" · ") || "Student");
  }
  const qrUrl = m.qrUrl || (m.type === "payment" ? paymentQrFromText(m.text) : "");
  const qr = m.type === "payment" ? qrImageHtml(qrUrl) : "";
  const body = escapeHtml(m.text || "").replace(/\n/g, "<br>");
  let fileHtml = "";
  if (m.fileUrl) {
    const fileName = escapeHtml(m.fileName || "Attachment");
    if (isImageFile(m.fileName, m.fileContentType)) {
      fileHtml = `<a href="${escapeHtml(m.fileUrl)}" target="_blank" rel="noopener"><img class="chat-attach-img" src="${escapeHtml(m.fileUrl)}" alt="${fileName}"></a>`;
    } else {
      fileHtml = `<a class="chat-attach-link" href="${escapeHtml(m.fileUrl)}" target="_blank" rel="noopener">📎 ${fileName}</a>`;
    }
  }
  const accent = !mine && isAdminMsg ? ` style="border-left:4px solid ${adminColor}"` : "";
  return `<div class="bubble ${cls}${!mine && isAdminMsg ? " from-admin" : ""}"${accent}><div class="muted">${who} · ${formatTime(m.createdAt)}</div>${body ? `<div>${body}</div>` : ""}${fileHtml}${qr}</div>`;
}
