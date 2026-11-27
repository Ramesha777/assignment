import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  auth,
  db,
  escapeHtml,
  formatTime,
  isFirebaseConfigured,
  logOut,
  redirectIfWrongRole,
  storage,
  waitForUser,
  upsertUserProfile,
  applyProfilePhoto,
  profilePhotoForUser,
  accountName,
  chatBubbleHtml,
  ensureChatThread,
  listenChatThreads,
  listenChatMessages,
  sendChatMessage,
  setRtdbAdminAccess,
  setAdminCache,
  setSuperCache,
  userIsSuperAdmin,
  ensureSuperAdminExists,
  markChatThreadRead,
  purgeFirestoreChats
} from "./firebase.js";
import {
  priorityLabel,
  TURNITIN_REPORT_KINDS,
  turnitinCheckLabel,
  turnitinReportKindLabel,
  turnitinStatusLabel,
  statusBadge,
  statusTone,
  paintStatusControl
} from "./submit-fields.js";
import { assignmentChargeSummary, money, purposeLabel, purposeToKind } from "./charges.js";
import { initPortalNav } from "./portal-nav.js";
import { siteConfirm } from "./confirm-dialog.js";
import { initAlertBell, notifyStudent, warnIfDeadlineClose } from "./notify.js";
import { deadlineInputValue, deadlinePhrase, deadlineState, assignmentDeadlineValue } from "./deadline.js";

initPortalNav();

const DEFAULT_STATS = [
  { title: "United States", flag: "https://flagcdn.com/w160/us.png", count: 742, caption: "Assignments Reviewed", order: 1 },
  { title: "United Kingdom", flag: "https://flagcdn.com/w160/gb.png", count: 568, caption: "Assignments Reviewed", order: 2 },
  { title: "Canada", flag: "https://flagcdn.com/w160/ca.png", count: 651, caption: "Assignments Reviewed", order: 3 },
  { title: "Australia", flag: "https://flagcdn.com/w160/au.png", count: 487, caption: "Assignments Reviewed", order: 4 }
];

const DEFAULT_HEADINGS = [
  { id: "cs", title: "Computer Science & IT Specialists", order: 1 },
  { id: "biz", title: "Business & Management Experts", order: 2 },
  { id: "health", title: "Social science / Healthcare", order: 3 }
];

const DEFAULT_EXPERTS = [
  { headingId: "cs", name: "Sunil Thapa", qualification: "BSc CSIT Student", location: "Kathmandu, Nepal", school: "Amrit Science Campus", photo: "👨‍💻", order: 1 },
  { headingId: "cs", name: "Kripas Adhikari", qualification: "BSc hons Computer Science", location: "Coventry, United Kingdom", school: "University College Birmingham", photo: "👨‍💻", order: 2 },
  { headingId: "cs", name: "Prajjwol Thapa", qualification: "Graduates BIT Student", location: "Kathmandu, Nepal", school: "Texas College of Management and IT, Nepal", photo: "👨‍💻", order: 3 },
  { headingId: "cs", name: "Nirajan Rijal", qualification: "BSc CSIT Student", location: "Kathmandu, Nepal", school: "Amrit Science Campus", photo: "👩‍💻", order: 4 },
  { headingId: "cs", name: "Creaton Keton", qualification: "M.Sc in Computer Science", location: "Coventry, UK", school: "Coventry University", photo: "👨‍💻", order: 5 },
  { headingId: "cs", name: "Mekail Ahmed", qualification: "M.Sc in Computer Science", location: "Canberra, Australia", school: "Australian National University", photo: "👨‍💻", order: 6 },
  { headingId: "biz", name: "Binay Adhikari", qualification: "Master's in Business Administration", location: "Kathmandu, Nepal", school: "Tribhuvan University", photo: "👨‍🏫", order: 1 },
  { headingId: "biz", name: "Sarah Thompson", qualification: "Student of Master's in Finance", location: "New York, USA", school: "Fordham University (Gabelli School of Business)", photo: "👩‍🏫", order: 2 },
  { headingId: "biz", name: "Dr. James Wilson", qualification: "Master's in Marketing", location: "Sydney, Australia", school: "", photo: "👨‍🏫", order: 3 },
  { headingId: "health", name: "Ashoda Rijal", qualification: "Current Student of Early Childhood", location: "Toronto, Canada", school: "University of Toronto (Ontario)", photo: "👨‍🏫", order: 1 },
  { headingId: "health", name: "Nima Sherpa", qualification: "Current Student of Genetics and Child Health Care", location: "Toronto, Canada", school: "University of Toronto (Ontario)", photo: "👨‍🏫", order: 2 }
];

let currentUser = null;
let students = [];
let allUsers = [];
let headings = [];
let activeChatUid = null;
let unsubMessages = null;
let allAssignments = [];
let allCharges = [];
let allRatings = [];
let allFeedback = [];
let allSubmissions = [];
let allSubmissionsCount = 0;
let allTurnitinChecks = [];
let chatThreads = [];
let currentIsSuper = false;
let adminMeta = {};
const ADMIN_TITLE = "Admin Portal - EDU Mate";
const CMS_TABS = ["users", "stats", "headings", "experts", "offers"];

function applyCmsAccess() {
  document.body.classList.toggle("is-super-admin", currentIsSuper);
  CMS_TABS.forEach((id) => {
    const btn = document.querySelector(`.side [data-tab="${id}"]`);
    if (btn) btn.hidden = !currentIsSuper;
  });
}

async function requireSuperAdmin(actionLabel = "this CMS section") {
  if (currentIsSuper) return true;
  await siteConfirm({
    title: "Super admin only",
    message: `Only the Super admin can ${actionLabel}. Ask them to assign you this role.`,
    confirmLabel: "OK",
    cancelLabel: "Close"
  });
  return false;
}

function staffRole(u) {
  if (!u) return "student";
  if (adminMeta[u.id]?.superAdmin || u.role === "superadmin") return "superadmin";
  if (u.role === "admin" || adminMeta[u.id]) return "admin";
  return "student";
}

function roleLabel(role) {
  if (role === "superadmin") return "Super admin";
  if (role === "admin") return "Admin";
  return "Student";
}

function isChatTabActive() {
  return document.getElementById("chat")?.classList.contains("active");
}

function adminChatReadKey(uid) {
  return `adminChatRead:${currentUser?.uid || ""}:${uid}`;
}

function setNavBadge(el, count) {
  if (!el) return;
  if (!count) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = count > 99 ? "99+" : String(count);
}

function threadUnread(c) {
  return Math.max(0, Number(c.adminUnread || 0));
}

function updateAdminChatBadge() {
  const count = chatThreads.reduce((sum, c) => sum + threadUnread(c), 0);
  setNavBadge(document.getElementById("chatBadge"), count);
  document.title = count ? `(${count}) ${ADMIN_TITLE}` : ADMIN_TITLE;
}

function markAdminChatRead(uid) {
  if (!uid) return;
  const thread = chatThreads.find((c) => c.id === uid);
  if (thread && threadUnread(thread) === 0) return;
  localStorage.setItem(adminChatReadKey(uid), String(Date.now()));
  markChatThreadRead(uid, "admin");
}

function showTab(id) {
  if (CMS_TABS.includes(id) && !currentIsSuper) {
    requireSuperAdmin("open CMS settings");
    return;
  }
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === id));
  document.querySelectorAll(".side button").forEach((b) => b.classList.toggle("active", b.dataset.tab === id));
  if (id === "chat" && activeChatUid) markAdminChatRead(activeChatUid);
  document.body.classList.toggle("chat-open", id === "chat");
}

