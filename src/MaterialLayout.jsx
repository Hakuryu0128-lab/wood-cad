import { GRID } from './drawing'
import { SCALE, PRINT_MAX_W, SquareGrid, DimLine, ArrowDefs, C_DIM } from './drawkit'
// 材料取り図：材料（例 15×150×600）1本ずつに、どの部品をどこから切り出すかを描く。
// ・部品の番号は「部品の一覧」の No.
// ・部品と部品のあいだは、のこぎりの切りしろ
// ・縦びきで幅をせまくした部品は、切り落とす部分を斜線で描く（使わない）
// ・使わずに残る部分は「残り」
// ★尺度1:3・5mm方眼★（2026-12-11 本人の依頼：図面と同じようにマス目に）
// 単位は「紙の上のmm」。材料の長さ600mm → 200mm、幅150mm → 50mm（方眼10マス）。
// 材料の外形は方眼の線に乗る。部品の仕上がり寸法線は、切りしろ（2mm）のぶんだけ方眼からずれる（実際の切り方どおり）。

function Hatch({ id, color = '#9a9a9a' }) {
  return (
    <pattern id={id} width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="2" stroke={color} strokeWidth="0.35" />
    </pattern>
  )
}

const KERF = 2 // 切断線から仕上がり寸法線までの切りしろ（片側。stock.js の CLEARANCE と同じ）
const C_FIN = '#111111' // 仕上がり寸法線
const C_CUT = '#d6001c' // 切断線

// 材料1本の材料取り図。
//   仕上がり寸法線（黒の太い線）… 部品のできあがりの大きさ
//   切断線（赤の破線）……………… のこぎりで切る線。仕上がり寸法線から切りしろ2mm外側
//   寸法線（青）…………………………… 部品の長さ・幅
function StockBar({ u, bar, index, partNo }) {
  const S = SCALE
  const L = 15, T = 15 // 左と上の余白（寸法を書く場所）。方眼にそろえる
  const w = u.stockLength * S
  const h = u.width * S
  const W = Math.ceil((L + w + 10) / GRID) * GRID
  const H = Math.ceil((T + h + 10) / GRID) * GRID
  const hid = `hatch-${u.thickness}-${u.width}-${index}`
  const aid = `arr-${u.thickness}-${u.width}-${index}`
  const X = (mm) => L + mm * S
  const Y = (mm) => T + mm * S
  // 切断線の位置（長さ方向）：部品と部品の間（切りしろ2mm＋2mm の真ん中）、最後の部品のあと（残りがあるとき）
  const cuts = []
  bar.placed.forEach((p, i) => {
    const last = i === bar.placed.length - 1
    if (!last || bar.leftover > 0) cuts.push(p.end + KERF)
  })
  return (
    <figure className="matlayout-bar">
      <figcaption>
        材料 {index + 1}本目（厚さ{u.thickness}×幅{u.width}×長さ{u.stockLength}mm）　使う長さ {Math.round(bar.usedLength)}mm（切りしろ込み）
      </figcaption>
      <svg className="grid-sheet" viewBox={`0 0 ${W} ${H}`} style={{ '--sheet-w': `${Math.min(W, PRINT_MAX_W)}mm` }} role="img" aria-label={`材料${index + 1}本目の材料取り図`}>
        <defs>
          <Hatch id={hid} />
          <ArrowDefs id={aid} />
        </defs>
        <rect x="0" y="0" width={W} height={H} fill="#fff" />
        <SquareGrid w={W} h={H} />
        {/* 材料そのもの */}
        <rect x={X(0)} y={Y(0)} width={w} height={h} fill="#f6efe2" fillOpacity="0.6" stroke="#8a8a8a" strokeWidth="0.25" />
        {bar.placed.map((p, i) => {
          const x = X(p.start)
          const pw0 = (p.end - p.start) * S
          const pw = p.width ?? u.width
          const ph = pw * S
          const ripped = pw < u.width - 0.01
          const no = partNo.get(p.id)
          return (
            <g key={i}>
              {ripped && <rect x={x} y={Y(pw)} width={pw0} height={h - ph} fill={`url(#${hid})`} />}
              {/* 仕上がり寸法線 */}
              <rect x={x} y={Y(0)} width={pw0} height={ph} fill="#e8c08a" fillOpacity="0.55" stroke={C_FIN} strokeWidth="0.5" />
              {/* 縦びきの切断線（幅の方向） */}
              {ripped && pw + KERF < u.width && (
                <line x1={Math.max(X(0), x - KERF * S)} y1={Y(pw + KERF)} x2={Math.min(X(u.stockLength), x + pw0 + KERF * S)} y2={Y(pw + KERF)} stroke={C_CUT} strokeWidth="0.35" strokeDasharray="2 1" />
              )}
              {no != null && (
                <g>
                  <circle cx={x + pw0 / 2} cy={Y(0) + ph / 2} r={Math.min(3, ph / 2 - 0.3)} fill="#fff" stroke={C_FIN} strokeWidth="0.25" />
                  <text x={x + pw0 / 2} y={Y(0) + ph / 2 + 1.1} fontSize={Math.min(3.2, ph * 0.6)} textAnchor="middle" fontWeight="bold">{no}</text>
                </g>
              )}
              {/* 長さの寸法線（仕上がり寸法） */}
              <line x1={x} y1={T - 1} x2={x} y2={T - 7} stroke={C_DIM} strokeWidth="0.15" />
              <line x1={x + pw0} y1={T - 1} x2={x + pw0} y2={T - 7} stroke={C_DIM} strokeWidth="0.15" />
              <DimLine x1={x} y1={T - 5} x2={x + pw0} y2={T - 5} label={p.length} arrow={aid} />
              {/* 縦びきした幅の寸法線（部品の中、右のはし近く） */}
              {ripped && ph > 6 && (
                <DimLine x1={x + pw0 - 3} y1={Y(0)} x2={x + pw0 - 3} y2={Y(pw)} label={pw} vertical arrow={aid} />
              )}
            </g>
          )
        })}
        {/* 切断線（長さの方向） */}
        {cuts.map((c, i) => (
          <line key={'cut' + i} x1={X(c)} y1={Y(0) - 1.5} x2={X(c)} y2={Y(u.width) + 1.5} stroke={C_CUT} strokeWidth="0.35" strokeDasharray="2 1" />
        ))}
        {/* 材料の幅の寸法線（左） */}
        <line x1={L - 1} y1={Y(0)} x2={L - 7} y2={Y(0)} stroke={C_DIM} strokeWidth="0.15" />
        <line x1={L - 1} y1={Y(u.width)} x2={L - 7} y2={Y(u.width)} stroke={C_DIM} strokeWidth="0.15" />
        <DimLine x1={L - 5} y1={Y(0)} x2={L - 5} y2={Y(u.width)} label={u.width} vertical arrow={aid} />
        {bar.leftover > 0 && (
          <text x={X(u.stockLength - bar.leftover / 2)} y={Y(u.width / 2) + 1.2} fontSize="3" textAnchor="middle" fill="#666">
            残り{Math.round(bar.leftover)}
          </text>
        )}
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
      <p className="matlayout-note">○の数字は部品の番号です。切断線は、仕上がり寸法線から切りしろ2mm外側に引きます（部品と部品のあいだは 2mm＋2mm）。斜線は、縦に切って使わない部分です。尺度1:3（方眼1マス＝15mm）。寸法の単位はmm（実物）。</p>
    </div>
  )
}
