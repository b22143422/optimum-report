/* 점수기록 탭 — 점수 입력 / 오답률 / 학생 지표 / 학생 등록 / 시험 등록
   선택은 전부 "학교 칩 → 목록 칩" 방식 */
import React, { useEffect, useMemo, useState } from "react";
import "./score.css";
import {
  listStudents, saveStudent, addStudentsBulk, deleteStudent,
  listExams, saveExam, deleteExam,
  listScoresByExam, listScoresByStudent, saveScore, deleteScore,
  applyStatsToReport
} from "./scoreDb.js";
import { listReports } from "./firebase.js";
import { buildScore, examStats, examMax, examLabel, itemsFromReport, metaFromTitle, rankOf, num, r1, objModeOf, subjModeOf } from "./calc.js";

const SUBS = [
  { id: "input", label: "점수 기록" },
  { id: "rate", label: "오답률 확인" },
  { id: "student", label: "학생별 지표" },
  { id: "manage", label: "등록 (학생 / 시험)" }
];
const modeText = (sc) => {
  if (!sc) return "";
  if (sc.mode === "total") return "총점만";
  const o = objModeOf(sc) === "items" ? "문항별" : "점수";
  const sm = subjModeOf(sc);
  const su = sm === "pending" ? "보류" : sm === "items" ? "문항별" : "점수";
  return `객 ${o} · 서 ${su}`;
};
const fmt = (x) => (x == null || x === "" ? "–" : String(x));
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, ".");
const ko = (a, b) => String(a || "").localeCompare(String(b || ""), "ko");

export default function ScoreTab({ onReportUpdated }) {
  const [sub, setSub] = useState("input");
  const [students, setStudents] = useState(null);
  const [exams, setExams] = useState(null);
  const [err, setErr] = useState("");
  const [print, setPrint] = useState(null); // {kind:"exam"|"student", ...}

  const reload = async () => {
    try {
      const [s, e] = await Promise.all([listStudents(), listExams()]);
      setStudents(s); setExams(e); setErr("");
    } catch (e) {
      setErr("불러오기 실패: " + e.message + " (로그인·Firestore 규칙을 확인하세요)");
      setStudents([]); setExams([]);
    }
  };
  useEffect(() => { reload(); }, []);

  /* 인쇄 모드: 인쇄용 화면만 보여주고 바로 인쇄창 */
  useEffect(() => {
    if (!print) return;
    const t = setTimeout(() => window.print(), 400);
    const back = () => setPrint(null);
    window.addEventListener("afterprint", back);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", back); };
  }, [print]);

  if (print) {
    return (
      <div className="sc">
        <div className="panel no-print">
          <div className="panel-row">
            <span className="sc-note">인쇄 미리보기 — 브라우저 인쇄창에서 "PDF로 저장"을 고르면 PDF가 됩니다.</span>
            <span className="spacer" />
            <button className="btn sm primary" onClick={() => window.print()}>다시 인쇄</button>
            <button className="btn sm" onClick={() => setPrint(null)}>닫기</button>
          </div>
        </div>
        <div className="report-wrap">
          {print.kind === "exam" && <ExamPrint {...print} />}
          {print.kind === "student" && <StudentPrint {...print} />}
        </div>
      </div>
    );
  }

  return (
    <div className="sc">
      <div className="panel">
        <div className="panel-row">
          <h2 className="ptitle">점수기록</h2>
          <div className="sc-subtabs">
            {SUBS.map((t) => (
              <button key={t.id} className={"sc-subtab" + (sub === t.id ? " on" : "")} onClick={() => setSub(t.id)}>{t.label}</button>
            ))}
          </div>
          <span className="spacer" />
          <button className="btn sm" onClick={reload}>새로고침</button>
        </div>
        {err && <p className="err">⚠ {err}</p>}
      </div>

      {(students === null || exams === null) && <p className="empty">불러오는 중…</p>}
      {students && exams && sub === "input" && <InputView students={students} exams={exams} go={setSub} />}
      {students && exams && sub === "rate" && <RateView exams={exams} students={students} onReportUpdated={onReportUpdated} onPrint={setPrint} />}
      {students && exams && sub === "student" && <StudentView students={students} exams={exams} onPrint={setPrint} />}
      {students && exams && sub === "manage" && <ManageView students={students} exams={exams} reload={reload} />}
    </div>
  );
}

/* ───────── 공용: 칩 선택 줄 ───────── */
function Chips({ label, items, value, onChange, allLabel }) {
  return (
    <div className="sc-chiprow">
      <span className="sc-chiplabel">{label}</span>
      <div className="sc-chips">
        {allLabel && (
          <button className={"sc-chip" + (!value ? " on" : "")} onClick={() => onChange("")}>{allLabel}</button>
        )}
        {items.map((it) => (
          <button key={it.id} className={"sc-chip" + (value === it.id ? " on" : "")} onClick={() => onChange(it.id)}>{it.label}</button>
        ))}
        {items.length === 0 && <span className="sc-dim">없음</span>}
      </div>
    </div>
  );
}

const schoolsOf = (arr) => [...new Set(arr.map((x) => x.school).filter(Boolean))].sort(ko);
const gradesOf = (arr, school) => [...new Set(arr.filter((x) => x.school === school).map((x) => String(x.grade || "")).filter(Boolean))].sort();
const gradeLabel = (g) => (g ? g + "학년" : "학년 미정");
const shortExam = (e) => `${e.grade ? e.grade + "학년 " : ""}${e.semester ? e.semester + "학기 " : ""}${e.round ? e.round + "차 " : ""}${e.subject || ""}${e.year ? " (" + e.year + ")" : ""}`.trim();

