/* 점수·오답률 계산 (화면·저장 공통) */

export const r1 = (x) => Math.round(x * 10) / 10;
export const num = (x) => {
  const n = Number(String(x ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/* 리포트 data → 시험 문항 목록. 서술형 키는 "서1"처럼 앞에 '서'를 붙임 */
export function itemsFromReport(data) {
  const obj = (data.objective || []).map((r) => ({
    key: String(r.no), kind: "obj", pts: num(r.pts), type: r.type || "", source: r.source || ""
  }));
  const subj = (data.subjective || []).map((r) => ({
    key: "서" + String(r.no).replace(/^서/, ""), kind: "subj", pts: num(r.pts), type: r.type || "", source: r.source || ""
  }));
  return [...obj, ...subj];
}

/* 리포트 제목 → 회차 정보 추정 ("2026 대청고 1학년 2학기 1차 공통영어2 지필평가 출제 분석") */
export function metaFromTitle(title) {
  const t = String(title || "");
  const m = {
    year: (t.match(/(20\d{2})/) || [])[1] || "",
    school: (t.match(/(\S+고)\s*\d\s*학년/) || t.match(/(\S+고)(?=\s|\d)/) || [])[1] || "",
    grade: (t.match(/(\d)\s*학년/) || [])[1] || "",
    semester: (t.match(/(\d)\s*학기/) || [])[1] || "",
    round: (t.match(/(\d)\s*차/) || [])[1] || "",
    subject: ""
  };
  const sm = t.match(/\d\s*차\s+(\S+)/);
  if (sm && !/지필|출제|분석/.test(sm[1])) m.subject = sm[1];
  return m;
}

export function examMax(exam) {
  if (exam.items && exam.items.length) {
    const o = exam.items.filter((i) => i.kind === "obj").reduce((s, i) => s + num(i.pts), 0);
    const s = exam.items.filter((i) => i.kind === "subj").reduce((s2, i) => s2 + num(i.pts), 0);
    return { obj: r1(o), subj: r1(s), total: r1(o + s) };
  }
  const o = num(exam.objMax), s = num(exam.subjMax);
  return { obj: r1(o), subj: r1(s), total: r1(o + s) || 100 };
}

export const examLabel = (e) =>
  `${e.year || ""} ${e.school || ""}${e.grade ? e.grade : ""} ${e.semester ? e.semester + "학기" : ""} ${e.round ? e.round + "차" : ""} ${e.subject || ""}`.replace(/\s+/g, " ").trim();

/* 서술형 문항별 기록 읽기 (구버전 호환)
   subjWrong[]  : 틀린 문항 키 (없으면 subjEarned < 배점 으로 유추)
   subjEarned{} : 받은 점수를 "아는" 문항만. 틀렸는데 여기 없으면 = 감점 모름
   subjMemo{}   : 문항별 메모 */
export function subjWrongOf(sc, exam) {
  if (Array.isArray(sc.subjWrong)) return sc.subjWrong;
  const e = sc.subjEarned || {};
  return (exam.items || []).filter((it) => it.kind === "subj" && e[it.key] != null && num(e[it.key]) < num(it.pts)).map((it) => it.key);
}
/* 그 문항 감점: 숫자 | null(틀렸지만 감점 모름) | 0(맞음) */
export function subjLostOf(sc, it, wrongKeys) {
  const e = sc.subjEarned || {};
  if (e[it.key] != null && e[it.key] !== "") return r1(Math.max(0, num(it.pts) - num(e[it.key])));
  return wrongKeys.includes(it.key) ? null : 0;
}

/* 입력값 → 저장할 점수 레코드 (obj·subj·total 계산 포함)
   input.objMode: "items"(문항별 체크) | "score"(점수만)
   input.subjMode: "items" | "score" | "pending"(보류)
   서술형 items: 틀린 문항만 체크해도 됨. 감점을 전부 알면 합산, 하나라도 모르면 input.subj(서술형 점수)를 쓰고,
                 그것도 비어 있으면 보류(subjPending)로 저장하되 체크·메모는 남김
   mode(저장값): "total"(총점만) | "items"(둘 중 하나라도 문항별) | "split"(둘 다 점수만) */
export function buildScore(exam, mode, input) {
  if (mode === "total") return { mode: "total", total: r1(num(input.total)), objMode: "none", subjMode: "none", subjPending: false };
  const objMode = input.objMode === "score" ? "score" : "items";
  const subjMode = input.subjMode === "pending" ? "pending" : input.subjMode === "score" ? "score" : "items";
  const objWrong = objMode === "items" ? (input.objWrong || []) : [];
  const subjEarned = {}, subjMemo = {}, subjWrong = [];
  let obj = 0, subj = 0, unknown = false;
  (exam.items || []).forEach((it) => {
    if (it.kind === "obj") {
      if (objMode === "items" && !objWrong.includes(it.key)) obj += num(it.pts);
    } else if (subjMode === "items") {
      const raw = input.subjEarned ? input.subjEarned[it.key] : null;
      const has = raw != null && raw !== "";
      const wrong = (input.subjWrong || []).includes(it.key);
      const memo = String((input.subjMemo || {})[it.key] || "").trim();
      if (memo) subjMemo[it.key] = memo;
      if (!wrong) { subj += num(it.pts); return; }
      subjWrong.push(it.key);
      if (has) { const v = Math.max(0, Math.min(num(it.pts), num(raw))); subjEarned[it.key] = v; subj += v; }
      else unknown = true;
    }
  });
  let subjPending = subjMode === "pending";
  if (objMode === "score") obj = num(input.obj);
  if (subjMode === "score") subj = num(input.subj);
  if (subjMode === "items" && unknown) {
    if (input.subj != null && input.subj !== "") subj = num(input.subj);
    else { subj = 0; subjPending = true; }
  }
  if (subjMode === "pending") subj = 0;
  const saveMode = objMode === "items" || subjMode === "items" ? "items" : "split";
  return {
    mode: saveMode, objMode, subjMode,
    objWrong, subjEarned, subjWrong, subjMemo, subjExact: subjMode === "items" && !unknown,
    obj: r1(obj), subj: r1(subj), total: r1(obj + subj),
    subjPending
  };
}

/* 구버전 레코드 호환: objMode/subjMode 없으면 mode로 유추 */
export const objModeOf = (s) => s.objMode || (s.mode === "items" ? "items" : s.mode === "split" ? "score" : "none");
export const subjModeOf = (s) => s.subjPending ? "pending" : (s.subjMode || (s.mode === "items" ? "items" : s.mode === "split" ? "score" : "none"));
/* 서술형 틀린 문항 체크가 남아 있는 기록인가 (감점 모름 + 총점 보류여도 포함) */
export const hasSubjItems = (s) => s.mode !== "total" && (s.subjMode ? s.subjMode === "items" : (s.mode === "items" && !s.subjPending));

const avg = (arr) => (arr.length ? r1(arr.reduce((s, x) => s + x, 0) / arr.length) : null);

/* 시험 1회차 통계 */
export function examStats(exam, scores) {
  const done = scores.filter((s) => !s.subjPending);
  const pendingCount = scores.length - done.length;
  const totals = done.filter((s) => s.total != null).map((s) => num(s.total));
  const objs = scores.filter((s) => s.mode !== "total" && s.obj != null).map((s) => num(s.obj));
  const subjs = done.filter((s) => s.mode !== "total" && s.subj != null).map((s) => num(s.subj));
  const detailed = scores.filter((s) => objModeOf(s) === "items");
  const detailedDone = scores.filter(hasSubjItems);
  const nItems = detailed.length;
  const nItemsSubj = detailedDone.length;
  const rows = (exam.items || []).map((it) => {
    let wrong = 0, earnedSum = 0, earnN = 0;
    const pool = it.kind === "obj" ? detailed : detailedDone;
    pool.forEach((s) => {
      if (it.kind === "obj") {
        if ((s.objWrong || []).includes(it.key)) wrong++;
      } else {
        const wk = subjWrongOf(s, exam);
        const lost = subjLostOf(s, it, wk);
        if (wk.includes(it.key)) wrong++;
        if (lost != null) { earnedSum += num(it.pts) - lost; earnN++; }
      }
    });
    const n = pool.length;
    return {
      ...it,
      wrong,
      n,
      rate: n ? Math.round((wrong / n) * 100) : null,
      earnRate: it.kind === "subj" && earnN && num(it.pts) ? Math.round((earnedSum / (earnN * num(it.pts))) * 100) : null
    };
  });
  const errorRate = {};
  rows.forEach((r) => { if (r.rate != null) errorRate[r.key] = r.rate; });
  return {
    n: totals.length,
    pending: pendingCount,
    nItems,
    nItemsSubj,
    avg: avg(totals),
    objAvg: avg(objs),
    subjAvg: avg(subjs),
    max: totals.length ? Math.max(...totals) : null,
    min: totals.length ? Math.min(...totals) : null,
    rows,
    errorRate
  };
}

/* 한 시험에서 특정 점수의 원내 석차 */
export function rankOf(total, scores) {
  const t = num(total);
  return 1 + scores.filter((s) => s.total != null && num(s.total) > t).length;
}
