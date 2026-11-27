import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "./firebase.js";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeReferralCode(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

export function randomReferralCode() {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export async function loadMyReferralCode(uid) {
  if (!db || !uid) return "";
  const userSnap = await getDoc(doc(db, "users", uid));
  const code = normalizeReferralCode(userSnap.exists() ? userSnap.data().referralCode : "");
  if (!code) return "";
  const codeSnap = await getDoc(doc(db, "referralCodes", code));
  if (!codeSnap.exists() || codeSnap.data().ownerUid !== uid) return "";
  return code;
}

export async function getOrCreateReferralCode(user) {
  if (!db || !user?.uid) throw new Error("Not signed in.");
  const existing = await loadMyReferralCode(user.uid);
  if (existing) return existing;

  for (let attempt = 0; attempt < 12; attempt++) {
    const code = randomReferralCode();
    const codeRef = doc(db, "referralCodes", code);
    const taken = await getDoc(codeRef);
    if (taken.exists()) continue;
    await setDoc(codeRef, {
      code,
      ownerUid: user.uid,
      ownerEmail: user.email || "",
      createdAt: serverTimestamp()
    });
    await setDoc(
      doc(db, "users", user.uid),
      { referralCode: code, updatedAt: serverTimestamp() },
      { merge: true }
    );
    return code;
  }
  throw new Error("Could not generate a unique referral code. Try again.");
}

/**
 * Credits the code owner once per referred student (first valid submission only).
 * Ignores self-referrals and unknown codes silently.
 */
export async function recordReferralIfValid(rawCode, referredUser, meta = {}) {
  if (!db || !referredUser?.uid) return { credited: false };
  const code = normalizeReferralCode(rawCode);
  if (code.length !== 8) return { credited: false, reason: "invalid" };

  const codeSnap = await getDoc(doc(db, "referralCodes", code));
  if (!codeSnap.exists()) return { credited: false, reason: "not_found" };

  const referrerUid = codeSnap.data().ownerUid;
  if (!referrerUid || referrerUid === referredUser.uid) {
    return { credited: false, reason: "self" };
  }

  const usageRef = doc(db, "referralUsages", referredUser.uid);
  const prior = await getDoc(usageRef);
  if (prior.exists()) return { credited: false, reason: "already", referrerUid: prior.data().referrerUid };

  await setDoc(usageRef, {
    code,
    referrerUid,
    referredUid: referredUser.uid,
    referredEmail: referredUser.email || "",
    referredName: meta.name || "",
    submissionTitle: meta.title || "",
    createdAt: serverTimestamp()
  });

  return { credited: true, referrerUid, code };
}
