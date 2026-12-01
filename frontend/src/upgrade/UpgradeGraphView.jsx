/**
 * OpenShift Airgap Architect - Channel graph view (v2.3.0, RFC §5.3).
 *
 * Not a force-directed hairball: a lane layout (one column per supported
 * minor, releases ascending), drawing only the planned route and the
 * selected release's own updates. Zoom with the wheel over the graph, pinch,
 * buttons or the keyboard (+ − 0); drag or the arrow buttons pan. Releases
 * are focusable and arrow keys move between them.
 * An accessible table shows the same data. No graph library is used.
 * Motion is limited (no animation), so reduced-motion needs nothing extra.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useMemo, useState } from "react";
import Button from "../components/Button.jsx";

const LANE_W = 220;
const ROW_H = 26;
const TOP = 40;

const minorOf = (v) => v.split(".").slice(0, 2).join(".");
const VIEW_H_MAX = 600;
export const MIN_SCALE = 0.4;
export const MAX_SCALE = 6;
// Owner request: a drag moves the view about 3x the pointer distance (1x felt far too slow on a tall graph).
export const PAN_GAIN = 3;
const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
// How the SVG maps its viewBox into its CSS box (default preserveAspectRatio "xMidYMid meet").
export function viewMetrics(rect, vbW, vbH) {
  const s = Math.min(rect.width / vbW, rect.height / vbH);
  return { s, ox: (rect.width - vbW * s) / 2, oy: (rect.height - vbH * s) / 2 };
}
// Smooth, delta-proportional zoom: one mouse-wheel notch (~100px) is about 1.16x; a trackpad pinch (ctrlKey, small
// deltas) uses a higher gain so it tracks the fingers. Each event is capped at about 1.35x so a fast flick, or
// Ctrl + a mouse-wheel notch, cannot jump far.
export function wheelFactor(e, pageHeight = 400) {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pageHeight : 1;
  const step = -e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015);
  return Math.exp(Math.max(-0.3, Math.min(0.3, step)));
}

export default function UpgradeGraphView({ graph, ...rest }) {
  // The canvas holds all hooks; returning early here keeps their order stable when a graph arrives later.
  if (!graph) return <p className="subtle">Load a graph to see it.</p>;
  return <GraphCanvas graph={graph} {...rest} />;
}

function GraphCanvas({ graph, path = null, supportedMinors = [] }) {
  const [selected, setSelected] = useState(path?.path?.[path.path.length - 1] || null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [mode, setMode] = useState("graph");

  const layout = useMemo(() => {
    if (!graph) return null;
    const lanes = supportedMinors.map((m) => graph.versions.filter((v) => minorOf(v) === m));
    const pos = {};
    lanes.forEach((vs, li) => vs.forEach((v, ri) => { pos[v] = { x: 40 + li * LANE_W, y: TOP + ri * ROW_H }; }));
    const height = TOP + Math.max(1, ...lanes.map((l) => l.length)) * ROW_H + 20;
    return { lanes, pos, height, width: 40 + supportedMinors.length * LANE_W };
  }, [graph, supportedMinors]);

  const onPath = new Set(path?.path || []);
  const pathEdges = new Set((path?.hops || []).map((h) => `${h.from}>${h.to}`));
  const shown = [
    ...(path?.hops || []).map((h) => ({ from: h.from, to: h.to, onPath: true, conditional: h.conditional })),
    ...(selected ? graph.edges.filter(([a, b]) => (a === selected || b === selected) && !pathEdges.has(`${a}>${b}`)).map(([a, b]) => ({ from: a, to: b })) : []),
    ...(selected ? graph.conditional.filter((c) => (c.from === selected || c.to === selected) && !pathEdges.has(`${c.from}>${c.to}`)).map((c) => ({ from: c.from, to: c.to, conditional: true })) : [])
  ].filter((e) => layout.pos[e.from] && layout.pos[e.to]);

  const vbW = layout.width / view.scale;
  const vbH = Math.min(layout.height, VIEW_H_MAX) / view.scale;
  const svgRef = React.useRef(null);
  const rectOf = () => {
    const r = svgRef.current?.getBoundingClientRect();
    return r && r.width && r.height ? r : null;
  };
  // Zoom by f keeping the content point under (clientX, clientY) fixed; without a point, around the viewport centre.
  const zoomAt = (f, clientX, clientY) => setView((v) => {
    const scale = clampScale(v.scale * f);
    if (scale === v.scale) return v;
    const r = rectOf();
    if (!r) return { ...v, scale };
    const w = layout.width / v.scale;
    const h = Math.min(layout.height, VIEW_H_MAX) / v.scale;
    const m = viewMetrics(r, w, h);
    const px = (clientX ?? r.left + r.width / 2) - r.left - m.ox;
    const py = (clientY ?? r.top + r.height / 2) - r.top - m.oy;
    const ux = v.x + px / m.s;
    const uy = v.y + py / m.s;
    const s2 = m.s * (scale / v.scale); // the meet offsets do not change with zoom (viewBox aspect is constant)
    return { x: ux - px / s2, y: uy - py / s2, scale };
  });
  const zoom = (f) => zoomAt(f);
  const pan = (dx, dy) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  const reset = () => setView({ x: 0, y: 0, scale: 1 });
  // T07 / owner QA: drag to pan (pointer capture: mouse, pen and touch); a plain mouse wheel over the graph zooms
  // around the cursor, as does Ctrl/⌘ + wheel (trackpad pinch) and a two-finger touch pinch. Outside the graph the
  // page wheel is untouched. Arrow buttons, keyboard and the accessible table remain the fallback.
  const drag = React.useRef(null);
  const pointers = React.useRef(new Map());
  const pinch = React.useRef(null);
  const [dragging, setDragging] = useState(false);
  const startDrag = (x, y) => {
    const r = rectOf();
    // Pixels per viewBox unit as actually rendered (preserveAspectRatio meet: the smaller of the two axis ratios).
    // The old code used viewBox width / CSS width only; with the 420px-tall viewport the height ratio is the
    // limiting one, so content moved ~0.5 px per pointer px.
    const s = r ? viewMetrics(r, vbW, vbH).s : 1;
    drag.current = { x, y, view, s };
  };
  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest?.(".upgrade-graph-node")) return;
    // Owner Quick Start P1: dragging selected the lane and release labels. preventDefault on the press stops the
    // browser starting a text selection; the is-dragging class (user-select: none) covers the drag itself. Nodes keep
    // their own clicks and keyboard; the accessible table and text elsewhere stay selectable.
    e.preventDefault();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      drag.current = null;
    } else {
      startDrag(e.clientX, e.clientY);
    }
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomAt(dist / pinch.current.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.current.dist = dist;
      return;
    }
    const d = drag.current;
    if (!d) return;
    const k = PAN_GAIN / d.s;
    setView({ ...d.view, x: d.view.x - (e.clientX - d.x) * k, y: d.view.y - (e.clientY - d.y) * k });
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e?.pointerId);
    pinch.current = null;
    const rest = [...pointers.current.values()][0];
    if (rest) { startDrag(rest.x, rest.y); return; }
    drag.current = null;
    setDragging(false);
  };
  React.useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    // Non-passive and on the graph element only, so the page scroll is prevented only while the pointer is over it.
    const onWheel = (e) => {
      e.preventDefault();
      zoomAt(wheelFactor(e, rectOf()?.height), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
  const onKey = (e) => {
    const map = { "+": () => zoom(1.25), "=": () => zoom(1.25), "-": () => zoom(0.8), "0": reset };
    if (map[e.key]) { e.preventDefault(); map[e.key](); }
  };
  const moveSelection = (e, v) => {
    const lane = supportedMinors.indexOf(minorOf(v));
    const list = layout.lanes[lane];
    const i = list.indexOf(v);
    let next = null;
    if (e.key === "ArrowDown") next = list[i + 1];
    else if (e.key === "ArrowUp") next = list[i - 1];
    else if (e.key === "ArrowRight") next = layout.lanes[lane + 1]?.[Math.min(i, (layout.lanes[lane + 1]?.length || 1) - 1)];
    else if (e.key === "ArrowLeft") next = layout.lanes[lane - 1]?.[Math.min(i, (layout.lanes[lane - 1]?.length || 1) - 1)];
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(v); return; }
    if (next) { e.preventDefault(); e.stopPropagation(); setSelected(next); document.getElementById(`upgrade-graph-node-${next.replace(/\./g, "-")}`)?.focus(); }
  };
  const sel = selected && graph.nodes[selected];
  return (
    <div className="upgrade-graph-wrap">
      <div className="upgrade-graph-toolbar" role="toolbar" aria-label="Graph view controls">
        <Button variant="secondary" aria-pressed={mode === "graph"} onClick={() => setMode("graph")}>Graph</Button>
        <Button variant="secondary" aria-pressed={mode === "table"} onClick={() => setMode("table")}>Accessible table</Button>
        {mode === "graph" ? (
          <>
            <Button variant="secondary" onClick={() => zoom(1.25)} aria-label="Zoom in">＋</Button>
            <Button variant="secondary" onClick={() => zoom(0.8)} aria-label="Zoom out">－</Button>
            <Button variant="secondary" onClick={() => pan(0, -80)} aria-label="Pan up">↑</Button>
            <Button variant="secondary" onClick={() => pan(0, 80)} aria-label="Pan down">↓</Button>
            <Button variant="secondary" onClick={() => pan(-120, 0)} aria-label="Pan left">←</Button>
            <Button variant="secondary" onClick={() => pan(120, 0)} aria-label="Pan right">→</Button>
            <Button variant="secondary" onClick={reset}>Fit</Button>
          </>
        ) : null}
        <span className="subtle" role="note">Drag to move; scroll the mouse wheel (or pinch) over the graph to zoom. Solid blue: planned route. Dashed: an update with a known risk. Only the route and the selected release&apos;s updates are drawn.</span>
      </div>
      {mode === "graph" ? (
        <svg
          className={`upgrade-graph-svg${dragging ? " is-dragging" : ""}`}
          viewBox={`${view.x} ${view.y} ${vbW} ${vbH}`}
          role="group"
          aria-label={`${graph.channel} update graph, ${graph.versions.length} releases in the supported minors`}
          tabIndex={0}
          onKeyDown={onKey}
          ref={svgRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ touchAction: "pan-y", cursor: dragging ? "grabbing" : "grab" }}
        >
          {supportedMinors.map((m, i) => <text key={m} className="upgrade-graph-lane-label" x={40 + i * LANE_W} y={20}>OpenShift {m}</text>)}
          {shown.map((e) => {
            const a = layout.pos[e.from];
            const b = layout.pos[e.to];
            const mid = (a.x + b.x) / 2 + (a.x === b.x ? 60 : 0);
            return <path key={`${e.from}>${e.to}`} className={`upgrade-graph-edge${e.onPath ? " on-path" : ""}${e.conditional ? " conditional" : ""}`} d={`M${a.x},${a.y} Q${mid},${(a.y + b.y) / 2} ${b.x},${b.y}`} />;
          })}
          {graph.versions.map((v) => {
            const p = layout.pos[v];
            if (!p) return null;
            return (
              <g
                key={v}
                id={`upgrade-graph-node-${v.replace(/\./g, "-")}`}
                className={`upgrade-graph-node${onPath.has(v) ? " on-path" : ""}${selected === v ? " selected" : ""}`}
                transform={`translate(${p.x},${p.y})`}
                tabIndex={onPath.has(v) || selected === v ? 0 : -1}
                role="button"
                aria-label={`${v}${onPath.has(v) ? ", on the planned route" : ""}`}
                aria-pressed={selected === v}
                onClick={() => setSelected(v)}
                onKeyDown={(e) => moveSelection(e, v)}
              >
                <circle r={6} />
                <text x={10} y={4}>{v}</text>
              </g>
            );
          })}
        </svg>
      ) : (
        <div style={{ maxHeight: 420, overflow: "auto" }}>
          <table className="upgrade-graph-table">
            <caption className="subtle">{graph.channel} ({graph.arch}): recommended and conditional updates from each release in the supported minors.</caption>
            <thead><tr><th scope="col">Release</th><th scope="col">On route</th><th scope="col">Recommended updates to</th><th scope="col">Conditional updates to</th></tr></thead>
            <tbody>
              {graph.versions.map((v) => (
                <tr key={v}>
                  <th scope="row">{v}</th>
                  <td>{onPath.has(v) ? "yes" : ""}</td>
                  <td>{graph.edges.filter(([a]) => a === v).map(([, b]) => b).join(", ")}</td>
                  <td>{graph.conditional.filter((c) => c.from === v).map((c) => c.to).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel ? (
        <div className="note subtle" role="status" style={{ margin: 8 }}>
          <strong>{selected}</strong> · {graph.edges.filter(([a]) => a === selected).length} recommended and {graph.conditional.filter((c) => c.from === selected).length} conditional updates from it
          {sel.errataUrl ? <> · <a href={sel.errataUrl} target="_blank" rel="noopener noreferrer">errata</a></> : null}
        </div>
      ) : null}
    </div>
  );
}