document.querySelectorAll(".side button").forEach((btn) => {
  btn.addEventListener("click", () => showTab(btn.dataset.tab));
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

function fillForm(form, data) {
  Object.entries(data).forEach(([k, v]) => {
    if (form.elements[k] && form.elements[k].type !== "file") form.elements[k].value = v ?? "";
  });
}

function table(headers, rowsHtml) {
  return `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

async function loadStats() {
  const snap = await getDocs(query(collection(db, "stats"), orderBy("order")));
  const rows = snap.docs.map((d) => {
    const s = d.data();
    return `<tr>
      <td>${escapeHtml(s.title)}</td>
      <td>${s.count ?? 0}</td>
      <td>${escapeHtml(s.caption || "")}</td>
      <td>
        <button class="btn secondary" data-edit-stat="${d.id}">Edit</button>
        <button class="btn danger" data-del="stats/${d.id}">Delete</button>
      </td>
    </tr>`;
  }).join("");
  document.getElementById("statsTable").innerHTML = table(["Country", "Count", "Caption", ""], rows || `<tr><td colspan="4">No figures yet.</td></tr>`);
  snap.docs.forEach((d) => {
    const btn = document.querySelector(`[data-edit-stat="${d.id}"]`);
    if (btn) btn.onclick = () => fillForm(document.getElementById("statForm"), { id: d.id, ...d.data() });
  });
}

document.getElementById("statForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await requireSuperAdmin("change assignment figures"))) return;
  const f = e.target;
  const payload = {
    title: f.title.value.trim(),
    flag: f.flag.value.trim(),
    count: Number(f.count.value),
    caption: f.caption.value.trim(),
    order: Number(f.order.value || 0)
  };
  if (f.id.value) await updateDoc(doc(db, "stats", f.id.value), payload);
  else await addDoc(collection(db, "stats"), payload);
  f.reset();
  await loadStats();
});

async function loadHeadings() {
  const snap = await getDocs(query(collection(db, "expertHeadings"), orderBy("order")));
  headings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const rows = headings.map((h) => `<tr>
    <td>${escapeHtml(h.title)}</td>
    <td>${h.order ?? 0}</td>
    <td>
      <button class="btn secondary" data-edit-h="${h.id}">Edit</button>
      <button class="btn danger" data-del="expertHeadings/${h.id}">Delete</button>
    </td>
  </tr>`).join("");
  document.getElementById("headingsTable").innerHTML = table(["Heading", "Order", ""], rows || `<tr><td colspan="3">None yet.</td></tr>`);
  headings.forEach((h) => {
    const btn = document.querySelector(`[data-edit-h="${h.id}"]`);
    if (btn) btn.onclick = () => fillForm(document.getElementById("headingForm"), h);
  });
  const sel = document.querySelector("#expertForm [name=headingId]");
  sel.innerHTML = headings.map((h) => `<option value="${h.id}">${escapeHtml(h.title)}</option>`).join("");
}

document.getElementById("headingForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await requireSuperAdmin("change expert headings"))) return;
  const f = e.target;
  const payload = { title: f.title.value.trim(), order: Number(f.order.value || 0) };
  if (f.id.value) await updateDoc(doc(db, "expertHeadings", f.id.value), payload);
  else await addDoc(collection(db, "expertHeadings"), payload);
  f.reset();
  await loadHeadings();
});

function isHttpPhoto(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function setExpertPhotoPreview(url) {
  const img = document.getElementById("expertPhotoPreview");
  if (!img) return;
  if (isHttpPhoto(url)) {
    img.src = url;
    img.hidden = false;
  } else {
    img.removeAttribute("src");
    img.hidden = true;
  }
}

function resetExpertForm(form) {
  form.reset();
  form.id.value = "";
  if (form.photoFile) form.photoFile.value = "";
  setExpertPhotoPreview("");
}

document.getElementById("expertForm")?.photoFile?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  const img = document.getElementById("expertPhotoPreview");
  if (!img) return;
  if (!file) {
    setExpertPhotoPreview(document.getElementById("expertForm")?.photo?.value);
    return;
  }
  img.src = URL.createObjectURL(file);
  img.hidden = false;
});

document.getElementById("expertForm")?.photo?.addEventListener("input", (e) => {
  if (document.getElementById("expertForm")?.photoFile?.files?.length) return;
  setExpertPhotoPreview(e.target.value);
});

async function loadExperts() {
  const snap = await getDocs(query(collection(db, "experts"), orderBy("order")));
  const rows = snap.docs.map((d) => {
    const x = d.data();
    const heading = headings.find((h) => h.id === x.headingId)?.title || x.headingId;
    const pic = isHttpPhoto(x.photo)
      ? `<img class="user-pic" src="${escapeHtml(x.photo)}" alt="">`
      : `<span class="expert-photo-fallback">${escapeHtml(String(x.photo || "").slice(0, 2) || "—")}</span>`;
    return `<tr>
      <td>${pic} ${escapeHtml(x.name)}</td>
      <td>${escapeHtml(heading)}</td>
      <td>${escapeHtml(x.qualification || "")}</td>
      <td>
        <button class="btn secondary" data-edit-x="${d.id}">Edit</button>
        <button class="btn danger" data-del="experts/${d.id}">Delete</button>
      </td>
    </tr>`;
  }).join("");
  document.getElementById("expertsTable").innerHTML = table(["Name", "Heading", "Qualification", ""], rows || `<tr><td colspan="4">None yet.</td></tr>`);
  snap.docs.forEach((d) => {
    const btn = document.querySelector(`[data-edit-x="${d.id}"]`);
    if (btn) {
      btn.onclick = () => {
        const form = document.getElementById("expertForm");
        fillForm(form, { id: d.id, ...d.data() });
        setExpertPhotoPreview(d.data().photo);
        if (form.photoFile) form.photoFile.value = "";
      };
    }
  });
}

document.getElementById("expertForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await requireSuperAdmin("change expert members"))) return;
  const f = e.target;
  const btn = f.querySelector('button[type="submit"]');
  const file = f.photoFile?.files?.[0];
  let photo = f.photo.value.trim();
  if (file) {
    if (file.size > 5 * 1024 * 1024) {
      alert("Photo must be 5 MB or smaller.");
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Uploading photo…";
    }
    try {
      const safe = (file.name || "portrait.jpg").replace(/[^\w.\-]+/g, "-");
      const path = `experts/${f.id.value || "new"}-${Date.now()}-${safe}`;
      const storageRef = ref(storage, path);
      await uploadBytes(storageRef, file, { contentType: file.type || "image/jpeg" });
      photo = await getDownloadURL(storageRef);
    } catch (err) {
      alert(err.message || "Could not upload the photo.");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Save expert";
      }
      return;
    }
  }
  const payload = {
    headingId: f.headingId.value,
    name: f.name.value.trim(),
    qualification: f.qualification.value.trim(),
    location: f.location.value.trim(),
    school: f.school.value.trim(),
    photo,
    order: Number(f.order.value || 0)
  };
  try {
    if (f.id.value) await updateDoc(doc(db, "experts", f.id.value), payload);
    else await addDoc(collection(db, "experts"), payload);
    resetExpertForm(f);
    await loadExperts();
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Save expert";
    }
  }
});

async function loadOffers() {
  const box = document.getElementById("offersTable");
  if (!box) return;
  const snap = await getDocs(collection(db, "offers"));
  const list = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  const rows = list
    .map(
      (o) => `<tr>
      <td>${escapeHtml(o.title || "")}</td>
      <td>${escapeHtml(o.badge || "—")}</td>
      <td>${o.active === false ? "Hidden" : "Visible"}</td>
      <td>${o.order ?? 0}</td>
      <td>
        <button class="btn secondary" data-edit-offer="${o.id}">Edit</button>
        <button class="btn danger" data-del="offers/${o.id}">Delete</button>
      </td>
    </tr>`
    )
    .join("");
  box.innerHTML = table(["Title", "Badge", "Site", "Order", ""], rows || `<tr><td colspan="5">No offers yet.</td></tr>`);
  list.forEach((o) => {
    const btn = document.querySelector(`[data-edit-offer="${o.id}"]`);
    if (!btn) return;
    btn.onclick = () => {
      const form = document.getElementById("offerForm");
      fillForm(form, o);
      if (form.active) form.active.checked = o.active !== false;
    };
  });
}

document.getElementById("offerForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await requireSuperAdmin("change homepage offers"))) return;
  const f = e.target;
  const payload = {
    title: f.title.value.trim(),
    badge: f.badge.value.trim(),
    imageUrl: f.imageUrl.value.trim(),
    description: f.description.value.trim(),
    buttonText: f.buttonText.value.trim() || "Claim offer",
    link: f.link.value.trim() || "contact.html",
    order: Number(f.order.value || 0),
    active: Boolean(f.active.checked),
    updatedAt: serverTimestamp()
  };
  if (f.id.value) await updateDoc(doc(db, "offers", f.id.value), payload);
  else {
    payload.createdAt = serverTimestamp();
    await addDoc(collection(db, "offers"), payload);
  }
  f.reset();
  f.id.value = "";
  if (f.active) f.active.checked = true;
  await loadOffers();
});

async function loadUsers() {
  const [snap, adminSnap] = await Promise.all([
    getDocs(collection(db, "users")),
    getDocs(collection(db, "admins"))
  ]);
  adminMeta = Object.fromEntries(adminSnap.docs.map((d) => [d.id, d.data()]));
  allUsers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  students = allUsers.filter((u) => staffRole(u) === "student");
  const assignSel = document.querySelector("#assignForm [name=studentUid]");
  if (assignSel) {
    assignSel.innerHTML = students
      .map((s) => `<option value="${s.id}">${escapeHtml(accountName(s))}</option>`)
      .join("");
  }
  const superCount = allUsers.filter((u) => staffRole(u) === "superadmin").length;
  const rows = allUsers
    .map((u) => {
      const role = staffRole(u);
      const mine = u.id === currentUser?.uid;
      let action = "";
      if (role === "student") {
        action = `<button class="btn secondary" type="button" data-grant="${u.id}">Make admin</button>`;
      } else if (role === "admin") {
        action = `<button class="btn" type="button" data-make-super="${u.id}">Make super admin</button>
          <button class="btn danger" type="button" data-revoke="${u.id}">Make student</button>`;
      } else if (!mine && superCount > 1) {
        action = `<button class="btn secondary" type="button" data-demote-super="${u.id}">Make admin</button>`;
      } else {
        action = `<span class="muted">${mine ? "You" : "Primary CMS owner"}</span>`;
      }
      return `<tr>
        <td><img class="user-pic" src="${escapeHtml(u.photoURL || profilePhotoForUser(u))}" alt=""> ${escapeHtml(accountName(u))}</td>
        <td>${roleLabel(role)}</td>
        <td>${u.emailVerified ? "Verified" : "Not verified"}</td>
        <td>${action}</td>
      </tr>`;
    })
    .join("");
  document.getElementById("usersTable").innerHTML = table(
    ["Name", "Role", "Verified", "Assign role"],
    rows || `<tr><td colspan="4">No registered users yet.</td></tr>`
  );
  renderAdminDashboard();
}

async function loadStudents() {
  await loadUsers();
}

function assignmentIsDone(a) {
  const status = String(a.status || "").toLowerCase();
  return status === "completed" || Number(a.progress) >= 100;
}

function dashCard(label, value, tab) {
  return `<button type="button" class="dash-card" data-tab="${escapeHtml(tab)}"><div class="label">${escapeHtml(label)}</div><div class="value">${value}</div></button>`;
}

function renderAdminDashboard() {
  const primary = document.getElementById("adminDashPrimary");
  const secondary = document.getElementById("adminDashSecondary");
  const extra = document.getElementById("adminDashExtra");
  if (!primary || !secondary) return;

  const completed = allAssignments.filter(assignmentIsDone);
  const inProgress = allAssignments.filter((a) => !assignmentIsDone(a));
  const paid = allCharges.filter((c) => String(c.status || "").toLowerCase() === "paid");
  const due = allCharges.filter((c) => String(c.status || "").toLowerCase() !== "paid");
  const income = paid.reduce((s, c) => s + Number(c.amount || 0), 0);
  const toCollect = due.reduce((s, c) => s + Number(c.amount || 0), 0);
  const billed = allCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
  const reviewCount = allRatings.length;
  const reviewPoints = allRatings.reduce((s, r) => s + Number(r.stars || 0), 0);
  const avgReview = reviewCount ? (reviewPoints / reviewCount).toFixed(1) : "0.0";
  const visibleReviews = allRatings.filter((r) => r.visible !== false).length;
  const studentCount = students.length;
  const adminCount = allUsers.filter((u) => staffRole(u) !== "student").length;
  const feedbackCount = allFeedback.length;

  primary.innerHTML = [
    dashCard("Completed assignments", String(completed.length), "assignments"),
    dashCard("In progress", String(inProgress.length), "assignments"),
    dashCard("Total income (paid)", money(income), "payments"),
    dashCard("Money to collect", money(toCollect), "payments")
  ].join("");

  secondary.innerHTML = [
    dashCard("Total reviews", String(reviewCount), "ratings"),
    dashCard("Review points", String(reviewPoints), "ratings"),
    dashCard("Avg rating", `${avgReview} / 5`, "ratings"),
    dashCard("Visible reviews", String(visibleReviews), "ratings")
  ].join("");

  if (extra) {
    extra.innerHTML = `
      <h3 style="margin-bottom:10px">More overview</h3>
      <div class="dash-grid" style="margin-bottom:0">
        ${dashCard("All assignments", String(allAssignments.length), "assignments")}
        ${dashCard("Total billed", money(billed), "payments")}
        ${dashCard("Students", String(studentCount), "users")}
        ${dashCard("Admins", String(adminCount), "users")}
        ${dashCard("Feedback messages", String(feedbackCount), "feedback")}
        ${dashCard("File submissions", String(allSubmissionsCount), "assignments")}
        ${dashCard("Turnitin checks", String(allTurnitinChecks.length), "turnitin")}
        ${dashCard("Turnitin waiting", String(allTurnitinChecks.filter((item) => item.status !== "ready").length), "turnitin")}
        ${dashCard("Payment methods", String(paymentMethods.length), "payments")}
        ${dashCard("Charges due count", String(due.length), "payments")}
      </div>`;
  }
}

document.getElementById("dashboard")?.addEventListener("click", (e) => {
  const card = e.target.closest(".dash-card[data-tab]");
  if (!card) return;
  showTab(card.dataset.tab);
});

async function loadAssignments() {
  const snap = await getDocs(collection(db, "assignments"));
  allAssignments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const rows = allAssignments.map((a) => {
    const st = students.find((s) => s.id === a.studentUid);
    const due = deadlineState(a);
    const when = due.days == null
      ? "—"
      : `<span class="${due.soon ? "deadline-left" : ""}">${escapeHtml(due.label)}</span><div class="${due.soon ? "deadline-left" : "muted"}">${escapeHtml(deadlinePhrase(due))}</div>`;
    return `<tr class="click-row${due.soon ? " deadline-soon" : ""}" data-open-assign="${a.id}" title="Open details">
      <td>${escapeHtml(accountName(st || { email: a.studentEmail, name: a.studentName }))}</td>
      <td>${escapeHtml(a.title)}</td>
      <td>${statusBadge(a.status)} · ${a.progress || 0}%</td>
      <td>${when}</td>
      <td>${money(a.totalCharge)}</td>
      <td>${escapeHtml((a.notes || "").slice(0, 80))}${(a.notes || "").length > 80 ? "…" : ""}</td>
    </tr>`;
  }).join("");
  document.getElementById("assignTable").innerHTML = table(
    ["Student", "Title", "Progress", "Deadline", "Total", "Notes"],
    rows || `<tr><td colspan="6">No assignment records yet.</td></tr>`
  );
  allAssignments.forEach((item) => {
    warnIfDeadlineClose(item).catch(() => {});
  });
  await syncRatingEligibility();
  renderAdminDashboard();
}

function openAssignDetail(assignmentId) {
  const a = allAssignments.find((x) => x.id === assignmentId);
  if (!a) return;
  const st = students.find((s) => s.id === a.studentUid) || allUsers.find((s) => s.id === a.studentUid);
  const name = accountName(st || { email: a.studentEmail, name: a.studentName });
  const email = st?.email || a.studentEmail || "—";
  const phone = st?.phone || "—";
  const whatsapp = st?.whatsapp || st?.phone || "—";
  const relatedCharges = allCharges.filter((c) => c.assignmentId === a.id || (c.studentUid === a.studentUid && c.title === a.title));
  const paid = relatedCharges.filter((c) => c.status === "paid").reduce((s, c) => s + Number(c.amount || 0), 0);
  const due = relatedCharges.filter((c) => c.status !== "paid").reduce((s, c) => s + Number(c.amount || 0), 0);
  const total = Number(a.totalCharge || 0) || relatedCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
  const dueDate = deadlineState(a);
  const deadlineText = dueDate.days == null
    ? "—"
    : `${escapeHtml(dueDate.label)} · <span class="${dueDate.soon ? "deadline-left" : "muted"}">${escapeHtml(deadlinePhrase(dueDate))}</span>`;

  document.getElementById("assignDetailBody").innerHTML = `
    <p><strong>Student:</strong> ${escapeHtml(name)}</p>
    <p><strong>Email:</strong> ${escapeHtml(email)}</p>
    <p><strong>Phone:</strong> ${escapeHtml(phone)}</p>
    <p><strong>WhatsApp:</strong> ${escapeHtml(whatsapp)}</p>
    <p><strong>Assignment:</strong> ${escapeHtml(a.title || "—")}</p>
    <p><strong>Status:</strong> ${statusBadge(a.status)}</p>
    <p><strong>Deadline:</strong> <span class="${dueDate.soon ? "deadline-left" : ""}">${deadlineText}</span></p>
    <p><strong>Progress:</strong> ${Number(a.progress || 0)}%</p>
    <div class="progress-wrap" style="margin:8px 0 12px"><div class="progress-bar" style="width:${Math.max(0, Math.min(100, Number(a.progress || 0)))}%"></div></div>
    <p><strong>Total charge:</strong> ${money(total)} · <strong>Paid:</strong> ${money(paid)} · <strong>Due:</strong> ${money(Math.max(0, total ? total - paid : due))}</p>
    <p><strong>Notes:</strong> ${escapeHtml(a.notes || "No notes")}</p>
    <p class="muted" style="margin-top:8px">${relatedCharges.length} charge record(s) linked to this assignment.</p>
    <h3 style="margin-top:16px">Files</h3>
    ${assignmentFilesHtml(a)}
  `;
  document.getElementById("assignDetailActions").innerHTML = `
    <button class="btn secondary" type="button" data-edit-a="${a.id}">Edit</button>
    <button class="btn secondary mail-btn" type="button" data-mail="${a.id}">✉ Mail</button>
    <button class="btn secondary wa-btn" type="button" data-whatsapp="${a.id}">WhatsApp</button>
    <button class="btn secondary" type="button" data-send-charge="${a.studentUid}" data-assignment="${a.id}">Send charge</button>
    <button class="btn danger" type="button" data-del="assignments/${a.id}">Delete</button>
  `;
  document.getElementById("assignDetailModal").classList.remove("hidden");
}

function submissionsForAssignment(assignment) {
  const title = String(assignment?.title || "").trim().toLowerCase();
  const uid = assignment?.studentUid || "";
  const email = String(assignment?.studentEmail || "").trim().toLowerCase();
  return allSubmissions.filter((item) => {
    const sameStudent = (uid && item.studentUid === uid)
      || (email && String(item.studentEmail || "").trim().toLowerCase() === email);
    if (!sameStudent) return false;
    return String(item.title || "").trim().toLowerCase() === title;
  });
}

function assignmentFilesHtml(assignment) {
  const list = submissionsForAssignment(assignment);
  if (!list.length) return `<p class="muted">No files uploaded for this assignment.</p>`;
  return list.map((s) => {
    const files = (s.files || [])
      .map((f) => `<a class="file-link" href="${escapeHtml(f.url)}" target="_blank" rel="noopener">${escapeHtml(f.name)}</a>`)
      .join("") || `<span class="muted">No file link</span>`;
    const meta = [s.assignmentType, s.supportType, priorityLabel(s.priority), s.academicLevel].filter(Boolean).join(" · ");
    const bits = [formatTime(s.createdAt), meta].filter(Boolean).join(" · ");
    return `<div class="assign-files">
      ${bits ? `<div class="muted">${escapeHtml(bits)}</div>` : ""}
      <div>${files}</div>
      <div class="row">
        <select class="status-select status-${statusTone(s.status)}" data-sub-status="${s.id}">
          <option value="received" ${s.status === "received" ? "selected" : ""}>Received</option>
          <option value="in_review" ${s.status === "in_review" ? "selected" : ""}>In review</option>
          <option value="completed" ${s.status === "completed" ? "selected" : ""}>Completed</option>
        </select>
        <button class="btn danger" type="button" data-del="submissions/${s.id}">Delete</button>
      </div>
    </div>`;
  }).join("");
}

function closeAssignDetail() {
  document.getElementById("assignDetailModal")?.classList.add("hidden");
}

document.getElementById("assignDetailBody")?.addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-sub-status]");
  if (!sel) return;
  paintStatusControl(sel);
  const item = allSubmissions.find((row) => row.id === sel.dataset.subStatus);
  try {
    await updateDoc(doc(db, "submissions", sel.dataset.subStatus), {
      status: sel.value,
      updatedAt: serverTimestamp()
    });
    if (item) item.status = sel.value;
  } catch (err) {
    if (item) sel.value = item.status || "received";
    paintStatusControl(sel);
    alert(err.message || "Could not update the file status.");
  }
});

document.getElementById("closeAssignDetail")?.addEventListener("click", closeAssignDetail);
document.getElementById("assignDetailModal")?.addEventListener("click", (e) => {
  if (e.target.id === "assignDetailModal") closeAssignDetail();
});
function openAssignEdit(assignment) {
  const form = document.getElementById("assignForm");
  const title = document.getElementById("assignEditTitle");
  if (!form) return;
  if (assignment) {
    fillForm(form, assignment);
    const sel = form.studentUid;
    if (sel && assignment.studentUid && ![...sel.options].some((o) => o.value === assignment.studentUid)) {
      const opt = document.createElement("option");
      opt.value = assignment.studentUid;
      opt.textContent = assignment.studentName || assignment.studentEmail || "Student";
      sel.appendChild(opt);
      sel.value = assignment.studentUid;
    }
    if (title) title.textContent = "Edit assignment";
    if (form.deadline) form.deadline.value = deadlineInputValue(assignmentDeadlineValue(assignment));
  } else {
    form.reset();
    form.id.value = "";
    form.progress.value = "0";
    if (form.status) form.status.value = "Received";
    if (title) title.textContent = "Add assignment";
  }
  paintStatusControl(form.status);
  closeAssignDetail();
  document.getElementById("assignEditModal")?.classList.remove("hidden");
}

function closeAssignEdit() {
  document.getElementById("assignEditModal")?.classList.add("hidden");
}

document.getElementById("closeAssignEdit")?.addEventListener("click", closeAssignEdit);
document.getElementById("assignEditModal")?.addEventListener("click", (e) => {
  if (e.target.id === "assignEditModal") closeAssignEdit();
});
document.getElementById("newAssignmentBtn")?.addEventListener("click", () => openAssignEdit(null));
document.querySelector("#assignForm [name=status]")?.addEventListener("change", (e) => paintStatusControl(e.target));

document.getElementById("assignDetailActions")?.addEventListener("click", (e) => {
  const edit = e.target.closest("[data-edit-a]");
  if (!edit) return;
  const a = allAssignments.find((x) => x.id === edit.dataset.editA);
  if (a) openAssignEdit(a);
});

async function syncRatingEligibility() {
  const uids = [...new Set(
    allAssignments
      .filter((a) => {
        const status = String(a.status || "").toLowerCase();
        return status === "completed" || Number(a.progress) >= 100;
      })
      .map((a) => a.studentUid)
      .filter(Boolean)
  )];
  await Promise.all(
    uids.map((uid) =>
      setDoc(
        doc(db, "ratingEligibility", uid),
        { eligible: true, studentUid: uid, updatedAt: serverTimestamp() },
        { merge: true }
      )
    )
  );
}

document.getElementById("assignForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const student = students.find((s) => s.id === f.studentUid.value);
  const payload = {
    studentUid: f.studentUid.value,
    studentEmail: student?.email || "",
    title: f.title.value.trim(),
    deadline: f.deadline?.value || "",
    status: f.status.value,
    progress: Number(f.progress.value || 0),
    totalCharge: Number(f.totalCharge.value || 0),
    notes: f.notes.value.trim(),
    updatedAt: serverTimestamp()
  };
  if (f.id.value) await updateDoc(doc(db, "assignments", f.id.value), payload);
  else await addDoc(collection(db, "assignments"), payload);
  const prev = f.id.value ? allAssignments.find((a) => a.id === f.id.value) : null;
  const statusChanged = !prev || prev.status !== payload.status || Number(prev.progress || 0) !== payload.progress;
  if (payload.studentUid && statusChanged) {
    await notifyStudent(payload.studentUid, {
      type: "status",
      title: `Assignment update: ${payload.title}`,
      body: `Status is now ${payload.status || "updated"} · progress ${payload.progress}%.`,
      tab: "progress",
      extra: { title: payload.title, status: payload.status }
    }).catch(() => {});
  }
  const done = String(payload.status || "").toLowerCase() === "completed" || Number(payload.progress) >= 100;
  if (done && payload.studentUid) {
    await setDoc(
      doc(db, "ratingEligibility", payload.studentUid),
      {
        eligible: true,
        studentUid: payload.studentUid,
        assignmentTitle: payload.title,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  }
  await ensureChat(f.studentUid.value, student);
  f.reset();
  f.id.value = "";
  closeAssignEdit();
  await loadAssignments();
});

async function ensureChat(uid, student) {
  await ensureChatThread(uid, student);
}

function studentForChat(uid, thread = {}) {
  const u = students.find((s) => s.id === uid) || allUsers.find((s) => s.id === uid) || {};
  return {
    id: uid,
    email: u.email || thread.studentEmail || "",
    name: u.name || thread.studentName || "",
    photoURL: u.photoURL || thread.studentPhotoURL || ""
  };
}

function studentChatPhoto(uid, thread = {}) {
  return profilePhotoForUser(studentForChat(uid, thread));
}

function renderChatThreadHead(uid) {
  const head = document.getElementById("chatThreadHead");
  if (!head) return;
  if (!uid) {
    head.innerHTML = `<p class="muted">Select a student.</p>`;
    return;
  }
  const thread = chatThreads.find((c) => c.id === uid) || {};
  const person = studentForChat(uid, thread);
  const name = accountName(person);
  const photo = studentChatPhoto(uid, thread);
  head.innerHTML = `
    <img src="${escapeHtml(photo)}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer">
    <div>
      <strong>${escapeHtml(name)}</strong>
      <span class="muted">${escapeHtml(person.email || "")}</span>
    </div>`;
}

function listenChats() {
  listenChatThreads((threads) => {
    chatThreads = threads;
    document.getElementById("chatList").innerHTML = threads.map((c) => {
      const unread = threadUnread(c);
      const badge = unread ? `<span class="chat-list-unread">${unread > 99 ? "99+" : unread}</span>` : "";
      const person = studentForChat(c.id, c);
      const name = accountName(person);
      const photo = studentChatPhoto(c.id, c);
      return `<button type="button" data-chat="${c.id}" class="${c.id === activeChatUid ? "active" : ""}">
        <img class="chat-list-avatar" src="${escapeHtml(photo)}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer">
        <span class="chat-list-copy">
          <strong>${escapeHtml(name)}${badge}</strong><br>
          <span class="muted">${escapeHtml((c.lastMessage || "").slice(0, 60))}</span>
        </span>
      </button>`;
    }).join("") || `<p class="muted" style="padding:12px">No student chats yet. Save an assignment status to start one, or wait for a student to message.</p>`;
    document.querySelectorAll("[data-chat]").forEach((btn) => {
      btn.onclick = () => openChat(btn.dataset.chat);
    });
    if (activeChatUid) renderChatThreadHead(activeChatUid);
    if (isChatTabActive() && activeChatUid) markAdminChatRead(activeChatUid);
    updateAdminChatBadge();
  });
}

function openChat(uid) {
  activeChatUid = uid;
  document.querySelectorAll("[data-chat]").forEach((b) => b.classList.toggle("active", b.dataset.chat === uid));
  renderChatThreadHead(uid);
  if (isChatTabActive()) markAdminChatRead(uid);
  if (unsubMessages) unsubMessages();
  unsubMessages = listenChatMessages(uid, (messages) => {
    const box = document.getElementById("chatMessages");
    box.innerHTML = messages
      .map((m) => chatBubbleHtml(m, currentUser.uid))
      .join("") || `<p class="muted">No messages yet.</p>`;
    box.scrollTop = box.scrollHeight;
    if (uid === activeChatUid && isChatTabActive() && document.visibilityState === "visible") {
      markAdminChatRead(uid);
    }
  });
}

async function sendMessage(text, fileMeta = null) {
  if (!activeChatUid) return;
  const student = students.find((s) => s.id === activeChatUid) || allUsers.find((s) => s.id === activeChatUid);
  await sendChatMessage({
    chatUid: activeChatUid,
    senderId: currentUser.uid,
    senderRole: "admin",
    senderName: accountName(currentUser),
    text,
    fileMeta,
    student: student ? { email: student.email, name: student.name, photoURL: student.photoURL || profilePhotoForUser(student) } : null
  });
}

async function uploadChatFile(file, chatUid) {
  if (!file) return null;
  if (file.size > 25 * 1024 * 1024) throw new Error("File must be 25 MB or smaller.");
  const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
  const path = `chats/${chatUid}/${Date.now()}_${safe}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
  const url = await getDownloadURL(storageRef);
  return {
    fileUrl: url,
    fileName: file.name,
    fileContentType: file.type || "application/octet-stream",
    filePath: path
  };
}

document.getElementById("chatForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const fileInput = document.getElementById("chatFile");
  const file = fileInput?.files?.[0] || null;
  try {
    let meta = null;
    if (file) {
      if (!activeChatUid) {
        alert("Select a student chat first.");
        return;
      }
      meta = await uploadChatFile(file, activeChatUid);
    }
    await sendMessage(input.value, meta);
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
  if (!activeChatUid) {
    alert("Select a student chat first.");
    fileInput.value = "";
    return;
  }
  try {
    const meta = await uploadChatFile(file, activeChatUid);
    await sendMessage("", meta);
    fileInput.value = "";
  } catch (err) {
    alert(err.message || "Could not upload file.");
    fileInput.value = "";
  }
});
let selectedChargeStudent = null;
let selectedChargeAssignment = "";
let paymentMethods = [];

function fillChargeStudentSelect(selectedUid = "") {
  const sel = document.getElementById("chargeStudentSelect");
  if (!sel) return;
  selectedChargeStudent = selectedUid || "";
  sel.innerHTML =
    `<option value="">Select student</option>` +
    students
      .map((s) => {
        const picked = s.id === selectedChargeStudent ? " selected" : "";
        return `<option value="${escapeHtml(s.id)}"${picked}>${escapeHtml(accountName(s))}</option>`;
      })
      .join("");
}

function fillPaymentMethodSelect(selectedId = "") {
  const sel = document.getElementById("chargePaymentMethodSelect");
  if (!sel) return;
  if (!paymentMethods.length) {
    sel.innerHTML = `<option value="">No payment methods saved</option>`;
    return;
  }
  const pick = selectedId && paymentMethods.some((m) => m.id === selectedId) ? selectedId : paymentMethods[0].id;
  sel.innerHTML =
    `<option value="">Select payment method</option>` +
    paymentMethods
      .map((m) => {
        const label = m.label || m.bankName || "Payment method";
        const picked = m.id === pick ? " selected" : "";
        return `<option value="${escapeHtml(m.id)}"${picked}>${escapeHtml(label)}</option>`;
      })
      .join("");
}

function fillAssignmentChargeSelect(uid, selectedId = "") {
  const sel = document.getElementById("chargeTitleSelect");
  const hint = document.getElementById("chargeTitleHint");
  if (!sel) return;
  const list = allAssignments.filter((a) => a.studentUid === uid);
  selectedChargeAssignment = selectedId;
  if (!uid) {
    sel.innerHTML = `<option value="">Select a student first</option>`;
    if (hint) hint.textContent = "Assignments for that student appear here.";
    updateChargeBalanceHint();
    return;
  }
  if (!list.length) {
    sel.innerHTML = `<option value="">No assignments for this student</option>`;
    if (hint) hint.textContent = "Add an assignment under Student status first.";
    updateChargeBalanceHint();
    return;
  }
  const pick = selectedId && list.some((a) => a.id === selectedId) ? selectedId : list[0].id;
  selectedChargeAssignment = pick;
  sel.innerHTML = list
    .map((a) => {
      const s = assignmentChargeSummary(a, allCharges);
      const picked = a.id === pick ? " selected" : "";
      return `<option value="${escapeHtml(a.id)}"${picked}>${escapeHtml(`${a.title} · total ${money(s.total)} · due ${money(s.due)}`)}</option>`;
    })
    .join("");
  if (hint) hint.textContent = `${list.length} assignment(s) for this student. Each title has its own total and due.`;
  updateChargeBalanceHint();
}

function updateChargeBalanceHint() {
  const hint = document.getElementById("chargeBalanceHint");
  const totalInput = document.querySelector("#sendChargeForm [name=totalCharge]");
  const assignment = allAssignments.find((a) => a.id === selectedChargeAssignment);
  if (!hint) return;
  if (!assignment) {
    hint.textContent = "";
    if (totalInput) totalInput.value = "";
    return;
  }
  const s = assignmentChargeSummary(assignment, allCharges);
  hint.textContent = `This assignment: total ${money(s.total)} · paid ${money(s.paid)} · due ${money(s.due)}. After advance is marked paid, due = total − paid (zero when fully paid).`;
  if (totalInput) totalInput.value = s.total ? String(s.total) : "";
}

function openChargeModal(uid, assignmentId = "") {
  document.getElementById("sendChargeForm")?.reset();
  fillChargeStudentSelect(uid || "");
  fillPaymentMethodSelect();
  fillAssignmentChargeSelect(uid || "", assignmentId);
  document.getElementById("chargeModal").classList.remove("hidden");
}

function closeChargeModal() {
  document.getElementById("chargeModal").classList.add("hidden");
}

async function loadCharges() {
  const snap = await getDocs(collection(db, "charges"));
  allCharges = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const rows = allCharges
    .slice()
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
    .map((c) => `<tr>
      <td>${escapeHtml(accountName({ name: c.studentName, email: c.studentEmail }))}</td>
      <td>${escapeHtml(c.title || "")}</td>
      <td>${escapeHtml(purposeLabel(c.purpose || c.kind))}</td>
      <td>${escapeHtml(c.paymentLabel || "—")}</td>
      <td>${money(c.amount)}</td>
      <td>${statusBadge(c.status || "due")}</td>
      <td>
        ${c.status !== "paid" ? `<button class="btn secondary" data-paid="${c.id}">Mark paid</button>` : ""}
        <button class="btn danger" data-del="charges/${c.id}">Delete</button>
      </td>
    </tr>`)
    .join("");
  const box = document.getElementById("chargesTable");
  if (box) {
    box.innerHTML = table(
      ["Student", "Assignment", "Purpose", "Pay method", "Amount", "Status", ""],
      rows || `<tr><td colspan="7">No charges stored yet.</td></tr>`
    );
  }
  renderAdminDashboard();
}

async function revealCharges(uid, paymentMethodId = "") {
  const method = paymentMethods.find((m) => m.id === paymentMethodId) || paymentMethods[0] || null;
  let data = {};
  if (method) {
    data = {
      paymentMethodId: method.id,
      label: method.label || "",
      bankName: method.bankName || "",
      accountName: method.accountName || "",
      accountNumber: method.accountNumber || "",
      note: method.note || "",
      qrUrl: method.qrUrl || ""
    };
  } else {
    const snap = await getDoc(doc(db, "settings", "payments"));
    data = snap.exists() ? snap.data() : {};
  }
  await setDoc(doc(db, "paymentReveals", uid), {
    ...data,
    revealedAt: serverTimestamp(),
    revealedBy: currentUser.uid
  });
  return data;
}

async function saveAndSendCharge(fields, { notify = true } = {}) {
  const student = students.find((s) => s.id === fields.studentUid) || allUsers.find((s) => s.id === fields.studentUid);
  const assignment = allAssignments.find((a) => a.id === fields.assignmentId)
    || allAssignments.find((a) => a.studentUid === fields.studentUid && a.title === String(fields.title || "").trim());
  if (!assignment) throw new Error("Select an assignment for this charge.");
  if (!fields.paymentMethodId && !paymentMethods.length) {
    throw new Error("Save at least one payment method first.");
  }
  const method = paymentMethods.find((m) => m.id === fields.paymentMethodId) || paymentMethods[0];
  if (!method) throw new Error("Select a payment method to show the student.");
  const totalCharge = Number(fields.totalCharge || assignment.totalCharge || 0);
  await updateDoc(doc(db, "assignments", assignment.id), {
    totalCharge,
    updatedAt: serverTimestamp()
  });
  assignment.totalCharge = totalCharge;
  const purpose = fields.purpose || "advance";
  const payload = {
    studentUid: fields.studentUid,
    studentEmail: student?.email || "",
    studentName: accountName(student || {}),
    assignmentId: assignment.id,
    title: assignment.title,
    purpose,
    kind: purposeToKind(purpose),
    amount: Number(fields.amount || 0),
    status: fields.status || "due",
    note: String(fields.note || "").trim(),
    paymentMethodId: method.id,
    paymentLabel: method.label || "",
    bankName: method.bankName || "",
    accountName: method.accountName || "",
    accountNumber: method.accountNumber || "",
    paymentNote: method.note || "",
    qrUrl: method.qrUrl || "",
    updatedAt: serverTimestamp(),
    createdBy: currentUser.uid
  };
  if (fields.id) await updateDoc(doc(db, "charges", fields.id), payload);
  else {
    payload.createdAt = serverTimestamp();
    await addDoc(collection(db, "charges"), payload);
  }
  if (notify) await revealCharges(fields.studentUid, method.id);
  if (notify) {
    await notifyStudent(fields.studentUid, {
      type: "charge",
      title: `New charge: ${money(payload.amount)}`,
      body: `${purposeLabel(purpose)} for “${assignment.title}”. Open My charges and tap that assignment title.`,
      tab: "pay",
      extra: { title: assignment.title, amount: payload.amount }
    }).catch(() => {});
  }
  await loadCharges();
  await loadAssignments();
}

document.getElementById("openChargeModal")?.addEventListener("click", () => openChargeModal());
document.getElementById("closeChargeModal")?.addEventListener("click", closeChargeModal);
document.getElementById("chargeModal")?.addEventListener("click", (e) => {
  if (e.target.id === "chargeModal") closeChargeModal();
});

document.getElementById("chargeStudentSelect")?.addEventListener("change", (e) => {
  selectedChargeStudent = e.target.value || "";
  fillAssignmentChargeSelect(selectedChargeStudent);
});

document.getElementById("chargeTitleSelect")?.addEventListener("change", (e) => {
  selectedChargeAssignment = e.target.value || "";
  updateChargeBalanceHint();
});

document.getElementById("sendChargeForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const studentUid = f.studentUid.value;
  if (!studentUid) {
    alert("Select a student.");
    return;
  }
  if (!f.paymentMethodId.value) {
    alert("Select a payment method to show the student.");
    return;
  }
  if (!f.assignmentId.value) {
    alert("This student has no assignment to charge. Add one under Student status first.");
    return;
  }
  try {
    await saveAndSendCharge({
      studentUid,
      paymentMethodId: f.paymentMethodId.value,
      assignmentId: f.assignmentId.value,
      purpose: f.purpose.value,
      amount: f.amount.value,
      totalCharge: f.totalCharge.value,
      status: "due",
      note: f.note.value
    });
    f.reset();
    closeChargeModal();
    alert("Charge saved. The student can see it on My charges in their portal.");
  } catch (err) {
    alert(err.message || "Could not save charge.");
  }
});

function openMailModal(assignmentId) {
  const a = allAssignments.find((x) => x.id === assignmentId);
  if (!a) {
    alert("Assignment not found.");
    return;
  }
  const st = students.find((s) => s.id === a.studentUid) || allUsers.find((s) => s.id === a.studentUid);
  const name = accountName(st || { email: a.studentEmail, name: a.studentName });
  const email = st?.email || a.studentEmail || "";
  if (!email) {
    alert("This student has no email address on file.");
    return;
  }
  const form = document.getElementById("mailForm");
  form.assignmentId.value = a.id;
  form.subject.value = `Update: ${a.title || "Your assignment"}`;
  form.message.value = `Hi ${name},\n\n`;
  form.includeDetails.checked = true;
  document.getElementById("mailStudentName").textContent = name;
  document.getElementById("mailStudentEmail").textContent = email;
  document.getElementById("mailAssignmentTitle").textContent = a.title || "—";
  document.getElementById("mailStatus").innerHTML = statusBadge(a.status);
  document.getElementById("mailProgress").textContent = `${Number(a.progress || 0)}%`;
  document.getElementById("mailModal").classList.remove("hidden");
}

function closeMailModal() {
  document.getElementById("mailModal")?.classList.add("hidden");
}

function buildStudentMail({ useGmail = false } = {}) {
  const form = document.getElementById("mailForm");
  const a = allAssignments.find((x) => x.id === form.assignmentId.value);
  if (!a) throw new Error("Assignment not found.");
  const st = students.find((s) => s.id === a.studentUid) || allUsers.find((s) => s.id === a.studentUid);
  const name = accountName(st || { email: a.studentEmail, name: a.studentName });
  const email = st?.email || a.studentEmail || "";
  if (!email) throw new Error("This student has no email address on file.");
  const subject = form.subject.value.trim() || `Update: ${a.title || "Your assignment"}`;
  const custom = form.message.value.trim();
  if (!custom) throw new Error("Write a custom message first.");
  const details = form.includeDetails.checked
    ? [
        "———",
        `Student: ${name}`,
        `Assignment: ${a.title || "—"}`,
        `Status: ${a.status || "—"}`,
        `Progress: ${Number(a.progress || 0)}%`,
        "———"
      ].join("\n")
    : "";
  const body = [custom, details].filter(Boolean).join("\n\n");
  if (useGmail) {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

document.getElementById("closeMailModal")?.addEventListener("click", closeMailModal);
document.getElementById("mailModal")?.addEventListener("click", (e) => {
  if (e.target.id === "mailModal") closeMailModal();
});
document.getElementById("mailForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    window.location.href = buildStudentMail({ useGmail: false });
    closeMailModal();
  } catch (err) {
    alert(err.message || "Could not open email.");
  }
});
document.getElementById("openGmailBtn")?.addEventListener("click", () => {
  try {
    window.open(buildStudentMail({ useGmail: true }), "_blank", "noopener");
    closeMailModal();
  } catch (err) {
    alert(err.message || "Could not open Gmail.");
  }
});

function normalizeWhatsappNumber(value) {
  return String(value || "").replace(/[^\d]/g, "");
}

function studentWhatsappNumber(st) {
  return normalizeWhatsappNumber(st?.whatsapp || st?.phone || "");
}

function openWhatsappModal(assignmentId) {
  const a = allAssignments.find((x) => x.id === assignmentId);
  if (!a) {
    alert("Assignment not found.");
    return;
  }
  const st = students.find((s) => s.id === a.studentUid) || allUsers.find((s) => s.id === a.studentUid);
  const name = accountName(st || { email: a.studentEmail, name: a.studentName });
  const number = studentWhatsappNumber(st);
  if (!number) {
    alert("This student has no WhatsApp number on their Account page.");
    return;
  }
  const form = document.getElementById("whatsappForm");
  form.assignmentId.value = a.id;
  form.message.value = `Hi ${name},\n\n`;
  form.includeDetails.checked = true;
  document.getElementById("waStudentName").textContent = name;
  document.getElementById("waStudentNumber").textContent = st?.whatsapp || st?.phone || number;
  document.getElementById("waAssignmentTitle").textContent = a.title || "—";
  document.getElementById("waStatus").innerHTML = statusBadge(a.status);
  document.getElementById("waProgress").textContent = `${Number(a.progress || 0)}%`;
  document.getElementById("whatsappModal").classList.remove("hidden");
}

function closeWhatsappModal() {
  document.getElementById("whatsappModal")?.classList.add("hidden");
}

function buildStudentWhatsappLink() {
  const form = document.getElementById("whatsappForm");
  const a = allAssignments.find((x) => x.id === form.assignmentId.value);
  if (!a) throw new Error("Assignment not found.");
  const st = students.find((s) => s.id === a.studentUid) || allUsers.find((s) => s.id === a.studentUid);
  const name = accountName(st || { email: a.studentEmail, name: a.studentName });
  const number = studentWhatsappNumber(st);
  if (!number) throw new Error("This student has no WhatsApp number on their Account page.");
  const custom = form.message.value.trim();
  if (!custom) throw new Error("Write a custom message first.");
  const details = form.includeDetails.checked
    ? [
        "———",
        `Student: ${name}`,
        `Assignment: ${a.title || "—"}`,
        `Status: ${a.status || "—"}`,
        `Progress: ${Number(a.progress || 0)}%`,
        "———"
      ].join("\n")
    : "";
  const text = [custom, details].filter(Boolean).join("\n\n");
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

document.getElementById("closeWhatsappModal")?.addEventListener("click", closeWhatsappModal);
document.getElementById("whatsappModal")?.addEventListener("click", (e) => {
  if (e.target.id === "whatsappModal") closeWhatsappModal();
});
document.getElementById("whatsappForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    window.open(buildStudentWhatsappLink(), "_blank", "noopener");
    closeWhatsappModal();
  } catch (err) {
    alert(err.message || "Could not open WhatsApp.");
  }
});