/* 학교 칩 → 학년 칩 → 년도 칩 → 시험 칩 */
const yearsOf = (arr, school, grade) => [...new Set(arr.filter((x) => x.school === school && String(x.grade || "") === grade).map((x) => String(x.year || "")).filter(Boolean))].sort().reverse();
function ExamChipLabel({ e }) {
  return (
    <>
      {e.reportId && <span className="sc-ok">✔</span>}
      {`${e.semester ? e.semester + "학기 " : ""}${e.round ? e.round + "차 " : ""}${e.subject || ""}`.trim()}
      {e.createdStr && <span className="sc-chipdate">{e.createdStr}</span>}
    </>
  );
}
function ExamPicker({ exams, examId, onChange }) {
  const schools = schoolsOf(exams);
  const cur = exams.find((e) => e.id === examId);
  const [school, setSchool] = useState(cur ? cur.school : schools[0] || "");
  const g0 = cur ? String(cur.grade || "") : (gradesOf(exams, schools[0] || "")[0] || "");
  const [grade, setGrade] = useState(g0);
  const [year, setYear] = useState(cur ? String(cur.year || "") : (yearsOf(exams, schools[0] || "", g0)[0] || ""));
  useEffect(() => {
    if (!cur) return;
    if (cur.school !== school) setSchool(cur.school);
    if (String(cur.grade || "") !== grade) setGrade(String(cur.grade || ""));
    if (String(cur.year || "") !== year) setYear(String(cur.year || ""));
    /* eslint-disable-next-line */
  }, [examId]);
  const grades = gradesOf(exams, school);
  const years = yearsOf(exams, school, grade);
  const list = exams.filter((e) => e.school === school && String(e.grade || "") === grade && String(e.year || "") === year);
  const first = (sc, g, y) => exams.find((e) => e.school === sc && String(e.grade || "") === g && String(e.year || "") === y);
  const pickSchool = (sc) => { const g = gradesOf(exams, sc)[0] || ""; const y = yearsOf(exams, sc, g)[0] || ""; setSchool(sc); setGrade(g); setYear(y); const f = first(sc, g, y); onChange(f ? f.id : ""); };
  const pickGrade = (g) => { const y = yearsOf(exams, school, g)[0] || ""; setGrade(g); setYear(y); const f = first(school, g, y); onChange(f ? f.id : ""); };
  const pickYear = (y) => { setYear(y); const f = first(school, grade, y); onChange(f ? f.id : ""); };
  return (
    <div className="sc-picker">
      <Chips label="학교" items={schools.map((x) => ({ id: x, label: x }))} value={school} onChange={pickSchool} />
      <Chips label="학년" items={grades.map((g) => ({ id: g, label: gradeLabel(g) }))} value={grade} onChange={pickGrade} />
      <Chips label="년도" items={years.map((y) => ({ id: y, label: y }))} value={year} onChange={pickYear} />
      <Chips label="시험" items={list.map((e) => ({ id: e.id, label: <ExamChipLabel e={e} /> }))} value={examId} onChange={onChange} />
    </div>
  );
}

