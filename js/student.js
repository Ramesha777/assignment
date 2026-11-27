import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { deleteObject, getDownloadURL, ref, uploadBytes, uploadBytesResumable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  db,
  storage,
  escapeHtml,
  formatTime,
  isFirebaseConfigured,
  logOut,
  redirectIfWrongRole,
  upsertUserProfile,
  waitForUser,
  applyProfilePhoto,
  profilePhotoForUser,
  accountName,
  chatBubbleHtml,
  qrImageHtml,
  usesPasswordLogin,
  deleteStudentAccount,
  changePasswordWithCurrent,
  loadStudentProfile,
  saveStudentProfileDetails,
  clearStudentProfileField,
  ensureChatThread,
  listenChatMessages,
  listenChatThread,
  sendChatMessage,
  markChatThreadRead
} from "./firebase.js";
import { initAlertBell, notifyAdmins, warnIfDeadlineClose } from "./notify.js";
import { deadlinePhrase, deadlineState } from "./deadline.js";
import {
  ACADEMIC_LEVELS,
  ASSIGNMENT_TYPES,
  PRIORITY_LEVELS,
  SUPPORT_TYPES,
  optionsHtml,
  priorityLabel,
  submissionPayloadFromForm,
  TURNITIN_CHECK_TYPES,
  turnitinCheckLabel,
  turnitinReportKindLabel,
  statusBadge
} from "./submit-fields.js";
import {
  getOrCreateReferralCode,
  loadMyReferralCode,
  recordReferralIfValid
} from "./referral.js";
import { assignmentChargeSummary, money, purposeLabel, studentChargeTotals } from "./charges.js";
import { initPortalNav } from "./portal-nav.js";
import { siteConfirm } from "./confirm-dialog.js";

initPortalNav();

let currentUser = null;
let myAssignments = [];
let myCharges = [];
let myReferralCount = 0;
let latestChatMessages = [];
let threadStudentUnread = 0;
const STUDENT_TITLE = "Student Portal - EDU Mate";
const MAX_BYTES = 25 * 1024 * 1024;

function isChatTabActive() {
  return document.getElementById("chat")?.classList.contains("active");
}

function chatReadKey() {
  return `chatSeenAt:${currentUser?.uid || ""}`;
}

function getChatLastRead() {
  const raw = localStorage.getItem(chatReadKey());
  if (raw == null || raw === "") return 0;
  return Number(raw) || 0;
}

function studentUnreadCount(messages = latestChatMessages) {
  const lastRead = getChatLastRead();
  const fromMessages = messages.filter((m) => {
    if (!m?.senderId || m.senderId === currentUser?.uid) return false;
    if (m.senderRole && m.senderRole !== "admin") return false;
    return Number(m.createdAt || 0) > lastRead;
  }).length;
  return Math.max(fromMessages, Number(threadStudentUnread) || 0);
}

function setNavBadge(el, count) {
  if (!el) return;
  const n = Math.max(0, Number(count) || 0);
  if (!n) {
    el.setAttribute("hidden", "");
    el.textContent = "";
    el.closest("button")?.classList.remove("has-unread");
    return;
  }
  el.removeAttribute("hidden");
  el.textContent = n > 99 ? "99+" : String(n);
  el.closest("button")?.classList.add("has-unread");
}

function updateStudentChatBadge() {
  const count = studentUnreadCount();
  setNavBadge(document.getElementById("chatBadge"), count);
  document.title = count ? `(${count}) ${STUDENT_TITLE}` : STUDENT_TITLE;
}

function markStudentChatRead() {
  if (!currentUser || !isChatTabActive()) return;
  const hadUnread = studentUnreadCount() > 0;
  const latest = latestChatMessages.reduce((max, m) => Math.max(max, Number(m.createdAt || 0)), getChatLastRead());
  localStorage.setItem(chatReadKey(), String(latest || Date.now()));
  threadStudentUnread = 0;
  updateStudentChatBadge();
  if (hadUnread) markChatThreadRead(currentUser.uid, "student");
}

document.querySelectorAll(".side button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === btn.dataset.tab));
    document.querySelectorAll(".side button").forEach((b) => b.classList.toggle("active", b === btn));
    if (btn.dataset.tab === "chat") markStudentChatRead();
    document.body.classList.toggle("chat-open", btn.dataset.tab === "chat");
  });
});

document.getElementById("dashboard")?.addEventListener("click", (e) => {
  const card = e.target.closest(".dash-card[data-tab]");
  if (!card) return;
  document.querySelector(`.side button[data-tab="${card.dataset.tab}"]`)?.click();
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  const ok = await siteConfirm({
    title: "Sign out",
    message: "Sign out of EDU Mate? You can sign in again anytime.",
    confirmLabel: "Sign out",
    cancelLabel: "Stay signed in",
    danger: true
  });
  if (!ok) return;
  logOut().then(() => (location.href = "login.html"));
});

function assignmentDone(a) {
  const status = String(a.status || "").toLowerCase();
  return status === "completed" || Number(a.progress) >= 100;
}

function studentCanRate() {
  return myAssignments.some(assignmentDone);
}

function updateRatingAccess() {
  const form = document.getElementById("rateForm");
  const locked = document.getElementById("rateLocked");
  const can = studentCanRate();
  if (form) {
    form.querySelectorAll("input, textarea, button").forEach((el) => {
      el.disabled = !can;
    });
    form.style.opacity = can ? "1" : "0.55";
    form.style.pointerEvents = can ? "" : "none";
  }
  locked?.classList.toggle("hidden", can);
}