document.addEventListener("click", async (e) => {
  const openAssign = e.target.closest("[data-open-assign]");
  if (openAssign && !e.target.closest("button, a, input, select, textarea")) {
    openAssignDetail(openAssign.dataset.openAssign);
    return;
  }
  const mailBtn = e.target.closest("[data-mail]");
  if (mailBtn) {
    closeAssignDetail();
    openMailModal(mailBtn.dataset.mail);
    return;
  }
  const waBtn = e.target.closest("[data-whatsapp]");
  if (waBtn) {
    closeAssignDetail();
    openWhatsappModal(waBtn.dataset.whatsapp);
    return;
  }
  const del = e.target.closest("[data-del]");
  if (del) {
    const parts = String(del.dataset.del || "").split("/");
    const col = parts[0];
    if ((col === "stats" || col === "expertHeadings" || col === "experts" || col === "offers") && !(await requireSuperAdmin("change CMS data"))) return;
    const reopenAssign = col === "submissions"
      ? document.querySelector("#assignDetailActions [data-edit-a]")?.dataset.editA || ""
      : "";
    const ok = await siteConfirm({
      title: "Delete this item?",
      message: "This cannot be undone.",
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      danger: true
    });
    if (!ok) return;
    if (!reopenAssign) closeAssignDetail();
    await deleteDoc(doc(db, ...parts));
    await loadAll();
    if (reopenAssign) openAssignDetail(reopenAssign);
    return;
  }
  const reveal = e.target.closest("[data-reveal], [data-send-charge]");
  if (reveal) {
    closeAssignDetail();
    openChargeModal(reveal.dataset.reveal || reveal.dataset.sendCharge, reveal.dataset.assignment || "");
    return;
  }
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    selectedChargeStudent = pick.dataset.pick;
    fillChargeStudentSelect(selectedChargeStudent);
    fillAssignmentChargeSelect(selectedChargeStudent);
    return;
  }
  const paid = e.target.closest("[data-paid]");
  if (paid) {
    const charge = allCharges.find((c) => c.id === paid.dataset.paid);
    await updateDoc(doc(db, "charges", paid.dataset.paid), { status: "paid", updatedAt: serverTimestamp() });
    if (charge?.studentUid) {
      await notifyStudent(charge.studentUid, {
        type: "paid",
        title: "Payment marked as paid",
        body: `${purposeLabel(charge.purpose || charge.kind)} for ${charge.title || "your assignment"} is marked paid.`,
        tab: "pay"
      }).catch(() => {});
    }
    await loadCharges();
    return;
  }
  const grant = e.target.closest("[data-grant]");
  if (grant) {
    if (!(await requireSuperAdmin("assign admin roles"))) return;
    const uid = grant.dataset.grant;
    const u = allUsers.find((x) => x.id === uid);
    if (!u?.emailVerified) {
      alert("Wait until this user verifies their email, then grant admin access.");
      return;
    }
    const ok = await siteConfirm({
      title: "Make this user an admin?",
      message: `${accountName(u)} will be able to use the admin portal.`,
      confirmLabel: "Make admin",
      cancelLabel: "Cancel"
    });
    if (!ok) return;
    await setDoc(doc(db, "admins", uid), {
      email: u?.email || "",
      name: u?.name || "",
      superAdmin: false,
      grantedBy: currentUser.uid,
      grantedAt: serverTimestamp()
    });
    await updateDoc(doc(db, "users", uid), { role: "admin" });
    await setRtdbAdminAccess(uid, true).catch(() => {});
    setAdminCache(uid, true);
    setSuperCache(uid, false);
    await loadUsers();
    return;
  }
  const makeSuper = e.target.closest("[data-make-super]");
  if (makeSuper) {
    if (!(await requireSuperAdmin("assign Super admin"))) return;
    const uid = makeSuper.dataset.makeSuper;
    const u = allUsers.find((x) => x.id === uid);
    const ok = await siteConfirm({
      title: "Make Super admin?",
      message: `${accountName(u)} will be able to edit CMS pages and assign roles.`,
      confirmLabel: "Assign Super admin",
      cancelLabel: "Cancel"
    });
    if (!ok) return;
    await setDoc(
      doc(db, "admins", uid),
      {
        email: u?.email || "",
        name: u?.name || "",
        superAdmin: true,
        grantedBy: currentUser.uid,
        grantedAt: serverTimestamp()
      },
      { merge: true }
    );
    await updateDoc(doc(db, "users", uid), { role: "superadmin" });
    await setRtdbAdminAccess(uid, true).catch(() => {});
    setAdminCache(uid, true);
    setSuperCache(uid, true);
    await loadUsers();
    return;
  }
  const demoteSuper = e.target.closest("[data-demote-super]");
  if (demoteSuper) {
    if (!(await requireSuperAdmin("change Super admin"))) return;
    const uid = demoteSuper.dataset.demoteSuper;
    if (allUsers.filter((x) => staffRole(x) === "superadmin").length <= 1) {
      alert("At least one Super admin must remain.");
      return;
    }
    const u = allUsers.find((x) => x.id === uid);
    const ok = await siteConfirm({
      title: "Change Super admin to admin?",
      message: `${accountName(u)} will lose CMS access and will no longer assign roles.`,
      confirmLabel: "Make admin",
      cancelLabel: "Cancel",
      danger: true
    });
    if (!ok) return;
    await setDoc(doc(db, "admins", uid), { superAdmin: false }, { merge: true });
    await updateDoc(doc(db, "users", uid), { role: "admin" });
    setSuperCache(uid, false);
    await loadUsers();
    return;
  }
  const revoke = e.target.closest("[data-revoke]");
  if (revoke) {
    if (!(await requireSuperAdmin("remove admin access"))) return;
    const uid = revoke.dataset.revoke;
    if (uid === currentUser.uid) {
      alert("You cannot remove your own admin access.");
      return;
    }
    if (staffRole(allUsers.find((x) => x.id === uid)) === "superadmin") {
      alert("Demote Super admin to admin first.");
      return;
    }
    const staffCount = allUsers.filter((x) => staffRole(x) !== "student").length;
    if (staffCount <= 1) {
      alert("At least one admin must remain.");
      return;
    }
    const u = allUsers.find((x) => x.id === uid);
    const ok = await siteConfirm({
      title: "Change this admin to a student?",
      message: `${accountName(u)} will lose admin access.`,
      confirmLabel: "Make student",
      cancelLabel: "Cancel",
      danger: true
    });
    if (!ok) return;
    await deleteDoc(doc(db, "admins", uid));
    await updateDoc(doc(db, "users", uid), { role: "student" });
    await setRtdbAdminAccess(uid, false).catch(() => {});
    setAdminCache(uid, false);
    setSuperCache(uid, false);
    await loadUsers();
  }
});

