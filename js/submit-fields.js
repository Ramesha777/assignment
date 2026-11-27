export const PRIORITY_LEVELS = [
  { value: "standard", label: "Standard (25+ days)" },
  { value: "urgent", label: "Urgent (7–15 days)" },
  { value: "quick", label: "Quick (4–7 days)" },
  { value: "emergency", label: "Emergency (2–4 days)" }
];

export const ACADEMIC_LEVELS = [
  "High school",
  "Undergraduate",
  "Master's",
  "PhD",
  "Diploma / Foundation",
  "Other"
];

export const ASSIGNMENT_TYPES = [
  "New assignment",
  "Revision",
  "Feedback only",
  "Proofreading / editing",
  "Resubmission support"
];

export const SUPPORT_TYPES = [
  "Essay",
  "Dissertation",
  "Research paper",
  "Case study",
  "Report",
  "Presentation / slides",
  "Literature review",
  "Coding / programming project",
  "Reflective writing",
  "Other"
];

export const TERMS_URL = "https://drive.google.com/file/d/1GYaMzCkwaVMhUYhOpW9onSkgyotrQY9M/view";

export function priorityLabel(value) {
  return PRIORITY_LEVELS.find((p) => p.value === value)?.label || value || "—";
}

export function optionsHtml(list, placeholder = "Select…") {
  return `<option value="">${placeholder}</option>` + list.map((item) => {
    const value = typeof item === "string" ? item : item.value;
    const label = typeof item === "string" ? item : item.label;
    return `<option value="${value}">${label}</option>`;
  }).join("");
}

export const TURNITIN_CHECK_TYPES = [
  { value: "similarity", label: "Similarity report" },
  { value: "ai", label: "AI writing report" },
  { value: "both", label: "Similarity and AI reports" }
];

export const TURNITIN_REPORT_KINDS = [
  { value: "similarity", label: "Similarity report" },
  { value: "ai", label: "AI writing report" },
  { value: "other", label: "Other Turnitin PDF" }
];

export const TURNITIN_STATUSES = [
  { value: "requested", label: "Waiting for admin" },
  { value: "in_review", label: "Checking in Turnitin" },
  { value: "ready", label: "Report ready" }
];

export function turnitinCheckLabel(value) {
  return TURNITIN_CHECK_TYPES.find((item) => item.value === value)?.label || value || "—";
}

export function turnitinReportKindLabel(value) {
  return TURNITIN_REPORT_KINDS.find((item) => item.value === value)?.label || "Turnitin PDF";
}

export function turnitinStatusLabel(value) {
  return TURNITIN_STATUSES.find((item) => item.value === value)?.label || value || "—";
}

const STATUS_TONES = {
  received: "received",
  "in review": "review",
  "in progress": "progress",
  "waiting on student": "wait",
  completed: "done",
  paid: "done",
  due: "due",
  requested: "wait",
  "waiting for admin": "wait",
  "checking in turnitin": "review",
  ready: "done",
  "report ready": "done"
};

const STATUS_LABELS = {
  received: "Received",
  "in review": "In review",
  "in progress": "In progress",
  "waiting on student": "Waiting on student",
  completed: "Completed",
  paid: "Paid",
  due: "Due",
  requested: "Waiting for admin",
  "waiting for admin": "Waiting for admin",
  "checking in turnitin": "Checking in Turnitin",
  ready: "Report ready",
  "report ready": "Report ready"
};

export function statusKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

export function statusTone(value) {
  return STATUS_TONES[statusKey(value)] || "neutral";
}

export function statusLabel(value) {
  const key = statusKey(value);
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  const raw = String(value || "").trim();
  return raw || "—";
}

function escapeStatus(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function statusBadge(value) {
  const text = statusLabel(value);
  return `<span class="status-pill status-${statusTone(value)}">${escapeStatus(text)}</span>`;
}

const STATUS_TONE_CLASSES = ["status-received", "status-review", "status-progress", "status-wait", "status-due", "status-done", "status-neutral"];

export function paintStatusControl(el) {
  if (!el) return;
  el.classList.add("status-select");
  el.classList.remove(...STATUS_TONE_CLASSES);
  el.classList.add(`status-${statusTone(el.value)}`);
}

export function submissionPayloadFromForm(data, user, uploaded, accountNameFn) {
  return {
    studentUid: user.uid,
    studentEmail: user.email || "",
    studentName: data.name || accountNameFn(user),
    title: data.title,
    assignmentType: data.assignmentType,
    priority: data.priority,
    academicLevel: data.academicLevel,
    supportType: data.supportType,
    promoCode: data.promoCode || "",
    deadline: data.deadline || "",
    subject: data.subject || "",
    notes: data.notes || "",
    files: uploaded,
    status: "received",
    termsAccepted: true
  };
}
