import { GRID } from './drawing'
import { SCALE, PRINT_MAX_W, SquareGrid, DimLine, ArrowDefs, C_DIM } from './drawkit'
import { outlinePoints } from './corners'

// 部品図（尺度1:3・5mm方眼）。（2026-12-11 本人の依頼：図面と同じようにマス目に）
// 部品（同じ寸法の板は1つにまとめる）を、上から見た形（長さ×幅）で並べる。
// 長さ・幅・厚さは15mmきざみなので、部品の外形は方眼の線にぴったり乗る。
// 寸法線：長さは上、幅は左。部品の真ん中に部品番号、下に枚数と厚さ。

const MAX_W = 255 // 1行の幅（紙のmm）。これを超えたら次の行へ
const ML = 15 // 部品の左の余白（幅の寸法を書く場所）
const MT = 15 // 部品の上の余白（長さの寸法を書く場所）
const MB = 10 // 部品の下の余白（枚数を書く場所）
const GAP = 10 // 部品と部品のあいだ

const up = (v) => Math.ceil(v / GRID) * GRID

export default function PartsDrawing({ groups }) {
  if (!groups.length) return null
  const S = SCALE
  // 並べる位置を決める（すべて方眼にそろえる）
  const cells = []
  let x = 0, y = 0, rowH = 0
  groups.forEach((g, i) => {
    const w = g.length * S, h = g.width * S
    const cw = up(ML + w) + GAP
    const ch = up(MT + h + MB)
    if (x > 0 && x + cw > MAX_W) { x = 0; y += rowH; rowH = 0 }
    cells.push({ g, no: i + 1, ox: x + ML, oy: y + MT, w, h })
    x += cw
    rowH = Math.max(rowH, ch)
  })
  const W = Math.max(...cells.map((c) => up(c.ox + c.w + 5)), 60)
  const H = y + rowH + 5

  return (
    <svg className="grid-sheet parts-drawing" viewBox={`0 0 ${W} ${H}`} style={{ '--sheet-w': `${Math.min(W, PRINT_MAX_W)}mm` }} role="img" aria-label="部品図（尺度1:3）">
      <defs>
        <ArrowDefs id="pd-arrow" />
      </defs>
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      <SquareGrid w={W} h={H} />
      {cells.map(({ g, no, ox, oy, w, h }) => {
        const shape = g.corners
          ? outlinePoints(g.length, g.width, g.corners, 12).map(([px, py]) => `${(ox + (px + g.length / 2) * S).toFixed(2)},${(oy + (g.width / 2 - py) * S).toFixed(2)}`).join(' ')
          : null
        const r = Math.min(3, h / 2 - 0.3, w / 2 - 0.3)
        return (
          <g key={no}>
            {shape ? (
              <polygon points={shape} fill="#e8c08a" fillOpacity="0.45" stroke="#111" strokeWidth="0.5" strokeLinejoin="round" />
            ) : (
              <rect x={ox} y={oy} width={w} height={h} fill="#e8c08a" fillOpacity="0.45" stroke="#111" strokeWidth="0.5" />
            )}
            {/* 長さ（上） */}
            <line x1={ox} y1={oy - 1} x2={ox} y2={oy - 7} stroke={C_DIM} strokeWidth="0.15" />
            <line x1={ox + w} y1={oy - 1} x2={ox + w} y2={oy - 7} stroke={C_DIM} strokeWidth="0.15" />
            <DimLine x1={ox} y1={oy - 5} x2={ox + w} y2={oy - 5} label={g.length} arrow="pd-arrow" />
            {/* 幅（左） */}
            <line x1={ox - 1} y1={oy} x2={ox - 7} y2={oy} stroke={C_DIM} strokeWidth="0.15" />
            <line x1={ox - 1} y1={oy + h} x2={ox - 7} y2={oy + h} stroke={C_DIM} strokeWidth="0.15" />
            <DimLine x1={ox - 5} y1={oy} x2={ox - 5} y2={oy + h} label={g.width} vertical arrow="pd-arrow" />
            {/* 部品番号 */}
            {r > 0.8 && (
              <g>
                <circle cx={ox + w / 2} cy={oy + h / 2} r={r} fill="#fff" stroke="#111" strokeWidth="0.25" />
                <text x={ox + w / 2} y={oy + h / 2 + r * 0.38} fontSize={r * 1.1} textAnchor="middle" fontWeight="bold">{no}</text>
              </g>
            )}
            <text x={ox} y={oy + h + 5} fontSize="3">
              {r > 0.8 ? '' : `${no}　`}厚さ{g.thickness}　{g.count}枚{g.stockWidth ? `（${g.stockWidth}から縦びき）` : ''}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
