import React, { useEffect, useMemo, useState } from "react";
import Cover from "./Cover.jsx";
import Explain from "./Explain.jsx";
import { parseDataText } from "./parseData.js";
import { saveReport, listReports, deleteReport, watchAuth, logout } from "./firebase.js";
import Login from "./Login.jsx";
import { SAMPLE_TEXT } from "./sample.js";
import ScoreTab from "./ScoreTab.jsx";
import { listExams, listScoresByExam, applyStatsToReport, ensureExamForReport } from "./scoreDb.js";
import { examStats, metaFromTitle, itemsFromReport } from "./calc.js";

const TABS = [
  { id: "report", label: "리포트" },
  { id: "score", label: "점수기록" }
];

function fmtDate(d) {
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).slice(2)}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

/* 저장된 리포트 — 오른쪽에서 나오는 목록 (년도·학교·학기 필터) */
function ReportDrawer({ open, list, docId, onClose, onOpen, onRemove, onReload }) {
  const [fy, setFy] = useState("");
  const [fs, setFs] = useState("");
  const [ft, setFt] = useState("");
  const [q, setQ] = useState("");
  const rows = useMemo(() => (list || []).map((it) => {
    const m = metaFromTitle(it.title);
    let n = 0;
    try { n = itemsFromReport(JSON.parse(it.json)).length; } catch (e) { n = 0; }
    return { it, m, n, term: m.semester && m.round ? `${m.semester}학기 ${m.round}차` : "" };
  }), [list]);
  const uniq = (f) => [...new Set(rows.map(f).filter(Boolean))];
  const years = uniq((r) => r.m.year).sort().reverse();
  const schools = uniq((r) => r.m.school).sort((a, b) => a.localeCompare(b, "ko"));
  const terms = uniq((r) => r.term).sort();
  const shown = rows.filter((r) => (!fy || r.m.year === fy) && (!fs || r.m.school === fs) && (!ft || r.term === ft) && (!q.trim() || r.it.title.includes(q.trim())));
  const groups = [...new Set(shown.map((r) => r.m.school || "기타"))].sort((a, b) => (a === "기타") - (b === "기타") || a.localeCompare(b, "ko"));
  const Row = ({ label, items, value, set }) => (
    <div className="rf"><span>{label}</span>
      <button className={"sc-chip" + (value === "" ? " on" : "")} onClick={() => set("")}>전체</button>
      {items.map((x) => <button key={x} className={"sc-chip" + (value === x ? " on" : "")} onClick={() => set(x)}>{x}</button>)}
    </div>
  );
  return (
    <>
      {open && <div className="scrim no-print" onClick={onClose} />}
      <aside className={"drawer rdrawer no-print" + (open ? " open" : "")}>
        <div className="d-head"><h3>저장된 리포트</h3><span className="sub">{list ? `${shown.length}건 · 최근 수정순` : ""}</span><span className="spacer" />
          <button className="btn sm" onClick={onReload}>새로고침</button><button className="btn sm ghost" onClick={onClose}>✕</button></div>
        <div className="rfilters">
          <Row label="년도" items={years} value={fy} set={setFy} />
          <Row label="학교" items={schools} value={fs} set={setFs} />
          <Row label="학기" items={terms} value={ft} set={setFt} />
          <input className="rsearch" placeholder="과목·제목 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="rlist">
          {list === null && <p className="empty">불러오는 중…</p>}
          {list && shown.length === 0 && <p className="empty">{list.length ? "조건에 맞는 리포트가 없습니다." : "저장된 리포트가 없습니다."}</p>}
          {groups.map((g) => (
            <div key={g}>
              <div className="rsch">{g}</div>
              {shown.filter((r) => (r.m.school || "기타") === g).map(({ it, n }) => (
                <div key={it.id} className={"ritem" + (it.id === docId ? " cur" : "")}>
                  <div className="t">{it.title}<small>수정 {fmtDate(it.updatedAt)}{n ? ` · ${n}문항` : ""}{it.id === docId ? " · 지금 열려 있음" : ""}</small></div>
                  {it.id === docId ? <button className="btn sm" disabled>열림</button> : <button className="btn sm primary" onClick={() => onOpen(it)}>불러오기</button>}
                  <button className="btn sm ghost" onClick={() => onRemove(it)}>삭제</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined=확인 중, null=로그아웃
  useEffect(() => {
    if (location.hostname === "localhost" && location.hash === "#nologin") { setUser({ email: "local-test" }); return; }
    return watchAuth((u) => setUser(u || null));
  }, []);
  const [tab, setTab] = useState("report");
  const [text, setText] = useState("");
  const [data, setData] = useState(null);
  const [docId, setDocId] = useState(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState([]);
  const [coverPages, setCoverPages] = useState(1);
  const [showInput, setShowInput] = useState(true);
  const [busy, setBusy] = useState("");
  const [list, setList] = useState(null);
  const [drawer, setDrawer] = useState(false);

  const apply = (t) => {
    try {
      const d = parseDataText(t);
      setData(d);
      setError("");
      setShowInput(false);
    } catch (e) {
      setError(e.message);
    }
  };

  const onSave = async () => {
    if (!data) return;
    const title = data.title || data.examHeader || "제목 없음";
    setBusy("저장 중…");
    try {
      const id = await saveReport(docId, title, data);
      setDocId(id);
      let note = "";
      try {
        const r = await ensureExamForReport(id, data);
        note = r.created ? " · 점수기록에 시험 등록됨" : " · 시험 문항 갱신됨";
      } catch (e) { note = " (시험 자동 등록 실패: " + e.message + ")"; }
      setBusy("저장 완료" + note);
      setTimeout(() => setBusy(""), 3000);
    } catch (e) {
      setBusy("");
      alert("저장 실패: " + e.message);
    }
  };

  const loadList = async () => {
    setList(null);
    try { setList(await listReports()); }
    catch (e) { setList([]); alert("목록 불러오기 실패: " + e.message); }
  };
  useEffect(() => { if (drawer) loadList(); }, [drawer]);

  const openItem = (it) => {
    try {
      const d = JSON.parse(it.json);
      setData(d); setDocId(it.id); setText(it.json); setError(""); setShowInput(false); setTab("report"); setDrawer(false);
    } catch (e) { alert("불러오기 실패: " + e.message); }
  };
  /* 점수기록 → 오답률·원내 성적 다시 계산해 이 리포트에 반영 */
  const refreshStats = async () => {
    if (!docId) return;
    setBusy("오답률 계산 중…");
    try {
      const exam = (await listExams()).find((e) => e.reportId === docId);
      if (!exam) { setBusy(""); alert("점수기록에 이 리포트와 연결된 시험이 없습니다.\n리포트를 한 번 저장하면 자동으로 등록됩니다."); return; }
      const st = examStats(exam, await listScoresByExam(exam.id));
      if (!st.n) { setBusy(""); alert("이 회차에 입력된 점수가 없습니다."); return; }
      const stats = { n: st.n, nItems: st.nItems, avg: st.avg, objAvg: st.objAvg, subjAvg: st.subjAvg, updatedAt: new Date().toISOString().slice(0, 10) };
      const d = await applyStatsToReport(docId, st.errorRate, stats);
      setData(d); setText(JSON.stringify(d, null, 2));
      setBusy("오답률 갱신 완료");
      setTimeout(() => setBusy(""), 1500);
    } catch (e) { setBusy(""); alert("갱신 실패: " + e.message); }
  };
  const onReportUpdated = (reportId, d) => {
    if (reportId === docId) { setData(d); setText(JSON.stringify(d, null, 2)); }
  };

  const removeItem = async (it) => {
    if (!window.confirm(`삭제할까요?\n${it.title}`)) return;
    await deleteReport(it.id);
    if (docId === it.id) setDocId(null);
    loadList();
  };

  if (user === undefined) return <div className="login-wrap"><p className="empty">로그인 확인 중…</p></div>;
  if (user === null) return <Login />;

  return (
    <div className="app">
      <nav className="topbar no-print">
        <div className="brand"><img src="/logo.png" alt="" /><span>내신분석 리포트</span></div>
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={"tab" + (tab === t.id ? " on" : "")} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <span className="spacer" />
        <span className="who">{user.email}</span>
        <button className="btn sm" onClick={() => logout()}>로그아웃</button>
      </nav>

      {tab === "report" && (
        <>
          <div className="panel no-print">
            <div className="panel-row">
              <button className="btn" onClick={() => setShowInput((v) => !v)}>{showInput ? "입력창 접기" : "입력창 열기"}</button>
              <button className="btn" onClick={() => { setText(SAMPLE_TEXT); apply(SAMPLE_TEXT); setDocId(null); }}>샘플 불러오기</button>
              <button className="btn" onClick={() => setDrawer(true)}>☰ 저장된 리포트</button>
              <span className="spacer" />
              {data && <button className="btn" onClick={onSave}>{docId ? "수정 저장" : "저장"}</button>}
              {data && docId && <button className="btn" onClick={refreshStats}>오답률 갱신</button>}
              {data && <button className="btn primary" onClick={() => window.print()}>인쇄 / PDF</button>}
              {busy && <span className="busy">{busy}</span>}
            </div>
            {showInput && (
              <>
                <textarea
                  className="input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="채팅에서 뽑은 data.js 내용을 통째로 붙여넣고 [미리보기 적용]을 누르세요."
                  spellCheck={false}
                />
                <div className="panel-row">
                  <button className="btn primary" onClick={() => { apply(text); setDocId(null); }}>미리보기 적용</button>
                  {error && <span className="err">⚠ {error}</span>}
                </div>
              </>
            )}
            {warnings.length > 0 && (
              <ul className="warn">{warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}</ul>
            )}
          </div>

          {data && (
            <div className="report-wrap">
              <Cover data={data} onPages={setCoverPages} />
              <Explain data={data} startPage={coverPages + 1} onWarnings={setWarnings} />
            </div>
          )}
          {!data && <p className="empty no-print">리포트 데이터를 붙여넣거나 「☰ 저장된 리포트」에서 불러오세요.</p>}
        </>
      )}

      {tab === "report" && <ReportDrawer open={drawer} list={list} docId={docId} onClose={() => setDrawer(false)} onOpen={openItem} onRemove={removeItem} onReload={loadList} />}

      {tab === "score" && <ScoreTab onReportUpdated={onReportUpdated} />}
    </div>
  );
}
