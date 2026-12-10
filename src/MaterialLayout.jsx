// 材料取り図：材料（例 15×150×600）1本ずつに、どの部品をどこから切り出すかを描く。
// ・部品の番号は「部品の一覧」の No.
// ・部品と部品のあいだは、のこぎりの切りしろ
// ・縦びきで幅をせまくした部品は、切り落とす部分を斜線で描く（使わない）
// ・使わずに残る部分は「残り」
const W = 520 // 材料の長さを描く幅（px）

function Hatch({ id, color = '#b8b8b8' }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth="2" />
    </pattern>
  )
}

const KERF = 2 // 切断線から仕上がり寸法線までの切りしろ（片側。stock.js の CLEARANCE と同じ）
const C_FIN = '#111111' // 仕上がり寸法線
const C_CUT = '#d6001c' // 切断線
const C_DIM = '#0017c1' // 寸法線

function Arrow({ id }) {
  return (
    <marker id={id} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
      <path d="M0,1.5 L10,5 L0,8.5 z" fill={C_DIM} />
    </marker>
  )
}

// 材料1本の材料取り図。
//   仕上がり寸法線（黒の太い線）… 部品のできあがりの大きさ
//   切断線（赤の破線）……………… のこぎりで切る線。仕上がり寸法線から切りしろ2mm外側
//   寸法線（青）…………………………… 部品の長さ・幅
function StockBar({ u, bar, index, partNo }) {
  const scale = W / u.stockLength
  // 縦横比は本物どおり（細すぎるときだけ最低12px）
  const h = Math.max(12, u.width * scale)
  const sy = h / u.width
  const left = 34 // 材料の幅の寸法を書く場所
  const top = 30 // 部品の長さの寸法を書く場所
  const svgW = left + W + 6
  const svgH = top + h + 28
  const hid = `hatch-${u.thickness}-${u.width}-${index}`
  const aid = `arr-${u.thickness}-${u.width}-${index}`
  const X = (mm) => left + mm * scale
  const Y = (mm) => top + mm * sy
  // 切断線の位置（長さ方向）：部品と部品の間（切りしろ2mm＋2mm の真ん中）、最後の部品のあと（残りがあるとき）
  const cuts = []
  bar.placed.forEach((p, i) => {
    const last = i === bar.placed.length - 1
    if (!last || bar.leftover > 0) cuts.push(p.end + KERF)
  })
  return (
    <figure className="matlayout-bar">
      <figcaption>
        材料 {index + 1}本目（厚さ{u.thickness}×幅{u.width}×長さ{u.stockLength}mm）
      </figcaption>
      <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" role="img" aria-label={`材料${index + 1}本目の材料取り図`}>
        <defs>
          <Hatch id={hid} />
          <Arrow id={aid} />
        </defs>
        {/* 材料そのもの */}
        <rect x={X(0)} y={Y(0)} width={W} height={h} fill="#f6efe2" stroke="#8a8a8a" />
        {bar.placed.map((p, i) => {
          const x = X(p.start)
          const w = Math.max(1, (p.end - p.start) * scale)
          const pw = p.width ?? u.width
          const ph = pw * sy
          const ripped = pw < u.width - 0.01
          const no = partNo.get(p.id)
          return (
            <g key={i}>
              {/* 縦びきで使わない部分 */}
              {ripped && <rect x={x} y={Y(pw)} width={w} height={h - ph} fill={`url(#${hid})`} />}
              {/* 仕上がり寸法線 */}
              <rect x={x} y={Y(0)} width={w} height={ph} fill="#e8c08a" stroke={C_FIN} strokeWidth="1.8" />
              {/* 縦びきの切断線（幅の方向）：仕上がり寸法線から切りしろの外側 */}
              {ripped && pw + KERF < u.width && (
                <line x1={Math.max(X(0), x - KERF * scale)} y1={Y(pw + KERF)} x2={Math.min(X(u.stockLength), x + w + KERF * scale)} y2={Y(pw + KERF)} stroke={C_CUT} strokeWidth="1.2" strokeDasharray="5 3" />
              )}
              {no != null && (
                <g>
                  <circle cx={x + w / 2} cy={Y(0) + Math.min(ph, h) / 2} r={9} fill="#fff" stroke={C_FIN} />
                  <text x={x + w / 2} y={Y(0) + Math.min(ph, h) / 2 + 4} fontSize="11" textAnchor="middle" fontWeight="bold">{no}</text>
                </g>
              )}
              {/* 長さの寸法線（仕上がり寸法） */}
              <line x1={x} y1={top - 4} x2={x} y2={top - 16} stroke={C_DIM} strokeWidth="0.6" />
              <line x1={x + w} y1={top - 4} x2={x + w} y2={top - 16} stroke={C_DIM} strokeWidth="0.6" />
              <line x1={x} y1={top - 12} x2={x + w} y2={top - 12} stroke={C_DIM} strokeWidth="0.8" markerStart={`url(#${aid})`} markerEnd={`url(#${aid})`} />
              <text x={x + w / 2} y={top - 15} fontSize="10" textAnchor="middle" fill={C_DIM}>{p.length}</text>
              {/* 縦びきした幅の寸法線（部品の中、右のはし近く） */}
              {ripped && ph > 14 && (
                <g>
                  <line x1={x + w - 8} y1={Y(0)} x2={x + w - 8} y2={Y(pw)} stroke={C_DIM} strokeWidth="0.8" markerStart={`url(#${aid})`} markerEnd={`url(#${aid})`} />
                  <text x={x + w - 11} y={Y(pw / 2) + 3} fontSize="9" textAnchor="end" fill={C_DIM}>{pw}</text>
                </g>
              )}
            </g>
          )
        })}
        {/* 切断線（長さの方向） */}
        {cuts.map((c, i) => (
          <line key={'cut' + i} x1={X(c)} y1={Y(0) - 3} x2={X(c)} y2={Y(u.width) + 3} stroke={C_CUT} strokeWidth="1.2" strokeDasharray="5 3" />
        ))}
        {/* 材料の幅の寸法線（左） */}
        <line x1={left - 4} y1={Y(0)} x2={left - 18} y2={Y(0)} stroke={C_DIM} strokeWidth="0.6" />
        <line x1={left - 4} y1={Y(u.width)} x2={left - 18} y2={Y(u.width)} stroke={C_DIM} strokeWidth="0.6" />
        {h > 16 && <line x1={left - 14} y1={Y(0)} x2={left - 14} y2={Y(u.width)} stroke={C_DIM} strokeWidth="0.8" markerStart={`url(#${aid})`} markerEnd={`url(#${aid})`} />}
        <text x={left - 17} y={Y(u.width / 2) + 3} fontSize="9" textAnchor="end" fill={C_DIM}>{u.width}</text>
        {bar.leftover > 0 && (
          <text x={X(u.stockLength - bar.leftover / 2)} y={Y(u.width / 2) + 4} fontSize="10" textAnchor="middle" fill="#777">
            残り{Math.round(bar.leftover)}
          </text>
        )}
        <text x={left} y={top + h + 18} fontSize="10" fill="#555">
          使う長さ {Math.round(bar.usedLength)}mm（切りしろ込み）／{u.stockLength}mm
        </text>
      </svg>
    </figure>
  )
}

