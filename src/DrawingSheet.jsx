import { useEffect, useMemo, useState } from 'react'
import { GRID } from './drawing'
import { groupBoards, partNumbers } from './parts'
import { cornersSummary } from './corners'

// 図面：「第三角法（正投影図）」と「等角図」を、それぞれ1枚の図面として出す。（2026-12-10）
//
// 紙に描くときと同じ決まり（本人の授業のやり方）：
//   ・尺度 1:3（板の厚さ15mm → 図面で5mm＝方眼1マス）
//   ・第三角法は 5mm方眼、等角図は 5mmの等角図用シート（三角の方眼）
// 図面の座標の単位は「紙の上のmm」。印刷すると、方眼が本物の5mmになる大きさで出る（入りきらないときは縮める）。

const C_GRID = '#a9c8ea'
const C_DIM = '#0017c1'

// 方眼（5mm）
function SquareGrid({ w, h }) {
  const lines = []
  for (let x = 0; x <= w + 0.01; x += GRID) lines.push(<line key={'x' + x} x1={x} y1={0} x2={x} y2={h} />)
  for (let y = 0; y <= h + 0.01; y += GRID) lines.push(<line key={'y' + y} x1={0} y1={y} x2={w} y2={y} />)
  return <g stroke={C_GRID} strokeWidth="0.15">{lines}</g>
}

// 等角図用の方眼（1辺5mmの三角形）：縦の線と、右上がり30°・左上がり30°の線。origin を通るようにそろえる
function IsoGrid({ w, h, origin }) {
  const [ox, oy] = origin
  const t = Math.tan(Math.PI / 6)
  const dx = GRID * Math.cos(Math.PI / 6) // 縦の線の間隔
  const lines = []
  // 縦の線
  for (let k = Math.floor(-ox / dx); ox + k * dx <= w; k++) {
    const x = ox + k * dx
    if (x >= 0) lines.push(<line key={'v' + k} x1={x} y1={0} x2={x} y2={h} />)
  }
  // 斜めの線：y = oy ± t (x - ox) + GRID*k
  const span = h + w * t
  for (const sgn of [1, -1]) {
    const kMin = Math.floor((-span - oy) / GRID) - 1
    const kMax = Math.ceil((span - oy) / GRID) + 1
    for (let k = kMin; k <= kMax; k++) {
      const y0 = oy + sgn * t * (0 - ox) + GRID * k
      const y1 = oy + sgn * t * (w - ox) + GRID * k
      if ((y0 < 0 && y1 < 0) || (y0 > h && y1 > h)) continue
      lines.push(<line key={sgn + ':' + k} x1={0} y1={y0} x2={w} y2={y1} />)
    }
  }
  return (
    <g stroke={C_GRID} strokeWidth="0.15" clipPath="url(#dwg-clip)">
      {lines}
    </g>
  )
}

// 寸法線（両はしに矢印、寸法の数字）。単位は紙のmm。label は実物のmm
function DimLine({ x1, y1, x2, y2, label, vertical }) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const small = len < 7
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
  const tx = vertical ? mx - 1 : mx
  const ty = vertical ? my : my - 1
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={C_DIM} strokeWidth="0.2" markerStart="url(#dwg-arrow)" markerEnd="url(#dwg-arrow)" />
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

// 板の端を並べた「直列寸法」と、全体の寸法。
// h：横の寸法（図の下に書く）。v：縦の寸法（図の左に書く）
function DimChain({ d }) {
  const { axis, at, pts, real } = d
  if (pts.length < 2) return null
  const g = []
  const chainOff = 8
  const totalOff = 16
  const many = pts.length > 2
  // 寸法補助線（図から寸法線まで）
  pts.forEach((p, i) => {
    const end = many && (i === 0 || i === pts.length - 1) ? totalOff + 1.5 : chainOff + 1.5
    g.push(
      axis === 'h'
        ? <line key={'e' + i} x1={p} y1={at + 1} x2={p} y2={at + end} stroke={C_DIM} strokeWidth="0.15" />
        : <line key={'e' + i} x1={at - 1} y1={p} x2={at - end} y2={p} stroke={C_DIM} strokeWidth="0.15" />
    )
  })
  for (let i = 0; i < pts.length - 1; i++) {
    const label = Math.round(Math.abs(real[i + 1] - real[i]))
    g.push(
      axis === 'h'
        ? <DimLine key={'c' + i} x1={pts[i]} y1={at + chainOff} x2={pts[i + 1]} y2={at + chainOff} label={label} />
        : <DimLine key={'c' + i} x1={at - chainOff} y1={pts[i]} x2={at - chainOff} y2={pts[i + 1]} label={label} vertical />
    )
  }
  if (many) {
    const label = Math.round(Math.abs(real[real.length - 1] - real[0]))
    const a = pts[0], b = pts[pts.length - 1]
    g.push(
      axis === 'h'
        ? <DimLine key="t" x1={a} y1={at + totalOff} x2={b} y2={at + totalOff} label={label} />
        : <DimLine key="t" x1={at - totalOff} y1={a} x2={at - totalOff} y2={b} label={label} vertical />
    )
  }
  return <g>{g}</g>
}

