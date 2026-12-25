/* 점수기록 탭 — 왼쪽: 학교·학년 목록 / 오른쪽: 시험 시트 탭 + 점수 입력표·오답률
   학생 이름 클릭 → 지표 팝업(퇴원 처리) · 행 클릭 → 오른쪽 입력 패널 */
import React, { useEffect, useMemo, useState } from "react";
import "./score.css";
import {
  listStudents, saveStudent, addStudentsBulk, deleteStudent,
  listExams, saveExam, deleteExam, listAllScores, saveScore, deleteScore,
  applyStatsToReport, saveProof, getProof, deleteProof
} from "./scoreDb.js";
import { buildScore, examStats, examMax, examLabel, rankOf, num, r1, objModeOf, subjModeOf, subjWrongOf, subjLostOf, hasSubjItems } from "./calc.js";

const fmt = (x) => (x == null || x === "" ? "–" : String(x));
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, ".");
const ko = (a, b) => String(a || "").localeCompare(String(b || ""), "ko");
const gradeLabel = (g) => (g ? g + "학년" : "학년 미정");
const LAST_SCHOOLS = ["구산고"]; // 목록 맨 아래로 보낼 학교
const sheetLabel = (e) => `${e.year || ""} ${e.semester ? e.semester + "학기 " : ""}${e.round ? e.round + "차 " : ""}${e.subject || ""}`.replace(/\s+/g, " ").trim();