/* ───────── 1. 점수 입력 ───────── */
function InputView({ students, exams, go }) {
  const [examId, setExamId] = useState(exams[0] ? exams[0].id : "");
  const exam = exams.find((e) => e.id === examId);
  const [scores, setScores] = useState([]);
  const [showAll, setShowAll] = useState(false);
  const [editId, setEditId] = useState(null);

  const loadScores = async () => {
    if (!examId) { setScores([]); return; }
    setScores(await listScoresByExam(examId));
  };
  useEffect(() => { setEditId(null); loadScores(); /* eslint-disable-next-line */ }, [examId]);

  if (!exams.length) {
    return (
      <div className="panel">
        <p className="empty">등록된 시험이 없습니다. 리포트 탭에서 「목록에 저장」하면 자동으로 등록되고, 리포트 없는 시험은 <button className="btn sm" onClick={() => go("manage")}>등록</button>에서 추가합니다.</p>
      </div>
    );
  }

  const roster = students.filter((s) =>
    showAll || !exam || ((!exam.school || s.school === exam.school) && (!exam.grade || String(s.grade) === String(exam.grade))));
  const byStudent = Object.fromEntries(scores.map((s) => [s.studentId, s]));
  const max = exam ? examMax(exam) : null;
  const doneCount = roster.filter((s) => byStudent[s.id] && !byStudent[s.id].subjPending).length;
  const pendingCount = roster.filter((s) => byStudent[s.id] && byStudent[s.id].subjPending).length;


  return (
    <div className="panel">
      <ExamPicker exams={exams} examId={examId} onChange={setExamId} />
      {exam && (
        <div className="panel-row">
          <span className="sc-note">만점 {max.total} (객관식 {max.obj} · 서술형 {max.subj}) · 입력 {doneCount}/{roster.length}명{pendingCount ? ` (서술형 보류 ${pendingCount}명)` : ""}{exam.reportId ? "" : " · 리포트 미연결(문항별 체크 불가)"}</span>
          <span className="spacer" />
          <label className="sc-check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> 다른 학교·학년 학생도 보기</label>
        </div>
      )}

      {exam && roster.length === 0 && (
        <p className="empty">{exam.school} {exam.grade}학년 학생이 없습니다. <button className="btn sm" onClick={() => go("manage")}>등록</button></p>
      )}

      {exam && roster.length > 0 && (
        <table className="ltable sc-table">
          <thead>
            <tr><th>학생</th><th>입력 방식</th><th className="num">객관식</th><th className="num">서술형</th><th className="num">총점</th><th></th></tr>
          </thead>
          <tbody>
            {roster.map((s) => {
              const sc = byStudent[s.id];
              return (
                <React.Fragment key={s.id}>
                  <tr className={editId === s.id ? "sc-editing" : ""}>
                    <td><b>{s.name}</b> <span className="sc-dim">{s.school} {s.grade}학년</span></td>
                    <td>{sc ? <>{modeText(sc)}{sc.subjPending && <span className="sc-pend">서술형 보류</span>}</> : <span className="sc-dim">미입력</span>}</td>
                    <td className="num">{sc ? fmt(sc.obj) : ""}</td>
                    <td className="num">{sc ? (sc.subjPending ? <span className="sc-dim">보류</span> : fmt(sc.subj)) : ""}</td>
                    <td className="num"><b>{sc ? fmt(sc.total) : ""}</b>{sc && sc.subjPending && <span className="sc-dim"> (객관식만)</span>}</td>
                    <td className="acts">
                      <button className={"btn sm" + (sc && !sc.subjPending ? "" : " primary")} onClick={() => setEditId(editId === s.id ? null : s.id)}>
                        {editId === s.id ? "닫기" : sc ? (sc.subjPending ? "서술형 입력" : "수정") : "입력"}
                      </button>
                    </td>
                  </tr>
                  {editId === s.id && (
                    <tr className="sc-editor-row">
                      <td colSpan={6}>
                        <ScoreEditor exam={exam} student={s} existing={sc}
                          onSaved={async () => { await loadScores(); setEditId(null); }}
                          onCancel={() => setEditId(null)} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ScoreEditor({ exam, student, existing, onSaved, onCancel }) {
  const hasItems = exam.items && exam.items.length > 0;
  const ex = existing || {};
  const [isTotal, setIsTotal] = useState(ex.mode === "total");
  const [objMode, setObjMode] = useState(existing ? (objModeOf(ex) === "score" ? "score" : "items") : hasItems ? "items" : "score");
  const [subjMode, setSubjMode] = useState(existing ? (["pending", "score", "items"].includes(subjModeOf(ex)) ? subjModeOf(ex) : "items") : hasItems ? "items" : "score");
  const [objWrong, setObjWrong] = useState(ex.objWrong || []);
  const [subjEarned, setSubjEarned] = useState(ex.subjEarned ? { ...ex.subjEarned } : {});
  const [obj, setObj] = useState(ex.obj != null ? ex.obj : "");
  const [subj, setSubj] = useState(ex.subj != null && !ex.subjPending ? ex.subj : "");
  const [total, setTotal] = useState(ex.total != null ? ex.total : "");
  const [busy, setBusy] = useState(false);

  const objItems = (exam.items || []).filter((i) => i.kind === "obj");
  const subjItems = (exam.items || []).filter((i) => i.kind === "subj");
  const preview = buildScore(exam, isTotal ? "total" : "mixed", { objMode, subjMode, objWrong, subjEarned, obj, subj, total });

  const toggle = (k) => setObjWrong((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k]));
  const setEarn = (k, v) => setSubjEarned((m) => ({ ...m, [k]: v }));

  const save = async () => {
    if (isTotal && total === "") { alert("총점을 입력하세요."); return; }
    if (!isTotal && objMode === "score" && obj === "") { alert("객관식 점수를 입력하세요."); return; }
    if (!isTotal && subjMode === "score" && subj === "") { alert("서술형 점수를 입력하세요. (아직 모르면 '보류')"); return; }
    setBusy(true);
    try { await saveScore(exam.id, student.id, preview); await onSaved(); }
    catch (e) { alert("저장 실패: " + e.message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!window.confirm(`${student.name} 점수를 삭제할까요?`)) return;
    await deleteScore(exam.id, student.id);
    await onSaved();
  };

  const Seg = ({ value, onChange, opts }) => (
    <div className="sc-seg">
      {opts.map((o) => (
        <button key={o.id} disabled={o.disabled} className={"sc-seg-btn" + (value === o.id ? " on" : "") + (o.id === "pending" && value === o.id ? " warn" : "")} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );

  return (
    <div className="sc-editor">
      <div className="panel-row"><b>{student.name}</b>{!hasItems && <span className="sc-dim">리포트와 연결되지 않은 시험이라 문항별 입력은 쓸 수 없어요.</span>}</div>

      {!isTotal && (
        <>
          <div className="sc-block">
            <div className="panel-row sc-block-head">
              <span className="sc-label">객관식</span>
              <Seg value={objMode} onChange={setObjMode} opts={[{ id: "items", label: "문항별 체크", disabled: !hasItems }, { id: "score", label: "점수만" }]} />
            </div>
            {objMode === "items" ? (
              <>
                <p className="sc-hint">틀린 문항을 누르세요</p>
                <div className="sc-qgrid">
                  {objItems.map((it) => (
                    <button key={it.key} className={"sc-q" + (objWrong.includes(it.key) ? " wrong" : "")} onClick={() => toggle(it.key)} title={`${it.type} · ${it.pts}점`}>
                      <span className="sc-q-no">{it.key}</span><span className="sc-q-pts">{it.pts}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="panel-row"><label className="sc-field">객관식 점수 <input type="number" step="0.1" value={obj} onChange={(e) => setObj(e.target.value)} /></label></div>
            )}
          </div>

          <div className="sc-block">
            <div className="panel-row sc-block-head">
              <span className="sc-label">서술형</span>
              <Seg value={subjMode} onChange={setSubjMode} opts={[{ id: "items", label: "문항별", disabled: !hasItems }, { id: "score", label: "점수만" }, { id: "pending", label: "보류 (채점 전)" }]} />
            </div>
            {subjMode === "items" && (
              <>
                <p className="sc-hint">받은 점수 (비워두면 만점)</p>
                <div className="sc-subj">
                  {subjItems.map((it) => {
                    const v = subjEarned[it.key];
                    const full = v == null || v === "" || num(v) >= num(it.pts);
                    return (
                      <div key={it.key} className={"sc-subj-row" + (full ? "" : " wrong")}>
                        <span className="sc-q-no">{it.key}</span>
                        <input type="number" step="0.1" min="0" max={it.pts} value={v ?? ""} placeholder={String(it.pts)} onChange={(e) => setEarn(it.key, e.target.value)} />
                        <span className="sc-dim">/ {it.pts}</span>
                        <button className="btn sm" onClick={() => setEarn(it.key, 0)}>0</button>
                        <button className="btn sm" onClick={() => setEarn(it.key, "")}>만점</button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {subjMode === "score" && (
              <div className="panel-row"><label className="sc-field">서술형 점수 <input type="number" step="0.1" value={subj} onChange={(e) => setSubj(e.target.value)} /></label></div>
            )}
            {subjMode === "pending" && <p className="sc-hint sc-pendnote">서술형은 아직 반영하지 않음 — 채점 후 다시 열어 입력</p>}
          </div>
        </>
      )}

      {isTotal && (
        <div className="sc-block">
          <div className="panel-row"><label className="sc-field">총점 <input type="number" step="0.1" value={total} onChange={(e) => setTotal(e.target.value)} /></label></div>
        </div>
      )}

      <div className="panel-row">
        <label className="sc-check"><input type="checkbox" checked={isTotal} onChange={(e) => setIsTotal(e.target.checked)} /> 세부 점수 없이 총점만 입력</label>
      </div>

      <div className="panel-row sc-editor-foot">
        <span className="sc-sum">
          {!isTotal && <>객관식 <b>{preview.obj}</b> · 서술형 <b>{subjMode === "pending" ? "보류" : preview.subj}</b> · </>}
          {!isTotal && subjMode === "pending" ? "객관식 합계" : "총점"} <b className="sc-total">{preview.total}</b>
        </span>
        <span className="spacer" />
        {existing && <button className="btn sm" onClick={remove}>삭제</button>}
        <button className="btn sm" onClick={onCancel}>취소</button>
        <button className="btn sm primary" disabled={busy} onClick={save}>저장</button>
      </div>
    </div>
  );
}

/* ───────── 2. 오답률 ───────── */
function RateView({ exams, students, onReportUpdated, onPrint }) {
  const [examId, setExamId] = useState(exams[0] ? exams[0].id : "");
  const exam = exams.find((e) => e.id === examId);
  const [scores, setScores] = useState(null);
  const [sort, setSort] = useState("no");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setMsg("");
    if (!examId) { setScores([]); return; }
    setScores(null);
    listScoresByExam(examId).then(setScores).catch(() => setScores([]));
  }, [examId]);

  const st = useMemo(() => (exam && scores ? examStats(exam, scores) : null), [exam, scores]);

  const apply = async () => {
    if (!exam.reportId) return;
    if (!st.nItems) { alert("문항별 체크로 입력한 학생이 없어 오답률을 계산할 수 없습니다."); return; }
    try {
      const stats = { n: st.n, nItems: st.nItems, avg: st.avg, objAvg: st.objAvg, subjAvg: st.subjAvg, updatedAt: new Date().toISOString().slice(0, 10) };
      const data = await applyStatsToReport(exam.reportId, st.errorRate, stats);
      setMsg("리포트 1면에 반영했어요.");
      if (onReportUpdated) onReportUpdated(exam.reportId, data);
    } catch (e) { alert("반영 실패: " + e.message); }
  };

  const rows = st ? [...st.rows] : [];
  if (sort === "rate") rows.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));

  return (
    <div className="panel">
      <ExamPicker exams={exams} examId={examId} onChange={setExamId} />
      {!exams.length && <p className="empty">등록된 시험이 없습니다.</p>}
      {exam && scores === null && <p className="empty">불러오는 중…</p>}
      {st && (
        <>
          <div className="panel-row">
            <span className="spacer" />
            {exam.reportId && <button className="btn sm" onClick={apply}>리포트 1면에 반영</button>}
            <button className="btn sm primary" disabled={!st.n} onClick={() => onPrint({ kind: "exam", exam, st, scores: scores.map((x) => ({ ...x, _name: (students.find((u) => u.id === x.studentId) || {}).name || "" })) })}>통계 인쇄 / PDF</button>
            {msg && <span className="busy">{msg}</span>}
          </div>
          <div className="sc-stats">
            <Stat k="점수 입력" v={`${st.n}명${st.pending ? ` (+보류 ${st.pending})` : ""}`} />
            <Stat k="문항 체크" v={`${st.nItems}명`} />
            <Stat k="평균" v={fmt(st.avg)} />
            <Stat k="객관식 평균" v={fmt(st.objAvg)} />
            <Stat k="서술형 평균" v={fmt(st.subjAvg)} />
            <Stat k="최고 / 최저" v={st.n ? `${st.max} / ${st.min}` : "–"} />
          </div>
          {!(exam.items && exam.items.length) && <p className="empty">리포트와 연결되지 않은 시험이라 문항별 오답률은 없습니다.</p>}
          {exam.items && exam.items.length > 0 && (
            <>
              <div className="panel-row">
                <span className="sc-dim">오답률 = 문항별 체크 {st.nItems}명 기준 (서술형은 채점 완료 {st.nItemsSubj}명 기준, 보류 학생 제외)</span>
                <span className="spacer" />
                <div className="sc-seg">
                  <button className={"sc-seg-btn" + (sort === "no" ? " on" : "")} onClick={() => setSort("no")}>번호순</button>
                  <button className={"sc-seg-btn" + (sort === "rate" ? " on" : "")} onClick={() => setSort("rate")}>오답률 높은 순</button>
                </div>
              </div>
              <RateTable rows={rows} nItems={st.nItems} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function RateTable({ rows, nItems, compact }) {
  return (
    <table className={"ltable sc-table" + (compact ? " sc-compact" : "")}>
      <thead><tr><th>문항</th><th>유형</th><th className="num">배점</th><th className="num">오답</th><th>오답률</th><th className="num">서술형 득점률</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td><b>{r.key}{r.kind === "obj" ? "번" : ""}</b></td>
            <td className="sc-dim">{r.type}</td>
            <td className="num">{r.pts}</td>
            <td className="num">{r.n ? `${r.wrong}/${r.n}` : "–"}</td>
            <td>{r.rate != null ? (
              <div className="sc-bar"><div className={"sc-bar-fill" + (r.rate >= 50 ? " hot" : "")} style={{ width: r.rate + "%" }} /><span>{r.rate}%</span></div>
            ) : "–"}</td>
            <td className="num">{r.earnRate != null ? r.earnRate + "%" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Stat({ k, v }) {
  return <div className="sc-stat"><span className="sc-stat-k">{k}</span><span className="sc-stat-v">{v}</span></div>;
}

/* ───────── 3. 학생 지표 ───────── */
function useStudentRows(sid, exams) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!sid) { setRows([]); return; }
    setRows(null);
    (async () => {
      const mine = await listScoresByStudent(sid);
      const out = [];
      for (const sc of mine) {
        const ex = exams.find((e) => e.id === sc.examId);
        if (!ex) continue;
        const all = await listScoresByExam(ex.id);
        const st = examStats(ex, all);
        out.push({ exam: ex, sc, st, rank: rankOf(sc.total, all), n: st.n, max: examMax(ex) });
      }
      out.sort((a, b) =>
        (Number(a.exam.year) || 0) - (Number(b.exam.year) || 0) ||
        (Number(a.exam.semester) || 0) - (Number(b.exam.semester) || 0) ||
        (Number(a.exam.round) || 0) - (Number(b.exam.round) || 0));
      setRows(out);
    })().catch(() => setRows([]));
  }, [sid, exams]);
  return rows;
}

function weakTypes(rows) {
  const m = {};
  (rows || []).forEach(({ exam, sc }) => {
    if (sc.mode !== "items") return;
    (exam.items || []).forEach((it) => {
      const t = (it.type || "기타").trim();
      if (!m[t]) m[t] = { type: t, wrong: 0, total: 0 };
      m[t].total++;
      const wrong = it.kind === "obj" ? (sc.objWrong || []).includes(it.key) : num((sc.subjEarned || {})[it.key] ?? it.pts) < num(it.pts);
      if (wrong) m[t].wrong++;
    });
  });
  return Object.values(m).filter((x) => x.wrong > 0).sort((a, b) => b.wrong - a.wrong || b.wrong / b.total - a.wrong / a.total).slice(0, 6);
}

function StudentView({ students, exams, onPrint }) {
  const schools = schoolsOf(students);
  const [school, setSchool] = useState(schools[0] || "");
  const [grade, setGrade] = useState(gradesOf(students, schools[0] || "")[0] || "");
  const grades = gradesOf(students, school);
  const list = students.filter((s) => s.school === school && String(s.grade || "") === grade);
  const [sid, setSid] = useState(list[0] ? list[0].id : "");
  const pickSchool = (sc) => { const g = gradesOf(students, sc)[0] || ""; setSchool(sc); setGrade(g); const f = students.find((x) => x.school === sc && String(x.grade || "") === g); setSid(f ? f.id : ""); };
  const pickGrade = (g) => { setGrade(g); const f = students.find((x) => x.school === school && String(x.grade || "") === g); setSid(f ? f.id : ""); };
  const student = students.find((s) => s.id === sid);
  const rows = useStudentRows(sid, exams);
  const weak = useMemo(() => weakTypes(rows), [rows]);

  return (
    <div className="panel">
      <div className="sc-picker">
        <Chips label="학교" items={schools.map((s) => ({ id: s, label: s }))} value={school} onChange={pickSchool} />
        <Chips label="학년" items={grades.map((g) => ({ id: g, label: gradeLabel(g) }))} value={grade} onChange={pickGrade} />
        <Chips label="학생" items={list.map((s) => ({ id: s.id, label: s.name }))} value={sid} onChange={setSid} />
      </div>
      {!student && <p className="empty">학생을 선택하세요.</p>}
      {student && rows === null && <p className="empty">불러오는 중…</p>}
      {student && rows && rows.length === 0 && <p className="empty">{student.name} 학생의 점수 기록이 없습니다.</p>}
      {student && rows && rows.length > 0 && (
        <>
          <div className="panel-row">
            <span className="spacer" />
            <button className="btn sm primary" onClick={() => onPrint({ kind: "student", student, rows, weak })}>학생 지표 인쇄 / PDF</button>
          </div>
          <TrendChart rows={rows} />
          <StudentTable rows={rows} />
          {weak.length > 0 && <WeakTable weak={weak} />}
        </>
      )}
    </div>
  );
}

function StudentTable({ rows, compact }) {
  return (
    <table className={"ltable sc-table" + (compact ? " sc-compact" : "")}>
      <thead>
        <tr><th>시험</th><th className="num">객관식</th><th className="num">서술형</th><th className="num">총점</th><th className="num">원내 평균</th><th className="num">차이</th><th className="num">원내 석차</th></tr>
      </thead>
      <tbody>
        {rows.map(({ exam, sc, st, rank, n, max }) => {
          const diff = st.avg != null && sc.total != null ? r1(num(sc.total) - st.avg) : null;
          return (
            <tr key={exam.id}>
              <td>{examLabel(exam)}</td>
              <td className="num">{sc.obj != null ? `${sc.obj}/${max.obj}` : "–"}</td>
              <td className="num">{sc.subj != null ? `${sc.subj}/${max.subj}` : "–"}</td>
              <td className="num"><b>{fmt(sc.total)}</b></td>
              <td className="num">{fmt(st.avg)}</td>
              <td className={"num " + (diff > 0 ? "sc-up" : diff < 0 ? "sc-down" : "")}>{diff == null ? "–" : (diff > 0 ? "+" : "") + diff}</td>
              <td className="num">{rank}/{n}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function WeakTable({ weak, compact }) {
  return (
    <>
      <p className="sc-label">자주 틀린 유형 (문항별 체크 기록 기준)</p>
      <table className={"ltable sc-table" + (compact ? " sc-compact" : "")}>
        <thead><tr><th>유형</th><th className="num">틀림 / 출제</th></tr></thead>
        <tbody>{weak.map((w) => <tr key={w.type}><td>{w.type}</td><td className="num">{w.wrong} / {w.total}</td></tr>)}</tbody>
      </table>
    </>
  );
}

function TrendChart({ rows }) {
  const W = 720, H = 210, L = 40, R = 16, T = 16, B = 46;
  const pts = rows.map((r) => ({
    me: r.sc.total != null ? (num(r.sc.total) / (r.max.total || 100)) * 100 : null,
    avg: r.st.avg != null ? (r.st.avg / (r.max.total || 100)) * 100 : null,
    label: `${String(r.exam.year).slice(2)}-${r.exam.semester}-${r.exam.round}`,
    sub: r.exam.subject || ""
  }));
  const n = pts.length;
  const x = (i) => (n === 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const y = (v) => T + ((100 - v) * (H - T - B)) / 100;
  const line = (key) => pts.map((p, i) => (p[key] == null ? null : `${x(i)},${y(p[key])}`)).filter(Boolean).join(" ");
  return (
    <div className="sc-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="시험별 점수 추이">
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className="sc-grid" />
            <text x={L - 8} y={y(g) + 4} className="sc-axis" textAnchor="end">{g}</text>
          </g>
        ))}
        <polyline points={line("avg")} className="sc-line-avg" fill="none" />
        <polyline points={line("me")} className="sc-line-me" fill="none" />
        {pts.map((p, i) => (
          <g key={i}>
            {p.avg != null && <circle cx={x(i)} cy={y(p.avg)} r="3" className="sc-dot-avg" />}
            {p.me != null && <circle cx={x(i)} cy={y(p.me)} r="4.5" className="sc-dot-me" />}
            {p.me != null && <text x={x(i)} y={y(p.me) - 9} textAnchor="middle" className="sc-val">{r1(p.me)}</text>}
            <text x={x(i)} y={H - B + 18} textAnchor="middle" className="sc-axis">{p.label}</text>
            <text x={x(i)} y={H - B + 32} textAnchor="middle" className="sc-axis sc-axis-sub">{p.sub}</text>
          </g>
        ))}
      </svg>
      <div className="sc-legend"><span className="sc-lg-me">학생 점수</span><span className="sc-lg-avg">원내 평균</span><span className="sc-dim">100점 환산</span></div>
    </div>
  );
}

/* ───────── 인쇄용 (A4 한 장) ───────── */
function PrintHead({ title, sub }) {
  return (
    <header className="sc-print-head">
      <img src="/logo.png" alt="" />
      <div><h1>{title}</h1><p>{sub}</p></div>
    </header>
  );
}

function ExamPrint({ exam, st, scores }) {
  const sorted = [...scores].filter((s) => s.total != null).sort((a, b) => num(b.total) - num(a.total));
  const mx = examMax(exam);
  const bins = [[90, 100], [80, 89.9], [70, 79.9], [60, 69.9], [0, 59.9]].map(([lo, hi]) => {
    const c = sorted.filter((s) => { const p = (num(s.total) / (mx.total || 100)) * 100; return p >= lo && p <= hi; }).length;
    return { label: lo === 0 ? "60 미만" : `${lo}~${hi === 100 ? 100 : Math.floor(hi)}`, c };
  });
  const hot = st.rows.filter((r) => r.rate != null).sort((a, b) => b.rate - a.rate).slice(0, 8);
  return (
    <div className="page sc-print">
      <PrintHead title={`${examLabel(exam)} — 원내 성적 통계`} sub={`옵티멈N스터디 · ${today()} · 응시 ${st.n}명`} />
      <div className="sc-stats">
        <Stat k="응시" v={`${st.n}명`} /><Stat k="평균" v={fmt(st.avg)} /><Stat k="객관식 평균" v={`${fmt(st.objAvg)} / ${mx.obj}`} />
        <Stat k="서술형 평균" v={`${fmt(st.subjAvg)} / ${mx.subj}`} /><Stat k="최고" v={fmt(st.max)} /><Stat k="최저" v={fmt(st.min)} />
      </div>
      <div className="sc-print-cols">
        <div>
          <p className="sc-label">점수 분포 (100점 환산)</p>
          <table className="ltable sc-table sc-compact">
            <thead><tr><th>구간</th><th className="num">인원</th><th>분포</th></tr></thead>
            <tbody>{bins.map((b) => (
              <tr key={b.label}><td>{b.label}</td><td className="num">{b.c}</td>
                <td><div className="sc-bar"><div className="sc-bar-fill" style={{ width: (st.n ? (b.c / st.n) * 100 : 0) + "%" }} /><span>{st.n ? Math.round((b.c / st.n) * 100) : 0}%</span></div></td></tr>
            ))}</tbody>
          </table>
          {hot.length > 0 && (
            <>
              <p className="sc-label">오답률 상위 문항</p>
              <table className="ltable sc-table sc-compact">
                <thead><tr><th>문항</th><th>유형</th><th className="num">배점</th><th>오답률</th></tr></thead>
                <tbody>{hot.map((r) => (
                  <tr key={r.key}><td><b>{r.key}{r.kind === "obj" ? "번" : ""}</b></td><td className="sc-dim">{r.type}</td><td className="num">{r.pts}</td>
                    <td><div className="sc-bar"><div className={"sc-bar-fill" + (r.rate >= 50 ? " hot" : "")} style={{ width: r.rate + "%" }} /><span>{r.rate}%</span></div></td></tr>
                ))}</tbody>
              </table>
            </>
          )}
        </div>
        <div>
          <p className="sc-label">학생별 점수 (높은 순)</p>
          <table className="ltable sc-table sc-compact">
            <thead><tr><th>#</th><th>학생</th><th className="num">객관식</th><th className="num">서술형</th><th className="num">총점</th></tr></thead>
            <tbody>{sorted.map((s, i) => (
              <tr key={s.id}><td>{i + 1}</td><td>{s._name || s.studentName || s.studentId}</td><td className="num">{fmt(s.obj)}</td><td className="num">{fmt(s.subj)}</td><td className="num"><b>{fmt(s.total)}</b></td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      <div className="page-foot">옵티멈N스터디 내신분석 리포트</div>
    </div>
  );
}

function StudentPrint({ student, rows, weak }) {
  return (
    <div className="page sc-print">
      <PrintHead title={`${student.name} 학생 내신 성적 지표`} sub={`${student.school} ${student.grade}학년 · 옵티멈N스터디 · ${today()}`} />
      <p className="sc-label">시험별 점수 추이</p>
      <TrendChart rows={rows} />
      <p className="sc-label">시험별 상세</p>
      <StudentTable rows={rows} compact />
      {weak.length > 0 && <WeakTable weak={weak} compact />}
      <div className="page-foot">옵티멈N스터디 내신분석 리포트</div>
    </div>
  );
}

/* ───────── 4. 등록 (학생 / 시험 토글) ───────── */
function ManageView({ students, exams, reload }) {
  const [kind, setKind] = useState("students");
  return (
    <>
      <div className="panel">
        <div className="sc-seg sc-seg-lg">
          <button className={"sc-seg-btn" + (kind === "students" ? " on" : "")} onClick={() => setKind("students")}>학생 등록</button>
          <button className={"sc-seg-btn" + (kind === "exams" ? " on" : "")} onClick={() => setKind("exams")}>시험 등록</button>
        </div>
      </div>
      {kind === "students" ? <StudentManager students={students} exams={exams} reload={reload} /> : <ExamManager exams={exams} reload={reload} />}
    </>
  );
}

/* ───────── 4-1. 학생 등록 ───────── */
const EMPTY_STUDENT = { name: "", school: "", grade: "", memo: "" };

function StudentManager({ students, exams, reload }) {
  const schools = [...new Set([...schoolsOf(students), ...schoolsOf(exams)])].sort(ko);
  const [filter, setFilter] = useState("");
  const [gfilter, setGfilter] = useState("");
  const [form, setForm] = useState({ ...EMPTY_STUDENT });
  const [editId, setEditId] = useState(null);
  const [bulk, setBulk] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const pickSchool = (s) => { setFilter(s); setGfilter(""); if (!editId) setForm((f) => ({ ...f, school: s })); };
  const pickGrade = (g) => { setGfilter(g); if (!editId && g) setForm((f) => ({ ...f, grade: g })); };
  const grades = filter ? gradesOf(students, filter) : [];

  const save = async () => {
    if (!form.name.trim()) { alert("이름을 입력하세요."); return; }
    if (!form.school.trim()) { alert("학교를 입력하세요."); return; }
    await saveStudent(editId, { name: form.name.trim(), school: form.school.trim(), grade: String(form.grade).trim(), memo: form.memo || "" });
    setForm((f) => ({ ...EMPTY_STUDENT, school: f.school, grade: f.grade }));
    setEditId(null);
    reload();
  };
  const saveBulk = async () => {
    const names = bulk.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (!names.length) return;
    if (!form.school.trim() || !String(form.grade).trim()) { alert("일괄 추가는 위 칸에 학교·학년을 먼저 적어주세요."); return; }
    await addStudentsBulk(names.map((name) => ({ name, school: form.school.trim(), grade: String(form.grade).trim(), memo: "" })));
    setBulk("");
    reload();
  };
  const remove = async (s) => {
    if (!window.confirm(`${s.name} 학생과 이 학생의 점수 기록을 모두 삭제할까요?`)) return;
    await deleteStudent(s.id);
    reload();
  };

  const list = students.filter((s) => (!filter || s.school === filter) && (!gfilter || String(s.grade || "") === gfilter));

  return (
    <div className="panel">
      <Chips label="학교" items={schools.map((s) => ({ id: s, label: s }))} value={filter} onChange={pickSchool} allLabel="전체" />
      {filter && <Chips label="학년" items={grades.map((g) => ({ id: g, label: gradeLabel(g) }))} value={gfilter} onChange={pickGrade} allLabel="전체" />}
      <div className="sc-form">
        <div className="panel-row">
          <input className="sc-in" placeholder="이름" value={form.name} onChange={set("name")} />
          <input className="sc-in" placeholder="학교 (예: 대청고)" value={form.school} onChange={set("school")} list="sc-schools" />
          <datalist id="sc-schools">{schools.map((s) => <option key={s} value={s} />)}</datalist>
          <input className="sc-in sc-in-s" placeholder="학년" value={form.grade} onChange={set("grade")} />
          <input className="sc-in" placeholder="메모" value={form.memo} onChange={set("memo")} />
          <button className="btn sm primary" onClick={save}>{editId ? "수정 저장" : "추가"}</button>
          {editId && <button className="btn sm" onClick={() => { setEditId(null); setForm({ ...EMPTY_STUDENT, school: filter }); }}>취소</button>}
        </div>
        <div className="panel-row">
          <textarea className="sc-bulk" placeholder="여러 명 한 번에: 이름을 줄바꿈이나 쉼표로 구분해 붙여넣기 (학교·학년은 위 칸 값 사용)" value={bulk} onChange={(e) => setBulk(e.target.value)} />
          <button className="btn sm" onClick={saveBulk}>일괄 추가</button>
        </div>
      </div>
      <p className="sc-dim">{filter || "전체"}{gfilter ? " " + gfilter + "학년" : ""} {list.length}명</p>
      {list.length === 0 && <p className="empty">학생이 없습니다. 위에서 추가하세요.</p>}
      {list.length > 0 && (
        <table className="ltable sc-table">
          <thead><tr><th>이름</th><th>학교</th><th>학년</th><th>메모</th><th></th></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td><b>{s.name}</b></td><td>{s.school}</td><td>{s.grade}</td><td className="sc-dim">{s.memo}</td>
                <td className="acts">
                  <button className="btn sm" onClick={() => { setEditId(s.id); setForm({ ...EMPTY_STUDENT, ...s }); }}>수정</button>
                  <button className="btn sm" onClick={() => remove(s)}>삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ───────── 5. 시험 등록 ───────── */
const EMPTY_EXAM = { year: "", school: "", grade: "", semester: "", round: "", subject: "", objMax: "", subjMax: "", reportId: "", items: [] };

function ExamManager({ exams, reload }) {
  const schools = schoolsOf(exams);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState(EMPTY_EXAM);
  const [editId, setEditId] = useState(null);
  const [reports, setReports] = useState(null);
  const [repId, setRepId] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => { listReports().then(setReports).catch(() => setReports([])); }, []);
  const linked = new Set(exams.map((e) => e.reportId).filter(Boolean));

  const pickReport = (id) => {
    setRepId(id);
    const rp = (reports || []).find((r) => r.id === id);
    if (!rp) return;
    try {
      const data = JSON.parse(rp.json);
      const meta = metaFromTitle(data.title || rp.title);
      const items = itemsFromReport(data);
      setEditId(null);
      setForm({ ...EMPTY_EXAM, ...meta, reportId: id, items });
    } catch (e) { alert("리포트 읽기 실패: " + e.message); }
  };

  const save = async () => {
    if (!form.school || !form.year || !form.semester || !form.round) { alert("년도·학교·학기·차수는 꼭 적어주세요."); return; }
    const v = {
      year: String(form.year).trim(), school: String(form.school).trim(), grade: String(form.grade).trim(),
      semester: String(form.semester).trim(), round: String(form.round).trim(), subject: String(form.subject).trim(),
      reportId: form.reportId || "", items: form.items || []
    };
    if (!v.items.length) { v.objMax = num(form.objMax); v.subjMax = num(form.subjMax); }
    await saveExam(editId, v);
    setForm(EMPTY_EXAM); setEditId(null); setRepId("");
    reload();
  };
  const remove = async (e) => {
    if (!window.confirm(`${examLabel(e)} 시험과 이 시험의 점수 기록을 모두 삭제할까요? (리포트는 지워지지 않습니다)`)) return;
    await deleteExam(e.id);
    reload();
  };

  const mx = form.items && form.items.length ? examMax(form) : null;
  const list = exams.filter((e) => !filter || e.school === filter);

  return (
    <div className="panel">
      <p className="sc-note">리포트 탭에서 「목록에 저장」한 리포트는 <b>자동으로 시험에 등록</b>됩니다(문항·배점 포함). 여기선 리포트 없는 시험 추가와 수정·삭제만.</p>
      <div className="sc-form">
        <div className="panel-row">
          <select className="sc-select" value={repId} onChange={(e) => pickReport(e.target.value)}>
            <option value="">저장된 리포트에서 가져오기 (문항·배점 자동)</option>
            {(reports || []).map((r) => <option key={r.id} value={r.id}>{linked.has(r.id) ? "✓ " : ""}{r.title}</option>)}
          </select>
        </div>
        <div className="panel-row">
          <input className="sc-in sc-in-s" placeholder="년도" value={form.year} onChange={set("year")} />
          <input className="sc-in" placeholder="학교" value={form.school} onChange={set("school")} />
          <input className="sc-in sc-in-s" placeholder="학년" value={form.grade} onChange={set("grade")} />
          <input className="sc-in sc-in-s" placeholder="학기" value={form.semester} onChange={set("semester")} />
          <input className="sc-in sc-in-s" placeholder="차수" value={form.round} onChange={set("round")} />
          <input className="sc-in" placeholder="과목 (예: 공통영어2)" value={form.subject} onChange={set("subject")} />
          {!(form.items && form.items.length) && (
            <>
              <input className="sc-in sc-in-s" placeholder="객관식 만점" value={form.objMax} onChange={set("objMax")} />
              <input className="sc-in sc-in-s" placeholder="서술형 만점" value={form.subjMax} onChange={set("subjMax")} />
            </>
          )}
          <button className="btn sm primary" onClick={save}>{editId ? "수정 저장" : "시험 추가"}</button>
          {(editId || form.reportId) && <button className="btn sm" onClick={() => { setEditId(null); setForm(EMPTY_EXAM); setRepId(""); }}>취소</button>}
        </div>
        {mx && <p className="sc-note">리포트 연결 · 객관식 {form.items.filter((i) => i.kind === "obj").length}문항({mx.obj}점) + 서술형 {form.items.filter((i) => i.kind === "subj").length}문항({mx.subj}점) = {mx.total}점</p>}
      </div>

      <Chips label="학교" items={schools.map((s) => ({ id: s, label: s }))} value={filter} onChange={setFilter} allLabel="전체" />
      {list.length > 0 && (
        <table className="ltable sc-table">
          <thead><tr><th>시험</th><th>문항</th><th className="num">만점</th><th>리포트 · 등록일</th><th></th></tr></thead>
          <tbody>
            {list.map((e) => {
              const m = examMax(e);
              return (
                <tr key={e.id}>
                  <td><b>{examLabel(e)}</b></td>
                  <td className="sc-dim">{e.items && e.items.length ? `${e.items.length}문항` : "점수만"}</td>
                  <td className="num">{m.total}</td>
                  <td>{e.reportId ? <span className="sc-ok">✔ 등록됨</span> : <span className="sc-dim">없음</span>}{e.createdStr && <span className="sc-dim"> · {e.createdStr}</span>}</td>
                  <td className="acts">
                    <button className="btn sm" onClick={() => { setEditId(e.id); setRepId(""); setForm({ ...EMPTY_EXAM, ...e }); }}>수정</button>
                    <button className="btn sm" onClick={() => remove(e)}>삭제</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {list.length === 0 && <p className="empty">등록된 시험이 없습니다.</p>}
    </div>
  );
}
