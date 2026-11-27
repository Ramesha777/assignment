export const CHARGE_PURPOSES = [
  { value: "advance", label: "Advance payment" },
  { value: "remaining", label: "Remaining payment" },
  { value: "final", label: "Final payment" },
  { value: "revision", label: "Revision" },
  { value: "extra", label: "Extra work" },
  { value: "other", label: "Other" }
];

export function purposeLabel(value) {
  return CHARGE_PURPOSES.find((p) => p.value === value)?.label || value || "Charge";
}

export function purposeToKind(purpose) {
  return purpose === "revision" ? "revision" : "assignment";
}

export function money(n) {
  const v = Math.max(0, Number(n || 0));
  return `£${v.toFixed(2)}`;
}

export function chargesForAssignment(assignment, charges = []) {
  if (!assignment) return [];
  return charges.filter((c) => {
    if (c.assignmentId && assignment.id) return c.assignmentId === assignment.id;
    return c.studentUid === assignment.studentUid && c.title === assignment.title;
  });
}

export function assignmentChargeSummary(assignment, charges = []) {
  const related = chargesForAssignment(assignment, charges);
  const paid = related
    .filter((c) => String(c.status || "").toLowerCase() === "paid")
    .reduce((s, c) => s + Number(c.amount || 0), 0);
  const requested = related.reduce((s, c) => s + Number(c.amount || 0), 0);
  const total = Number(assignment?.totalCharge || 0) > 0 ? Number(assignment.totalCharge) : requested;
  const due = Math.max(0, Number((total - paid).toFixed(2)));
  return { related, paid, requested, total, due };
}

export function studentChargeTotals(assignments = [], charges = []) {
  const usedIds = new Set();
  let total = 0;
  let paid = 0;
  let due = 0;
  assignments.forEach((a) => {
    const s = assignmentChargeSummary(a, charges);
    total += s.total;
    paid += s.paid;
    due += s.due;
    s.related.forEach((c) => usedIds.add(c.id));
  });
  const leftover = charges.filter((c) => !usedIds.has(c.id));
  leftover.forEach((c) => {
    const amount = Number(c.amount || 0);
    total += amount;
    if (String(c.status || "").toLowerCase() === "paid") paid += amount;
    else due += amount;
  });
  due = Math.max(0, Number((total - paid).toFixed(2)));
  return { total, paid, due };
}