// 表題欄（右下）
function TitleBlock({ x, y, title, method, user, designTitle }) {
  const w = 90, h = 18
  return (
    <g fontSize="3" fill="#111">
      <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#111" strokeWidth="0.3" />
      <line x1={x} y1={y + 9} x2={x + w} y2={y + 9} stroke="#111" strokeWidth="0.2" />
      <line x1={x + 45} y1={y} x2={x + 45} y2={y + h} stroke="#111" strokeWidth="0.2" />
      <text x={x + 2} y={y + 6}>{title}{designTitle ? `（${designTitle}）` : ''}</text>
      <text x={x + 47} y={y + 6}>尺度 1:3　{method}</text>
      <text x={x + 2} y={y + 15}>番号 {user?.num || ''}</text>
      <text x={x + 47} y={y + 15}>名前 {user?.name || ''}</text>
    </g>
  )
}

function Defs({ w, h }) {
  return (
    <defs>
      <marker id="dwg-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="2.4" markerHeight="2.4" orient="auto-start-reverse">
        <path d="M0,1.5 L10,5 L0,8.5 z" fill={C_DIM} />
      </marker>
      <clipPath id="dwg-clip">
        <rect x="0" y="0" width={w} height={h} />
      </clipPath>
    </defs>
  )
}

// 印刷：方眼が本物の5mmになる大きさ（A4横に入りきらないときは縮める）
const PRINT_MAX_W = 277

function ThirdAngleSheet({ d, user, title }) {
  const W = Math.max(d.width, 100)
  const H = Math.max(d.height, 0) + 24
  const { views, dims, frames } = d
  return (
    <svg className="dwg" viewBox={`0 0 ${W} ${H}`} style={{ '--dwg-w': `${Math.min(W, PRINT_MAX_W)}mm` }} role="img" aria-label="第三角法による正投影図">
      <Defs w={W} h={H} />
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      <SquareGrid w={W} h={H} />
      {['top', 'front', 'right'].map((k) => (
        <image key={k} href={views[k].url} x={views[k].x} y={views[k].y} width={views[k].w} height={views[k].h} />
      ))}
      <g fontSize="3.5" fontWeight="bold" fill="#111" textAnchor="middle">
        <text x={frames.top[0] + frames.top[2] / 2} y={frames.top[1] - 3}>平面図</text>
        <text x={frames.front[0] + frames.front[2] / 2} y={frames.front[1] + frames.front[3] + 25}>正面図</text>
        <text x={frames.right[0] + frames.right[2] / 2} y={frames.right[1] + frames.right[3] + 25}>右側面図</text>
      </g>
      <DimChain d={dims.width} />
      <DimChain d={dims.height} />
      <DimChain d={dims.depth} />
      <TitleBlock x={W - 92} y={H - 20} title="正投影図" method="第三角法" user={user} designTitle={title} />
    </svg>
  )
}

