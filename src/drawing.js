import * as THREE from 'three'
import { hasCorners } from './corners'
import { makeShapedBoardGeometry } from './boardGeometry'

// 図面（第三角法の正投影図・等角図）を描くための画像と寸法を作る。（2026-12-08、2026-12-10 作り直し）
//
// ★紙に描くときと同じ決まりで描く★（本人の授業のやり方）
//   ・図面は実物の 1/3 の大きさ（尺度 1:3）。板の厚さ15mm → 図面上5mm＝方眼1マス
//   ・正投影図は 5mm方眼のノート、等角図は 5mmの等角図用シートに描かせている
//   ・板の長さを15mmきざみにしたのは、この方眼でちょうど描けるようにするため
// なので、ここで作る図面の単位は「紙の上のmm」（実物のmm ÷ 3）。方眼の線も5mmずつ引く。
//
// 板の形は、3Dの画面と同じ WebGL を使って平行投影で写した画像（輪郭線＝実線、かくれ線＝破線）にする。
// 面は色を塗らずに奥行きだけ書く（後ろの線を隠すため）ので、方眼の線が紙のように透けて見える。
//
// ワールドの向き：X＝左右（右が＋）、Y＝上下（上が＋）、Z＝前後（手前が＋）。
//   正面図   … 手前（＋Z）から見る
//   平面図   … 真上（＋Y）から見る。図の下側が手前
//   右側面図 … 右（＋X）から見る。図の左側が手前
//   等角図   … 右・手前・上（1,1,1 の向き）から。幅は右上へ30°、奥行きは左上へ30°、高さは縦

export const PAPER_SCALE = 1 / 3 // 実物 1mm → 紙 1/3 mm
export const GRID = 5 // 方眼の1マス（紙の上のmm）
const PPM = 8 // 紙1mmを何ピクセルの画像にするか（印刷してもきれいに）

function boxOfBoard(b) {
  const geo = new THREE.BoxGeometry(b.length, b.thickness, b.width)
  const m = new THREE.Mesh(geo)
  m.quaternion.set(...b.rotation)
  m.position.set(...b.position)
  m.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(m)
  geo.dispose()
  return box
}
function boardsBox(boards) {
  const box = new THREE.Box3()
  boards.forEach((b) => box.union(boxOfBoard(b)))
  return box
}

// 板の形を「輪郭線・かくれ線」で並べた scene を作る。面は奥行きだけ書く（色は塗らない）
function buildScene(boards, pxPerMm, withHidden) {
  const scene = new THREE.Scene()
  const disposables = []
  const faceMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const lineMat = new THREE.LineBasicMaterial({ color: '#000000' })
  // かくれ線：面より奥にある線だけを破線で描く（紙の上で 約1.5mm の線・約1mm のすき間）。pxPerMm＝実物1mmあたりの画像のピクセル
  // （LineDashedMaterial の破線はこの描き方では効かなかったので、線を自分で短く切って破線にする）
  const hiddenMat = new THREE.LineBasicMaterial({ color: '#888888', depthFunc: THREE.GreaterDepth, depthWrite: false })
  const dash = 12 / pxPerMm, gap = 8 / pxPerMm
  disposables.push(faceMat, lineMat, hiddenMat)
  boards.forEach((b) => {
    const geo = hasCorners(b)
      ? makeShapedBoardGeometry({ length: b.length, thickness: b.thickness, width: b.width, grainAxis: b.grainAxis, corners: b.corners })
      : new THREE.BoxGeometry(b.length, b.thickness, b.width)
    const edges = new THREE.EdgesGeometry(geo, 25)
    disposables.push(geo, edges)
    const g = new THREE.Group()
    g.quaternion.set(...b.rotation)
    g.position.set(...b.position)
    const mesh = new THREE.Mesh(geo, faceMat)
    mesh.renderOrder = 0
    const line = new THREE.LineSegments(edges, lineMat)
    // 見える線（実線）は、かくれ線のあとに描く。同じ場所に重なったら実線が勝つように
    line.renderOrder = 2
    g.add(mesh, line)
    if (withHidden) {
      const dashed = dashedEdges(edges, dash, gap)
      disposables.push(dashed)
      const hidden = new THREE.LineSegments(dashed, hiddenMat)
      hidden.renderOrder = 1
      g.add(hidden)
    }
    scene.add(g)
  })
  return { scene, dispose: () => disposables.forEach((d) => d.dispose()) }
}

