import { useEffect, useState } from 'react'

// 図面：第三角法の正投影図（平面図・正面図・右側面図）と等角図を、1枚にならべて出す。（2026-12-08）
// 第三角法の並べ方：正面図の「上」に平面図、正面図の「右」に右側面図。
// 3つの図は同じ縮尺なので、正面図と平面図の左右の幅、正面図と右側面図の高さがそろう。
// 実線は見える線、破線はかくれ線（見えない所にある線）。
function Dim({ x1, y1, x2, y2, label, vertical }) {
  // 寸法線（両はしに矢印）
  const mid = [(x1 + x2) / 2, (y1 + y2) / 2]
  return (
    <g className="dwg-dim">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0017c1" strokeWidth="1" markerStart="url(#dwg-arrow)" markerEnd="url(#dwg-arrow)" />
      <text
        x={vertical ? mid[0] - 6 : mid[0]}
        y={vertical ? mid[1] : mid[1] - 5}
        fontSize="12"
        fill="#0017c1"
        textAnchor="middle"
        transform={vertical ? `rotate(-90 ${mid[0] - 6} ${mid[1]})` : undefined}
      >
        {label}
      </text>
    </g>
  )
}

export default function DrawingSheet({ open, onClose, boards, drawRef, user, title }) {
  const [dwg, setDwg] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    try {
      const d = drawRef?.current ? drawRef.current(boards) : null
      setDwg(d)
      if (!d && boards.length) setError('図面を作れませんでした。もう一度開いてください。')
    } catch {
      setDwg(null)
      setError('図面を作れませんでした。もう一度開いてください。')
    }
    // 開いたときに1回だけ作る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  let body
  if (!boards.length) {
    body = <p className="cutlist-empty">板がまだありません。板を追加すると、ここに図面が出ます。</p>
  } else if (!dwg) {
    body = <p className="cutlist-empty">{error || '図面を作っています…'}</p>
  } else {
    const { views, gap, pad, dims } = dwg
    const DL = 34 // 寸法線を描く場所
    const top = views.top, front = views.front, right = views.right, iso = views.iso
    // 配置（左上が原点）
    const ox = DL
    // 上の段（平面図と等角図）。等角図は右上の空いている場所に入る大きさで描く
    const rightX0 = ox + front.w + gap
    const isoAreaW = Math.max(right.w, 300)
    const isoAreaH = Math.max(top.h, 200)
    const k = Math.min(1, isoAreaW / iso.w, isoAreaH / iso.h)
    const isoW = iso.w * k, isoH = iso.h * k
    const rowH = Math.max(top.h, isoH)
    const rowTop = 22
    const topY = rowTop + rowH - top.h // 平面図は上の段の下にそろえる（正面図との間をあけすぎない）
    const frontY = rowTop + rowH + gap
    const rightX = rightX0
    const isoX = rightX + (isoAreaW - isoW) / 2
    const isoY = rowTop + (rowH - isoH) / 2
    const W = rightX + Math.max(right.w, isoAreaW) + 10
    const H = frontY + front.h + DL + 18
    body = (
      <div className="dwg-wrap">
        <svg className="dwg" viewBox={`0 0 ${W} ${H}`} width={W} style={{ maxWidth: '100%', height: 'auto' }} role="img" aria-label="図面（第三角法と等角図）">
          <defs>
            <marker id="dwg-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,1 L10,5 L0,9 z" fill="#0017c1" />
            </marker>
          </defs>
          <image href={top.url} x={ox} y={topY} width={top.w} height={top.h} />
          <image href={front.url} x={ox} y={frontY} width={front.w} height={front.h} />
          <image href={right.url} x={rightX} y={frontY} width={right.w} height={right.h} />
          <image href={iso.url} x={isoX} y={isoY} width={isoW} height={isoH} />
          {/* 図の名前 */}
          <text x={ox + top.w / 2} y={topY - 4} fontSize="13" textAnchor="middle" fontWeight="bold">平面図</text>
          <text x={ox + front.w / 2} y={frontY + front.h + DL + 14} fontSize="13" textAnchor="middle" fontWeight="bold">正面図</text>
          <text x={rightX + right.w / 2} y={frontY + front.h + DL + 14} fontSize="13" textAnchor="middle" fontWeight="bold">右側面図</text>
          <text x={isoX + isoW / 2} y={isoY - 4} fontSize="13" textAnchor="middle" fontWeight="bold">等角図</text>
          {/* 投影図どうしの対応（細い一点鎖線） */}
          <line x1={ox + pad} y1={topY + top.h - pad} x2={ox + pad} y2={frontY + pad} stroke="#bbb" strokeDasharray="8 3 2 3" />
          <line x1={ox + front.w - pad} y1={topY + top.h - pad} x2={ox + front.w - pad} y2={frontY + pad} stroke="#bbb" strokeDasharray="8 3 2 3" />
          <line x1={ox + front.w - pad} y1={frontY + pad} x2={rightX + pad} y2={frontY + pad} stroke="#bbb" strokeDasharray="8 3 2 3" />
          {/* 全体の寸法：幅（正面図の下）、高さ（正面図の左）、奥行き（右側面図の下） */}
          <Dim x1={ox + pad} y1={frontY + front.h + 16} x2={ox + front.w - pad} y2={frontY + front.h + 16} label={`${dims.width}`} />
          <Dim x1={ox - 12} y1={frontY + pad} x2={ox - 12} y2={frontY + front.h - pad} label={`${dims.height}`} vertical />
          <Dim x1={rightX + pad} y1={frontY + front.h + 16} x2={rightX + right.w - pad} y2={frontY + front.h + 16} label={`${dims.depth}`} />
        </svg>
        <p className="dwg-note">
          第三角法：正面図の上に平面図、右に右側面図をかいています。実線は見える線、破線（- - -）はかくれ線です。寸法の単位はmm（全体の大きさ：幅{dims.width}×奥行き{dims.depth}×高さ{dims.height}）。
        </p>
      </div>
    )
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet cutlist-sheet drawing-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cutlist-header">
          <h2>図面（第三角法・等角図）</h2>
          <div className="dwg-actions">
            <button className="btn-secondary" onClick={() => window.print()}>印刷する</button>
            <button className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
          </div>
        </div>
        <div className="cutlist-meta">
          <span>番号 {user?.num || '　　'}</span>
          <span>名前 {user?.name || '　　　　'}</span>
          {title && <span>{title}</span>}
          <span>{new Date().toLocaleDateString('ja-JP')}</span>
        </div>
        {body}
      </div>
    </div>
  )
}