function listenRatings() {
  onSnapshot(collection(db, "ratings"), (snap) => {
    allRatings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderAdminDashboard();
    const rows = allRatings.map((r) => {
      return `<tr>
        <td>${escapeHtml(accountName(r))}</td>
        <td>${"★".repeat(r.stars || 0)}${"☆".repeat(5 - (r.stars || 0))}</td>
        <td>${escapeHtml(r.comment || "")}</td>
        <td>${r.visible === false ? "Hidden" : "Visible"}</td>
        <td>
          <button class="btn secondary" data-vis="${r.id}" data-on="${r.visible === false}">${r.visible === false ? "Show" : "Hide"}</button>
          <button class="btn danger" data-del="ratings/${r.id}">Delete</button>
        </td>
      </tr>`;
    }).join("");
    document.getElementById("ratingsTable").innerHTML = table(["Student", "Stars", "Comment", "Site", ""], rows || `<tr><td colspan="5">No ratings yet.</td></tr>`);
    document.querySelectorAll("[data-vis]").forEach((btn) => {
      btn.onclick = async () => {
        await updateDoc(doc(db, "ratings", btn.dataset.vis), { visible: btn.dataset.on === "true" });
      };
    });
  });
}

function listenFeedback() {
  onSnapshot(collection(db, "feedback"), (snap) => {
    allFeedback = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    renderAdminDashboard();
    const rows = allFeedback
      .map(
        (f) => `<tr>
        <td>${escapeHtml(f.studentName || f.studentEmail || "Student")}<div class="muted">${escapeHtml(f.studentEmail || "")}</div></td>
        <td>${escapeHtml(f.subject || "—")}</td>
        <td>${escapeHtml(f.message || "")}</td>
        <td class="muted">${formatTime(f.createdAt)}</td>
        <td><button class="btn danger" data-del="feedback/${f.id}">Delete</button></td>
      </tr>`
      )
      .join("");
    const box = document.getElementById("feedbackTable");
    if (box) {
      box.innerHTML = table(["Student", "Subject", "Message", "When", ""], rows || `<tr><td colspan="5">No feedback yet.</td></tr>`);
    }
  });
}