export default function MaterialLayout({ usage = [], partNo }) {
  const rows = usage
    .filter((u) => u.count > 0)
    .map((u) => {
      // 数の決まっていない材料も、必要な本数ぶん描く
      if (u.quantity != null) return { u, bars: u.bars.filter((b) => b.placed.length > 0), lack: !u.fits }
      return { u, bars: u.bars, lack: false }
    })
  if (rows.length === 0) return <p className="cutlist-empty">板を追加すると、ここに材料取り図が出ます。</p>
  return (
    <div className="matlayout">
      {rows.map(({ u, bars, lack }) => (
        <section key={`${u.thickness}x${u.width}`} className="matlayout-group">
          {bars.map((bar, i) => (
            <StockBar key={i} u={u} bar={bar} index={i} partNo={partNo} />
          ))}
          {lack && <p className="field-error">この材料では足りません。入りきらない部品があります。</p>}
        </section>
      ))}
      <div className="matlayout-legend" aria-label="線の種類">
        <span><svg width="34" height="10" aria-hidden="true"><line x1="2" y1="5" x2="32" y2="5" stroke="#111" strokeWidth="2.4" /></svg>仕上がり寸法線</span>
        <span><svg width="34" height="10" aria-hidden="true"><line x1="2" y1="5" x2="32" y2="5" stroke="#d6001c" strokeWidth="1.6" strokeDasharray="5 3" /></svg>切断線</span>
        <span><svg width="34" height="10" aria-hidden="true"><line x1="2" y1="5" x2="32" y2="5" stroke="#0017c1" strokeWidth="1" /></svg>寸法線</span>
      </div>
      <p className="matlayout-note">○の数字は部品の番号です。切断線は、仕上がり寸法線から切りしろ2mm外側に引きます（部品と部品のあいだは 2mm＋2mm）。斜線は、縦に切って使わない部分です。寸法の単位はmm。</p>
    </div>
  )
}