// 線分を、dash の長さの線と gap のすき間に切り分けた線分にする（かくれ線の破線）
function dashedEdges(edges, dash, gap) {
  const p = edges.getAttribute('position')
  const out = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), dir = new THREE.Vector3()
  for (let i = 0; i < p.count; i += 2) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    // 重なって見える線どうしで破線の位置がずれないよう、向きをそろえ、位置の基準もそろえる
    // （ずれると、すき間を別の線が埋めて実線に見えてしまう）
    if (b.x + b.y + b.z < a.x + a.y + a.z) { const t = a.clone(); a.copy(b); b.copy(t) }
    const len = a.distanceTo(b)
    if (len < 1e-6) continue
    dir.subVectors(b, a).normalize()
    const period = dash + gap
    const phase = ((a.dot(dir) % period) + period) % period
    for (let t = -phase; t < len; t += period) {
      const s0 = Math.max(0, t), e = Math.min(len, t + dash)
      if (e <= s0) continue
      out.push(a.x + dir.x * s0, a.y + dir.y * s0, a.z + dir.z * s0, a.x + dir.x * e, a.y + dir.y * e, a.z + dir.z * e)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return g
}

// camera で写した画像（背景は透明の PNG の dataURL）。W,H はピクセル
function renderToImage(gl, scene, camera, W, H) {
  W = Math.max(2, Math.round(W))
  H = Math.max(2, Math.round(H))
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 })
  const prevTarget = gl.getRenderTarget()
  const prevClear = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  try {
    gl.setRenderTarget(rt)
    gl.setClearColor('#000000', 0) // 黒・透明（線のふちの色が白に混ざらないように）
    gl.clear()
    gl.render(scene, camera)
    const px = new Uint8Array(W * H * 4)
    gl.readRenderTargetPixels(rt, 0, 0, W, H, px)
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(W, H)
    const d = img.data
    // WebGL は下の行から並ぶので上下を入れかえる。線は黒・灰色なので「色＝黒、濃さ＝アルファ」に直す
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W * 4
      for (let x = 0; x < W; x++) {
        const i = src + x * 4, o = (y * W + x) * 4
        const a = px[i + 3]
        const lum = a ? (px[i] + px[i + 1] + px[i + 2]) / 3 / (a / 255) : 0
        d[o] = d[o + 1] = d[o + 2] = lum > 30 ? 110 : 0 // かくれ線（灰色で描いた線）は少しうすく
        d[o + 3] = a ? Math.min(255, a * 2) : 0 // 線のふちがうすくなりすぎないよう、濃くする
      }
    }
    // WebGL の線は1ピクセルしか出ないので、となりへ広げて太くする（紙の上で 約0.4mm）
    const src = new Uint8ClampedArray(d)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4
        for (const [dx, dy] of [[-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1]]) {
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
          const j = (ny * W + nx) * 4
          if (src[j + 3] > d[o + 3]) { d[o] = src[j]; d[o + 1] = src[j + 1]; d[o + 2] = src[j + 2]; d[o + 3] = src[j + 3] }
        }
      }
    }
    ctx.putImageData(img, 0, 0)
    return c.toDataURL('image/png')
  } finally {
    gl.setRenderTarget(prevTarget)
    gl.setClearColor(prevClear, prevAlpha)
    rt.dispose()
  }
}

const round = (v) => Math.round(v * 2) / 2 // 0.5mm単位
// 板の端の位置（重なりなく並べた、ばらばらの値）
function edges(list) {
  const out = []
  list.map(round).sort((a, b) => a - b).forEach((v) => { if (!out.length || v - out[out.length - 1] > 0.6) out.push(v) })
  return out
}

// 作品の正面（front：Y軸まわりの角度）が手前（＋Z）に来るように、板の位置と向きをまとめて回す（2026-12-11）
// 正面が決まっていないと、後ろから見た図になってしまうことがあるため
export function rotateForFront(boards, front = 0) {
  if (!front) return boards
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-front * Math.PI) / 180)
  return boards.map((b) => {
    const p = new THREE.Vector3(...b.position).applyQuaternion(q)
    const r = q.clone().multiply(new THREE.Quaternion(...b.rotation))
    const fix = (v) => Math.round(v * 1e6) / 1e6
    return { ...b, position: [fix(p.x), fix(p.y), fix(p.z)], rotation: [fix(r.x), fix(r.y), fix(r.z), fix(r.w)] }
  })
}

