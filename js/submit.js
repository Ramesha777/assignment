import { addDoc, collection, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getDownloadURL, ref, uploadBytesResumable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  accountName,
  auth,
  db,
  isFirebaseConfigured,
  storage,
  upsertUserProfile,
  waitForUser
} from "./firebase.js";
import {
  ACADEMIC_LEVELS,
  ASSIGNMENT_TYPES,
  PRIORITY_LEVELS,
  SUPPORT_TYPES,
  optionsHtml,
  submissionPayloadFromForm
} from "./submit-fields.js";
import { recordReferralIfValid } from "./referral.js";

const MAX_BYTES = 25 * 1024 * 1024;
const gate = document.getElementById("submitGate");
const form = document.getElementById("submitForm");
const errorBox = document.getElementById("submitError");
const okBox = document.getElementById("submitOk");
const progress = document.getElementById("submitProgress");
const btn = document.getElementById("submitBtn");

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.remove("hidden");
  okBox.classList.add("hidden");
}

function showOk(msg) {
  okBox.textContent = msg;
  okBox.classList.remove("hidden");
  errorBox.classList.add("hidden");
}

function fillSelects() {
  document.getElementById("submitAssignmentType").innerHTML = optionsHtml(ASSIGNMENT_TYPES, "Select assignment type");
  document.getElementById("submitSupportType").innerHTML = optionsHtml(SUPPORT_TYPES, "Select support type");
  document.getElementById("submitPriority").innerHTML = optionsHtml(PRIORITY_LEVELS, "Select priority");
  document.getElementById("submitAcademicLevel").innerHTML = optionsHtml(ACADEMIC_LEVELS, "Select academic level");
}

async function uploadOne(file, uid, onProgress) {
  const safe = file.name.replace(/[^\w.\-()+ ]+/g, "_");
  const path = `submissions/${uid}/${Date.now()}_${safe}`;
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

async function start() {
  fillSelects();
  if (!isFirebaseConfigured() || !db || !storage) {
    gate.innerHTML = `Firebase is not configured. Open <code>js/firebase-config.js</code> first.`;
    return;
  }
  const user = await waitForUser();
  if (!user) return;
  await upsertUserProfile(user);
  gate.classList.add("hidden");
  form.classList.remove("hidden");
  document.getElementById("submitName").value = accountName(user);
}

form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBox.classList.add("hidden");
  okBox.classList.add("hidden");
  const user = auth?.currentUser;
  if (!user) {
    showError("Please sign in again, then submit.");
    return;
  }
  if (!document.getElementById("submitTerms").checked) {
    showError("Please accept the Terms and Conditions.");
    return;
  }
  const data = {
    name: document.getElementById("submitName").value.trim() || accountName(user),
    title: document.getElementById("submitTitle").value.trim(),
    assignmentType: document.getElementById("submitAssignmentType").value,
    supportType: document.getElementById("submitSupportType").value,
    priority: document.getElementById("submitPriority").value,
    academicLevel: document.getElementById("submitAcademicLevel").value,
    deadline: document.getElementById("submitDeadline").value,
    promoCode: document.getElementById("submitPromo").value.trim(),
    subject: document.getElementById("submitSubject").value.trim(),
    notes: document.getElementById("submitNotes").value.trim()
  };
  const files = [...(document.getElementById("submitFiles").files || [])];
  if (!files.length) {
    showError("Choose at least one file.");
    return;
  }
  if (files.some((f) => f.size > MAX_BYTES)) {
    showError("Each file must be 25 MB or smaller.");
    return;
  }
  btn.disabled = true;
  progress.classList.remove("hidden");
  try {
    const uploaded = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      uploaded.push(
        await uploadOne(file, user.uid, (done, total, filename) => {
          const pct = total ? Math.round((done / total) * 100) : 0;
          progress.textContent = `Uploading ${i + 1}/${files.length}: ${filename} (${pct}%)`;
        })
      );
    }
    const payload = submissionPayloadFromForm(data, user, uploaded, accountName);
    await addDoc(collection(db, "submissions"), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await addDoc(collection(db, "assignments"), {
      studentUid: user.uid,
      studentEmail: user.email || "",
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
    const referral = await recordReferralIfValid(data.promoCode, user, {
      name: data.name,
      title: data.title
    });
    form.reset();
    fillSelects();
    document.getElementById("submitName").value = data.name;
    progress.classList.add("hidden");
    showOk(
      referral.credited
        ? "Submitted. Referral code applied. Check the student portal for status updates."
        : "Submitted. Your files are stored in Firebase. Check the student portal for status updates."
    );
  } catch (err) {
    progress.classList.add("hidden");
    showError(err.message || "Upload failed.");
  } finally {
    btn.disabled = false;
  }
});

start();