function IsoSheet({ d, user, title }) {
  const W = Math.max(d.width, 120) + 10
  const H = d.height + 24
  return (
    <svg className="dwg" viewBox={`0 0 ${W} ${H}`} style={{ '--dwg-w': `${Math.min(W, PRINT_MAX_W)}mm` }} role="img" aria-label="等角図">
      <Defs w={W} h={H} />
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      <IsoGrid w={W} h={H} origin={d.origin} />
      <image href={d.image.url} x={d.image.x} y={d.image.y} width={d.image.w} height={d.image.h} />
      {/* 部品番号の吹き出しと、その板の寸法（長さ×幅×厚さ） */}
      {d.balloons.map((p) => (
        <g key={p.id}>
          <line x1={p.at[0]} y1={p.at[1]} x2={p.pos[0]} y2={p.pos[1]} stroke="#111" strokeWidth="0.2" />
          <circle cx={p.at[0]} cy={p.at[1]} r="0.6" fill="#111" />
          <circle cx={p.pos[0]} cy={p.pos[1]} r="3.4" fill="#fff" stroke="#111" strokeWidth="0.3" />
          <text x={p.pos[0]} y={p.pos[1] + 1.2} fontSize="3.4" textAnchor="middle" fontWeight="bold">{p.no ?? ''}</text>
          <text
            x={p.pos[0] + (Math.cos(p.ang) >= 0 ? 4.5 : -4.5)}
            y={p.pos[1] + 1.1}
            fontSize="2.8"
            textAnchor={Math.cos(p.ang) >= 0 ? 'start' : 'end'}
            fill={C_DIM}
          >
            {p.b.length}×{p.b.width}×{p.b.thickness}
          </text>
        </g>
      ))}
      <TitleBlock x={W - 92} y={H - 20} title="等角図" method="" user={user} designTitle={title} />
    </svg>
  )
}

// 部品の一覧（図面の下に印刷する）
function PartsTable({ boards }) {
  const groups = groupBoards(boards)
  return (
    <table className="dwg-parts">
      <thead>
        <tr><th>番号</th><th>長さ</th><th>幅</th><th>厚さ</th><th>枚数</th><th>角の加工</th></tr>
      </thead>
      <tbody>
        {groups.map((g, i) => (
          <tr key={i}>
            <td>{i + 1}</td>
            <td>{g.length}</td>
            <td>{g.width}{g.stockWidth ? `（${g.stockWidth}から縦びき）` : ''}</td>
            <td>{g.thickness}</td>
            <td>{g.count}</td>
            <td>{g.corners ? cornersSummary(g.corners) : '－'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function DrawingSheet({ open, onClose, boards, drawRef, user, title }) {
  const [kind, setKind] = useState('third')
  const [dwg, setDwg] = useState({ third: null, iso: null })
  const [error, setError] = useState('')
  const partNo = useMemo(() => partNumbers(boards), [boards])

  useEffect(() => {
    if (!open) return
    setError('')
    try {
      const r = drawRef?.current
      if (!r || !boards.length) { setDwg({ third: null, iso: null }); return }
      setDwg({ third: r.third(boards), iso: r.iso(boards, partNo) })
    } catch {
      setDwg({ third: null, iso: null })
      setError('図面を作れませんでした。もう一度開いてください。')
    }
    // 開いたときに1回だけ作る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  const d = dwg[kind]

  let body
  if (!boards.length) body = <p className="cutlist-empty">板がまだありません。板を追加すると、ここに図面が出ます。</p>
  else if (!d) body = <p className="cutlist-empty">{error || '図面を作っています…'}</p>
  else {
    const s = d.size
    body = (
      <>
        <div className="dwg-wrap">
          {kind === 'third' ? <ThirdAngleSheet d={d} user={user} title={title} /> : <IsoSheet d={d} user={user} title={title} />}
        </div>
        <p className="dwg-note">
          {kind === 'third'
            ? '第三角法：正面図の上に平面図、右に右側面図。実線は見える線、破線はかくれ線。'
            : '等角図：幅は右上へ、奥行きは左上へ30°、高さはまっすぐ上。○の数字は部品の番号、となりの数字はその板の 長さ×幅×厚さ。'}
          尺度1:3（板の厚さ15mm＝方眼1マス）。寸法の単位はmm（実物の大きさ）。全体：幅{s.width}×奥行き{s.depth}×高さ{s.height}。
        </p>
        <PartsTable boards={boards} />
      </>
    )
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet cutlist-sheet drawing-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cutlist-header">
          <h2>図面</h2>
          <div className="dwg-actions">
            <button className="btn-secondary" onClick={() => window.print()} disabled={!d}>印刷する</button>
            <button className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
          </div>
        </div>
        <div className="dwg-tabs" role="tablist" aria-label="図面の種類">
          {[['third', '第三角法（正投影図）'], ['iso', '等角図']].map(([k, label]) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>
        {body}
      </div>
    </div>
  )
}
