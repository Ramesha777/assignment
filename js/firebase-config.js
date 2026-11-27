/**
 * Firebase web app (project: assignmentsupport-20dcd).
 * Admin access is stored in Firestore (admins / settings/adminSetup), not in this file.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyC8FW1F-GfaOQEV_YOydRtq2rmWVPF0Zng",
  authDomain: "assignmentsupport-20dcd.firebaseapp.com",
  databaseURL: "https://assignmentsupport-20dcd-default-rtdb.firebaseio.com",
  projectId: "assignmentsupport-20dcd",
  storageBucket: "assignmentsupport-20dcd.firebasestorage.app",
  messagingSenderId: "944082804755",
  appId: "1:944082804755:web:dfe41a00c162928715dfe6",
  measurementId: "G-FGCDGB9NMC"
};

export function isFirebaseConfigured() {
  return Boolean(firebaseConfig.apiKey) && !String(firebaseConfig.apiKey).startsWith("YOUR_");
}

export const ADMIN_NOTIFY_EMAIL = "platformedumate@gmail.com";