// ★第三角法の正投影図★
// 戻り値はすべて「紙の上のmm」。図の位置は 5mm の方眼にそろえる（板の端が方眼の線に乗るように）
export function makeThirdAngle(gl, boards) {
  if (!gl || !boards.length) return null
  const box = boardsBox(boards)
  const S = PAPER_SCALE
  const X = (box.max.x - box.min.x) * S, Y = (box.max.y - box.min.y) * S, Z = (box.max.z - box.min.z) * S
  const pad = 2 // 画像のまわりの余白（線が切れないように）
  const far = 1e5
  const c = box.getCenter(new THREE.Vector3())
  const snap = (v) => Math.ceil(v / GRID) * GRID
  // 配置（方眼にそろえる）。寸法を書く場所として、左に 25mm、図の間に 25mm あける
  const ox = 30
  const topY = 15
  const frontY = topY + snap(Z) + 25
  const rightX = ox + snap(X) + 30
  const width = rightX + snap(Z) + 15
  const height = frontY + snap(Y) + 30

  const { scene, dispose } = buildScene(boards, PPM * S, true)
  const views = {}
  try {
    const put = (name, dir, up, wMm, hMm, x, y) => {
      const hw = (wMm / 2 + pad) / S, hh = (hMm / 2 + pad) / S
      const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 1, far)
      cam.position.copy(c).addScaledVector(dir, far / 2)
      cam.up.copy(up)
      cam.lookAt(c)
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld(true)
      const w = wMm + pad * 2, h = hMm + pad * 2
      views[name] = { url: renderToImage(gl, scene, cam, w * PPM, h * PPM), x: x - pad, y: y - pad, w, h }
    }
    put('top', new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), X, Z, ox, topY)
    put('front', new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), X, Y, ox, frontY)
    put('right', new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), Z, Y, rightX, frontY)
  } finally {
    dispose()
  }

  // 寸法：板の端の位置を並べた「直列寸法」と、全体の寸法
  const boxes = boards.map(boxOfBoard)
  const xs = edges(boxes.flatMap((b) => [b.min.x, b.max.x]))
  const ys = edges(boxes.flatMap((b) => [b.min.y, b.max.y]))
  const zs = edges(boxes.flatMap((b) => [b.min.z, b.max.z]))
  const dims = {
    // 正面図の下：左右（幅）
    width: { axis: 'h', at: frontY + Y, pts: xs.map((v) => ox + (v - box.min.x) * S), real: xs },
    // 正面図の左：上下（高さ）
    height: { axis: 'v', at: ox, pts: ys.map((v) => frontY + (box.max.y - v) * S), real: ys },
    // 右側面図の下：前後（奥行き）。図の左が手前
    depth: { axis: 'h', at: frontY + Y, pts: zs.map((v) => rightX + (box.max.z - v) * S), real: zs },
  }
  return {
    views, dims, width, height,
    frames: { top: [ox, topY, X, Z], front: [ox, frontY, X, Y], right: [rightX, frontY, Z, Y] },
    size: { width: Math.round(box.max.x - box.min.x), height: Math.round(box.max.y - box.min.y), depth: Math.round(box.max.z - box.min.z) },
  }
}

