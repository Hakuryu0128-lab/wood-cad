import { useState } from 'react'

// 選んでいる板を1マス（15mm）ずつ動かすボタン（右下）。
// 2026-12-11：図面の方眼1マス（尺度1:3で5mm）＝実物15mm に合わせて、1cm → 15mm に変更。
// 前後左右は「いま画面に見えている向き」で動く（▲＝画面の奥へ、▶＝画面の右へ）。
// 視点を回しても、押した方向に動くようにするため。
const STEP = 15 // mm = 方眼1マス

export default function DPad({ visible, onMove, onPlaceOnTop, onPlaceOnFloor }) {
  // ふだんはたたんでおく（板はドラッグで動かすのが基本。細かく合わせたいときだけ開く）
  const [collapsed, setCollapsed] = useState(true)
  if (!visible) return null

  if (collapsed) {
    return (
      <button className="dpad-collapsed" onClick={() => setCollapsed(false)} aria-expanded="false">
        1マス（15mm）ずつ動かす ▲
      </button>
    )
  }

  return (
    <div className="dpad" role="group" aria-label="板を1マス（15mm）ずつ動かす">
      <button className="dpad-label" onClick={() => setCollapsed(true)} aria-expanded="true">
        1マス（15mm）ずつ動かす ▼
      </button>
      <div className="dpad-grid">
        <div />
        <button className="dpad-btn" onClick={() => onMove(0, 0, STEP)} aria-label="奥へ動かす">▲</button>
        <div />
        <button className="dpad-btn" onClick={() => onMove(-STEP, 0, 0)} aria-label="左へ動かす">◀</button>
        <div className="dpad-center">前後<br />左右</div>
        <button className="dpad-btn" onClick={() => onMove(STEP, 0, 0)} aria-label="右へ動かす">▶</button>
        <div />
        <button className="dpad-btn" onClick={() => onMove(0, 0, -STEP)} aria-label="手前へ動かす">▼</button>
        <div />
      </div>
      <div className="dpad-row">
        <button className="dpad-btn wide" onClick={() => onMove(0, STEP, 0)}>上へ</button>
        <button className="dpad-btn wide" onClick={() => onMove(0, -STEP, 0)}>下へ</button>
      </div>
      <div className="dpad-row">
        <button className="dpad-btn wide small-text" onClick={onPlaceOnTop} aria-label="下にある板の上に乗せる">上に乗せる</button>
        <button className="dpad-btn wide small-text" onClick={onPlaceOnFloor}>床に下ろす</button>
      </div>
    </div>
  )
}
