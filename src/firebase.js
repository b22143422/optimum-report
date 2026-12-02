import { initializeApp } from "firebase/app";
import {
  getFirestore, collection, doc, setDoc, getDocs, deleteDoc, query, orderBy, serverTimestamp
} from "firebase/firestore";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence
} from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBqZDuKnbPiZhSQgbIB1TMHRHW6RnD0zUI",
  authDomain: "optimum-report-9fe89.firebaseapp.com",
  projectId: "optimum-report-9fe89",
  storageBucket: "optimum-report-9fe89.firebasestorage.app",
  messagingSenderId: "296411330090",
  appId: "1:296411330090:web:36ba3251686d982299b553"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

/* ── 로그인 ── */
export async function login(email, password) {
  await setPersistence(auth, browserLocalPersistence);
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}
export function logout() { return signOut(auth); }
/* 로그인 상태 감시: cb(user|null) */
export function watchAuth(cb) { return onAuthStateChanged(auth, cb); }
export function authErrorMessage(e) {
  const c = (e && e.code) || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "이메일 또는 비밀번호가 틀렸습니다.";
  if (c.includes("invalid-email")) return "이메일 형식이 아닙니다.";
  if (c.includes("too-many-requests")) return "시도가 너무 많습니다. 잠시 후 다시.";
  if (c.includes("network")) return "네트워크 오류 — 인터넷 연결 확인.";
  return "로그인 실패: " + (e && e.message ? e.message : c);
}
const COL = "reports";

/* 리포트 저장 (id 없으면 새로 만듦) */
export async function saveReport(id, title, data) {
  const ref = id ? doc(db, COL, id) : doc(collection(db, COL));
  await setDoc(ref, {
    title,
    json: JSON.stringify(data),
    updatedAt: serverTimestamp(),
    ...(id ? {} : { createdAt: serverTimestamp() })
  }, { merge: true });
  return ref.id;
}

/* 목록 (최근 수정순) */
export async function listReports() {
  const q = query(collection(db, COL), orderBy("updatedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const v = d.data();
    return {
      id: d.id,
      title: v.title || "(제목 없음)",
      updatedAt: v.updatedAt && v.updatedAt.toDate ? v.updatedAt.toDate() : null,
      json: v.json
    };
  });
}

export async function deleteReport(id) {
  await deleteDoc(doc(db, COL, id));
}