// ★等角図★ 等角図用シート（5mmの三角の方眼）に描くときと同じく、幅・奥行き・高さの3つの向きに
// 実物の1/3の長さで描く（等角投影の縮み 0.816 は入れない＝「等角図」の描き方）。
export function makeIsometric(gl, boards, partNo) {
  if (!gl || !boards.length) return null
  const box = boardsBox(boards)
  const S = PAPER_SCALE
  const k = S / Math.sqrt(2 / 3) // 投影の縮みを打ち消す倍率（紙mm／実物mm）
  const c = box.getCenter(new THREE.Vector3())
  const far = 1e5
  const dir = new THREE.Vector3(1, 1, 1).normalize()
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, far)
  cam.position.copy(c).addScaledVector(dir, far / 2)
  cam.up.set(0, 1, 0)
  cam.lookAt(c)
  cam.updateMatrixWorld(true)
  const inv = cam.matrixWorldInverse
  // 実物の点 → カメラの画面上の位置（実物mm）
  const proj = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(inv)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const v = proj(x, y, z)
    minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y)
  }
  const pad = 2 / k // 実物mm
  cam.left = minX - pad; cam.right = maxX + pad; cam.top = maxY + pad; cam.bottom = minY - pad
  cam.updateProjectionMatrix()
  const imgW = (maxX - minX) * k + 4, imgH = (maxY - minY) * k + 4
  // 紙の上の配置：まわりに部品番号を書く場所をとる
  const margin = 35
  const ox = margin, oy = margin
  const toPaper = (x, y, z) => {
    const v = proj(x, y, z)
    return [ox + 2 + (v.x - minX) * k, oy + 2 + (maxY - v.y) * k]
  }
  const { scene, dispose } = buildScene(boards, PPM * k, false)
  let url
  try {
    url = renderToImage(gl, scene, cam, imgW * PPM, imgH * PPM)
  } finally {
    dispose()
  }
  // 方眼をそろえる基準：いちばん手前の下の角（右・下・手前）
  const origin = toPaper(box.max.x, box.min.y, box.max.z)
  // 部品番号の吹き出し：板の上の面の真ん中から、図の外側へ線を引き出す
  const center = toPaper(c.x, c.y, c.z)
  const R = Math.max(imgW, imgH) / 2 + 10
  const balloons = boards.map((b) => {
    const bb = boxOfBoard(b)
    const top = toPaper((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2)
    const mid = toPaper((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2)
    const at = bb.max.y - bb.min.y > Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) ? mid : top
    let ang = Math.atan2(at[1] - center[1], at[0] - center[0])
    if (!Number.isFinite(ang) || (Math.abs(at[0] - center[0]) < 1 && Math.abs(at[1] - center[1]) < 1)) ang = -Math.PI / 4
    return { id: b.id, no: partNo?.get(b.id), at, ang, b }
  })
  // 吹き出しどうしが重ならないように、角度を少しずつずらす
  balloons.sort((a, b) => a.ang - b.ang)
  const minGap = 14 / R
  for (let i = 1; i < balloons.length; i++) if (balloons[i].ang - balloons[i - 1].ang < minGap) balloons[i].ang = balloons[i - 1].ang + minGap
  balloons.forEach((p) => { p.pos = [center[0] + Math.cos(p.ang) * R, center[1] + Math.sin(p.ang) * R] })
  // 紙の大きさ（吹き出しが入るように）
  const xsAll = [0, ox + imgW + margin, ...balloons.map((p) => p.pos[0] + 40)]
  const ysAll = [0, oy + imgH + margin, ...balloons.map((p) => p.pos[1] + 10)]
  const shiftX = Math.max(0, -Math.min(...balloons.map((p) => p.pos[0] - 8)))
  const shiftY = Math.max(0, -Math.min(...balloons.map((p) => p.pos[1] - 8)))
  const sh = (pt) => [pt[0] + shiftX, pt[1] + shiftY]
  balloons.forEach((p) => { p.pos = sh(p.pos); p.at = sh(p.at) })
  return {
    image: { url, x: ox + shiftX, y: oy + shiftY, w: imgW, h: imgH },
    origin: sh(origin),
    balloons,
    width: Math.max(...xsAll) + shiftX,
    height: Math.max(...ysAll) + shiftY,
    size: { width: Math.round(box.max.x - box.min.x), height: Math.round(box.max.y - box.min.y), depth: Math.round(box.max.z - box.min.z) },
  }
}

// 3Dの画面のカメラを「等角図・正面・上・右」の向きにする（見る向きのボタン）
// 戻り値：カメラの行き先と注視点
export function viewPreset(kind, boards, camera, front = 0) {
  const box = boards.length ? boardsBox(boards) : new THREE.Box3(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(200, 100, 200))
  const c = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const r = Math.max(size.x, size.y, size.z, 150)
  const fov = ((camera?.fov || 40) * Math.PI) / 180
  const dist = Math.min(1500, Math.max(250, (r * 0.9) / Math.tan(fov / 2) + r / 2))
  const dirs = {
    iso: new THREE.Vector3(1, 1, 1),
    front: new THREE.Vector3(0, 0.04, 1),
    top: new THREE.Vector3(0, 1, 0.002),
    right: new THREE.Vector3(1, 0.04, 0),
  }
  // 作品の正面（front）を基準にした向き
  const d = (dirs[kind] || dirs.iso).clone().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (front * Math.PI) / 180)
  return { position: c.clone().addScaledVector(d, dist), target: c }
}