async function loadPayments() {
  const snap = await getDocs(collection(db, "paymentMethods"));
  paymentMethods = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(a.label || "").localeCompare(String(b.label || "")));

  // One-time migrate old single settings/payments into paymentMethods if empty
  if (!paymentMethods.length) {
    const legacy = await getDoc(doc(db, "settings", "payments"));
    if (legacy.exists()) {
      const p = legacy.data();
      if (p.bankName || p.accountNumber || p.qrUrl) {
        const refDoc = await addDoc(collection(db, "paymentMethods"), {
          label: p.label || p.bankName || "Default payment",
          bankName: p.bankName || "",
          accountName: p.accountName || "",
          accountNumber: p.accountNumber || "",
          note: p.note || "",
          qrUrl: p.qrUrl || "",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        paymentMethods = [{ id: refDoc.id, ...p, label: p.label || p.bankName || "Default payment" }];
      }
    }
  }

  const box = document.getElementById("paymentMethodsTable");
  if (box) {
    const rows = paymentMethods
      .map(
        (m) => `<tr>
        <td>${escapeHtml(m.label || "—")}</td>
        <td>${escapeHtml(m.bankName || "—")}</td>
        <td>${escapeHtml(m.accountName || "—")}</td>
        <td>${escapeHtml(m.accountNumber || "—")}</td>
        <td>
          <button class="btn secondary" data-edit-pay="${m.id}">Edit</button>
          <button class="btn danger" data-del="paymentMethods/${m.id}">Delete</button>
        </td>
      </tr>`
      )
      .join("");
    box.innerHTML = table(
      ["Label", "Bank", "Account name", "Account no.", ""],
      rows || `<tr><td colspan="5">No payment methods yet. Add one above.</td></tr>`
    );
    paymentMethods.forEach((m) => {
      const btn = document.querySelector(`[data-edit-pay="${m.id}"]`);
      if (btn) {
        btn.onclick = () => {
          const form = document.getElementById("payForm");
          fillForm(form, m);
          document.getElementById("payPreview").innerHTML = m.qrUrl
            ? `Saved QR:<br><img src="${escapeHtml(m.qrUrl)}" alt="QR" style="max-width:180px;margin-top:8px">`
            : "No QR for this method.";
        };
      }
    });
  }

  fillPaymentMethodSelect();
  const preview = document.getElementById("payPreview");
  const editingId = document.querySelector("#payForm [name=id]")?.value;
  if (preview && !editingId) {
    preview.innerHTML = paymentMethods.length
      ? `${paymentMethods.length} payment method(s) saved. Select one when sending a charge.`
      : "No payment methods saved yet.";
  }
  renderAdminDashboard();
}

document.getElementById("resetPayForm")?.addEventListener("click", () => {
  const form = document.getElementById("payForm");
  form?.reset();
  if (form?.id) form.id.value = "";
  const preview = document.getElementById("payPreview");
  if (preview) preview.textContent = "";
});

document.getElementById("payForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  let qrUrl = f.qrUrl.value.trim();
  const file = f.qrFile.files[0];
  if (file && storage) {
    const r = ref(storage, `payments/qr-${Date.now()}-${file.name}`);
    await uploadBytes(r, file);
    qrUrl = await getDownloadURL(r);
  }
  const payload = {
    label: f.label.value.trim(),
    bankName: f.bankName.value.trim(),
    accountName: f.accountName.value.trim(),
    accountNumber: f.accountNumber.value.trim(),
    note: f.note.value.trim(),
    qrUrl,
    updatedAt: serverTimestamp()
  };
  if (f.id.value) await updateDoc(doc(db, "paymentMethods", f.id.value), payload);
  else {
    payload.createdAt = serverTimestamp();
    await addDoc(collection(db, "paymentMethods"), payload);
  }
  f.reset();
  f.id.value = "";
  await loadPayments();
  alert("Payment method saved. Choose it from the dropdown when sending a charge.");
});

