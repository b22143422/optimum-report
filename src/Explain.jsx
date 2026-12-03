/* 전문항 해설 — 시험지 양식(프레임·2단) 자동 단 배치 */
import React, { useLayoutEffect, useRef, useState } from "react";
import { parse, Passage } from "./markup.jsx";

const MIN_ZOOM = 0.92;   // 한 단에 안 들어갈 때 최소 축소 배율
const ITEM_GAP = 10;     // 문항 사이 간격(px)

function Stars({ n }) {
  const a = [];
  for (let i = 1; i <= 5; i++) a.push(<span key={i} className={"star" + (n >= i ? " full" : "")}>★</span>);
  return <span className="stars">{a}</span>;
}

function Choices({ item }) {
  return (
    <ul className="choices">
      {item.choices.map((c, i) => {
        const cls = (c.n === item.answer ? "ans" : "") + (c.focus ? " focus" : "");
        return (
          <li key={i} className={cls.trim()}>
            <span className="cn">{c.n}</span>
            <span className="bd">
              <span className="ct">{parse(c.text)}</span>
              {c.tr && <span className="tr">{parse(c.tr)}</span>}
              {c.why && <span className="why">{parse(c.why)}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AbcTable({ item }) {
  const t = item.table;
  return (
    <table className="abc">
      <colgroup>
        <col style={{ width: 22 }} />
        {t.heads.map((_, i) => <col key={i} />)}
      </colgroup>
      <thead>
        <tr><th></th>{t.heads.map((h, i) => <th key={i}>{parse(h)}</th>)}</tr>
      </thead>
      <tbody>
        {t.rows.map((r, i) => (
          <tr key={i} className={r.n === item.answer ? "ans" : ""}>
            <td className="cn">{r.n}</td>
            {r.cells.map((cell, j) => {
              const [w, m] = String(cell).split("|");
              return <td key={j}>{parse(w)}{m && <small>{m}</small>}</td>;
            })}
          </tr>
        ))}
        {t.ev && (
          <tr className="ev">
            <td></td>
            {t.ev.map((e, j) => <td key={j}>{parse(e)}</td>)}
          </tr>
        )}
      </tbody>
    </table>
  );
}

/* <보기> 상자: 문자열(줄바꿈 구분) 또는 [{t, v:"O"|"X", why}] */
function Bogi({ bogi, title }) {
  if (!bogi) return null;
  const lines = Array.isArray(bogi)
    ? bogi.map((b) => (typeof b === "string" ? { t: b } : b))
    : String(bogi).split("\n").map((l) => l.trim()).filter(Boolean).map((t) => ({ t }));
  return (
    <div className="bogi">
      <p className="t">{title || "<보 기>"}</p>
      {lines.map((b, i) => (
        <div className={"bl" + (b.v != null ? (/^(O|o|○|T|t)$/.test(String(b.v)) ? " o" : " x") : "")} key={i}>
          {b.v != null && <span className={"bv " + (/^(O|o|○|T|t)$/.test(String(b.v)) ? "o" : "x")}>{/^(O|o|○|T|t)$/.test(String(b.v)) ? "○" : "✕"}</span>}
          <span className="bt">{parse(b.t)}{b.why && <span className="bw">{parse(b.why)}</span>}</span>
        </div>
      ))}
    </div>
  );
}

/* 서술형 소문항: subs[{label, stem, cond[], answerLine, pts, cm}] */
function Subs({ subs }) {
  if (!subs || !subs.length) return null;
  return (
    <>
      {subs.map((su, i) => (
        <div className="sub" key={i}>
          {(su.label || su.stem) && (
            <p className="sl">{su.label && <span>{su.label} </span>}{su.stem && parse(su.stem)}{su.pts && <span className="pt"> [{su.pts}]</span>}</p>
          )}
          {su.cond && su.cond.length > 0 && (
            <div className="cond"><p className="t">&lt;조 건&gt;</p><ul>{su.cond.map((c, j) => <li key={j}>{parse(c)}</li>)}</ul></div>
          )}
          {su.answerLine && <p className="ansrow"><span className="arr">➡</span><span className="line">{parse(su.answerLine)}</span></p>}
          {su.cm && <p className="cm">{parse(su.cm)}</p>}
        </div>
      ))}
    </>
  );
}

/* 문항을 블록(부분) 단위로 쪼갬 — 한 단에 안 들어가는 문항은 이 블록들을 좌·우 단에 나눠 배치 */
export function buildParts(item) {
  const stem = item.stem && (
    <p className="stem">{parse(item.stem)}{item.pts && <span className="pt"> [{item.pts}]</span>}</p>
  );
  const parts = [];
  parts.push(
    <React.Fragment key="head">
      <div className="meta">
        {item.source && <><span>출처 <b>{item.source}</b></span><span>·</span></>}
        {item.type && <><span>{item.type}</span><span>·</span></>}
        {item.transform && <span className="tf">{item.transform}</span>}
        {item.stars != null && <Stars n={item.stars} />}
      </div>
      {item.setLabel && <p className="setlbl">{parse(item.setLabel)}</p>}
      {!item.stemAfter && stem}
      {item.passageRef && <p className="setref">{parse(item.passageRef)}</p>}
    </React.Fragment>
  );
  if (item.given) parts.push(<Passage key="given" text={item.given} className="given" style={{ lineHeight: 1.9 }} />);
  if (item.passage) parts.push(<Passage key="passage" text={item.passage} />);
  if (item.summary) parts.push(<React.Fragment key="summary"><p className="arrow">⬇</p><Passage text={item.summary} style={{ lineHeight: 1.9 }} /></React.Fragment>);
  if (item.bogi) parts.push(<Bogi key="bogi" bogi={item.bogi} title={item.bogiTitle} />);
  if (item.stemAfter && stem) parts.push(<React.Fragment key="stem2">{stem}</React.Fragment>);
  if (item.table) parts.push(<AbcTable key="table" item={item} />);
  if (item.choices) parts.push(<Choices key="choices" item={item} />);
  if (item.cond && item.cond.length > 0) parts.push(
    <div className="cond" key="cond"><p className="t">&lt;조 건&gt;</p><ul>{item.cond.map((c, i) => <li key={i}>{parse(c)}</li>)}</ul></div>
  );
  if (item.answerLine) parts.push(<p className="ansrow" key="ans"><span className="arr">➡</span><span className="line">{parse(item.answerLine)}</span></p>);
  if (item.subs) parts.push(<Subs key="subs" subs={item.subs} />);
  if (item.sol) parts.push(
    <div className="sol" key="sol">
      <span className="lbl">해설</span>
      <div className="body">
        {item.sol.ans && <p className="ans">{parse(item.sol.ans)}{item.sol.alt && <span className="alt"> — {parse(item.sol.alt)}</span>}</p>}
        {item.sol.cm && <p className="cm">{parse(item.sol.cm)}</p>}
      </div>
    </div>
  );
  return parts;
}

export function ExplainItem({ item }) {
  return <div className="xitem">{buildParts(item)}</div>;
}

function Sheet({ header, no, cols }) {
  return (
    <div className="sheet">
      <div className="frame">
        <div className="exam-head">
          <img src="/logo.png" alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <h1>{header}</h1>
        </div>
        <div className="cols">
          {cols.map((col, ci) => (
            <div className="col" key={ci}>
              {col.map((u) => (
                <div className={"xwrap" + (u.part ? " xpart-wrap" : "")} key={u.key} style={u.zoom < 1 ? { zoom: u.zoom } : undefined}>
                  {u.cont && <p className="xcont">▶ {u.label} 이어서</p>}
                  {u.el}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="sheet-foot">- {no} -</div>
    </div>
  );
}

/* 단 채우기.
   1) 문항이 한 단에 들어가면 그대로
   2) 조금 넘치면 MIN_ZOOM까지만 축소
   3) 그래도 안 들어가면: 새 페이지로 넘기고, 문항의 블록들을 좌단→우단 순으로 나눠 배치 */
function packColumns(items, measured, avail) {
  const columns = [];
  let cur = [], used = 0;
  const warnings = [];
  const closeCol = () => { if (cur.length) { columns.push(cur); } cur = []; used = 0; };
  const push = (u, h) => {
    const need = cur.length === 0 ? h : used + ITEM_GAP + h;
    if (cur.length > 0 && need > avail) closeCol();
    if (cur.length === 0 && u.partIndex > 0) u.cont = true;
    cur.push(u);
    used = cur.length === 1 ? h : used + ITEM_GAP + h;
  };

  items.forEach((it, i) => {
    const m = measured[i];
    const H = m.total;
    const key = "it" + i;
    const label = (it.no || i + 1) + "번";
    if (H <= avail) { push({ key, label, el: <ExplainItem item={it} />, zoom: 1 }, H); return; }
    const z = Math.max(MIN_ZOOM, Math.floor((avail / H) * 100) / 100);
    if (H * z <= avail) { push({ key, label, el: <ExplainItem item={it} />, zoom: z }, H * z); return; }

    /* 3) 새 페이지 + 블록 분할 */
    closeCol();
    if (columns.length % 2 === 1) columns.push([]);
    const parts = buildParts(it);
    parts.forEach((p, pi) => {
      let ph = m.parts[pi] || 0;
      let pz = 1;
      if (ph > avail) {
        pz = Math.max(MIN_ZOOM, Math.floor((avail / ph) * 100) / 100);
        if (ph * pz > avail) warnings.push(`${label}: 한 덩어리(지문·보기 등)가 단 하나보다 깁니다 — 지문을 더 [skip]하세요.`);
        ph = ph * pz;
      }
      push({ key: key + "p" + pi, label, part: true, partIndex: pi, zoom: pz, el: <div className="xitem">{p}</div> }, ph);
    });
  });
  closeCol();
  return { columns, warnings };
}

export default function Explain({ data, startPage, onWarnings }) {
  const header = data.examHeader || data.title || "";
  const items = data.items || [];

  const [layout, setLayout] = useState(null);
  const measureRef = useRef(null);
  const probeRef = useRef(null);

  useLayoutEffect(() => {
    const compute = () => {
      if (!measureRef.current || !probeRef.current) return;
      const colEl = probeRef.current;
      const cs = getComputedStyle(colEl);
      let avail = colEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (!avail || avail < 100) avail = 960;
      avail = avail * 0.99;
      const measured = Array.from(measureRef.current.children).map((w) => ({
        total: w.offsetHeight,
        parts: Array.from(w.querySelectorAll(":scope > .xitem > .xpart")).map((c) => c.offsetHeight)
      }));
      const { columns, warnings } = packColumns(items, measured, avail);
      const pages = [];
      for (let i = 0; i < columns.length; i += 2) pages.push([columns[i], columns[i + 1] || []]);
      setLayout(pages);
      if (onWarnings) onWarnings(warnings);
    };
    compute();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(compute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <div className="xs">
      {/* 측정용 숨김 영역: 실제 단 폭으로 문항 전체·블록별 높이 측정 */}
      <div style={{ position: "absolute", visibility: "hidden", left: "-9999px", top: 0 }} aria-hidden="true">
        <div className="sheet">
          <div className="frame">
            <div className="exam-head"><img src="/logo.png" alt="" /><h1>{header}</h1></div>
            <div className="cols">
              <div className="col" ref={probeRef}>
                <div ref={measureRef}>
                  {items.map((it, i) => (
                    <div className="xwrap" key={"m" + i}>
                      <div className="xitem">{buildParts(it).map((p, pi) => <div className="xpart" key={pi}>{p}</div>)}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="col"></div>
            </div>
          </div>
          <div className="sheet-foot">- 0 -</div>
        </div>
      </div>

      {layout && layout.map((cols, pi) => (
        <Sheet key={pi} header={header} no={startPage + pi} cols={cols} />
      ))}
    </div>
  );
}

export function countExplainPages(layout) { return layout ? layout.length : 0; }
