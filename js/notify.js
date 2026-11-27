import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { auth, db, escapeHtml, formatTime } from "./firebase.js";
import { ADMIN_NOTIFY_EMAIL } from "./firebase-config.js";
import { deadlinePhrase, deadlineState } from "./deadline.js";

function asText(value) {
  if (value == null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function sendAdminEmail({ title, body, extra = {} } = {}) {
  const to = String(ADMIN_NOTIFY_EMAIL || "").trim();
  if (!to) return false;
  const payload = {
    _subject: title || "EDU Mate notification",
    _template: "table",
    _captcha: "false",
    message: body || "",
    name: asText(extra.name),
    title: asText(extra.title),
    deadline: asText(extra.deadline),
    email: asText(extra.email),
    type: asText(extra.type)
  };
  const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(to)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error("Could not send admin email.");
  return true;
}

export async function notifyAdmins({ type, title, body, tab = "assignments", extra = {} } = {}) {
  if (!db) return;
  await addDoc(collection(db, "adminAlerts"), {
    type: String(type || "info"),
    title: String(title || "Notification").slice(0, 200),
    body: String(body || "").slice(0, 2000),
    tab: String(tab || "dashboard"),
    extra,
    read: false,
    createdAt: serverTimestamp(),
    fromUid: auth.currentUser?.uid || "",
    fromEmail: auth.currentUser?.email || ""
  });
  sendAdminEmail({ title, body, extra: { ...extra, type } }).catch(() => {});
}

const deadlineWarned = new Set();

export async function warnIfDeadlineClose(assignment) {
  if (!db || !assignment?.id) return;
  const due = deadlineState(assignment);
  if (!due.soon || !due.value || !assignment.studentUid) return;
  const key = `${assignment.id}:${due.value}`;
  if (deadlineWarned.has(key)) return;
  deadlineWarned.add(key);

  let claimed = false;
  try {
    claimed = await runTransaction(db, async (tx) => {
      const ref = doc(db, "deadlineWarnings", assignment.id);
      const snap = await tx.get(ref);
      if (snap.exists() && snap.data()?.deadline === due.value) return false;
      tx.set(ref, {
        assignmentId: assignment.id,
        studentUid: assignment.studentUid,
        deadline: due.value,
        title: String(assignment.title || "").slice(0, 200),
        warnedAt: serverTimestamp()
      });
      return true;
    });
  } catch {
    return;
  }
  if (!claimed) return;

  const phrase = deadlinePhrase(due);
  const name = assignment.title || "Assignment";
  const who = assignment.studentName || assignment.studentEmail || "A student";
  await Promise.all([
    notifyStudent(assignment.studentUid, {
      type: "deadline",
      title: `Deadline soon: ${name}`,
      body: `${name} is ${phrase} (${due.label}).`,
      tab: "progress",
      extra: { title: name, deadline: due.value }
    }).catch(() => {}),
    notifyAdmins({
      type: "deadline",
      title: `Deadline soon: ${name}`,
      body: `${who}: ${name} is ${phrase} (${due.label}).`,
      tab: "assignments",
      extra: {
        title: name,
        deadline: due.value,
        name: assignment.studentName || "",
        email: assignment.studentEmail || ""
      }
    }).catch(() => {})
  ]);
}

export async function notifyStudent(uid, { type, title, body, tab = "dashboard", extra = {} } = {}) {
  if (!db || !uid) return;
  await addDoc(collection(db, "userAlerts", uid, "items"), {
    type: String(type || "info"),
    title: String(title || "Notification").slice(0, 200),
    body: String(body || "").slice(0, 2000),
    tab: String(tab || "dashboard"),
    extra,
    read: false,
    createdAt: serverTimestamp()
  });
}

export async function markAlertRead(isAdmin, alertId, uid) {
  if (!db || !alertId) return;
  if (isAdmin) {
    await updateDoc(doc(db, "adminAlerts", alertId), { read: true });
    return;
  }
  if (!uid) return;
  await updateDoc(doc(db, "userAlerts", uid, "items", alertId), { read: true });
}

export async function deleteUserAlerts(uid) {
  if (!db || !uid) return;
  const snap = await getDocs(collection(db, "userAlerts", uid, "items"));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
}

function pingBrowser(title, body) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (!document.hidden && document.hasFocus()) return;
  try {
    new Notification(title || "EDU Mate", { body: body || "", silent: false });
  } catch {
    /* ignore */
  }
}

export function initAlertBell({ isAdmin = false, getUid = () => "" } = {}) {
  const bell = document.getElementById("notifyBell");
  const badge = document.getElementById("notifyBadge");
  const panel = document.getElementById("notifyPanel");
  const listEl = document.getElementById("notifyList");
  if (!bell || !panel || !listEl || !db) return () => {};

  let ready = false;
  const uid = () => getUid() || auth.currentUser?.uid || "";

  const render = (items) => {
    const unread = items.filter((a) => !a.read).length;
    if (badge) {
      if (!unread) {
        badge.hidden = true;
        badge.textContent = "";
      } else {
        badge.hidden = false;
        badge.textContent = unread > 99 ? "99+" : String(unread);
      }
    }
    bell.classList.toggle("has-unread", unread > 0);
    listEl.innerHTML = items.length
      ? items
          .slice(0, 40)
          .map(
            (a) => `<button type="button" class="notify-item ${a.read ? "" : "unread"}" data-alert="${escapeHtml(a.id)}" data-tab="${escapeHtml(a.tab || "dashboard")}">
              <strong>${escapeHtml(a.title || "Notification")}</strong>
              <span>${escapeHtml(a.body || "")}</span>
              <em>${escapeHtml(formatTime(a.createdAt))}</em>
            </button>`
          )
          .join("")
      : `<p class="muted" style="padding:12px">No notifications yet.</p>`;
  };

  const target = isAdmin ? collection(db, "adminAlerts") : collection(db, "userAlerts", uid(), "items");
  const unsub = onSnapshot(
    target,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.seconds || b.createdAt || 0) - (a.createdAt?.seconds || a.createdAt || 0));
      render(items);
      if (ready) {
        snap.docChanges().forEach((change) => {
          if (change.type !== "added") return;
          const data = change.doc.data() || {};
          if (data.read) return;
          pingBrowser(data.title, data.body);
        });
      }
      ready = true;
    },
    () => render([])
  );

  bell.addEventListener("click", (e) => {
    e.stopPropagation();
    panel.classList.toggle("hidden");
    if (!panel.classList.contains("hidden") && typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  });
  document.addEventListener("click", (e) => {
    if (!panel.contains(e.target) && e.target !== bell && !bell.contains(e.target)) {
      panel.classList.add("hidden");
    }
  });
  listEl.addEventListener("click", async (e) => {
    const item = e.target.closest("[data-alert]");
    if (!item) return;
    await markAlertRead(isAdmin, item.dataset.alert, uid()).catch(() => {});
    const tab = item.dataset.tab === "submissions" ? "assignments" : item.dataset.tab;
    if (tab) document.querySelector(`.side button[data-tab="${tab}"]`)?.click();
    panel.classList.add("hidden");
  });

  return unsub;
}