function turnitinKindOptions(selected) {
  return TURNITIN_REPORT_KINDS.map(
    (item) => `<option value="${item.value}" ${item.value === selected ? "selected" : ""}>${escapeHtml(item.label)}</option>`
  ).join("");
}

function defaultTurnitinKind(checkType) {
  if (checkType === "ai" || checkType === "similarity") return checkType;
  return "similarity";
}

function isTurnitinPdf(file) {
  const name = String(file?.name || "").toLowerCase();
  return name.endsWith(".pdf") || file?.type === "application/pdf";
}

async function loadTurnitinChecks() {
  const snap = await getDocs(collection(db, "turnitinChecks"));
  allTurnitinChecks = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  const waiting = allTurnitinChecks.filter((item) => item.status !== "ready").length;
  setNavBadge(document.getElementById("turnitinBadge"), waiting);
  const box = document.getElementById("turnitinAdminList");
  if (!box) {
    renderAdminDashboard();
    return;
  }
  if (!allTurnitinChecks.length) {
    box.innerHTML = `<div class="card"><p class="muted">No Turnitin checks yet.</p></div>`;
    renderAdminDashboard();
    return;
  }
  box.innerHTML = allTurnitinChecks
    .map((item) => {
      const reports = (item.reports || [])
        .map(
          (report) => `<div><a class="file-link" href="${escapeHtml(report.url)}" target="_blank" rel="noopener">${escapeHtml(turnitinReportKindLabel(report.kind))}: ${escapeHtml(report.name || "report.pdf")}</a></div>`
        )
        .join("") || `<p class="muted">No report PDF attached yet.</p>`;
      const statusOptions = ["requested", "in_review", "ready"]
        .map(
          (value) => `<option value="${value}" ${item.status === value ? "selected" : ""}>${escapeHtml(turnitinStatusLabel(value))}</option>`
        )
        .join("");
      return `<div class="card">
        <strong>${escapeHtml(item.title || "Turnitin check")}</strong>
        <div class="muted">${escapeHtml(formatTime(item.createdAt))} · ${escapeHtml(accountName({ name: item.studentName, email: item.studentEmail }))}</div>
        <div class="muted">${escapeHtml(item.studentEmail || "")}</div>
        <div class="muted">Requested: ${escapeHtml(turnitinCheckLabel(item.checkType))}</div>
        ${item.notes ? `<p style="margin-top:8px">${escapeHtml(item.notes)}</p>` : ""}
        <div style="margin-top:8px">${item.file?.url ? `<a class="file-link" href="${escapeHtml(item.file.url)}" target="_blank" rel="noopener">${escapeHtml(item.file.name || "Student file")}</a>` : "No file"}</div>
        <label style="display:block;margin-top:12px">Status</label>
        <select class="status-select status-${statusTone(item.status)}" data-turnitin-status="${escapeHtml(item.id)}">${statusOptions}</select>
        <h3 style="margin-top:14px">Reports sent to the student</h3>
        ${reports}
        <form data-turnitin-upload="${escapeHtml(item.id)}" style="margin-top:12px">
          <label>Which PDF this is</label>
          <select name="kind">${turnitinKindOptions(defaultTurnitinKind(item.checkType))}</select>
          <label>Original Turnitin PDF</label>
          <input name="report" type="file" accept=".pdf,application/pdf" required>
          <label>Note for the student (optional)</label>
          <textarea name="adminNote" rows="2" placeholder="Shown with the download">${escapeHtml(item.adminNote || "")}</textarea>
          <div class="row">
            <button class="btn" type="submit">Send this PDF to the student</button>
            <button class="btn danger" type="button" data-turnitin-del="${escapeHtml(item.id)}">Delete request</button>
          </div>
        </form>
      </div>`;
    })
    .join("");
  renderAdminDashboard();
}

