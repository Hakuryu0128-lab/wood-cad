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

function StockBar({ u, bar, index, partNo }) {
  const scale = W / u.stockLength
  // 縦横比は本物どおり（細すぎるときだけ最低12px）
  const h = Math.max(12, u.width * scale)
  const sy = h / u.width // 幅方向の倍率（細い材料も見えるように）
  const top = 18
  const svgH = top + h + 22
  const hid = `hatch-${u.thickness}-${u.width}-${index}`
  return (
    <figure className="matlayout-bar">
      <figcaption>
        材料 {index + 1}本目（厚さ{u.thickness}×幅{u.width}×長さ{u.stockLength}mm）
      </figcaption>
      <svg viewBox={`0 0 ${W + 2} ${svgH}`} width="100%" role="img" aria-label={`材料${index + 1}本目の材料取り図`}>
        <defs>
          <Hatch id={hid} />
        </defs>
        {/* 材料そのもの */}
        <rect x={1} y={top} width={W} height={h} fill="#f6efe2" stroke="#4d4d4d" />
        {bar.placed.map((p, i) => {
          const x = 1 + p.start * scale
          const w = Math.max(1, (p.end - p.start) * scale)
          const ph = (p.width ?? u.width) * sy
          const no = partNo.get(p.id)
          return (
            <g key={i}>
              <rect x={x} y={top} width={w} height={ph} fill="#e8c08a" stroke="#4d4d4d" />
              {ph < h - 0.5 && <rect x={x} y={top + ph} width={w} height={h - ph} fill={`url(#${hid})`} stroke="#4d4d4d" strokeDasharray="3 2" />}
              {no != null && (
                <g>
                  <circle cx={x + w / 2} cy={top + Math.min(ph, h) / 2} r={9} fill="#fff" stroke="#0017c1" />
                  <text x={x + w / 2} y={top + Math.min(ph, h) / 2 + 4} fontSize="11" textAnchor="middle" fill="#0017c1" fontWeight="bold">{no}</text>
                </g>
              )}
              {/* 長さの寸法 */}
              <text x={x + w / 2} y={top - 5} fontSize="10" textAnchor="middle" fill="#333">{p.length}</text>
              {/* 縦びきした幅 */}
              {ph < h - 0.5 && w > 34 && (
                <text x={x + 4} y={top + ph - 4} fontSize="9" fill="#333">幅{p.width}</text>
              )}
            </g>
          )
        })}
        {bar.leftover > 0 && (
          <text x={1 + (u.stockLength - bar.leftover / 2) * scale} y={top + h / 2 + 4} fontSize="10" textAnchor="middle" fill="#777">
            残り{Math.round(bar.leftover)}
          </text>
        )}
        <text x={1} y={top + h + 15} fontSize="10" fill="#555">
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
      <p className="matlayout-note">○の数字は部品の番号です。斜線は、縦に切って使わない部分です。部品と部品のあいだには、のこぎりの切りしろ（2mm＋2mm）をとっています。</p>
    </div>
  )
}
