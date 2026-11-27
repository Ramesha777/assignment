const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function parseDeadline(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function assignmentDeadlineValue(assignment) {
  const direct = String(assignment?.deadline || "").trim();
  if (direct) return direct;
  const notes = String(assignment?.notes || "");
  const match = notes.match(/Deadline:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?)/);
  return match ? match[1] : "";
}

export function deadlineInputValue(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
  if (match) return match[1];
  const date = parseDeadline(raw);
  if (!date) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function deadlineMeta(value, now = new Date()) {
  const date = parseDeadline(value);
  if (!date) return { value: "", label: "—", days: null, close: false, overdue: false };
  const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
  const label = date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return {
    value: String(value).trim(),
    label,
    days,
    close: days <= 4,
    overdue: days < 0
  };
}

export function deadlinePhrase(meta) {
  if (!meta || meta.days == null) return "";
  if (meta.days < 0) {
    const n = Math.abs(meta.days);
    return n === 1 ? "1 day overdue" : `${n} days overdue`;
  }
  if (meta.days === 0) return "due today";
  if (meta.days === 1) return "due tomorrow";
  return `${meta.days} days left`;
}

export function assignmentIsDone(assignment) {
  const status = String(assignment?.status || "").toLowerCase();
  return status === "completed" || Number(assignment?.progress) >= 100;
}

export function deadlineState(assignment, now = new Date()) {
  const value = assignmentDeadlineValue(assignment);
  const meta = deadlineMeta(value, now);
  const done = assignmentIsDone(assignment);
  return { ...meta, done, soon: Boolean(meta.close && !done) };
}
