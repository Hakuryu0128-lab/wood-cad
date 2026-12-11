import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls, Grid, Html } from '@react-three/drei'
import * as THREE from 'three'
import Board from './Board'
import { findFaceSnap, findStackAlign, resolvePenetration, snapEdges } from './geometry'
import { makeThirdAngle, makeIsometric, viewPreset } from './drawing'
import { cm, designBox, frontVector } from './space'

const SNAP_THRESHOLD = 15 // mm: これより近づいたら面が吸い付く
const DISPLAY_RADIUS = 250 // mm: これより近ければ距離を表示する
const DRAG_START_PX = 6 // px: これ以上指が動いたら「ドラッグ」とみなす

// 置き場所の枠。床(y=0)から高さ分の半透明の箱。はみ出しがあれば赤くする。
// raycast を無効にして、枠の上からでも板をタップ・ドラッグできるようにしている。
const noRaycast = () => null
function SpaceFrame({ space, over, center }) {
  const { width, depth, height } = space
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth)), [width, height, depth])
  // ふだんは枠線だけ（作業のじゃまにならないように薄く）。大きさがオーバーしたときだけ赤い警告表示
  const color = over ? '#ec0000' : '#0017c1'
  return (
    <group position={center}>
      {over && (
        <mesh raycast={noRaycast} renderOrder={2}>
          <boxGeometry args={[width, height, depth]} />
          <meshBasicMaterial color={color} transparent opacity={0.12} depthWrite={false} />
        </mesh>
      )}
      <lineSegments geometry={edges} raycast={noRaycast}>
        <lineBasicMaterial color={color} transparent opacity={over ? 0.9 : 0.45} />
      </lineSegments>
      {over && (
        <mesh raycast={noRaycast} position={[0, -height / 2 + 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width, depth]} />
          <meshBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} />
        </mesh>
      )}
      {/* ラベルは手前の床の位置に置く（奥の上だと画面上部のボタンと重なるため）。
          zIndexRange を低くして、ボタンやパネルより下に描く */}
      <Html position={[0, -height / 2, depth / 2 + 14]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`frame-label ${over ? 'over' : ''}`}>
          置き場所 {cm(width)}×{cm(depth)}×{cm(height)}cm{over ? '（作品が大きすぎます）' : ''}
        </div>
      </Html>
    </group>
  )
}

// セーブデータ一覧に出すサムネイルを撮る。描画直後でないとキャンバスが空になるので、
// その場で1回描画してから縮小コピーする（preserveDrawingBuffer を使わずに済む）
function makeCapture(gl, scene, camera) {
  return () => {
    try {
      gl.render(scene, camera)
      const src = gl.domElement
      const W = 320
      const H = Math.round((W * src.height) / src.width) || 200
      const c = document.createElement('canvas')
      c.width = W
      c.height = H
      c.getContext('2d').drawImage(src, 0, 0, W, H)
      return c.toDataURL('image/jpeg', 0.7)
    } catch {
      return null
    }
  }
}