export default function ScoreTab({ onReportUpdated }) {
  const [students, setStudents] = useState(null);
  const [exams, setExams] = useState(null);
  const [scores, setScores] = useState(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(null);          // {school, grade} — 처음엔 선택 없음
  const [examId, setExamId] = useState("");
  const [view, setView] = useState("input");     // input | rate
  const [editId, setEditId] = useState(null);    // 입력 패널에 열린 학생
  const [popId, setPopId] = useState(null);      // 지표 팝업 학생
  const [modal, setModal] = useState(null);      // {kind:"student"|"studentEdit"|"exam"|"retired", ...}
  const [print, setPrint] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [rateSort, setRateSort] = useState("no");
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");

  const reload = async () => {
    try {
      const [s, e, sc] = await Promise.all([listStudents(), listExams(), listAllScores()]);
      setStudents(s); setExams(e); setScores(sc); setErr("");
    } catch (e) {
      setErr("불러오기 실패: " + e.message + " (로그인·Firestore 규칙을 확인하세요)");
      setStudents([]); setExams([]); setScores([]);
    }
  };
  const reloadScores = async () => { try { setScores(await listAllScores()); } catch (e) { alert("점수 불러오기 실패: " + e.message); } };
  useEffect(() => { reload(); }, []);
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };

  /* 인쇄 모드 */
  useEffect(() => {
    if (!print) return;
    const t = setTimeout(() => window.print(), 400);
    const back = () => setPrint(null);
    window.addEventListener("afterprint", back);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", back); };
  }, [print]);

  const loaded = students && exams && scores;
  const active = useMemo(() => (students || []).filter((s) => !s.retired), [students]);
  const retired = useMemo(() => (students || []).filter((s) => s.retired), [students]);
  /* 시험별 점수 (재원생 것만 — 퇴원생은 평균·석차·오답률에서 제외) */
  const byExam = useMemo(() => {
    const ids = new Set(active.map((s) => s.id));
    const m = {};
    (scores || []).forEach((sc) => { if (ids.has(sc.studentId)) (m[sc.examId] = m[sc.examId] || []).push(sc); });
    return m;
  }, [scores, active]);

  const rosterOf = (school, grade) => active.filter((s) => s.school === school && String(s.grade || "") === String(grade || ""));
  const doneOf = (ex) => {
    const ids = new Set(rosterOf(ex.school, ex.grade).map((s) => s.id));
    return (byExam[ex.id] || []).filter((sc) => ids.has(sc.studentId) && !sc.subjPending).length;
  };

  /* 왼쪽 목록: 학교(재원생 많은 순, 지정 학교는 맨 아래) › 학년 */
  const tree = useMemo(() => {
    if (!loaded) return [];
    const names = [...new Set([...active.map((s) => s.school), ...exams.map((e) => e.school)].filter(Boolean))];
    const cnt = (sc) => active.filter((s) => s.school === sc).length;
    names.sort((a, b) => (LAST_SCHOOLS.includes(a) - LAST_SCHOOLS.includes(b)) || cnt(b) - cnt(a) || ko(a, b));
    return names.map((school) => {
      const grades = [...new Set([
        ...active.filter((s) => s.school === school).map((s) => String(s.grade || "")),
        ...exams.filter((e) => e.school === school).map((e) => String(e.grade || ""))
      ])].sort();
      return {
        school, count: cnt(school),
        grades: grades.map((g) => {
          const roster = rosterOf(school, g);
          const ex = exams.filter((e) => e.school === school && String(e.grade || "") === g);
          const todo = roster.length ? ex.filter((e) => doneOf(e) < roster.length).length : 0;
          return { g, n: roster.length, exams: ex.length, todo };
        })
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, active, exams, byExam]);

  const ql = q.trim();
  const shownTree = ql ? tree.filter((t) => t.school.includes(ql) || active.some((s) => s.school === t.school && s.name.includes(ql))) : tree;
  const foundStudents = ql ? active.filter((s) => s.name.includes(ql)).slice(0, 8) : [];

  const gradeExams = sel ? (exams || []).filter((e) => e.school === sel.school && String(e.grade || "") === sel.grade) : [];
  const exam = gradeExams.find((e) => e.id === examId) || null;
  const pickGrade = (school, g) => {
    setSel({ school, grade: g }); setEditId(null); setView("input");
    const first = (exams || []).find((e) => e.school === school && String(e.grade || "") === g);
    setExamId(first ? first.id : "");
  };

  /* 인쇄 화면 */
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
  if (!loaded) return <div className="sc"><p className="empty">불러오는 중…</p></div>;

  /* ── 선택한 시험 ── */
  const exScores = exam ? (byExam[exam.id] || []) : [];
  const byStudent = Object.fromEntries(exScores.map((s) => [s.studentId, s]));
  /* 점수 높은 순 → 보류 → 미입력(이름순) */
  const rosterRaw = exam ? (showAll ? active : rosterOf(exam.school, exam.grade)) : [];
  const ordKey = (s) => { const sc = byStudent[s.id]; return !sc ? 2 : sc.subjPending ? 1 : 0; };
  const roster = [...rosterRaw].sort((a, b) => ordKey(a) - ordKey(b) || (ordKey(a) < 2 ? num(byStudent[b.id].total) - num(byStudent[a.id].total) : 0) || ko(a.name, b.name));
  const max = exam ? examMax(exam) : null;
  const done = exam ? roster.filter((s) => byStudent[s.id] && !byStudent[s.id].subjPending).length : 0;
  const pend = exam ? roster.filter((s) => byStudent[s.id] && byStudent[s.id].subjPending).length : 0;
  const st = exam ? examStats(exam, exScores) : null;
  const editStudent = active.find((s) => s.id === editId);
  const popStudent = (students || []).find((s) => s.id === popId);

  const applyToReport = async () => {
    if (!exam.reportId) return;
    if (!st.nItems) { alert("문항별 체크로 입력한 학생이 없어 오답률을 계산할 수 없습니다."); return; }
    try {
      const stats = { n: st.n, nItems: st.nItems, avg: st.avg, objAvg: st.objAvg, subjAvg: st.subjAvg, updatedAt: new Date().toISOString().slice(0, 10) };
      const data = await applyStatsToReport(exam.reportId, st.errorRate, stats);
      flash("리포트 1면에 반영했어요.");
      if (onReportUpdated) onReportUpdated(exam.reportId, data);
    } catch (e) { alert("반영 실패: " + e.message); }
  };
  const printExam = () => setPrint({ kind: "exam", exam, st, scores: exScores.map((x) => ({ ...x, _name: (active.find((u) => u.id === x.studentId) || {}).name || "" })) });

  /* 학부모 피드백 여부·메모 — 학생 문서에 시험별로 저장 (점수 입력 전에도 체크 가능) */
  const saveFeedback = async (s, patch) => {
    const v = { ...((s.feedback || {})[exam.id] || {}), ...patch };
    setStudents((arr) => arr.map((x) => (x.id === s.id ? { ...x, feedback: { ...(x.feedback || {}), [exam.id]: v } } : x)));
    try { await saveStudent(s.id, { feedback: { [exam.id]: v } }); }
    catch (e) { alert("저장 실패: " + e.message); }
  };
  /* 성적표 증빙 파일 */
  const uploadProof = async (s, file) => {
    if (!file) return;
    try {
      flash("올리는 중…");
      const { data, type } = await fileToDataUrl(file);
      await saveProof(exam.id, s.id, { name: file.name, type, data });
      await saveFeedback(s, { file: { name: file.name, at: today() } });
      flash(`${s.name} 성적표 저장됨`);
    } catch (e) {
      alert("성적표 업로드 실패: " + e.message + (/permission/i.test(e.message) ? "\n\nFirebase 규칙에 proofs 항목이 아직 없습니다. 받은 firestore.rules 내용으로 규칙을 다시 게시하세요." : ""));
    }
  };
  const viewProof = async (s) => {
    const w = window.open("", "_blank");
    try {
      const p = await getProof(exam.id, s.id);
      if (!p) { if (w) w.close(); alert("파일을 찾을 수 없습니다."); return; }
      const blob = await (await fetch(p.data)).blob();
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else window.location.href = url;
    } catch (e) { if (w) w.close(); alert("열기 실패: " + e.message); }
  };
  const removeProof = async (s) => {
    if (!window.confirm(`${s.name} 학생의 성적표 파일을 삭제할까요?`)) return;
    try { await deleteProof(exam.id, s.id); await saveFeedback(s, { file: null }); }
    catch (e) { alert("삭제 실패: " + e.message); }
  };
  /* 시험별 메모(학교 평균·등급컷 등) — 시험 문서에 저장 */
  const saveExamMemo = async (memo) => {
    setExams((arr) => arr.map((x) => (x.id === exam.id ? { ...x, memo } : x)));
    try { await saveExam(exam.id, { memo }); flash("시험 메모 저장됨"); }
    catch (e) { alert("메모 저장 실패: " + e.message); }
  };
  const retire = async (s) => {
    if (!window.confirm(`${s.name} 학생을 퇴원 처리할까요?\n점수 기록은 보존되고, 명단·원내 평균·석차에서만 빠집니다.`)) return;
    await saveStudent(s.id, { retired: true, retiredAt: today() });
    setPopId(null); setEditId(null);
    await reload(); flash(`${s.name} 퇴원 처리 — 왼쪽 아래 「퇴원 학생」에서 복원 가능`);
  };
  const restore = async (s) => { await saveStudent(s.id, { retired: false, retiredAt: "" }); await reload(); flash(`${s.name} 복원됨`); };
  const purge = async (s) => {
    if (!window.confirm(`${s.name} 학생과 이 학생의 점수 기록을 완전히 삭제할까요? 되돌릴 수 없습니다.`)) return;
    await deleteStudent(s.id); await reload();
  };

  const rateRows = st ? [...st.rows] : [];
  if (rateSort === "rate") rateRows.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));

  return (
    <div className="sc sc-layout">
      {/* ── 왼쪽: 학교 · 학년 ── */}
      <aside className="sc-side no-print">
        <div className="sc-side-head">
          <h2>학교 · 학년</h2>
          <input className="sc-search" placeholder="학교·학생 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          {foundStudents.length > 0 && (
            <div className="sc-found">
              {foundStudents.map((s) => (
                <button key={s.id} className="sc-chip" onClick={() => { pickGrade(s.school, String(s.grade || "")); setPopId(s.id); }}>{s.name} <span className="sc-dim">{s.school}{s.grade}</span></button>
              ))}
            </div>
          )}
        </div>
        <div className="sc-tree">
          {shownTree.length === 0 && <p className="sc-dim sc-pad">등록된 학교가 없습니다. 아래에서 학생·시험을 등록하세요.</p>}
          {shownTree.map((t) => (
            <div className="sc-school" key={t.school}>
              <div className="sc-sh">{t.school}<span className="cnt">학생 {t.count}명</span></div>
              {t.grades.map((g) => (
                <button key={g.g} className={"sc-gbtn" + (sel && sel.school === t.school && sel.grade === g.g ? " on" : "")} onClick={() => pickGrade(t.school, g.g)}>
                  {gradeLabel(g.g)}
                  {g.todo > 0 && <span className="todo">미완료 {g.todo}</span>}
                  <span className="n">{g.n}명 · 시험 {g.exams}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="sc-side-foot">
          <button className="btn sm" onClick={() => setModal({ kind: "exam" })}>＋ 시험 등록</button>
          <button className="btn sm" onClick={() => setModal({ kind: "student" })}>＋ 학생 등록</button>
          <button className="btn sm sc-retlink" onClick={() => setModal({ kind: "retired" })}>퇴원 학생 {retired.length}명 보기</button>
        </div>
      </aside>

      {/* ── 오른쪽 ── */}
      <main className="sc-main">
        {err && <p className="err">⚠ {err}</p>}
        {!sel && <p className="sc-blank">왼쪽에서 학교 · 학년을 선택하면 시험 목록이 여기 뜹니다.</p>}

        {sel && (
          <>
            <div className="sc-sheets">
              {gradeExams.map((e) => (
                <button key={e.id} className={"sc-sheet" + (e.id === examId ? " on" : "")} onClick={() => { setExamId(e.id); setEditId(null); }}>
                  <span className={"ok" + (e.reportId ? "" : " no")}>{e.reportId ? "✔" : "–"}</span>
                  {sheetLabel(e)}
                  <span className="sp">{doneOf(e)}/{rosterOf(e.school, e.grade).length}</span>
                </button>
              ))}
              <button className="sc-sheet add" onClick={() => setModal({ kind: "exam" })}>＋ 시험</button>
            </div>

            {!exam && <p className="sc-blank">{sel.school} {gradeLabel(sel.grade)}에 등록된 시험이 없습니다. 리포트를 저장하면 자동으로 생기고, 리포트 없는 시험은 「＋ 시험」으로 추가합니다.</p>}

            {exam && (
              <>
                <div className="sc-head">
                  <div>
                    <h1>{exam.school} {gradeLabel(String(exam.grade || ""))} · {sheetLabel(exam)}</h1>
                    <div className="meta">
                      {exam.reportId ? <span className="sc-pill">✔ 리포트 연결</span> : <span className="sc-pill off">리포트 없음</span>}
                      <span>만점 {max.total} (객관식 {max.obj} · 서술형 {max.subj})</span>
                      <span className="sc-prog">입력 <span className="bar"><i style={{ width: (roster.length ? (done / roster.length) * 100 : 0) + "%" }} /></span> <b>{done}</b>/{roster.length}명{pend > 0 && <span className="sc-dim"> (보류 {pend})</span>}</span>
                      {exam.createdStr && <span className="sc-dim">등록 {exam.createdStr}</span>}
                    </div>
                  </div>
                  <div className="acts">
                    {exam.reportId && <button className="btn sm" onClick={applyToReport}>리포트 1면에 오답률 반영</button>}
                    <button className="btn sm" disabled={!st.n} onClick={printExam}>통계 인쇄 / PDF</button>
                    <button className="btn sm sc-ghost" onClick={() => setModal({ kind: "exam", exam })}>시험 수정</button>
                  </div>
                </div>

                <ExamMemo key={exam.id} value={exam.memo || ""} onSave={saveExamMemo} />

                <div className="sc-seg sc-viewseg">
                  <button className={"sc-seg-btn" + (view === "input" ? " on" : "")} onClick={() => setView("input")}>점수 입력</button>
                  <button className={"sc-seg-btn" + (view === "rate" ? " on" : "")} onClick={() => setView("rate")}>오답률</button>
                </div>

                {view === "input" && (
                  <section className="sc-card">
                    <div className="sc-toolbar">
                      <span className="sc-dim">점수 높은 순 · 점수에 커서를 올리면 틀린 문항 · 🔍 학생 지표</span>
                      <span className="spacer" />
                      <label className="sc-check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> 다른 학교·학년도 보기</label>
                    </div>
                    {roster.length === 0 && <p className="sc-blank">{exam.school} {gradeLabel(String(exam.grade || ""))} 학생이 없습니다. <button className="btn sm" onClick={() => setModal({ kind: "student" })}>＋ 학생 등록</button></p>}
                    {roster.length > 0 && (
                      <table className="sc-tbl">
                        <thead>
                          <tr><th>학생</th><th className="ck">완료</th><th className="num">객관식 <span className="sc-dim">/{max.obj}</span></th><th className="num">서술형 <span className="sc-dim">/{max.subj}</span></th><th className="num">총점</th><th className="lv">최종 등급</th><th></th><th>학부모 피드백 <span className="sc-dim">체크 · 메모</span></th><th>성적표</th></tr>
                        </thead>
                        <tbody>
                          {roster.map((s) => {
                            const sc = byStudent[s.id];
                            const t = sc ? tipsOf(sc, exam) : null;
                            return (
                              <tr key={s.id} className={editId === s.id ? "sel" : ""}>
                                <td className="nm"><span className="sc-nm">{s.name}</span><button className="sc-zoom" title="학생 지표 보기" onClick={() => setPopId(s.id)}>🔍</button>{showAll && <span className="sc-dim"> {s.school}{s.grade}</span>}</td>
                                <td className="ck">{sc ? (sc.subjPending ? <span className="pend">보류</span> : <span className="yes">✔</span>) : ""}</td>
                                <td className="num">{sc && <Tip tip={t.obj}>{sc.mode === "total" ? <span className="sc-dim">–</span> : fmt(sc.obj)}</Tip>}</td>
                                <td className="num">{sc && <Tip tip={t.subj}>{sc.mode === "total" ? <span className="sc-dim">–</span> : sc.subjPending ? <span className="sc-dim">보류</span> : fmt(sc.subj)}</Tip>}</td>
                                <td className="num tot">{sc && <Tip tip={t.obj === t.subj ? t.obj : "객관식 — " + t.obj + "\n서술형 — " + t.subj}><b>{fmt(sc.total)}</b></Tip>}</td>
                                <td className="lv"><LevelCell key={exam.id + s.id} value={((s.feedback || {})[exam.id] || {}).level || ""} onSave={(level) => saveFeedback(s, { level })} /></td>
                                <td className="acts"><button className={"btn sm" + (sc && !sc.subjPending ? "" : " primary")} onClick={() => setEditId(s.id)}>{sc ? (sc.subjPending ? "서술형 입력" : "수정") : "입력"}</button></td>
                                <td className="fb"><FeedbackCell key={exam.id + s.id} value={(s.feedback || {})[exam.id]} onSave={(v) => saveFeedback(s, v)} /></td>
                                <td className="pf"><ProofCell file={((s.feedback || {})[exam.id] || {}).file} onUpload={(f) => uploadProof(s, f)} onView={() => viewProof(s)} onRemove={() => removeProof(s)} /></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </section>
                )}

                {view === "rate" && (
                  <section className="sc-card">
                    <div className="sc-stats">
                      <Stat k="점수 입력" v={`${st.n}명${st.pending ? ` (+보류 ${st.pending})` : ""}`} />
                      <Stat k="평균" v={fmt(st.avg)} />
                      <Stat k="객관식 평균" v={fmt(st.objAvg)} />
                      <Stat k="서술형 평균" v={fmt(st.subjAvg)} />
                      <Stat k="최고" v={fmt(st.max)} />
                      <Stat k="최저" v={fmt(st.min)} />
                    </div>
                    <RankTable roster={roster} byStudent={byStudent} avg={st.avg} />
                    {!(exam.items && exam.items.length) && <p className="sc-blank">리포트와 연결되지 않은 시험이라 문항별 오답률은 없습니다.</p>}
                    {exam.items && exam.items.length > 0 && (
                      <>
                        <OxMatrix exam={exam} roster={roster} byStudent={byStudent} onPick={(id) => setEditId(id)} />
                        <div className="sc-toolbar">
                          <span className="sc-dim">객관식: 문항별 체크 {st.nItems}명 기준 · 서술형: 문항별 입력 {st.nItemsSubj}명 기준</span>
                          <span className="spacer" />
                          <div className="sc-seg">
                            <button className={"sc-seg-btn" + (rateSort === "no" ? " on" : "")} onClick={() => setRateSort("no")}>번호순</button>
                            <button className={"sc-seg-btn" + (rateSort === "rate" ? " on" : "")} onClick={() => setRateSort("rate")}>오답률 높은 순</button>
                          </div>
                        </div>
                        <RateTable rows={rateRows} nItems={st.nItems} />
                      </>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>

      {msg && <div className="sc-toast no-print">{msg}</div>}

      {/* ── 입력 패널(오른쪽 드로어) ── */}
      {(editStudent && exam) && <div className="scrim no-print" onClick={() => setEditId(null)} />}
      <aside className={"drawer no-print" + (editStudent && exam ? " open" : "")}>
        {editStudent && exam && (
          <ScoreEditor key={exam.id + editStudent.id} exam={exam} student={editStudent} existing={byStudent[editStudent.id]}
            onSaved={async () => { await reloadScores(); setEditId(null); }} onCancel={() => setEditId(null)} />
        )}
      </aside>

      {/* ── 학생 지표 팝업 ── */}
      {popStudent && (
        <StudentPopup student={popStudent} exams={exams} byExam={byExam}
          onClose={() => setPopId(null)}
          onPrint={(rows, weak) => { setPopId(null); setPrint({ kind: "student", student: popStudent, rows, weak }); }}
          onEdit={() => { setPopId(null); setModal({ kind: "studentEdit", student: popStudent }); }}
          onRetire={() => retire(popStudent)} />
      )}

      {/* ── 등록·수정·퇴원 팝업 ── */}
      {modal && modal.kind === "student" && <StudentAddModal sel={sel} onClose={() => setModal(null)} onDone={async () => { setModal(null); await reload(); }} />}
      {modal && modal.kind === "studentEdit" && <StudentEditModal student={modal.student} onClose={() => setModal(null)} onDone={async () => { setModal(null); await reload(); }} />}
      {modal && modal.kind === "exam" && <ExamModal exam={modal.exam} sel={sel} onClose={() => setModal(null)}
        onDone={async (id) => { setModal(null); await reload(); if (id) setExamId(id); }} />}
      {modal && modal.kind === "retired" && (
        <Modal title="퇴원 학생" sub="점수 기록은 보존 · 명단·원내 평균·석차에서만 제외" onClose={() => setModal(null)}>
          {retired.length === 0 && <p className="sc-dim">퇴원 학생이 없습니다.</p>}
          {retired.length > 0 && (
            <table className="sc-tbl sc-plain"><tbody>
              {retired.map((s) => (
                <tr key={s.id}>
                  <td><b>{s.name}</b></td>
                  <td className="sc-dim">{s.school} {gradeLabel(String(s.grade || ""))}{s.retiredAt ? " · " + s.retiredAt + " 퇴원" : ""}</td>
                  <td className="acts"><button className="btn sm primary" onClick={() => restore(s)}>복원</button> <button className="btn sm sc-ghost" onClick={() => purge(s)}>완전 삭제</button></td>
                </tr>
              ))}
            </tbody></table>
          )}
        </Modal>
      )}
    </div>
  );
}

/* ───────── 표 셀 ───────── */
/* 학생별 정오표 — 문항별로 입력한 학생만. 객관식 틀림 ✕, 서술형은 감점 점수 */
function OxMatrix({ exam, roster, byStudent, onPick }) {
  const items = exam.items || [];
  const rows = roster.map((s) => ({ s, sc: byStudent[s.id] })).filter((r) => r.sc && r.sc.mode !== "total" && (objModeOf(r.sc) === "items" || hasSubjItems(r.sc)));
  if (!rows.length) return null;
  return (
    <>
      <p className="sc-label sc-ox-title">학생별 정오표 <span className="sc-dim">✕ 틀림 · 서술형은 감점(모르면 ✕) · 점 찍힌 칸은 메모(커서 올리면 보임)</span></p>
      <div className="sc-ox-wrap">
        <table className="sc-tbl sc-ox">
          <thead><tr><th>학생</th>{items.map((it) => <th key={it.key} className={it.kind === "subj" ? "sj" : ""}>{it.key}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ s, sc }) => {
              const oi = objModeOf(sc) === "items", si = hasSubjItems(sc);
              const wk = si ? subjWrongOf(sc, exam) : [];
              return (
                <tr key={s.id}>
                  <td><button className="sc-name" onClick={() => onPick(s.id)}>{s.name}</button></td>
                  {items.map((it) => {
                    if (it.kind === "obj") return <td key={it.key} className={oi && (sc.objWrong || []).includes(it.key) ? "x" : ""}>{oi ? ((sc.objWrong || []).includes(it.key) ? "✕" : "") : "·"}</td>;
                    if (!si) return <td key={it.key} className="sj">·</td>;
                    const d = subjLostOf(sc, it, wk);
                    const memo = (sc.subjMemo || {})[it.key];
                    return <td key={it.key} title={memo || undefined} className={"sj" + (d !== 0 ? " m" : "") + (memo ? " memo" : "")}>{d == null ? "✕" : d > 0 ? "-" + d : ""}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* 점수 칸에 커서를 올렸을 때 뜨는 설명 */
function tipsOf(sc, exam) {
  if (sc.mode === "total") { const t = "총점만 입력 (오답 정보 없음)"; return { obj: t, subj: t }; }
  let obj = "점수만 입력 (오답 정보 없음)", subj = "점수만 입력 (오답 정보 없음)";
  if (objModeOf(sc) === "items") { const w = sc.objWrong || []; obj = w.length ? "틀린 문항: " + w.join(", ") : "전부 정답"; }
  if (hasSubjItems(sc)) {
    const wk = subjWrongOf(sc, exam), memo = sc.subjMemo || {};
    const parts = (exam.items || []).filter((it) => it.kind === "subj" && (wk.includes(it.key) || memo[it.key])).map((it) => {
      const d = subjLostOf(sc, it, wk);
      return it.key + (d == null ? " 틀림(감점 모름)" : d > 0 ? " -" + d : "") + (memo[it.key] ? " : " + memo[it.key] : "");
    });
    subj = (wk.length ? "" : "전부 만점\n") + parts.join("\n");
    subj = subj.trim() || "전부 만점";
    if (sc.subjPending) subj += "\n(서술형 점수 모름 · 보류)";
  } else if (sc.subjPending) subj = "채점 전 (보류)";
  return { obj, subj };
}
function Tip({ tip, children }) {
  return <span className="sc-tip">{children}<span className="tipbox">{tip}</span></span>;
}

function ExamMemo({ value, onSave }) {
  const [v, setV] = useState(value);
  const lines = Math.min(6, Math.max(1, v.split("\n").length));
  return (
    <div className="sc-exmemo">
      <span className="k">시험 메모</span>
      <textarea rows={lines} value={v} placeholder="학교 평균 · 등급컷 등 (예: 학교 평균 62.3 / 1등급컷 91 / 2등급컷 80) — 줄바꿈 가능, 칸 밖을 누르면 저장"
        onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onSave(v); }} />
    </div>
  );
}

function FeedbackCell({ value, onSave }) {
  const v = value || {};
  const [memo, setMemo] = useState(v.memo || "");
  const done = !!v.done;
  return (
    <span className={"sc-fb" + (done ? " done" : "")}>
      <input type="checkbox" checked={done} title="학부모 피드백 완료" onChange={(e) => onSave({ done: e.target.checked, memo, date: e.target.checked ? today() : "" })} />
      <input className="memo" placeholder="메모" title={memo} value={memo} onChange={(e) => setMemo(e.target.value)}
        onBlur={() => { if (memo !== (v.memo || "")) onSave({ done, memo, date: v.date || "" }); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); }} />
      {done && v.date && <span className="d">{v.date.slice(5)}</span>}
    </span>
  );
}

/* 원내 석차 (오답률 탭) */
function RankTable({ roster, byStudent, avg }) {
  const done = roster.map((s) => ({ s, sc: byStudent[s.id] })).filter((r) => r.sc && !r.sc.subjPending && r.sc.total != null);
  if (!done.length) return null;
  const all = done.map((r) => r.sc);
  return (
    <>
      <p className="sc-label sc-ox-title">원내 석차 <span className="sc-dim">원내 평균 {fmt(avg)} · {done.length}명</span></p>
      <div className="sc-rank">
        {done.map(({ s, sc }) => {
          const d = avg != null ? r1(num(sc.total) - avg) : null;
          return (
            <div key={s.id} className="sc-rank-i">
              <span className="r">{rankOf(sc.total, all)}</span><b>{s.name}</b><span className="t">{fmt(sc.total)}</span>
              <span className={"d " + (d > 0 ? "sc-up" : d < 0 ? "sc-down" : "")}>{d == null ? "" : (d > 0 ? "+" : "") + d}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}
function LevelCell({ value, onSave }) {
  const [v, setV] = useState(value);
  return <input className="sc-lv" value={v} placeholder="–" maxLength={6} onChange={(e) => setV(e.target.value)}
    onBlur={() => { if (v.trim() !== value) onSave(v.trim()); }} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); }} />;
}
function ProofCell({ file, onUpload, onView, onRemove }) {
  if (file) return (
    <span className="sc-pf">
      <button className="sc-pf-view" title={`${file.name} · ${file.at || ""} 업로드`} onClick={onView}>📎 보기</button>
      <button className="sc-pf-x" title="파일 삭제" onClick={onRemove}>✕</button>
    </span>
  );
  return (
    <label className="sc-pf-add" title="성적표 사진(png·jpg) 또는 PDF">
      ＋ 업로드
      <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; onUpload(f); }} />
    </label>
  );
}
/* 파일 → dataURL. 사진은 자동으로 줄여서(긴 변 1800px, JPEG) 저장, PDF는 원본 그대로(용량 제한) */
const PROOF_MAX = 1000000;
async function fileToDataUrl(file) {
  const read = () => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("파일을 읽지 못했습니다.")); r.readAsDataURL(file); });
  if (file.type === "application/pdf") {
    const data = await read();
    if (data.length > PROOF_MAX) throw new Error("PDF가 너무 큽니다 (약 700KB까지). 성적표를 사진(png·jpg)으로 올리면 자동으로 줄여서 저장됩니다.");
    return { data, type: file.type };
  }
  if (!file.type.startsWith("image/")) throw new Error("사진(png·jpg) 또는 PDF만 올릴 수 있습니다.");
  const src = await read();
  const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error("이미지를 열지 못했습니다.")); im.src = src; });
  let side = 1800, q = 0.82, data = "";
  for (let k = 0; k < 6; k++) {
    const sc = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    data = c.toDataURL("image/jpeg", q);
    if (data.length <= PROOF_MAX) return { data, type: "image/jpeg" };
    side = Math.round(side * 0.82); q -= 0.07;
  }
  throw new Error("사진 용량을 줄이지 못했습니다. 더 작은 사진으로 올려주세요.");
}

/* ───────── 팝업 틀 ───────── */
function Modal({ title, sub, wide, head, children, onClose, foot }) {
  return (
    <>
      <div className="scrim no-print" onClick={onClose} />
      <div className={"sc-modal no-print" + (wide ? " wide" : "")}>
        <div className="m-head"><h3>{title}</h3>{sub && <span className="sub">{sub}</span>}<span className="spacer" />{head}<button className="btn sm sc-ghost" onClick={onClose}>✕</button></div>
        <div className="m-body">{children}</div>
        {foot && <div className="m-foot">{foot}</div>}
      </div>
    </>
  );
}

/* ───────── 학생 지표 팝업 ───────── */
function StudentPopup({ student, exams, byExam, onClose, onPrint, onEdit, onRetire }) {
  const rows = useMemo(() => {
    const out = [];
    exams.forEach((ex) => {
      const all = byExam[ex.id] || [];
      const sc = all.find((s) => s.studentId === student.id);
      if (!sc) return;
      const st = examStats(ex, all);
      out.push({ exam: ex, sc, st, rank: rankOf(sc.total, all.filter((s) => !s.subjPending)), n: st.n, max: examMax(ex) });
    });
    out.sort((a, b) =>
      (Number(a.exam.year) || 0) - (Number(b.exam.year) || 0) ||
      (Number(a.exam.semester) || 0) - (Number(b.exam.semester) || 0) ||
      (Number(a.exam.round) || 0) - (Number(b.exam.round) || 0) || ko(subjOf(a.exam), subjOf(b.exam)));
    return out;
  }, [student.id, exams, byExam]);
  const weak = useMemo(() => weakTypes(rows), [rows]);
  const fin = rows.filter((r) => !r.sc.subjPending && r.sc.total != null);
  const last = fin[fin.length - 1];
  const avgMe = fin.length ? r1(fin.reduce((s, r) => s + num(r.sc.total), 0) / fin.length) : null;
  const diffs = fin.filter((r) => r.st.avg != null).map((r) => num(r.sc.total) - r.st.avg);
  const avgDiff = diffs.length ? r1(diffs.reduce((s, x) => s + x, 0) / diffs.length) : null;
  return (
    <Modal wide title={student.name} sub={`${student.school} ${gradeLabel(String(student.grade || ""))} · 시험 ${rows.length}회`} onClose={onClose}
      head={<>
        <button className="btn sm" disabled={!rows.length} onClick={() => onPrint(rows, weak)}>인쇄 / PDF</button>
        <button className="btn sm sc-ghost" onClick={onEdit}>수정</button>
        {!student.retired && <button className="btn sm sc-warn" onClick={onRetire}>퇴원 처리</button>}
      </>}>
      {rows.length === 0 && <p className="sc-blank">{student.name} 학생의 점수 기록이 없습니다.</p>}
      {rows.length > 0 && (
        <>
          <TrendChart rows={rows} />
          <StudentTable rows={rows} />
          {weak.length > 0 && <WeakTable weak={weak} />}
        </>
      )}
    </Modal>
  );
}

/* ───────── 학생 등록 / 수정 ───────── */
function StudentAddModal({ sel, onClose, onDone }) {
  const [school, setSchool] = useState(sel ? sel.school : "");
  const [grade, setGrade] = useState(sel ? sel.grade : "");
  const [memo, setMemo] = useState("");
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const list = names.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (!school.trim() || !String(grade).trim()) { alert("학교와 학년을 적어주세요."); return; }
    if (!list.length) { alert("이름을 한 명 이상 적어주세요."); return; }
    setBusy(true);
    try { await addStudentsBulk(list.map((name) => ({ name, school: school.trim(), grade: String(grade).trim(), memo }))); await onDone(); }
    catch (e) { alert("등록 실패: " + e.message); setBusy(false); }
  };
  return (
    <Modal title="학생 등록" onClose={onClose}
      foot={<><button className="btn sm" onClick={onClose}>취소</button><button className="btn sm primary" disabled={busy} onClick={save}>추가</button></>}>
      <div className="sc-frow">
        <label className="w2"><span>학교</span><input placeholder="예: 대청고" value={school} onChange={(e) => setSchool(e.target.value)} /></label>
        <label><span>학년</span><input placeholder="예: 1" value={grade} onChange={(e) => setGrade(e.target.value)} /></label>
        <label><span>메모</span><input value={memo} onChange={(e) => setMemo(e.target.value)} /></label>
      </div>
      <p className="sc-dim sc-tiny">이름 — 여러 명이면 줄바꿈이나 쉼표로 구분</p>
      <textarea className="sc-area" placeholder="김나윤, 김민경, 백채은 …" value={names} onChange={(e) => setNames(e.target.value)} />
    </Modal>
  );
}
function StudentEditModal({ student, onClose, onDone }) {
  const [f, setF] = useState({ name: student.name || "", school: student.school || "", grade: String(student.grade || ""), memo: student.memo || "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.name.trim() || !f.school.trim()) { alert("이름과 학교를 적어주세요."); return; }
    await saveStudent(student.id, { name: f.name.trim(), school: f.school.trim(), grade: f.grade.trim(), memo: f.memo });
    await onDone();
  };
  return (
    <Modal title="학생 정보 수정" onClose={onClose}
      foot={<><button className="btn sm" onClick={onClose}>취소</button><button className="btn sm primary" onClick={save}>저장</button></>}>
      <div className="sc-frow">
        <label><span>이름</span><input placeholder="이름" value={f.name} onChange={set("name")}/></label>
        <label><span>학교</span><input placeholder="학교" value={f.school} onChange={set("school")}/></label>
        <label><span>학년</span><input placeholder="학년" value={f.grade} onChange={set("grade")}/></label>
        <label><span>메모</span><input placeholder="메모" value={f.memo} onChange={set("memo")}/></label>
      </div>
    </Modal>
  );
}

/* ───────── 시험 등록 / 수정 ───────── */
function ExamModal({ exam, sel, onClose, onDone }) {
  const linked = !!(exam && exam.items && exam.items.length);
  const [f, setF] = useState(exam ? {
    year: exam.year || "", school: exam.school || "", grade: String(exam.grade || ""), semester: exam.semester || "", round: exam.round || "",
    subject: exam.subject || "", objMax: exam.objMax ?? "", subjMax: exam.subjMax ?? ""
  } : { year: String(new Date().getFullYear()), school: sel ? sel.school : "", grade: sel ? sel.grade : "", semester: "", round: "", subject: "", objMax: "", subjMax: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.school || !f.year || !f.semester || !f.round) { alert("년도·학교·학기·차수는 꼭 적어주세요."); return; }
    const v = { year: String(f.year).trim(), school: String(f.school).trim(), grade: String(f.grade).trim(), semester: String(f.semester).trim(), round: String(f.round).trim(), subject: String(f.subject).trim() };
    if (!linked) { v.objMax = num(f.objMax); v.subjMax = num(f.subjMax); if (!exam) { v.reportId = ""; v.items = []; } }
    try { const id = await saveExam(exam ? exam.id : null, v); await onDone(id); }
    catch (e) { alert("저장 실패: " + e.message); }
  };
  const remove = async () => {
    if (!window.confirm(`${examLabel(exam)} 시험과 이 시험의 점수 기록을 모두 삭제할까요? (리포트는 지워지지 않습니다)`)) return;
    await deleteExam(exam.id); await onDone("");
  };
  return (
    <Modal title={exam ? "시험 수정" : "시험 등록"} onClose={onClose}
      foot={<>{exam && <button className="btn sm sc-warn" onClick={remove}>시험 삭제</button>}<span className="spacer" /><button className="btn sm" onClick={onClose}>취소</button><button className="btn sm primary" onClick={save}>{exam ? "저장" : "추가"}</button></>}>
      <div className="sc-frow">
        <label><span>년도</span><input placeholder="년도" value={f.year} onChange={set("year")}/></label>
        <label><span>학교</span><input placeholder="학교" value={f.school} onChange={set("school")}/></label>
        <label><span>학년</span><input placeholder="학년" value={f.grade} onChange={set("grade")}/></label>
        <label><span>학기</span><input placeholder="학기" value={f.semester} onChange={set("semester")}/></label>
      </div>
      <div className="sc-frow">
        <label><span>차수</span><input placeholder="차수" value={f.round} onChange={set("round")}/></label>
        <label className={linked ? "w3" : ""}><span>과목</span><input placeholder="과목 (예: 공통영어2)" value={f.subject} onChange={set("subject")}/></label>
        {!linked && <label><span>객관식 만점</span><input placeholder="객관식 만점" value={f.objMax} onChange={set("objMax")}/></label>}
        {!linked && <label><span>서술형 만점</span><input placeholder="서술형 만점" value={f.subjMax} onChange={set("subjMax")}/></label>}
      </div>
      <p className="sc-dim sc-tiny">{linked ? "리포트와 연결된 시험 — 문항·배점은 리포트에서 자동으로 가져옵니다." : "리포트를 저장하면 그 시험은 자동으로 생깁니다. 이 칸은 리포트 없이 점수만 기록할 시험을 만들 때만."}</p>
    </Modal>
  );
}

function ScoreEditor({ exam, student, existing, onSaved, onCancel }) {
  const hasItems = exam.items && exam.items.length > 0;
  const ex = existing || {};
  const [isTotal, setIsTotal] = useState(ex.mode === "total");
  const [objMode, setObjMode] = useState(existing ? (objModeOf(ex) === "score" ? "score" : "items") : hasItems ? "items" : "score");
  const [subjMode, setSubjMode] = useState(existing ? (hasSubjItems(ex) ? "items" : ["pending", "score", "items"].includes(subjModeOf(ex)) ? subjModeOf(ex) : "items") : hasItems ? "items" : "score");
  const wrong0 = existing && hasSubjItems(ex) ? subjWrongOf(ex, exam) : [];
  const [subjWrong, setSubjWrong] = useState(wrong0);
  const [subjMemo, setSubjMemo] = useState(ex.subjMemo ? { ...ex.subjMemo } : {});
  const [objWrong, setObjWrong] = useState(ex.objWrong || []);
  const [subjEarned, setSubjEarned] = useState(() => Object.fromEntries(Object.entries(ex.subjEarned || {}).filter(([k]) => wrong0.includes(k))));
  const [obj, setObj] = useState(ex.obj != null ? ex.obj : "");
  const [subj, setSubj] = useState(ex.subj != null && !ex.subjPending ? ex.subj : "");
  const [total, setTotal] = useState(ex.total != null ? ex.total : "");
  const [busy, setBusy] = useState(false);

  const objItems = (exam.items || []).filter((i) => i.kind === "obj");
  const subjItems = (exam.items || []).filter((i) => i.kind === "subj");
  const preview = buildScore(exam, isTotal ? "total" : "mixed", { objMode, subjMode, objWrong, subjEarned, subjWrong, subjMemo, obj, subj, total });

  const toggle = (k) => setObjWrong((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k]));
  const setEarn = (k, v) => setSubjEarned((m) => ({ ...m, [k]: v }));
  const toggleSubj = (k) => {
    if (subjWrong.includes(k)) { setSubjWrong((w) => w.filter((x) => x !== k)); setEarn(k, ""); }
    else setSubjWrong((w) => [...w, k]);
  };
  const unknownLost = subjMode === "items" && subjWrong.some((k) => subjEarned[k] == null || subjEarned[k] === "");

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
                <p className="sc-hint">틀린 문항을 누르세요 · 받은 점수는 알 때만 (모르면 비워둠) · 메모는 자유</p>
                <div className="sc-subj2">
                  {subjItems.map((it) => {
                    const w = subjWrong.includes(it.key);
                    return (
                      <div key={it.key} className={"sc-s2" + (w ? " wrong" : "")}>
                        <button className="sc-s2-key" onClick={() => toggleSubj(it.key)} title={`${it.type} · ${it.pts}점`}><b>{it.key}</b><small>{it.pts}점</small></button>
                        <span className="sc-s2-earn">
                          <input type="number" step="0.1" min="0" max={it.pts} disabled={!w} value={w ? (subjEarned[it.key] ?? "") : ""} placeholder={w ? "모름" : "만점"} onChange={(e) => setEarn(it.key, e.target.value)} />
                          <span className="sc-dim">/ {it.pts}</span>
                        </span>
                        <input className="sc-s2-memo" placeholder="메모 (예: 시제 실수, 철자)" value={subjMemo[it.key] || ""} onChange={(e) => setSubjMemo((m) => ({ ...m, [it.key]: e.target.value }))} />
                      </div>
                    );
                  })}
                </div>
                {unknownLost && (
                  <div className="panel-row sc-s2-total">
                    <label className="sc-field">서술형 점수 <input type="number" step="0.1" value={subj} onChange={(e) => setSubj(e.target.value)} /></label>
                    <span className="sc-dim">감점을 모르는 문항이 있어 합계를 직접 입력 · 이것도 모르면 비워두세요 (보류로 저장, 체크·메모는 남음)</span>
                  </div>
                )}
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
          {!isTotal && <>객관식 <b>{preview.obj}</b> · 서술형 <b>{preview.subjPending ? "보류" : preview.subj}</b> · </>}
          {!isTotal && preview.subjPending ? "객관식 합계" : "총점"} <b className="sc-total">{preview.total}</b>
        </span>
        <span className="spacer" />
        {existing && <button className="btn sm" onClick={remove}>삭제</button>}
        <button className="btn sm" onClick={onCancel}>취소</button>
        <button className="btn sm primary" disabled={busy} onClick={save}>저장</button>
      </div>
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

function weakTypes(rows) {
  const m = {};
  (rows || []).forEach(({ exam, sc }) => {
    if (sc.mode !== "items") return;
    (exam.items || []).forEach((it) => {
      const t = (it.type || "기타").trim();
      if (!m[t]) m[t] = { type: t, wrong: 0, total: 0 };
      m[t].total++;
      const wrong = it.kind === "obj" ? (sc.objWrong || []).includes(it.key) : subjWrongOf(sc, exam).includes(it.key);
      if (wrong) m[t].wrong++;
    });
  });
  return Object.values(m).filter((x) => x.wrong > 0).sort((a, b) => b.wrong - a.wrong || b.wrong / b.total - a.wrong / a.total).slice(0, 6);
}


function StudentTable({ rows, compact }) {
  const multi = isMultiSubject(rows);
  /* 직전 시험(외고처럼 과목이 나뉘면 같은 과목의 직전 시험) 대비 점수 변화 */
  const prevOf = (idx) => {
    for (let k = idx - 1; k >= 0; k--) {
      const p = rows[k];
      if (p.sc.total == null || p.sc.subjPending) continue;
      if (!multi || subjOf(p.exam) === subjOf(rows[idx].exam)) return p;
    }
    return null;
  };
  return (
    <table className={"ltable sc-table" + (compact ? " sc-compact" : "")}>
      <thead>
        <tr><th>회차</th><th>과목</th><th className="num">객관식</th><th className="num">서술형</th><th className="num">총점</th><th className="num">직전 시험 대비</th></tr>
      </thead>
      <tbody>
        {rows.map(({ exam, sc, max }, idx) => {
          const prev = sc.total != null && !sc.subjPending ? prevOf(idx) : null;
          const diff = prev ? r1(num(sc.total) - num(prev.sc.total)) : null;
          return (
            <tr key={exam.id}>
              <td>{exam.year} {exam.semester}학기 {exam.round}차</td>
              <td><b>{subjLabel(exam)}</b></td>
              <td className="num">{sc.obj != null ? `${sc.obj}/${max.obj}` : "–"}</td>
              <td className="num">{sc.subj != null && !sc.subjPending ? `${sc.subj}/${max.subj}` : "–"}</td>
              <td className="num"><b>{fmt(sc.total)}</b></td>
              <td className={"num " + (diff > 0 ? "sc-up" : diff < 0 ? "sc-down" : "")}><b>{diff == null ? "–" : (diff > 0 ? "+" : "") + diff}</b></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
function WeakTable({ weak }) {
  return (
    <>
      <p className="sc-label">많이 틀린 유형 <span className="sc-dim">많이 틀린 순</span></p>
      <ol className="sc-weak">{weak.map((w) => <li key={w.type}>{w.type}</li>)}</ol>
    </>
  );
}

/* 과목별로 그래프 하나씩. 가로축 = 시험 회차(년-학기-차수) — 같은 회차에 두 과목을 치는 학교(외고) 대응
   과목명은 로마숫자(Ⅰ/I)·띄어쓰기·대소문자가 달라도 같은 과목으로 묶음 */
const SUBJ_COLORS = ["#2a5a9e", "#b3372e", "#1f8a4c", "#b26a00", "#6b4fa3"];
const subjLabel = (ex) => String(ex.subject || "과목 미정").normalize("NFKC").replace(/\s+/g, " ").trim();
const subjOf = (ex) => subjLabel(ex).replace(/\s+/g, "").toUpperCase();   // 묶는 기준(키)
const termOf = (ex) => `${String(ex.year || "").slice(2)}-${ex.semester || "?"}-${ex.round || "?"}`;
/* 과목별로 나누는 건 "한 회차에 시험을 2개 이상 치는" 학생만 (예: 김해외고). 그 외엔 과목명이 달라도 한 줄기로 봄 */
const isMultiSubject = (rows) => { const c = {}; return rows.some((r) => (c[termOf(r.exam)] = (c[termOf(r.exam)] || 0) + 1) > 1); };
const subjectsOf = (rows) => (isMultiSubject(rows) ? [...new Set(rows.map((r) => subjOf(r.exam)))] : ["*"]);
const labelOfKey = (rows, key) => subjLabel(rows.find((r) => subjOf(r.exam) === key).exam);

function TrendChart({ rows }) {
  const subjects = subjectsOf(rows);
  const terms = [...new Set(rows.map((r) => termOf(r.exam)))];
  return (
    <div className={"sc-charts" + (subjects.length > 1 ? " multi" : "")}>
      {subjects.map((sj, si) => (
        <OneChart key={sj} title={subjects.length > 1 ? labelOfKey(rows, sj) : ""} color={SUBJ_COLORS[si % SUBJ_COLORS.length]} terms={terms}
          rows={rows.filter((r) => sj === "*" || subjOf(r.exam) === sj)} narrow={subjects.length > 1} />
      ))}
    </div>
  );
}
function OneChart({ title, color, terms, rows, narrow }) {
  const W = narrow ? 400 : 720, H = 200, L = 34, R = 14, T = 22, B = 28;
  const n = terms.length;
  const pad = 34;
  const x = (i) => (n === 1 ? L + (W - L - R) / 2 : L + pad + (i * (W - L - R - pad * 2)) / (n - 1));
  const y = (v) => T + ((100 - v) * (H - T - B)) / 100;
  const pts = rows.filter((r) => r.sc.total != null && !r.sc.subjPending)
    .map((r) => ({ i: terms.indexOf(termOf(r.exam)), v: (num(r.sc.total) / (r.max.total || 100)) * 100, raw: r.sc.total }))
    .sort((a, b) => a.i - b.i);
  return (
    <div className="sc-chart">
      {title && <p className="sc-chart-title"><span className="sc-swatch" style={{ background: color }} />{title}</p>}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={(title || "점수") + " 추이"}>
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className="sc-grid" />
            <text x={L - 6} y={y(g) + 4} className="sc-axis" textAnchor="end">{g}</text>
          </g>
        ))}
        {terms.map((t, i) => <text key={t} x={x(i)} y={H - B + 17} textAnchor="middle" className="sc-axis">{t}</text>)}
        <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke={color} strokeWidth="2.4" />
        {pts.map((p) => (
          <g key={p.i}>
            <circle cx={x(p.i)} cy={y(p.v)} r="4.5" fill={color} />
            <text x={x(p.i)} y={y(p.v) - 9} textAnchor="middle" className="sc-val" style={{ fill: color }}>{p.raw}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/* 과목별 요약 (과목이 2개 이상일 때 4칸 요약 대신) */
function SubjectSummary({ rows, compact }) {
  const subjects = subjectsOf(rows);
  return (
    <table className={"ltable sc-table" + (compact ? " sc-compact" : "")}>
      <thead><tr><th>과목</th><th className="num">최근 시험</th><th className="num">평균</th><th className="num">원내 평균 대비</th><th className="num">최근 원내 석차</th></tr></thead>
      <tbody>
        {subjects.map((sj, si) => {
          const fin = rows.filter((r) => subjOf(r.exam) === sj && !r.sc.subjPending && r.sc.total != null);
          const last = fin[fin.length - 1];
          const av = fin.length ? r1(fin.reduce((a, r) => a + num(r.sc.total), 0) / fin.length) : null;
          const ds = fin.filter((r) => r.st.avg != null).map((r) => num(r.sc.total) - r.st.avg);
          const d = ds.length ? r1(ds.reduce((a, b) => a + b, 0) / ds.length) : null;
          return (
            <tr key={sj}>
              <td><span className="sc-swatch" style={{ background: SUBJ_COLORS[si % SUBJ_COLORS.length] }} /><b>{labelOfKey(rows, sj)}</b></td>
              <td className="num"><b>{last ? fmt(last.sc.total) : "–"}</b>{last && <span className="sc-dim"> ({termOf(last.exam)})</span>}</td>
              <td className="num">{fmt(av)}<span className="sc-dim"> ({fin.length}회)</span></td>
              <td className={"num " + (d > 0 ? "sc-up" : d < 0 ? "sc-down" : "")}>{d == null ? "–" : (d > 0 ? "+" : "") + d}</td>
              <td className="num">{last ? `${last.rank} / ${last.n}` : "–"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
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
      <p className="sc-label">과목별 점수 추이</p>
      <TrendChart rows={rows} />
      <p className="sc-label">시험별 상세</p>
      <StudentTable rows={rows} compact />
      {weak.length > 0 && <WeakTable weak={weak} compact />}
      <div className="page-foot">옵티멈N스터디 내신분석 리포트</div>
    </div>
  );
}

