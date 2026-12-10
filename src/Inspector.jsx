import { useEffect, useState } from 'react'
import { getOrientation } from './geometry'
import CornerEditor from './CornerEditor'

// 選んでいる板の設定パネル（右上）。
// 向きは「寝かせる／横に立てる／縦に立てる」を絵で選び、「上から見て90°回す」で向きを変える。
// （以前の「向き(Y軸)」「立てる(X軸)」は、押すとどちらに動くか分かりにくかったため置き換えた）

// 等角図で直方体を描く（w=左右, h=高さ, d=奥行き）
function IsoBox({ w, h, d, highlight }) {
  const c = Math.cos(Math.PI / 6)
  const s = 0.5
  const P = (x, y, z) => [(x - z) * c, (x + z) * s - y]
  const pts = (arr) => arr.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')
  const top = [P(0, h, 0), P(w, h, 0), P(w, h, d), P(0, h, d)]
  const left = [P(0, 0, d), P(w, 0, d), P(w, h, d), P(0, h, d)]
  const right = [P(w, 0, 0), P(w, 0, d), P(w, h, d), P(w, h, 0)]
  // 絵がはみ出して見切れないよう、描いた形の範囲に合わせて枠（viewBox）を決める
  const all = [...top, ...left, ...right]
  const pad = 2
  const minX = Math.min(...all.map((p) => p[0])) - pad
  const maxX = Math.max(...all.map((p) => p[0])) + pad
  const minY = Math.min(...all.map((p) => p[1])) - pad
  const maxY = Math.max(...all.map((p) => p[1])) + pad
  const stroke = highlight ? '#0017c1' : '#4d4d4d'
  return (
    <svg viewBox={`${minX.toFixed(1)} ${minY.toFixed(1)} ${(maxX - minX).toFixed(1)} ${(maxY - minY).toFixed(1)}`} width="64" height="44" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <polygon points={pts(top)} fill="#e8c08a" stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />
      <polygon points={pts(left)} fill="#c08a55" stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />
      <polygon points={pts(right)} fill="#a8713f" stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}

const ORIENTATIONS = [
  { kind: 'flat', label: '寝かせる', box: { w: 44, h: 5, d: 20 } },
  { kind: 'side', label: '横に立てる', box: { w: 44, h: 20, d: 5 } },
  { kind: 'upright', label: '縦に立てる', box: { w: 5, h: 40, d: 20 } },
]

export default function Inspector({ board, onChange, onRotate, onOrientation, onToggleLock, onDelete, onDeselect, checkLength, checkWidth, onWidth, tab: tabProp, onTab, cornerSel, onCornerSel, cameraRef }) {
  // たたむと見出しだけの細い帯になり、3Dの作業領域が広がる
  const [collapsed, setCollapsed] = useState(false)
  // パネルを短くするため、内容を3つのタブに分けて、選んだタブだけを出す
  const [tabLocal, setTabLocal] = useState('orient')
  const tab = tabProp ?? tabLocal
  const setTab = onTab || setTabLocal
  // 長さは入力中の値を別に持ち、使える長さのときだけ板に反映する
  // （以前は入力したそばから反映していたため、生材より長い板や材料が足りない板ができてしまっていた）
  const [lengthDraft, setLengthDraft] = useState('')
  const [lengthError, setLengthError] = useState('')
  const boardId = board?.id
  const boardLength = board?.length
  useEffect(() => {
    setLengthDraft(boardLength == null ? '' : String(boardLength))
    setLengthError('')
  }, [boardId, boardLength])
  // 幅（縦びき）も長さと同じく、入力中の値を別に持つ
  const [widthDraft, setWidthDraft] = useState('')
  const [widthError, setWidthError] = useState('')
  const boardWidth = board?.width
  useEffect(() => {
    setWidthDraft(boardWidth == null ? '' : String(boardWidth))
    setWidthError('')
  }, [boardId, boardWidth])
  if (!board) return null
  const fullWidth = board.stockWidth ?? board.width
  const ripped = board.width < fullWidth

  const changeWidth = (e) => setWidthText(e.target.value)
  // 幅も15mmずつ変えるボタン（せまくするだけ。材料の幅より広くはしない）
  const stepWidth = (d) => {
    const cur = Number(widthDraft) || board.width
    const next = Math.round(cur / 15) * 15 + d
    setWidthText(String(Math.min(fullWidth, Math.max(15, next))))
  }
  const setWidthText = (text) => {
    setWidthDraft(text)
    const v = Number(text)
    if (text === '' || !Number.isFinite(v) || v <= 0) {
      setWidthError('幅を入力してください')
      return
    }
    const err = checkWidth ? checkWidth(board.id, v) : ''
    setWidthError(err)
    if (!err && onWidth) onWidth(board.id, v)
  }
  const blurWidth = () => {
    if (String(board.width) !== widthDraft) setWidthDraft(String(board.width))
  }

  const orientation = getOrientation(board.rotation)

  const changeLength = (e) => setLengthText(e.target.value)
  // iPadには入力欄の▲▼が無いので、15mmずつ増やす・減らすボタンも置く
  const stepLength = (d) => {
    const cur = Number(lengthDraft) || board.length
    setLengthText(String(Math.max(15, Math.round(cur / 15) * 15 + d)))
  }
  const setLengthText = (text) => {
    setLengthDraft(text)
    const v = Number(text)
    if (text === '' || !Number.isFinite(v) || v <= 0) {
      setLengthError('長さを入力してください')
      return
    }
    const err = checkLength ? checkLength(board.id, v) : ''
    setLengthError(err)
    if (!err) onChange(board.id, { length: v })
  }

  // 入力欄から離れたとき、使えない値が残っていたら今の板の長さに戻す（理由の表示は残す）
  const blurLength = () => {
    if (String(board.length) !== lengthDraft) setLengthDraft(String(board.length))
  }

  return (
    <div className="inspector" role="region" aria-label="選択中の板">
      <div className="inspector-header">
        <span className="inspector-title">選択中の板</span>
        {!board.locked && !collapsed && (
          <button className="lock-btn" onClick={() => onToggleLock(board.id)} aria-label="この板を固定する">
            固定
          </button>
        )}
        <button
          className="icon-btn small"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'パネルを開く' : 'パネルをたたむ'}
        >
          {collapsed ? '▼' : '▲'}
        </button>
        <button className="icon-btn" onClick={onDeselect} aria-label="選択をやめる">
          ×
        </button>
      </div>

      <div className="inspector-body" hidden={collapsed}>
      <p className="profile-readout">
        厚さ {board.thickness}mm × 幅 {board.width}mm × 長さ {board.length}mm
        {ripped && <span className="profile-rip">（幅{fullWidth}mmの材料を縦に切る）</span>}
      </p>

      {board.locked ? (
        <>
          <div className="lock-notice" role="status">
            この板は固定されています。動かしたり、向きや長さを変えたりするときは、固定を解除してください。
          </div>
          <button className="dads-btn outline md wide" onClick={() => onToggleLock(board.id)}>
            固定を解除する
          </button>
        </>
      ) : (
        <>
          <div className="insp-tabs" role="tablist" aria-label="設定する内容">
            {[['orient', '向き'], ['size', '長さ・幅'], ['corner', '角']].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'orient' && (
            <div role="tabpanel" aria-label="向き">
          <div className="field">
            <span className="field-label">板の向き</span>
            <div className="orient-grid" role="group" aria-label="板の向き">
              {ORIENTATIONS.map((o) => (
                <button
                  key={o.kind}
                  className={`orient-btn ${orientation === o.kind ? 'is-on' : ''}`}
                  aria-pressed={orientation === o.kind}
                  onClick={() => onOrientation(board.id, o.kind)}
                >
                  <IsoBox {...o.box} highlight={orientation === o.kind} />
                  <span>{o.label}</span>
                </button>
              ))}
            </div>
            <button className="dads-btn outline md wide" onClick={() => onRotate(board.id, 'y', 90)}>
              ↺ 上から見て90°回す
            </button>
          </div>

            </div>
          )}

          {tab === 'size' && (
            <div role="tabpanel" aria-label="長さ・幅・木目">
          <div className="field">
            <label className="field-label" htmlFor="insp-length">
              長さ（mm）
            </label>
            <input
              id="insp-length"
              className="dads-input"
              type="number"
              inputMode="numeric"
              min="15"
              step="15"
              value={lengthDraft}
              onChange={changeLength}
              onBlur={blurLength}
              aria-invalid={lengthError ? 'true' : 'false'}
              aria-describedby={lengthError ? 'insp-length-error' : undefined}
            />
            <div className="length-steps" role="group" aria-label="長さを15mmずつ変える">
              <button className="dads-btn outline sm" onClick={() => stepLength(-15)}>−15mm</button>
              <button className="dads-btn outline sm" onClick={() => stepLength(15)}>＋15mm</button>
            </div>
            {lengthError && (
              <p id="insp-length-error" className="field-error" role="alert">
                {lengthError}
              </p>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="insp-width">
              幅（mm）
            </label>
            <input
              id="insp-width"
              className="dads-input"
              type="number"
              inputMode="numeric"
              min="15"
              step="15"
              max={fullWidth}
              value={widthDraft}
              onChange={changeWidth}
              onBlur={blurWidth}
              aria-invalid={widthError ? 'true' : 'false'}
              aria-describedby={widthError ? 'insp-width-error' : 'insp-width-note'}
            />
            <div className="length-steps" role="group" aria-label="幅を15mmずつ変える">
              <button className="dads-btn outline sm" onClick={() => stepWidth(-15)} disabled={board.width <= 15}>−15mm</button>
              <button className="dads-btn outline sm" onClick={() => stepWidth(15)} disabled={board.width >= fullWidth}>＋15mm</button>
            </div>
            {widthError ? (
              <p id="insp-width-error" className="field-error" role="alert">
                {widthError}
              </p>
            ) : (
              <p id="insp-width-note" className="width-note">
                {ripped
                  ? `幅${fullWidth}mmの材料を縦に切って${board.width}mmにします。切り落とした残りは使いません。`
                  : `材料の幅は${fullWidth}mmです。せまくすると、縦に切って幅をせまくします（15mmきざみ）。`}
              </p>
            )}
            {ripped && (
              <button className="dads-btn outline sm wide" onClick={() => onWidth && onWidth(board.id, fullWidth)}>
                元の幅（{fullWidth}mm）に戻す
              </button>
            )}
          </div>

          {/* 木目の向きは変えられない（材料は長さ方向に木目が通っているため。2026-12-08 本人の依頼） */}
          <p className="grain-readout">木目の向き：{board.grainAxis === 'Z' ? '幅方向' : '長さ方向'}（材料のとおりなので変えられません）</p>

            </div>
          )}

          {tab === 'corner' && (
            <div role="tabpanel" aria-label="角">
          <CornerEditor board={board} onChange={onChange} embedded sel={cornerSel} onSel={onCornerSel} cameraRef={cameraRef} />

            </div>
          )}

          <button className="dads-btn text-danger md wide" onClick={() => onDelete(board.id)}>
            この板を削除する
          </button>
        </>
      )}
      </div>
    </div>
  )
}