document.getElementById("turnitinAdminList")?.addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-turnitin-status]");
  if (!sel) return;
  paintStatusControl(sel);
  const item = allTurnitinChecks.find((row) => row.id === sel.dataset.turnitinStatus);
  if (!item) return;
  if (sel.value === "ready" && !(item.reports || []).length) {
    alert("Attach the original Turnitin PDF before marking the report ready.");
    sel.value = item.status || "requested";
    paintStatusControl(sel);
    return;
  }
  try {
    await updateDoc(doc(db, "turnitinChecks", item.id), {
      status: sel.value,
      updatedAt: serverTimestamp()
    });
    if (item.studentUid && sel.value === "in_review") {
      await notifyStudent(item.studentUid, {
        type: "turnitin",
        title: "Turnitin check started",
        body: `${item.title || "Your file"} is being checked in Turnitin.`,
        tab: "turnitin"
      }).catch(() => {});
    }
    await loadTurnitinChecks();
  } catch (err) {
    alert(err.message || "Could not update the status.");
    sel.value = item.status || "requested";
    paintStatusControl(sel);
  }
});

document.getElementById("turnitinAdminList")?.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-turnitin-upload]");
  if (!form) return;
  e.preventDefault();
  const item = allTurnitinChecks.find((row) => row.id === form.dataset.turnitinUpload);
  if (!item) return;
  const file = form.report.files?.[0];
  if (!file || !isTurnitinPdf(file)) {
    alert("Attach the PDF you downloaded from Turnitin.");
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    alert("The PDF must be 25 MB or smaller.");
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
    const path = `turnitin/${item.studentUid}/reports/${item.id}_${Date.now()}_${safe}`;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, file, { contentType: file.type || "application/pdf" });
    const url = await getDownloadURL(storageRef);
    const reports = [
      ...(item.reports || []),
      {
        name: file.name,
        path,
        url,
        size: file.size,
        contentType: "application/pdf",
        kind: form.kind.value || "other"
      }
    ];
    const adminNote = form.adminNote.value.trim();
    await updateDoc(doc(db, "turnitinChecks", item.id), {
      reports,
      adminNote,
      status: "ready",
      updatedAt: serverTimestamp(),
      deliveredAt: serverTimestamp()
    });
    if (item.studentUid) {
      await notifyStudent(item.studentUid, {
        type: "turnitin",
        title: "Turnitin report ready",
        body: `${turnitinReportKindLabel(form.kind.value)} for ${item.title || "your file"} is ready to download.`,
        tab: "turnitin"
      }).catch(() => {});
    }
    await loadTurnitinChecks();
  } catch (err) {
    alert(err.message || "Could not attach the PDF.");
    btn.disabled = false;
  }
});

