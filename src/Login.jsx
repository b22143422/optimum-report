import React, { useState } from "react";
import { login, authErrorMessage } from "./firebase.js";

export default function Login() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try { await login(email, pw); }
    catch (ex) { setErr(authErrorMessage(ex)); }
    finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <form className="login-box" onSubmit={submit}>
        <img src="/logo.png" alt="" className="login-logo" />
        <h1>내신분석 리포트</h1>
        <p className="login-sub">관리자 로그인</p>
        <input type="email" placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        <input type="password" placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
        {err && <p className="login-err">⚠ {err}</p>}
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "확인 중…" : "로그인"}</button>
      </form>
    </div>
  );
}
