import { hasCorners } from './corners'

// 同じ厚み・幅・長さ・木目方向の板をまとめて「◯枚」とカウントする
export function groupBoards(boards) {
  const map = new Map()
  boards.forEach((b) => {
    // 角の加工が違う板は別の行にする
    const corners = hasCorners(b) ? b.corners : null
    const stockWidth = b.stockWidth && b.stockWidth !== b.width ? b.stockWidth : null
    const key = `${b.thickness}x${b.width}x${stockWidth}x${b.length}x${b.grainAxis}x${JSON.stringify(corners)}`
    if (!map.has(key)) {
      map.set(key, { ids: [], thickness: b.thickness, width: b.width, stockWidth, length: b.length, grainAxis: b.grainAxis, corners, count: 0 })
    }
    map.get(key).count += 1
    map.get(key).ids.push(b.id)
  })
  return Array.from(map.values()).sort((a, b) => b.length - a.length || b.width - a.width || b.thickness - a.thickness)
}

// 板の id → 部品の番号（部品図の「部品の一覧」の No.）。図面の部品番号も同じ番号にする
export function partNumbers(boards) {
  const m = new Map()
  groupBoards(boards).forEach((g, i) => g.ids.forEach((id) => m.set(id, i + 1)))
  return m
}