function renderDash() {
  const totals = studentChargeTotals(myAssignments, myCharges);
  const revisions = myCharges.filter((c) => c.kind === "revision" || c.purpose === "revision");
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  set("dashDue", money(totals.due));
  set("dashPaid", money(totals.paid));
  set("dashRev", String(revisions.length));
  set("dashRevDue", money(revisions.filter((c) => c.status !== "paid").reduce((s, c) => s + Number(c.amount || 0), 0)));
  set("dashAll", money(totals.total));
  set("dashDone", String(myAssignments.filter(assignmentDone).length));
  set("dashProgress", String(myAssignments.filter((a) => !assignmentDone(a)).length));
  set("dashAssign", String(myAssignments.length));
  set("dashReferrals", String(myReferralCount));
}

let openChargeKey = "";

function paymentBlockHtml(p) {
  if (!p || !(p.paymentLabel || p.label || p.bankName || p.accountName || p.accountNumber || p.qrUrl || p.paymentNote || p.note)) {
    return `<p class="muted">Payment details appear here when admin sends a charge for this assignment.</p>`;
  }
  return `
    <div class="charge-pay">
      ${p.paymentLabel || p.label ? `<p><strong>Method:</strong> ${escapeHtml(p.paymentLabel || p.label)}</p>` : ""}
      <p><strong>Bank:</strong> ${escapeHtml(p.bankName || "—")}</p>
      <p><strong>Account name:</strong> ${escapeHtml(p.accountName || "—")}</p>
      <p><strong>Account number:</strong> ${escapeHtml(p.accountNumber || "—")}</p>
      <p><strong>Note:</strong> ${escapeHtml(p.paymentNote || p.note || "—")}</p>
      ${qrImageHtml(p.qrUrl, 220) || (p.qrUrl ? `<p><a href="${escapeHtml(p.qrUrl)}" target="_blank" rel="noopener">Open QR link</a></p>` : "")}
    </div>`;
}

function paymentFromCharges(related = []) {
  return related.find((c) => c.bankName || c.accountNumber || c.qrUrl || c.paymentLabel || c.label) || related[0] || null;
}

function chargeLineHtml(c) {
  return `<div class="charge-line">
    <p><strong>${escapeHtml(purposeLabel(c.purpose || c.kind))}</strong> · ${money(c.amount)} · ${statusBadge(c.status || "due")}</p>
    ${c.note ? `<p class="muted">${escapeHtml(c.note)}</p>` : ""}
    ${c.paymentLabel ? `<p class="muted">Pay via ${escapeHtml(c.paymentLabel)}</p>` : ""}
  </div>`;
}

function assignmentChargeRowHtml(key, title, summary, extraMuted = "") {
  const open = openChargeKey === key;
  const n = summary.related.length;
  const lines = summary.related
    .slice()
    .sort((x, y) => (y.createdAt?.seconds || 0) - (x.createdAt?.seconds || 0))
    .map(chargeLineHtml)
    .join("");
  return `<div class="charge-row card${open ? " is-open" : ""}">
    <button type="button" class="charge-row-head" data-open-charge="${escapeHtml(key)}" aria-expanded="${open}">
      <span>
        <strong>${escapeHtml(title || "Assignment")}</strong>
        <span class="muted">${n} charge${n === 1 ? "" : "s"} · paid ${money(summary.paid)}</span>
        ${extraMuted ? statusBadge(extraMuted) : ""}
      </span>
      <span class="charge-row-due">${summary.due === 0 && summary.total > 0 ? statusBadge("paid") : `${statusBadge("due")} ${money(summary.due)}`} <span class="charge-caret" aria-hidden="true"></span></span>
    </button>
    <div class="charge-row-body">
      <p><strong>Total:</strong> ${money(summary.total)} · <strong>Paid:</strong> ${money(summary.paid)} · <strong>Due:</strong> ${money(summary.due)}</p>
      ${summary.due === 0 && summary.total > 0 ? `<p class="muted">This assignment is fully paid.</p>` : ""}
      ${lines || `<p class="muted" style="margin-top:8px">No payment request yet for this assignment.</p>`}
      <h4 style="margin:14px 0 8px">Payment details for this assignment</h4>
      ${paymentBlockHtml(paymentFromCharges(summary.related))}
    </div>
  </div>`;
}

function renderChargeCards() {
  const box = document.getElementById("chargeCards");
  if (!box) return;
  if (!myAssignments.length && !myCharges.length) {
    box.innerHTML = `<div class="card"><p class="muted">No charges have been sent to you yet.</p></div>`;
    return;
  }
  const used = new Set();
  const rows = myAssignments.map((a) => {
    const s = assignmentChargeSummary(a, myCharges);
    s.related.forEach((c) => used.add(c.id));
    const status = a.status ? String(a.status) : "";
    return assignmentChargeRowHtml(a.id, a.title, s, status);
  });
  const leftover = myCharges.filter((c) => !used.has(c.id));
  const leftoverGroups = new Map();
  leftover.forEach((c) => {
    const key = c.assignmentId || `title:${c.title || c.id}`;
    if (!leftoverGroups.has(key)) leftoverGroups.set(key, []);
    leftoverGroups.get(key).push(c);
  });
  leftoverGroups.forEach((related, key) => {
    const requested = related.reduce((s, c) => s + Number(c.amount || 0), 0);
    const paid = related
      .filter((c) => String(c.status || "").toLowerCase() === "paid")
      .reduce((s, c) => s + Number(c.amount || 0), 0);
    rows.push(
      assignmentChargeRowHtml(key, related[0].title || "Charge", {
        related,
        paid,
        requested,
        total: requested,
        due: Math.max(0, requested - paid)
      })
    );
  });
  box.innerHTML = rows.join("") || `<div class="card"><p class="muted">No charges have been sent to you yet.</p></div>`;
}

document.getElementById("chargeCards")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-open-charge]");
  if (!btn) return;
  const key = btn.dataset.openCharge;
  openChargeKey = openChargeKey === key ? "" : key;
  renderChargeCards();
});

