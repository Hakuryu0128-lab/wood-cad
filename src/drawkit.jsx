import { GRID } from './drawing'

// 方眼の図（図面・部品図・材料取り図）で共通に使う部品。（2026-12-11）
// 単位はすべて「紙の上のmm」。尺度1:3（実物15mm＝方眼1マス5mm）。
export const SCALE = 1 / 3
export const C_GRID = '#a9c8ea'
export const C_DIM = '#0017c1'
// 印刷：方眼が本物の5mmになる大きさ（A4横に入りきらないときは縮める）
export const PRINT_MAX_W = 277

export function ArrowDefs({ id = 'dwg-arrow' }) {
  return (
    <marker id={id} viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="2.4" markerHeight="2.4" orient="auto-start-reverse">
      <path d="M0,1.5 L10,5 L0,8.5 z" fill={C_DIM} />
    </marker>
  )
}

// 方眼（5mm）
export function SquareGrid({ w, h }) {
  const lines = []
  for (let x = 0; x <= w + 0.01; x += GRID) lines.push(<line key={'x' + x} x1={x} y1={0} x2={x} y2={h} />)
  for (let y = 0; y <= h + 0.01; y += GRID) lines.push(<line key={'y' + y} x1={0} y1={y} x2={w} y2={y} />)
  return <g stroke={C_GRID} strokeWidth="0.15">{lines}</g>
}

// 寸法線（両はしに矢印、寸法の数字）。単位は紙のmm。label は実物のmm
export function DimLine({ x1, y1, x2, y2, label, vertical, arrow = 'dwg-arrow' }) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const small = len < 7
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
  const tx = vertical ? mx - 1 : mx
  const ty = vertical ? my : my - 1
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={C_DIM} strokeWidth="0.2" markerStart={`url(#${arrow})`} markerEnd={`url(#${arrow})`} />
      <text
        x={tx}
        y={ty}
        fontSize={small ? 2.4 : 3}
        fill={C_DIM}
        textAnchor="middle"
        transform={vertical ? `rotate(-90 ${tx} ${ty})` : undefined}
      >
        {label}
      </text>
    </g>
  )
}