document.getElementById("turnitinAdminList")?.addEventListener("click", async (e) => {
  const del = e.target.closest("[data-turnitin-del]");
  if (!del) return;
  const item = allTurnitinChecks.find((row) => row.id === del.dataset.turnitinDel);
  if (!item) return;
  const ok = await siteConfirm({
    title: "Delete this Turnitin check?",
    message: "The student file and any attached report PDFs will be removed.",
    confirmLabel: "Delete",
    cancelLabel: "Cancel",
    danger: true
  });
  if (!ok) return;
  const paths = [];
  if (item.file?.path) paths.push(item.file.path);
  for (const report of item.reports || []) {
    if (report?.path) paths.push(report.path);
  }
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path)).catch(() => {})));
  await deleteDoc(doc(db, "turnitinChecks", item.id));
  await loadTurnitinChecks();
});

async function loadSubmissions() {
  const snap = await getDocs(collection(db, "submissions"));
  allSubmissions = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  allSubmissionsCount = allSubmissions.length;
  renderAdminDashboard();
}

async function seedIfEmpty() {
  const statsSnap = await getDocs(collection(db, "stats"));
  if (statsSnap.empty) {
    for (const s of DEFAULT_STATS) await addDoc(collection(db, "stats"), s);
  }
  const headSnap = await getDocs(collection(db, "expertHeadings"));
  if (headSnap.empty) {
    for (const h of DEFAULT_HEADINGS) await setDoc(doc(db, "expertHeadings", h.id), { title: h.title, order: h.order });
    const expSnap = await getDocs(collection(db, "experts"));
    if (expSnap.empty) {
      for (const x of DEFAULT_EXPERTS) await addDoc(collection(db, "experts"), x);
    }
  }
}

async function loadAll() {
  if (currentIsSuper) await seedIfEmpty();
  await loadHeadings();
  await Promise.all([
    loadStats(),
    loadExperts(),
    loadOffers(),
    loadUsers(),
    loadAssignments(),
    loadCharges(),
    loadPayments(),
    loadSubmissions(),
    loadTurnitinChecks()
  ]);
}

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
      document.querySelector(".main").innerHTML = `<div class="notice">Configure Firebase in <code>js/firebase-config.js</code> first. See FIREBASE_SETUP.md.</div>`;
      return;
    }
    currentUser = await waitForUser();
    if (!(await redirectIfWrongRole(currentUser, "admin"))) return;
    await ensureSuperAdminExists(currentUser);
    currentIsSuper = await userIsSuperAdmin(currentUser, { skipCache: true });
    applyCmsAccess();
    hidePortalBoot();
    upsertUserProfile(currentUser, { light: true }).catch(() => {});
    initAlertBell({ isAdmin: true, getUid: () => currentUser.uid });
    document.getElementById("who").textContent = accountName(currentUser);
    applyProfilePhoto(document.getElementById("avatar"), currentUser);
    listenChats();
    listenRatings();
    listenFeedback();
    loadAll().catch((err) => {
      document.querySelector(".main")?.insertAdjacentHTML(
        "afterbegin",
        `<div class="notice error">${escapeHtml(err.message || "Could not load admin data.")}</div>`
      );
    });
    purgeFirestoreChats().catch(() => {});
  } finally {
    hidePortalBoot();
  }
}

start().catch((err) => {
  const boot = document.getElementById("authLoading");
  if (boot) {
    boot.classList.add("hidden");
    boot.hidden = true;
  }
  document.querySelector(".main").insertAdjacentHTML("afterbegin", `<div class="notice error">${escapeHtml(err.message)}</div>`);
});
