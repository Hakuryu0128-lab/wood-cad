import * as THREE from 'three'
import { hasCorners } from './corners'
import { makeShapedBoardGeometry } from './boardGeometry'

// 図面（第三角法の正投影図と等角図）を描くための画像を作る。（2026-12-08）
//
// 3Dの画面と同じ WebGL を使い、平行投影（OrthographicCamera）で板の形を
// 「白い面＋黒い輪郭線＋かくれ線（破線）」で写して画像にする。
// 3つの投影図は同じ縮尺で描くので、並べたときに 正面図と平面図の幅、正面図と右側面図の高さ がそろう。
//
// ワールドの向き：X＝左右（右が＋）、Y＝上下（上が＋）、Z＝前後（手前が＋）。
//   正面図   … 手前（＋Z）から見る
//   平面図   … 真上（＋Y）から見る。図の下側が手前
//   右側面図 … 右（＋X）から見る。図の左側が手前（正面図のとなりに置いたとき、手前どうしが接する）
//   等角図   … 右・手前・上（1,1,1 の向き）から見る

const SS = 2 // 画像は表示の2倍の細かさで作る（印刷してもきれいに）

function boardsBox(boards) {
  const box = new THREE.Box3()
  boards.forEach((b) => {
    const geo = new THREE.BoxGeometry(b.length, b.thickness, b.width)
    const m = new THREE.Mesh(geo)
    m.quaternion.set(...b.rotation)
    m.position.set(...b.position)
    m.updateMatrixWorld(true)
    box.union(new THREE.Box3().setFromObject(m))
    geo.dispose()
  })
  return box
}

// 板の形を「白い面・輪郭線・かくれ線」で並べた scene を作る
function buildScene(boards, scale, withHidden) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#ffffff')
  const disposables = []
  const faceMat = new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const lineMat = new THREE.LineBasicMaterial({ color: '#111111' })
  // かくれ線：面より奥にある線だけを、細い破線で描く
  const hiddenMat = new THREE.LineDashedMaterial({
    color: '#555555',
    dashSize: 5 / scale,
    gapSize: 3 / scale,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
  })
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
    line.renderOrder = 1
    g.add(mesh, line)
    if (withHidden) {
      const hidden = new THREE.LineSegments(edges, hiddenMat)
      hidden.computeLineDistances()
      hidden.renderOrder = 2
      g.add(hidden)
    }
    scene.add(g)
  })
  return { scene, dispose: () => disposables.forEach((d) => d.dispose()) }
}

// camera で写した画像（dataURL）。w,h は表示の大きさ（px）
function renderToImage(gl, scene, camera, w, h) {
  const W = Math.max(2, Math.round(w * SS))
  const H = Math.max(2, Math.round(h * SS))
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 })
  const prevTarget = gl.getRenderTarget()
  const prevClear = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  try {
    gl.setRenderTarget(rt)
    gl.setClearColor('#ffffff', 1)
    gl.clear()
    gl.render(scene, camera)
    const px = new Uint8Array(W * H * 4)
    gl.readRenderTargetPixels(rt, 0, 0, W, H, px)
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(W, H)
    // WebGL は下の行から並ぶので、上下を入れかえる
    for (let y = 0; y < H; y++) {
      img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4)
    }
    // WebGL の線は1ピクセルの太さしか出せず、縮小すると薄くなるので、
    // となり（右・下・右下）の暗い色を広げて線を太くする（印刷しても見えるように）
    const d = img.data
    const src = new Uint8ClampedArray(d)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        for (const [nx, ny] of [[x - 1, y], [x, y - 1], [x - 1, y - 1]]) {
          if (nx < 0 || ny < 0) continue
          const j = (ny * W + nx) * 4
          for (let k = 0; k < 3; k++) if (src[j + k] < d[i + k]) d[i + k] = src[j + k]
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

// 図面に必要な画像と寸法をまとめて作る。
//   maxW, maxH … 3つの投影図を並べる場所の大きさ（px）
//   pad        … それぞれの図のまわりの余白（px）
export function makeDrawing(gl, boards, { maxW = 720, maxH = 560, pad = 14, gap = 40 } = {}) {
  if (!gl || !boards.length) return null
  const box = boardsBox(boards)
  const size = box.getSize(new THREE.Vector3())
  const c = box.getCenter(new THREE.Vector3())
  const X = Math.max(size.x, 1), Y = Math.max(size.y, 1), Z = Math.max(size.z, 1)
  // 縮尺（1mm を何pxで描くか）。平面図＋正面図の縦、正面図＋右側面図の横が場所に入るように
  const scale = Math.min((maxW - gap - pad * 4) / (X + Z), (maxH - gap - pad * 4) / (Y + Z))
  const far = (X + Y + Z) * 4 + 1000

  const ortho = (halfW, halfH) => new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 1, far)
  const views = {}
  const { scene, dispose } = buildScene(boards, scale * SS, true)
  try {
    const p = pad / scale // 余白（mm）
    const put = (name, dir, up, wMm, hMm) => {
      const cam = ortho(wMm / 2 + p, hMm / 2 + p)
      cam.position.copy(c).addScaledVector(dir, far / 2)
      cam.up.copy(up)
      cam.lookAt(c)
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld(true)
      const w = wMm * scale + pad * 2
      const h = hMm * scale + pad * 2
      views[name] = { url: renderToImage(gl, scene, cam, w, h), w, h }
    }
    put('front', new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), X, Y)
    put('top', new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), X, Z)
    put('right', new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), Z, Y)
  } finally {
    dispose()
  }

  // 等角図（かくれ線は描かない）
  const iso = buildScene(boards, scale * SS, false)
  try {
    const dir = new THREE.Vector3(1, 1, 1).normalize()
    const cam = ortho(1, 1)
    cam.position.copy(c).addScaledVector(dir, far / 2)
    cam.up.set(0, 1, 0)
    cam.lookAt(c)
    cam.updateMatrixWorld(true)
    // 箱の8つの角をカメラから見た位置にして、写る範囲を決める
    const inv = cam.matrixWorldInverse
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(inv)
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y)
    }
    const wMm = maxX - minX, hMm = maxY - minY
    // 等角図は、空いている右上の場所（右側面図の幅 × 平面図の高さ）を目安に、入る大きさで描く
    const isoScale = Math.min(scale * 1.2, (Z * scale + pad * 2 + 80) / wMm, (Z * scale + pad * 2 + 80) / hMm)
    const p = pad / isoScale
    cam.left = minX - p; cam.right = maxX + p; cam.top = maxY + p; cam.bottom = minY - p
    cam.updateProjectionMatrix()
    views.iso = { url: renderToImage(gl, iso.scene, cam, wMm * isoScale + pad * 2, hMm * isoScale + pad * 2), w: wMm * isoScale + pad * 2, h: hMm * isoScale + pad * 2 }
  } finally {
    iso.dispose()
  }

  return { views, scale, pad, gap, dims: { width: Math.round(X), height: Math.round(Y), depth: Math.round(Z) } }
}

// 3Dの画面のカメラを「等角図・正面・上・右」の向きにする（見る向きのボタン）
// 戻り値：カメラの行き先と注視点
export function viewPreset(kind, boards, camera) {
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
  const d = (dirs[kind] || dirs.iso).clone().normalize()
  return { position: c.clone().addScaledVector(d, dist), target: c }
}
