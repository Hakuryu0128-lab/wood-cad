import { useId } from 'react'

// 生材1本を、上から見た形（長さ × 幅）で描く図。切り出した部材を色分けして表示する。
// ★縦横比は本物どおり（2026-12-08 本人の依頼）★：長さ600・幅150の材料なら 4:1 の長方形。
//   以前は長さだけを見て、高さは決まった値で描いていた。
// 縦びきで幅をせまくした部材は、使わない部分を斜線で描く。
// 使われていない部分（残り）は背景色のまま。
const PIECE_COLORS = ['#8a6d3b', '#b08a52']

export default function BarDiagram({ bar, stockLength, stockWidth, width = 220, minHeight = 3, showLabels = false }) {
  const hid = 'bar' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const scale = width / stockLength
  // 本物の縦横比の高さ。細すぎて見えなくなるときだけ minHeight にする
  const height = Math.max(minHeight, (stockWidth || stockLength / 10) * scale)
  const sy = height / (stockWidth || 1)
  const labelHeight = showLabels ? 14 : 0
  const svgH = height + labelHeight

  return (
    <svg width={width} height={svgH} viewBox={`0 0 ${width} ${svgH}`} className="bar-diagram">
      <defs>
        <pattern id={hid} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#9a9a9a" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={width} height={height} rx={2} fill="#eef2f6" stroke="#c7cdd6" strokeWidth="1" />
      {bar.placed.map((p, i) => {
        const x = p.start * scale
        const w = Math.max((p.end - p.start) * scale, 0.5)
        const ph = stockWidth && p.width ? Math.min(height, p.width * sy) : height
        return (
          <g key={i}>
            <rect x={x} y={0} width={w} height={ph} fill={PIECE_COLORS[i % PIECE_COLORS.length]} />
            {ph < height - 0.5 && <rect x={x} y={ph} width={w} height={height - ph} fill={`url(#${hid})`} />}
          </g>
        )
      })}
      {/* 切断線：部材同士の間 */}
      {bar.placed.slice(0, -1).map((p, i) => (
        <line key={`cut-${i}`} x1={p.end * scale} y1={0} x2={p.end * scale} y2={height} stroke="#2a2f36" strokeWidth="1" />
      ))}
      {/* 最後の部材と端材の間の切断線（端材が残る場合のみ） */}
      {bar.placed.length > 0 && bar.leftover > 0 && (
        <line
          x1={bar.placed[bar.placed.length - 1].end * scale}
          y1={0}
          x2={bar.placed[bar.placed.length - 1].end * scale}
          y2={height}
          stroke="#2a2f36"
          strokeWidth="1"
        />
      )}
      <rect x={0} y={0} width={width} height={height} rx={2} fill="none" stroke="#c7cdd6" strokeWidth="1" />
      {showLabels &&
        bar.placed.map((p, i) => (
          <text
            key={`label-${i}`}
            x={((p.start + p.end) / 2) * scale}
            y={height + 11}
            fontSize="9"
            textAnchor="middle"
            fill="#5a616b"
          >
            {p.width && stockWidth && p.width < stockWidth ? `${p.length}×${p.width}` : p.length}
          </text>
        ))}
    </svg>
  )
}