// 作品の「正面」の印（床の上の矢印と「正面」の文字）。（2026-12-11）
// 正面が決まっていないと、図面が後ろから見た図になることがあるので、どちらが正面か見えるようにする
function FrontMarker({ boards, front }) {
  const box = designBox(boards)
  if (!box) return null
  const [fx, , fz] = frontVector(front)
  const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2
  const half = fx !== 0 ? (box.maxX - box.minX) / 2 : (box.maxZ - box.minZ) / 2
  const d = half + 45
  const pos = [cx + fx * d, 0.6, cz + fz * d]
  const ang = Math.atan2(fx, fz) // +Z を向いた矢印を、正面の向きへ回す
  return (
    <group position={pos} rotation={[0, ang, 0]}>
      {/* 矢印（正面の向きをさす） */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <shapeGeometry args={[arrowShape()]} />
        <meshBasicMaterial color="#0017c1" transparent opacity={0.75} toneMapped={false} />
      </mesh>
      <Html center position={[0, 2, -26]} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="front-label">正面</div>
      </Html>
    </group>
  )
}
let _arrow = null
function arrowShape() {
  if (_arrow) return _arrow
  const s = new THREE.Shape()
  // 平面の y が床の −Z（回して寝かせるため）。先が手前（＋Z）を向く
  s.moveTo(0, -30)
  s.lineTo(14, -14)
  s.lineTo(5, -14)
  s.lineTo(5, 10)
  s.lineTo(-5, 10)
  s.lineTo(-5, -14)
  s.lineTo(-14, -14)
  s.closePath()
  _arrow = s
  return s
}

function SceneContents({ boards, selectedId, onSelect, onMoveBoardXZ, onDragEnd, space, spaceCheck, outsideIds, captureRef, cameraRef, cornerMode, cornerSel, onPickCorner, drawRef, viewRef, front = 0 }) {
  const { camera, gl, scene } = useThree()
  useEffect(() => {
    if (captureRef) captureRef.current = makeCapture(gl, scene, camera)
    if (cameraRef) cameraRef.current = camera
  }, [captureRef, cameraRef, gl, scene, camera])
  const controlsRef = useRef()
  const raycasterRef = useRef(new THREE.Raycaster())
  const dragRef = useRef({
    active: false,
    id: null,
    plane: new THREE.Plane(),
    startPoint: new THREE.Vector3(),
    startPos: [0, 0, 0],
    startClient: [0, 0],
    moved: false, // 指（マウス）が少しでも動いたか。タップだけなら板は動かさない
    alignedX: false, // その方向がほかの板の面・端にそろっているか（そろっている方向はマス目に寄せない）
    alignedZ: false,
  })
  const boardsRef = useRef(boards)
  boardsRef.current = boards
  const [snapInfo, setSnapInfo] = useState(null) // { boardId, dist, snapped } | null
  const focusTargetRef = useRef(null) // 選択した板を視界の中心にするためのアニメーション目標
  const camGoalRef = useRef(null) // 見る向きのボタン：カメラの行き先 { position, target }
  const frontRef = useRef(front)
  frontRef.current = front
  useEffect(() => {
    if (drawRef) drawRef.current = { third: (list) => makeThirdAngle(gl, list), iso: (list, partNo) => makeIsometric(gl, list, partNo) }
    if (viewRef) viewRef.current = (kind) => {
      focusTargetRef.current = null
      camGoalRef.current = viewPreset(kind, boardsRef.current, camera, frontRef.current)
    }
  }, [drawRef, viewRef, gl, camera])

  const ndcFromClient = (clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect()
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
  }

  const intersectDragPlane = (clientX, clientY) => {
    const ndc = ndcFromClient(clientX, clientY)
    raycasterRef.current.setFromCamera(ndc, camera)
    const point = new THREE.Vector3()
    const hit = raycasterRef.current.ray.intersectPlane(dragRef.current.plane, point)
    return hit ? point : null
  }

  // 板を掴んだ瞬間：その板の高さで水平な「移動用の面」を作り、以後はその面との
  // 交点だけを見て移動量を計算する（板メッシュ自体へのレイキャストだと、板が薄い/
  // 回転していると判定が外れてカクつくため）。
  const handleDragStart = (id, clientX, clientY) => {
    const board = boardsRef.current.find((b) => b.id === id)
    if (!board || board.locked) return // 固定した板は動かさない
    dragRef.current.plane.set(new THREE.Vector3(0, 1, 0), -board.position[1])
    const point = intersectDragPlane(clientX, clientY)
    dragRef.current.active = true
    dragRef.current.id = id
    dragRef.current.startPoint = point || new THREE.Vector3(board.position[0], board.position[1], board.position[2])
    dragRef.current.startPos = [...board.position]
    dragRef.current.startClient = [clientX, clientY]
    dragRef.current.moved = false
    dragRef.current.alignedX = false
    dragRef.current.alignedZ = false
    if (controlsRef.current) controlsRef.current.enabled = false
  }

  useEffect(() => {
    const handleMove = (e) => {
      const drag = dragRef.current
      if (!drag.active) return
      // タップしただけ（6px未満の動き）では板を動かさない（誤操作で位置がずれないように）
      if (!drag.moved) {
        const dist = Math.hypot(e.clientX - drag.startClient[0], e.clientY - drag.startClient[1])
        if (dist < DRAG_START_PX) return
        drag.moved = true
      }
      const point = intersectDragPlane(e.clientX, e.clientY)
      if (!point) return

      const board = boardsRef.current.find((b) => b.id === drag.id)
      if (!board) return

      let x = drag.startPos[0] + (point.x - drag.startPoint.x)
      let z = drag.startPos[2] + (point.z - drag.startPoint.z)

      const others = boardsRef.current.filter((b) => b.id !== drag.id)
      // ★板どうしがめり込まないように★（2026-12-08）
      // 行きたい位置でほかの板にめり込むなら、その板の面にぴったり接する位置まで押し戻す。
      // 押し戻せないとき（すき間に入りきらないなど）は、その場から動かさない。
      const moveSafely = (tx, tz) => {
        const spec = { length: board.length, thickness: board.thickness, width: board.width, rotation: board.rotation }
        // 板の端を15mmのマス目にそろえてから（2026-12-11）、めり込みを押し戻す
        const snapped = snapEdges(spec, [tx, board.position[1], tz])
        const p = resolvePenetration(spec, snapped, others, { axes: ['x', 'z'], fromPos: board.position })
        if (!p) return
        onMoveBoardXZ(drag.id, p[0], p[2])
      }
      const { best, nearest } = findFaceSnap(
        { length: board.length, thickness: board.thickness, width: board.width, rotation: board.rotation },
        [x, board.position[1], z],
        others,
        SNAP_THRESHOLD
      )

      if (best) {
        // 面同士がぴったり合うように、その軸方向を吸い付かせる
        // さらに、面と平行な方向にも近い角があれば、そちらにも揃えて角同士をぴったり合わせる
        // （近い角がなければ平行方向はそのまま＝面の途中で接合できる）
        if (best.axis === 'x') {
          x += best.gap
          if (best.corner != null) z += best.corner
        } else {
          z += best.gap
          if (best.corner != null) x += best.corner
        }
        drag.alignedX = best.axis === 'x' || best.corner != null
        drag.alignedZ = best.axis === 'z' || best.corner != null
        setSnapInfo({ boardId: drag.id, dist: 0, snapped: true, kind: 'face' })
      } else {
        // ほかの板の上に乗っているときは、端を下の板の外側の面にそろえる（天板の橋渡し）
        const align = findStackAlign(
          { length: board.length, thickness: board.thickness, width: board.width, rotation: board.rotation },
          [x, board.position[1], z],
          others,
          SNAP_THRESHOLD
        )
        if (align.dx != null || align.dz != null) {
          if (align.dx != null) x += align.dx
          if (align.dz != null) z += align.dz
          drag.alignedX = align.dx != null
          drag.alignedZ = align.dz != null
          setSnapInfo({ boardId: drag.id, dist: 0, snapped: true, kind: 'stack' })
          moveSafely(x, z)
          return
        }
        drag.alignedX = false
        drag.alignedZ = false
        if (nearest && nearest.absGap < DISPLAY_RADIUS) {
          setSnapInfo({ boardId: drag.id, dist: nearest.absGap, snapped: false })
        } else {
          setSnapInfo(null)
        }
      }

      moveSafely(x, z)
    }
    const handleUp = () => {
      const drag = dragRef.current
      // 動かしたときだけ、ほかの板にそろっていない方向を15mmのマス目（板の端）に寄せて確定する。
      // （以前はタップしただけでもマス目に寄せていたため、面でくっつけた板をタップすると
      //   位置がずれてすき間ができていた。2026-10-15 修正）
      if (drag.active && drag.id != null && drag.moved && (!drag.alignedX || !drag.alignedZ)) {
        onDragEnd(drag.id, { x: !drag.alignedX, z: !drag.alignedZ })
      }
      dragRef.current.active = false
      dragRef.current.id = null
      setSnapInfo(null)
      if (controlsRef.current) controlsRef.current.enabled = true
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
    }
    // camera・gl はマウント後に変わらない前提
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl])

  // 板を選択したら、その板が視界の中心（OrbitControlsの注視点）になるように
  // アニメーションの目標を設定する。実際の移動はuseFrameで毎フレーム少しずつ近づける。
  useEffect(() => {
    if (selectedId == null) return
    const board = boardsRef.current.find((b) => b.id === selectedId)
    if (!board) return
    focusTargetRef.current = new THREE.Vector3(board.position[0], board.position[1], board.position[2])
  }, [selectedId])

  useFrame(() => {
    // 見る向きのボタンを押したときは、カメラを少しずつその向きへ動かす
    const goal = camGoalRef.current
    if (goal && controlsRef.current) {
      const controls = controlsRef.current
      camera.position.lerp(goal.position, 0.18)
      controls.target.lerp(goal.target, 0.18)
      if (camera.position.distanceTo(goal.position) < 0.5 && controls.target.distanceTo(goal.target) < 0.5) {
        camera.position.copy(goal.position)
        controls.target.copy(goal.target)
        camGoalRef.current = null
      }
      controls.update()
      return
    }
    const target = focusTargetRef.current
    const controls = controlsRef.current
    if (!target || !controls) return
    const dist = controls.target.distanceTo(target)
    if (dist < 0.5) {
      controls.target.copy(target)
      focusTargetRef.current = null
    } else {
      controls.target.lerp(target, 0.15)
    }
    controls.update()
  })

  const snapBoard = snapInfo ? boards.find((b) => b.id === snapInfo.boardId) : null

  return (
    <>
      <color attach="background" args={['#eef2f6']} />
      <hemisphereLight args={['#ffffff', '#b0a89a', 0.9]} />
      <directionalLight
        position={[300, 500, 200]}
        intensity={1.1}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />

      {/* 15mm（方眼1マス）刻み、150mmごとに太い線のグリッド（2026-12-11 まで1cm／10cm） */}
      <Grid
        position={[0, 0, 0]}
        args={[1200, 1200]}
        cellSize={15}
        cellThickness={0.9}
        cellColor="#b3bccb"
        sectionSize={150}
        sectionThickness={1.4}
        sectionColor="#7d8796"
        fadeDistance={3000}
        fadeStrength={1.5}
        infiniteGrid={false}
      />

      {boards.map((b) => (
        <Board
          key={b.id}
          board={b}
          selected={b.id === selectedId}
          outside={outsideIds.has(b.id)}
          onSelect={onSelect}
          onDragStart={handleDragStart}
          cornerMode={cornerMode && b.id === selectedId}
          cornerSel={cornerSel}
          onPickCorner={onPickCorner}
        />
      ))}

      {boards.length > 0 && <FrontMarker boards={boards} front={front} />}
      {space.enabled && (
        <SpaceFrame
          space={space}
          center={spaceCheck.frame.center}
          over={spaceCheck.overflow.width > 0 || spaceCheck.overflow.depth > 0 || spaceCheck.overflow.height > 0}
        />
      )}

      {snapBoard && snapInfo && (
        <Html
          position={[snapBoard.position[0], snapBoard.position[1] + snapBoard.thickness / 2 + 20, snapBoard.position[2]]}
          center
          zIndexRange={[5, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            style={{
              background: snapInfo.snapped ? 'var(--color-key-900)' : 'var(--color-neutral-solid-gray-900)',
              color: '#fff',
              fontSize: 14,
              padding: '3px 7px',
              borderRadius: 6,
              whiteSpace: 'nowrap',
            }}
          >
            {snapInfo.snapped
              ? snapInfo.kind === 'stack'
                ? '端をそろえました'
                : '面でつながりました'
              : `面まで ${(snapInfo.dist / 10).toFixed(1)}cm`}
          </div>
        </Html>
      )}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.15}
        minDistance={100}
        maxDistance={1600}
        maxPolarAngle={Math.PI / 2 - 0.02}
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
    </>
  )
}

// 単位は mm。作業台は400mm四方を想定。
export default function Scene({ boards, selectedId, onSelect, onDeselect, onMoveBoardXZ, onDragEnd, space, spaceCheck, outsideIds, captureRef, cameraRef, cornerMode, cornerSel, onPickCorner, drawRef, viewRef, front = 0 }) {
  return (
    <Canvas
      shadows
      camera={{ position: [240, 400, 540], fov: 40, near: 1, far: 5000 }}
      onPointerMissed={onDeselect}
    >
      <SceneContents
        boards={boards}
        selectedId={selectedId}
        onSelect={onSelect}
        onMoveBoardXZ={onMoveBoardXZ}
        onDragEnd={onDragEnd}
        space={space}
        spaceCheck={spaceCheck}
        outsideIds={outsideIds}
        captureRef={captureRef}
        cameraRef={cameraRef}
        cornerMode={cornerMode}
        cornerSel={cornerSel}
        onPickCorner={onPickCorner}
        drawRef={drawRef}
        viewRef={viewRef}
        front={front}
      />
    </Canvas>
  )
}