function listenAssignments() {
  const q = query(collection(db, "assignments"), where("studentUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    myAssignments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    myAssignments.forEach((item) => {
      warnIfDeadlineClose(item).catch(() => {});
    });
    renderDash();
    renderChargeCards();
    updateRatingAccess();
    const box = document.getElementById("assignCards");
    if (snap.empty) {
      box.innerHTML = `<div class="card"><p class="muted">No assignment has been linked to your account yet. After you submit via the contact form, admin will attach progress here.</p></div>`;
      return;
    }
    box.innerHTML = myAssignments
      .map((a) => {
        const pct = Math.max(0, Math.min(100, Number(a.progress || 0)));
        const s = assignmentChargeSummary(a, myCharges);
        const due = deadlineState(a);
        const deadlineLine = due.days == null
          ? "Deadline: —"
          : `Deadline: ${escapeHtml(due.label)} · ${escapeHtml(deadlinePhrase(due))}`;
        return `<div class="card${due.soon ? " deadline-soon" : ""}">
        <h3>${escapeHtml(a.title)}</h3>
        <p>${statusBadge(a.status || "Received")} · ${pct}%</p>
        <p class="${due.soon ? "deadline-left" : "muted"}">${deadlineLine}</p>
        <p class="muted">Total ${money(s.total)} · Paid ${money(s.paid)} · Due ${money(s.due)}</p>
        <div class="progress-wrap"><div class="progress-bar" style="width:${pct}%"></div></div>
        <p style="margin-top:12px">${escapeHtml(a.notes || "No notes yet.")}</p>
      </div>`;
      })
      .join("");
  });
}

function listenCharges() {
  const q = query(collection(db, "charges"), where("studentUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    myCharges = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDash();
    renderChargeCards();
  });
}

async function ensureChat() {
  await ensureChatThread(currentUser.uid, {
    email: currentUser.email,
    name: accountName(currentUser),
    photoURL: currentUser.photoURL || profilePhotoForUser(currentUser)
  });
}

function listenChat() {
  listenChatThread(currentUser.uid, (thread) => {
    threadStudentUnread = Number(thread?.studentUnread || 0);
    if (isChatTabActive() && document.visibilityState === "visible") {
      markStudentChatRead();
    } else {
      updateStudentChatBadge();
    }
  });
  listenChatMessages(currentUser.uid, (messages) => {
    latestChatMessages = messages;
    const box = document.getElementById("chatMessages");
    box.innerHTML = messages
      .map((m) => chatBubbleHtml(m, currentUser.uid))
      .join("") || `<p class="muted">Say hello to the admin to start.</p>`;
    box.scrollTop = box.scrollHeight;
    if (isChatTabActive() && document.visibilityState === "visible") {
      markStudentChatRead();
    } else {
      updateStudentChatBadge();
    }
  });
}

async function uploadChatAttachment(file) {
  if (!file) return null;
  if (file.size > MAX_BYTES) throw new Error("File must be 25 MB or smaller.");
  const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
  const path = `chats/${currentUser.uid}/${Date.now()}_${safe}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
  return {
    fileUrl: await getDownloadURL(storageRef),
    fileName: file.name,
    fileContentType: file.type || "application/octet-stream",
    filePath: path
  };
}

document.getElementById("chatForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const fileInput = document.getElementById("chatFile");
  const text = input.value.trim();
  const file = fileInput?.files?.[0] || null;
  if (!text && !file) return;
  try {
    await ensureChat();
    const fileMeta = file ? await uploadChatAttachment(file) : null;
    await sendChatMessage({
      chatUid: currentUser.uid,
      senderId: currentUser.uid,
      senderRole: "student",
      senderName: accountName(currentUser),
      text,
      fileMeta,
      student: { email: currentUser.email, name: accountName(currentUser), photoURL: currentUser.photoURL || profilePhotoForUser(currentUser) }
    });
    input.value = "";
    if (fileInput) fileInput.value = "";
  } catch (err) {
    alert(err.message || "Could not send message.");
  }
});

document.getElementById("chatFile")?.addEventListener("change", async () => {
  const fileInput = document.getElementById("chatFile");
  const file = fileInput?.files?.[0];
  if (!file) return;
  try {
    await ensureChat();
    const fileMeta = await uploadChatAttachment(file);
    await sendChatMessage({
      chatUid: currentUser.uid,
      senderId: currentUser.uid,
      senderRole: "student",
      senderName: accountName(currentUser),
      text: "",
      fileMeta,
      student: { email: currentUser.email, name: accountName(currentUser), photoURL: currentUser.photoURL || profilePhotoForUser(currentUser) }
    });
    fileInput.value = "";
  } catch (err) {
    alert(err.message || "Could not upload file.");
    fileInput.value = "";
  }
});

function listenPayments() {
  /* Payment details now sit on each assignment row in My charges. */
}

function listenReferrals() {
  const q = query(collection(db, "referralUsages"), where("referrerUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    myReferralCount = snap.size;
    renderDash();
  });
}

function showReferralCode(code) {
  const display = document.getElementById("referralCodeDisplay");
  const copyBtn = document.getElementById("copyReferralBtn");
  const getBtn = document.getElementById("getReferralBtn");
  if (!display) return;
  if (code) {
    display.textContent = code;
    copyBtn?.classList.remove("hidden");
    if (getBtn) getBtn.textContent = "Your code";
  } else {
    display.textContent = "—";
    copyBtn?.classList.add("hidden");
    if (getBtn) getBtn.textContent = "Get code";
  }
}

async function refreshReferralUi() {
  const code = await loadMyReferralCode(currentUser.uid);
  showReferralCode(code);
}

document.getElementById("getReferralBtn")?.addEventListener("click", async () => {
  const status = document.getElementById("referralStatus");
  const btn = document.getElementById("getReferralBtn");
  try {
    btn.disabled = true;
    if (status) status.textContent = "Generating…";
    const code = await getOrCreateReferralCode(currentUser);
    showReferralCode(code);
    if (status) status.textContent = "Share this code with other students.";
  } catch (err) {
    if (status) status.textContent = err.message || "Could not create code.";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("copyReferralBtn")?.addEventListener("click", async () => {
  const code = document.getElementById("referralCodeDisplay")?.textContent?.trim();
  const status = document.getElementById("referralStatus");
  if (!code || code === "—") return;
  try {
    await navigator.clipboard.writeText(code);
    if (status) status.textContent = "Copied to clipboard.";
  } catch {
    if (status) status.textContent = `Code: ${code}`;
  }
});

let selectedStars = 0;
document.getElementById("starRow").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-star]");
  if (!btn) return;
  selectedStars = Number(btn.dataset.star);
  document.querySelector("#rateForm [name=stars]").value = selectedStars;
  document.querySelectorAll("#starRow button").forEach((b) => {
    b.textContent = Number(b.dataset.star) <= selectedStars ? "★" : "☆";
  });
});

document.getElementById("rateForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("rateStatus");
  if (!studentCanRate()) {
    status.textContent = "You can rate only after at least one assignment is completed.";
    return;
  }
  const comment = e.target.comment.value.trim();
  if (!selectedStars) {
    status.textContent = "Choose a star rating.";
    return;
  }
  const visible = Boolean(e.target.visible?.checked);
  try {
    await setDoc(doc(db, "ratings", currentUser.uid), {
      uid: currentUser.uid,
      email: currentUser.email,
      name: accountName(currentUser),
      stars: selectedStars,
      comment,
      visible,
      updatedAt: serverTimestamp()
    });
    status.textContent = visible
      ? "Thanks — your rating was saved and can appear on the website."
      : "Thanks — your rating was saved privately (not shown on the website).";
    showMyRatingPreview({ stars: selectedStars, comment, visible });
  } catch (err) {
    status.textContent = err.message?.includes("permission")
      ? "You can rate only after at least one assignment is completed."
      : (err.message || "Could not save rating.");
  }
});

function showMyRatingPreview(r) {
  const wrap = document.getElementById("myRatingPreview");
  const body = document.getElementById("myRatingBody");
  if (!wrap || !body || !r) return;
  const stars = "★".repeat(r.stars || 0) + "☆".repeat(5 - (r.stars || 0));
  body.innerHTML = `<p><strong>${stars}</strong> · ${r.visible === false ? "Private" : "Visible on site"}</p>
    <p style="margin-top:8px;color:var(--text)">${escapeHtml(r.comment || "No comment")}</p>`;
  wrap.classList.remove("hidden");
}

async function loadMyRating() {
  const snap = await getDoc(doc(db, "ratings", currentUser.uid));
  if (!snap.exists()) return;
  const r = snap.data();
  selectedStars = r.stars || 0;
  document.querySelector("#rateForm [name=stars]").value = selectedStars;
  document.querySelector("#rateForm [name=comment]").value = r.comment || "";
  const vis = document.querySelector("#rateForm [name=visible]");
  if (vis) vis.checked = r.visible !== false;
  document.querySelectorAll("#starRow button").forEach((b) => {
    b.textContent = Number(b.dataset.star) <= selectedStars ? "★" : "☆";
  });
  showMyRatingPreview(r);
}

function listenMyFeedback() {
  const box = document.getElementById("myFeedbackList");
  if (!box) return;
  const q = query(collection(db, "feedback"), where("studentUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    if (!list.length) {
      box.innerHTML = `<p class="muted">No feedback sent yet.</p>`;
      return;
    }
    box.innerHTML = `<h4 style="margin-bottom:8px">Your feedback</h4>${list
      .map(
        (f) => `<div style="margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--line)">
          <strong>${escapeHtml(f.subject || "Feedback")}</strong>
          <div class="muted">${formatTime(f.createdAt)}</div>
          <p style="margin-top:6px">${escapeHtml(f.message || "")}</p>
        </div>`
      )
      .join("")}`;
  });
}

document.getElementById("feedbackForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("feedbackStatus");
  const subject = e.target.subject.value.trim();
  const message = e.target.message.value.trim();
  if (message.length < 10) {
    status.textContent = "Please write at least 10 characters.";
    return;
  }
  try {
    await addDoc(collection(db, "feedback"), {
      studentUid: currentUser.uid,
      studentEmail: currentUser.email || "",
      studentName: accountName(currentUser),
      subject,
      message,
      createdAt: serverTimestamp()
    });
    await notifyAdmins({
      type: "feedback",
      title: `Feedback: ${subject || "Student note"}`,
      body: `${accountName(currentUser)}: ${message.slice(0, 280)}`,
      tab: "feedback",
      extra: { name: accountName(currentUser), email: currentUser.email, title: subject }
    }).catch(() => {});
    e.target.reset();
    status.textContent = "Feedback sent to the admin team.";
  } catch (err) {
    status.textContent = err.message || "Could not send feedback.";
  }
});

function listenMySubmissions() {
  const box = document.getElementById("mySubmissions");
  if (!box) return;
  const q = query(collection(db, "submissions"), where("studentUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    if (!list.length) {
      box.innerHTML = `<p class="muted">No uploads yet.</p>`;
      return;
    }
    box.innerHTML = list
      .map((s) => {
        const files = (s.files || [])
          .map((f) => `<a class="file-link" href="${escapeHtml(f.url)}" target="_blank" rel="noopener">${escapeHtml(f.name)}</a>`)
          .join("");
        return `<div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--line)">
          <strong>${escapeHtml(s.title || "Submission")}</strong>
          <div class="muted">${formatTime(s.createdAt)} · ${statusBadge(s.status || "received")}</div>
          <div class="muted">${escapeHtml(s.supportType || "")} · ${escapeHtml(priorityLabel(s.priority))} · ${escapeHtml(s.academicLevel || "")}</div>
          ${s.deadline ? `<div class="muted">Deadline: ${escapeHtml(formatSubmitDeadline(s.deadline))}</div>` : ""}
          <div class="muted">Name: ${escapeHtml(s.studentName || accountName(currentUser))}</div>
          <div style="margin-top:6px">${files}</div>
          <div class="row">
            <button class="btn secondary mail-btn" type="button" data-mail-admin="${escapeHtml(s.id)}">Notify Admin through email</button>
          </div>
        </div>`;
      })
      .join("");
  });
}

async function uploadOne(file, onProgress) {
  const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
  const path = `submissions/${currentUser.uid}/${Date.now()}_${safe}`;
  const storageRef = ref(storage, path);
  const task = uploadBytesResumable(storageRef, file, { contentType: file.type || "application/octet-stream" });
  await new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (snap) => onProgress?.(snap.bytesTransferred, snap.totalBytes, file.name),
      reject,
      resolve
    );
  });
  const url = await getDownloadURL(task.snapshot.ref);
  return {
    name: file.name,
    path,
    url,
    size: file.size,
    contentType: file.type || "application/octet-stream"
  };
}

function formatSubmitDeadline(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function buildAdminNotifyMail({ name, title, deadline }, { useGmail = true } = {}) {
  const subject = `New file submission: ${title}`;
  const body = [
    "A student submitted assignment files on EDU Mate.",
    "",
    `Name: ${name}`,
    `Assignment title: ${title}`,
    `Deadline: ${formatSubmitDeadline(deadline)}`,
    currentUser?.email ? `Student email: ${currentUser.email}` : ""
  ].filter(Boolean).join("\n");
  const to = "platformedumate@gmail.com";
  if (useGmail) {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function fieldsFromSubmission(s) {
  const name = String(s?.studentName || accountName(currentUser) || "").trim();
  const title = String(s?.title || "").trim();
  const deadline = s?.deadline || "";
  if (!name || !title || !deadline) {
    throw new Error("This upload is missing name, title, or deadline.");
  }
  return { name, title, deadline };
}

function openAdminNotifyMail(fields, { useGmail = true, allowNavigate = true } = {}) {
  const url = buildAdminNotifyMail(fields, { useGmail });
  const opened = window.open(url, "_blank", "noopener");
  if (opened) return true;
  if (allowNavigate) {
    window.location.href = buildAdminNotifyMail(fields, { useGmail: false });
    return true;
  }
  return false;
}

document.getElementById("mySubmissions")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-mail-admin]");
  if (!btn) return;
  try {
    const snap = await getDoc(doc(db, "submissions", btn.dataset.mailAdmin));
    if (!snap.exists()) throw new Error("Upload not found.");
    openAdminNotifyMail(fieldsFromSubmission({ id: snap.id, ...snap.data() }), { useGmail: true });
  } catch (err) {
    alert(err.message || "Could not open email to admin.");
  }
});

document.getElementById("portalSubmitForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const err = document.getElementById("portalSubmitError");
  const ok = document.getElementById("portalSubmitOk");
  const progress = document.getElementById("portalSubmitProgress");
  err.classList.add("hidden");
  ok.classList.add("hidden");
  if (!form.terms.checked) {
    err.textContent = "Please accept the Terms and Conditions.";
    err.classList.remove("hidden");
    return;
  }
  const files = [...(form.files.files || [])];
  if (!files.length) {
    err.textContent = "Choose at least one file.";
    err.classList.remove("hidden");
    return;
  }
  if (files.some((f) => f.size > MAX_BYTES)) {
    err.textContent = "Each file must be 25 MB or smaller.";
    err.classList.remove("hidden");
    return;
  }
  const data = {
    name: form.name.value.trim() || accountName(currentUser),
    title: form.title.value.trim(),
    assignmentType: form.assignmentType.value,
    supportType: form.supportType.value,
    priority: form.priority.value,
    academicLevel: form.academicLevel.value,
    deadline: form.deadline.value,
    promoCode: form.promoCode.value.trim(),
    subject: form.subject.value.trim(),
    notes: form.notes.value.trim()
  };
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  progress.classList.remove("hidden");
  try {
    const uploaded = [];
    for (let i = 0; i < files.length; i++) {
      uploaded.push(
        await uploadOne(files[i], (done, total, filename) => {
          const pct = total ? Math.round((done / total) * 100) : 0;
          progress.textContent = `Uploading ${i + 1}/${files.length}: ${filename} (${pct}%)`;
        })
      );
    }
    const payload = submissionPayloadFromForm(data, currentUser, uploaded, accountName);
    await addDoc(collection(db, "submissions"), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await addDoc(collection(db, "assignments"), {
      studentUid: currentUser.uid,
      studentEmail: currentUser.email || "",
      studentName: data.name,
      title: data.title,
      deadline: data.deadline || "",
      status: "Received",
      progress: 0,
      notes: [
        data.notes,
        `Type: ${data.assignmentType}`,
        `Support: ${data.supportType}`,
        `Priority: ${data.priority}`,
        `Level: ${data.academicLevel}`,
        data.deadline ? `Deadline: ${data.deadline}` : "",
        data.promoCode ? `Referral: ${data.promoCode}` : "",
        `Files: ${uploaded.length}`
      ].filter(Boolean).join(" · "),
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp()
    });
    const referral = await recordReferralIfValid(data.promoCode, currentUser, {
      name: data.name,
      title: data.title
    });
    await notifyAdmins({
      type: "submission",
      title: `New file submission: ${data.title}`,
      body: `${data.name} uploaded files. Deadline: ${data.deadline || "—"}.`,
      tab: "assignments",
      extra: {
        name: data.name,
        title: data.title,
        deadline: data.deadline,
        email: currentUser.email || ""
      }
    }).catch(() => {});
    form.reset();
    fillPortalSelects();
    document.getElementById("portalSubmitName").value = data.name;
    progress.classList.add("hidden");
    ok.textContent = referral.credited
      ? "Uploaded. Referral code applied for the referrer. Notify admin from Your uploads below."
      : "Uploaded. Notify admin from Your uploads below — name, title, and deadline are already filled.";
    ok.classList.remove("hidden");
  } catch (ex) {
    progress.classList.add("hidden");
    err.textContent = ex.message || "Upload failed.";
    err.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

function fillPortalSelects() {
  const a = document.getElementById("portalAssignmentType");
  const s = document.getElementById("portalSupportType");
  const p = document.getElementById("portalPriority");
  const l = document.getElementById("portalAcademicLevel");
  const t = document.getElementById("turnitinType");
  if (a) a.innerHTML = optionsHtml(ASSIGNMENT_TYPES, "Select assignment type");
  if (s) s.innerHTML = optionsHtml(SUPPORT_TYPES, "Select support type");
  if (p) p.innerHTML = optionsHtml(PRIORITY_LEVELS, "Select priority");
  if (l) l.innerHTML = optionsHtml(ACADEMIC_LEVELS, "Select academic level");
  if (t) t.innerHTML = optionsHtml(TURNITIN_CHECK_TYPES, "Select a report");
}

function isPdfOrWord(file) {
  const name = String(file?.name || "").toLowerCase();
  return name.endsWith(".pdf") || name.endsWith(".doc") || name.endsWith(".docx");
}

function paintTurnitinDash(list) {
  const waiting = list.filter((item) => item.status !== "ready").length;
  const ready = list.filter((item) => (item.reports || []).length > 0).length;
  const waitEl = document.getElementById("dashTurnitinWait");
  const readyEl = document.getElementById("dashTurnitinReady");
  if (waitEl) waitEl.textContent = String(waiting);
  if (readyEl) readyEl.textContent = String(ready);
}

function listenTurnitinChecks() {
  const box = document.getElementById("turnitinList");
  if (!box || !currentUser) return;
  const q = query(collection(db, "turnitinChecks"), where("studentUid", "==", currentUser.uid));
  onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    paintTurnitinDash(list);
    if (!list.length) {
      box.innerHTML = `<p class="muted">No Turnitin checks yet.</p>`;
      return;
    }
    box.innerHTML = list
      .map((item) => {
        const reports = (item.reports || [])
          .map(
            (report) => `<div style="margin-top:6px"><a class="file-link" href="${escapeHtml(report.url)}" target="_blank" rel="noopener">${escapeHtml(turnitinReportKindLabel(report.kind))}: ${escapeHtml(report.name || "report.pdf")}</a></div>`
          )
          .join("");
        const canCancel = !(item.reports || []).length;
        return `<div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--line)">
          <strong>${escapeHtml(item.title || "Turnitin check")}</strong>
          <div class="muted">${formatTime(item.createdAt)} · ${statusBadge(item.status)}</div>
          <div class="muted">${escapeHtml(turnitinCheckLabel(item.checkType))}</div>
          ${item.file?.url ? `<div style="margin-top:6px"><a class="file-link" href="${escapeHtml(item.file.url)}" target="_blank" rel="noopener">${escapeHtml(item.file.name || "Uploaded file")}</a></div>` : ""}
          ${reports || `<p class="muted" style="margin-top:6px">The report PDF will appear here after the admin attaches it.</p>`}
          ${item.adminNote ? `<p style="margin-top:6px">${escapeHtml(item.adminNote)}</p>` : ""}
          ${canCancel ? `<div class="row"><button class="btn secondary" type="button" data-turnitin-cancel="${escapeHtml(item.id)}">Cancel request</button></div>` : ""}
        </div>`;
      })
      .join("");
  }, () => {
    box.innerHTML = `<p class="muted">Turnitin checks could not be loaded. Publish the latest Firebase rules, then refresh.</p>`;
  });
}

document.getElementById("turnitinList")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-turnitin-cancel]");
  if (!btn || !currentUser) return;
  const ok = await siteConfirm({
    title: "Cancel this check?",
    message: "The uploaded file will be removed. You can send a new request later.",
    confirmLabel: "Cancel request",
    cancelLabel: "Keep it",
    danger: true
  });
  if (!ok) return;
  try {
    const snap = await getDoc(doc(db, "turnitinChecks", btn.dataset.turnitinCancel));
    if (!snap.exists()) return;
    const data = snap.data() || {};
    if ((data.reports || []).length) {
      alert("This check already has a report, so it stays in your list.");
      return;
    }
    if (data.file?.path) {
      await deleteObject(ref(storage, data.file.path)).catch(() => {});
    }
    await deleteDoc(snap.ref);
  } catch (err) {
    alert(err.message || "Could not cancel this check.");
  }
});

document.getElementById("turnitinForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const err = document.getElementById("turnitinError");
  const ok = document.getElementById("turnitinOk");
  const progress = document.getElementById("turnitinProgress");
  err.classList.add("hidden");
  ok.classList.add("hidden");
  if (!form.confirm.checked) {
    err.textContent = "Confirm that an admin will check this file in Turnitin.";
    err.classList.remove("hidden");
    return;
  }
  const file = form.file.files?.[0];
  if (!file) {
    err.textContent = "Choose a PDF or Word file.";
    err.classList.remove("hidden");
    return;
  }
  if (!isPdfOrWord(file)) {
    err.textContent = "Use a PDF, DOC, or DOCX file.";
    err.classList.remove("hidden");
    return;
  }
  if (file.size > MAX_BYTES) {
    err.textContent = "The file must be 25 MB or smaller.";
    err.classList.remove("hidden");
    return;
  }
  const title = form.title.value.trim();
  const checkType = form.checkType.value;
  const notes = form.notes.value.trim();
  if (!title || !checkType) {
    err.textContent = "Add a title and choose which report you need.";
    err.classList.remove("hidden");
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  progress.classList.remove("hidden");
  progress.textContent = "Uploading…";
  try {
    const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
    const path = `turnitin/${currentUser.uid}/files/${Date.now()}_${safe}`;
    const storageRef = ref(storage, path);
    const task = uploadBytesResumable(storageRef, file, { contentType: file.type || "application/octet-stream" });
    await new Promise((resolve, reject) => {
      task.on(
        "state_changed",
        (snap) => {
          const pct = snap.totalBytes ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
          progress.textContent = `Uploading ${file.name} (${pct}%)`;
        },
        reject,
        resolve
      );
    });
    const url = await getDownloadURL(task.snapshot.ref);
    await addDoc(collection(db, "turnitinChecks"), {
      studentUid: currentUser.uid,
      studentEmail: currentUser.email || "",
      studentName: accountName(currentUser),
      title,
      checkType,
      notes,
      file: {
        name: file.name,
        path,
        url,
        size: file.size,
        contentType: file.type || "application/octet-stream"
      },
      reports: [],
      status: "requested",
      adminNote: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await notifyAdmins({
      type: "turnitin",
      title: `Turnitin check: ${title}`,
      body: `${accountName(currentUser)} requested ${turnitinCheckLabel(checkType)}.`,
      tab: "turnitin",
      extra: { name: accountName(currentUser), title, email: currentUser.email || "" }
    }).catch(() => {});
    form.reset();
    fillPortalSelects();
    progress.classList.add("hidden");
    ok.textContent = "Request sent. The original Turnitin PDF will show under Your checks when the admin attaches it.";
    ok.classList.remove("hidden");
  } catch (ex) {
    progress.classList.add("hidden");
    err.textContent = ex.message || "Could not send this check.";
    err.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("changePasswordForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("changePasswordError");
  const ok = document.getElementById("changePasswordOk");
  const btn = document.getElementById("changePasswordBtn");
  err.classList.add("hidden");
  ok.classList.add("hidden");
  const currentPassword = e.target.currentPassword.value;
  const newPassword = e.target.newPassword.value;
  const confirmNew = e.target.confirmNewPassword.value;
  if (newPassword !== confirmNew) {
    err.textContent = "New password and confirmation do not match.";
    err.classList.remove("hidden");
    return;
  }
  btn.disabled = true;
  try {
    await changePasswordWithCurrent(currentPassword, newPassword);
    e.target.reset();
    ok.textContent = "Password updated successfully.";
    ok.classList.remove("hidden");
  } catch (ex) {
    const code = ex?.code || "";
    if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
      err.textContent = "Current password is incorrect.";
    } else if (code === "auth/weak-password") {
      err.textContent = "New password is too weak. Use at least 6 characters.";
    } else if (code === "auth/requires-recent-login") {
      err.textContent = "For security, enter your current password again and retry.";
    } else {
      err.textContent = ex.message || "Could not change password.";
    }
    err.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("togglePasswordFormBtn")?.addEventListener("click", () => {
  const form = document.getElementById("changePasswordForm");
  if (!form) return;
  form.classList.toggle("hidden");
});

function fillProfileForm(profile = {}) {
  const name = profile.name || accountName(currentUser);
  const email = profile.email || currentUser?.email || "";
  document.getElementById("profileName").value = name;
  document.getElementById("profileEmail").value = email;
  document.getElementById("profilePhone").value = profile.phone || "";
  document.getElementById("profileWhatsapp").value = profile.whatsapp || "";
  const who = document.getElementById("who");
  if (who) who.textContent = name;
}

async function loadAccountDetails() {
  const profile = (await loadStudentProfile(currentUser.uid)) || {};
  fillProfileForm(profile);
  const emailInput = document.getElementById("profileEmail");
  const emailHint = document.getElementById("profileEmailHint");
  const emailPwWrap = document.getElementById("profileEmailPasswordWrap");
  const changeCard = document.getElementById("changePasswordCard");
  if (usesPasswordLogin(currentUser)) {
    if (emailInput) emailInput.readOnly = false;
    emailHint.textContent = "Changing email updates your login email. Enter current password below when you change it.";
    emailPwWrap?.classList.remove("hidden");
    changeCard?.classList.remove("hidden");
  } else {
    if (emailInput) emailInput.readOnly = true;
    emailHint.textContent = "Signed in with Google — email is managed by Google and cannot be edited here.";
    emailPwWrap?.classList.add("hidden");
    changeCard?.classList.add("hidden");
  }
}

document.getElementById("profileForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("profileError");
  const ok = document.getElementById("profileOk");
  const btn = document.getElementById("profileSaveBtn");
  err.classList.add("hidden");
  ok.classList.add("hidden");
  btn.disabled = true;
  try {
    const saved = await saveStudentProfileDetails({
      name: e.target.name.value,
      email: e.target.email.value,
      phone: e.target.phone.value,
      whatsapp: e.target.whatsapp.value,
      currentPassword: e.target.emailPassword?.value || ""
    });
    fillProfileForm(saved);
    if (e.target.emailPassword) e.target.emailPassword.value = "";
    const nameInput = document.getElementById("portalSubmitName");
    if (nameInput) nameInput.value = saved.name;
    ok.textContent = "Account details saved.";
    ok.classList.remove("hidden");
  } catch (ex) {
    const code = ex?.code || "";
    if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
      err.textContent = "Current password is incorrect.";
    } else if (code === "auth/email-already-in-use") {
      err.textContent = "That email is already used by another account.";
    } else if (code === "auth/requires-recent-login") {
      err.textContent = "Sign out, sign in again, then change your email.";
    } else {
      err.textContent = ex.message || "Could not save details.";
    }
    err.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

async function clearContactField(field) {
  const err = document.getElementById("profileError");
  const ok = document.getElementById("profileOk");
  err.classList.add("hidden");
  ok.classList.add("hidden");
  try {
    await clearStudentProfileField(field);
    if (field === "phone") document.getElementById("profilePhone").value = "";
    if (field === "whatsapp") document.getElementById("profileWhatsapp").value = "";
    ok.textContent = field === "phone" ? "Phone number cleared." : "WhatsApp number cleared.";
    ok.classList.remove("hidden");
  } catch (ex) {
    err.textContent = ex.message || "Could not clear field.";
    err.classList.remove("hidden");
  }
}

document.getElementById("clearPhoneBtn")?.addEventListener("click", () => clearContactField("phone"));
document.getElementById("clearWhatsappBtn")?.addEventListener("click", () => clearContactField("whatsapp"));

let deleteChallenge = "";

function randomDeleteChallenge() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function openDeleteModal() {
  const modal = document.getElementById("deleteAccountModal");
  const codeEl = document.getElementById("deleteChallengeCode");
  const input = document.getElementById("deleteChallengeInput");
  const modalErr = document.getElementById("deleteModalError");
  const pageErr = document.getElementById("deleteAccountError");
  const progress = document.getElementById("deleteAccountProgress");
  deleteChallenge = randomDeleteChallenge();
  if (codeEl) codeEl.textContent = deleteChallenge;
  if (input) input.value = "";
  modalErr?.classList.add("hidden");
  pageErr?.classList.add("hidden");
  progress?.classList.add("hidden");
  modal?.classList.remove("hidden");
  input?.focus();
}

function closeDeleteModal() {
  document.getElementById("deleteAccountModal")?.classList.add("hidden");
  deleteChallenge = "";
}

document.getElementById("openDeleteAccountBtn")?.addEventListener("click", () => openDeleteModal());
document.getElementById("cancelDeleteAccountBtn")?.addEventListener("click", () => closeDeleteModal());
document.getElementById("deleteAccountModal")?.addEventListener("click", (e) => {
  if (e.target.id === "deleteAccountModal") closeDeleteModal();
});

document.getElementById("confirmDeleteAccountBtn")?.addEventListener("click", async () => {
  const modalErr = document.getElementById("deleteModalError");
  const pageErr = document.getElementById("deleteAccountError");
  const progress = document.getElementById("deleteAccountProgress");
  const openBtn = document.getElementById("openDeleteAccountBtn");
  const confirmBtn = document.getElementById("confirmDeleteAccountBtn");
  const typed = document.getElementById("deleteChallengeInput")?.value.trim() || "";
  modalErr?.classList.add("hidden");
  pageErr?.classList.add("hidden");

  if (!deleteChallenge || typed !== deleteChallenge) {
    if (modalErr) {
      modalErr.textContent = "The text does not match. Type the confirmation code exactly.";
      modalErr.classList.remove("hidden");
    }
    return;
  }

  confirmBtn.disabled = true;
  openBtn.disabled = true;
  closeDeleteModal();
  if (progress) {
    progress.textContent = "Deleting your account…";
    progress.classList.remove("hidden");
  }
  try {
    await deleteStudentAccount();
    location.href = "login.html?deleted=1";
  } catch (ex) {
    const code = ex?.code || "";
    let msg = ex.message || "Could not delete account.";
    if (code === "auth/requires-recent-login") {
      msg = "For security, sign out, sign in again, then delete your account.";
    }
    if (pageErr) {
      pageErr.textContent = msg;
      pageErr.classList.remove("hidden");
    }
    progress?.classList.add("hidden");
    confirmBtn.disabled = false;
    openBtn.disabled = false;
  }
});

function hidePortalBoot() {
  const boot = document.getElementById("authLoading");
  if (boot) {
    boot.classList.add("hidden");
    boot.hidden = true;
  }
}

async function start() {
  try {
    if (!isFirebaseConfigured()) {
      document.querySelector(".main").innerHTML = `<div class="notice">Configure Firebase in js/firebase-config.js first.</div>`;
      return;
    }
    currentUser = await waitForUser();
    if (!(await redirectIfWrongRole(currentUser, "student"))) return;
    hidePortalBoot();
    upsertUserProfile(currentUser, { light: true }).catch(() => {});
    initAlertBell({ isAdmin: false, getUid: () => currentUser.uid });
    document.getElementById("who").textContent = accountName(currentUser);
    applyProfilePhoto(document.getElementById("avatar"), currentUser);
    fillPortalSelects();
    const nameInput = document.getElementById("portalSubmitName");
    if (nameInput) nameInput.value = accountName(currentUser);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isChatTabActive()) markStudentChatRead();
    });
    loadAccountDetails().catch(() => {});
    ensureChat().catch((err) => {
      const box = document.getElementById("chatMessages");
      if (box) box.innerHTML = `<p class="muted">${escapeHtml(err.message || "Chat is unavailable.")}</p>`;
    });
    listenAssignments();
    listenCharges();
    listenChat();
    listenPayments();
    listenMySubmissions();
    listenTurnitinChecks();
    listenReferrals();
    listenMyFeedback();
    loadMyRating().then(() => updateRatingAccess()).catch(() => updateRatingAccess());
    refreshReferralUi().catch(() => {});
  } finally {
    hidePortalBoot();
  }
}

start();
