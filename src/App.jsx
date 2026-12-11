import * as THREE from 'three'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Scene from './Scene'
import AddBoardPanel from './AddBoardPanel'
import Inspector from './Inspector'
import DPad from './DPad'
import CutList from './CutList'
import DrawingSheet from './DrawingSheet'
import CheckPanel from './CheckPanel'
import DesignMenu from './DesignMenu'
import StockModal from './StockModal'
import UserModal from './UserModal'
import SpaceSheet from './SpaceSheet'
import PartsList from './PartsList'
import HelpPanel from './HelpPanel'
import SaveSelect from './SaveSelect'
import SubmitSheet from './SubmitSheet'
import { loadAppConfig, sendSubmission } from './submit'
import { DEFAULT_SPACE, normalizeSpace, checkSpace } from './space'
import {
  groundOffsetY,
  rotateQuaternion,
  IDENTITY_QUATERNION,
  findVerticalSnap,
  setOrientationQuaternion,
  topSurfaceUnder,
  resolvePenetration,
  penetratingIds,
  snapEdges,
  worldAxisOfLocal,
} from './geometry'
import {
  saveToLocalStorage,
  loadFromLocalStorage,
  exportDesignToFile,
  importDesignFromFile,
  loadUser as loadLegacyUser,
  saveUser as saveLegacyUser,
  writePending,
  readPending,
  clearPending,
} from './save'
import * as db from './db'
import { loadStock, packBars, summarizeStockUsage, stockWidthOf, lengthStepError, widthStepError } from './stock'
import { checkCorners } from './corners'
import './App.css'

let nextId = 1

const bumpNextId = (boards) => {
  nextId = boards.reduce((max, b) => Math.max(max, b.id), 0) + 1
}

// 7月版までの localStorage の自動保存を、最初の1回だけセーブデータに移す
const MIGRATED_KEY = 'wood-cad-migrated-to-idb'

const AUTOSAVE_DELAY = 500 // ms: 操作が止まってからこの時間後に自動保存

export default function App() {
  const [boards, setBoards] = useState([])
  // 自動テスト用：URLに ?test=1 を付けたときだけ、今の板の一覧を読めるようにする（読むだけ）
  useEffect(() => {
    try { if (new URLSearchParams(location.search).get('test') === '1') { window.__woodcadBoards = boards; window.__woodcadSetBoards = (list) => setBoardsDirty(list) } } catch { /* 無視 */ }
  }, [boards])
  const [selectedId, setSelectedId] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [cutListOpen, setCutListOpen] = useState(false)
  const [drawingOpen, setDrawingOpen] = useState(false)
  const drawRef = useRef(null) // 図面の画像を作る（Scene が入れる）
  const viewRef = useRef(null) // 見る向きのボタン（Scene が入れる）
  const [stockModalOpen, setStockModalOpen] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [saveMsgType, setSaveMsgType] = useState('info')
  const [stock, setStock] = useState([])
  const [space, setSpace] = useState(DEFAULT_SPACE)
  useEffect(() => {
    try { if (new URLSearchParams(location.search).get('test') === '1') window.__woodcadSpace = space } catch { /* 無視 */ }
  }, [space])
  const [spaceOpen, setSpaceOpen] = useState(false)

  // 画面の状態: loading → (user：番号・名前入力) → saves：セーブデータ選択 → edit：設計
  const [screen, setScreen] = useState('loading')
  const [dbOk, setDbOk] = useState(true)
  const [user, setUser] = useState(null) // いま使っている人
  // 操作方法：はじめて開いたときだけ自動で出す（その後はメニューの「操作方法を見る」から）
  const [helpOpen, setHelpOpen] = useState(() => {
    try { return !localStorage.getItem('wood-cad-help-seen-v1') } catch { return true }
  })
  const closeHelp = () => {
    setHelpOpen(false)
    try { localStorage.setItem('wood-cad-help-seen-v1', '1') } catch {}
  }
  // 右のパネルのタブと、角の加工で選んでいる角。3Dの板の角を押して選べるように、ここで持つ
  const [inspectorTab, setInspectorTab] = useState('orient')
  const [cornerSel, setCornerSel] = useState(0)
  const pickCorner = (id, idx) => {
    setSelectedId(id)
    setInspectorTab('corner')
    setCornerSel(idx)
  }
  const [slot, setSlot] = useState(null) // 開いているセーブデータ { id, title, num, name, createdAt }
  const [saves, setSaves] = useState([])
  const [showAll, setShowAll] = useState(false)
  const [appConfig, setAppConfig] = useState({ submitUrl: '' })
  const [submitOpen, setSubmitOpen] = useState(false)
  const [submitThumb, setSubmitThumb] = useState(null)
  const fileInputRef = useRef(null)
  const captureRef = useRef(null)
  const cameraRef = useRef(null) // DPad を画面の向きで動かすため
  const dirtyRef = useRef(false) // 開いてから変更があったか（開いただけで更新日時を変えないため）
  const timerRef = useRef(null)
  const latestRef = useRef({}) // 自動保存で使う最新の値
  latestRef.current = { boards, space, slot }

  const selectedBoard = boards.find((b) => b.id === selectedId) || null
  const spaceCheck = useMemo(() => checkSpace(space, boards), [space, boards])
  // 木取り表・書き出しに載せる名前は「そのデータの持ち主」（先生が生徒のファイルを開いた場合も正しく出る）
  const owner = slot && slot.num ? { num: slot.num, name: slot.name } : user

  const flashMsg = (msg, type = 'info') => {
    setSaveMsg(msg)
    setSaveMsgType(type)
    setTimeout(() => setSaveMsg(''), 2500)
  }

  // ---- 起動 ----
  useEffect(() => {
    loadStock().then(setStock)
    loadAppConfig().then(setAppConfig)
  }, [])

  const refreshSaves = useCallback(async (u, all) => {
    try {
      setSaves(await db.listSaves(all ? null : u))
    } catch {
      setSaves([])
    }
  }, [])

  // 名前が決まったあとの共通処理：旧データの移行 → セーブデータ一覧へ
  const enterWithUser = useCallback(
    async (u) => {
      try {
        const migrated = localStorage.getItem(MIGRATED_KEY)
        const legacy = loadFromLocalStorage()
        if (!migrated && legacy && legacy.boards.length) {
          await db.putSave({
            id: db.newSaveId(),
            num: u.num,
            name: u.name,
            title: '前回のつづき',
            boards: legacy.boards,
            space: legacy.space ? normalizeSpace(legacy.space) : { ...DEFAULT_SPACE },
            thumbnail: null,
          })
        }
        localStorage.setItem(MIGRATED_KEY, '1')
      } catch {
        // localStorage が使えない環境では移行しない
      }
      await refreshSaves(u, false)
      setShowAll(false)
      setScreen('saves')
    },
    [refreshSaves]
  )

  useEffect(() => {
    ;(async () => {
      const ok = await db.isAvailable()
      setDbOk(ok)
      if (!ok) {
        // IndexedDB が使えない：番号・名前を入れたら、メモリ＋localStorage だけで動かす
        setUser(loadLegacyUser())
        setScreen('user')
        return
      }
      let u = null
      try {
        u = await db.getUser()
        if (!u) {
          const legacyUser = loadLegacyUser()
          if (legacyUser) {
            u = legacyUser
            await db.setUser(u)
          }
        }
      } catch {
        u = null
      }
      // 前回、保存が終わる前に閉じられていたら、その控えをセーブデータに戻す
      const pending = readPending()
      if (pending && pending.id) {
        try {
          const rec = await db.getSave(pending.id)
          if (rec && pending.at > rec.updatedAt) {
            await db.putSave({ ...rec, boards: pending.boards, space: pending.space })
          }
        } catch {
          // 戻せなくても続行
        }
        clearPending()
      }
      setUser(u)
      if (u) await enterWithUser(u)
      else setScreen('user')
    })()
  }, [enterWithUser])

  // ---- 自動保存 ----
  const capture = () => (captureRef.current ? captureRef.current() : null)

  const flushSave = useCallback(async () => {
    clearTimeout(timerRef.current)
    const { boards: b, space: sp, slot: sl } = latestRef.current
    if (!dirtyRef.current) return
    dirtyRef.current = false
    if (!dbOk) {
      saveToLocalStorage({ boards: b, space: sp })
      return
    }
    if (!sl) return
    try {
      const rec = await db.putSave({
        id: sl.id,
        num: sl.num,
        name: sl.name,
        title: sl.title,
        boards: b,
        space: sp,
        thumbnail: b.length ? capture() : null,
        createdAt: sl.createdAt,
        submittedAt: sl.submittedAt || null,
      })
      setSlot((cur) => (cur && cur.id === rec.id ? { ...cur, createdAt: rec.createdAt } : cur))
      // 書き終わったので、閉じる直前の控えは不要（その後また変更があれば控えは残す）
      if (!dirtyRef.current) {
        const pend = readPending()
        if (pend && pend.id === rec.id) clearPending()
      }
    } catch {
      flashMsg('この端末に保存できませんでした。「書き出し」でファイルに保存してください', 'warn')
    }
  }, [dbOk])

  // 板・置き場所が変わったら、少し待ってから自動保存
  const firstRenderRef = useRef(true)
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false
      return
    }
    if (screen !== 'edit') return
    if (!dirtyRef.current) return
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flushSave, AUTOSAVE_DELAY)
  }, [boards, space, screen, flushSave])

  // タブを閉じる・別アプリに切り替えるときは、待たずにすぐ保存
  useEffect(() => {
    const saveNow = () => {
      const { boards: b, space: sp, slot: sl } = latestRef.current
      // IndexedDB の書き込みが間に合わない場合に備えて、同期的に控えを取る
      if (dirtyRef.current && sl) writePending({ id: sl.id, boards: b, space: sp, at: Date.now() })
      flushSave()
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', saveNow)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', saveNow)
    }
  }, [flushSave])

  // 変更を伴う操作はすべてこれを通して「未保存」の印を付ける
  const markDirty = () => {
    dirtyRef.current = true
  }
  const setBoardsDirty = (updater) => {
    markDirty()
    setBoards(updater)
  }
  const setSpaceDirty = (sp) => {
    markDirty()
    setSpace(sp)
  }

  // ---- セーブデータの操作 ----
  const loadIntoEditor = (rec) => {
    clearTimeout(timerRef.current)
    dirtyRef.current = false
    const b = Array.isArray(rec.boards) ? rec.boards : []
    setBoards(b)
    bumpNextId(b)
    setSpace(rec.space ? normalizeSpace(rec.space) : { ...DEFAULT_SPACE })
    setSlot({ id: rec.id, title: rec.title, num: rec.num, name: rec.name, createdAt: rec.createdAt, submittedAt: rec.submittedAt || null })
    setSelectedId(null)
    setScreen('edit')
  }

  const openSaves = async () => {
    await flushSave()
    await refreshSaves(user, showAll)
    setScreen('saves')
  }

  const handleOpenSave = async (id) => {
    const rec = await db.getSave(id)
    if (rec) loadIntoEditor(rec)
    else flashMsg('データが見つかりませんでした', 'warn')
  }

  const handleNewSave = async () => {
    const mine = await db.listSaves(user)
    const rec = await db.putSave({
      id: db.newSaveId(),
      num: user.num,
      name: user.name,
      title: db.nextTitle(mine),
      boards: [],
      space: { ...DEFAULT_SPACE },
      thumbnail: null,
    })
    loadIntoEditor(rec)
  }

  const handleDuplicate = async (id) => {
    const src = await db.getSave(id)
    if (!src) return
    await db.duplicateSave(id, `${src.title}のコピー`)
    await refreshSaves(user, showAll)
  }

  const handleRename = async (id, title) => {
    const rec = await db.getSave(id)
    if (!rec) return
    // 名前の変更だけでは並び順（更新日時）を変えない
    await db.putSave({ ...rec, title }, { keepTime: true }).catch(() => {})
    if (slot && slot.id === id) setSlot({ ...slot, title })
    await refreshSaves(user, showAll)
  }

  const handleDelete = async (id) => {
    await db.deleteSave(id)
    if (slot && slot.id === id) {
      setSlot(null)
      setBoards([])
    }
    await refreshSaves(user, showAll)
  }

  // セーブデータ一覧から、そのデータをファイルに書き出す
  const handleExportSave = async (id) => {
    const rec = await db.getSave(id)
    if (!rec) return
    exportDesignToFile({ boards: rec.boards, space: rec.space, user: { num: rec.num, name: rec.name } })
  }

  const handleToggleShowAll = async (all) => {
    setShowAll(all)
    await refreshSaves(user, all)
  }

  // ---- 番号・名前 ----
  const [userOpen, setUserOpen] = useState(false)

  const handleUserSubmit = async (u) => {
    setUser(u)
    saveLegacyUser(u)
    setUserOpen(false)
    if (!dbOk) {
      // IndexedDB なし：前回の自動保存（localStorage）があれば続きから
      const legacy = loadFromLocalStorage()
      if (legacy) {
        setBoards(legacy.boards)
        bumpNextId(legacy.boards)
        if (legacy.space) setSpace(normalizeSpace(legacy.space))
      }
      setScreen('edit')
      return
    }
    await flushSave()
    try {
      await db.setUser(u)
    } catch {
      // 保存できなくても続行
    }
    setSlot(null)
    await enterWithUser(u)
  }

  // ---- ファイル ----
  const handleExport = async () => {
    await flushSave()
    exportDesignToFile({ boards, space, user: owner })
    flashMsg('書き出しました')
  }

  // ---- 先生に送る ----
  const openSubmit = async () => {
    await flushSave()
    setSelectedId(null)
    setSubmitThumb(capture())
    setSubmitOpen(true)
  }

  const handleSend = async () => {
    const stockUsage = summarizeStockUsage(stock, boards)
    const summary = {
      boardCount: boards.length,
      size: spaceCheck.size,
      fitsSpace: space.enabled ? spaceCheck.outsideIds.size === 0 : null,
      stockOk: stockUsage.length ? stockUsage.every((u) => u.fits) : null,
    }
    const r = await sendSubmission(appConfig.submitUrl, {
      num: owner?.num || '',
      name: owner?.name || '',
      title: slot?.title || '',
      boards,
      space,
      thumbnail: submitThumb,
      summary,
    })
    if (r.ok && slot && dbOk) {
      // 送った日時をセーブデータに記録（並び順は変えない）
      const at = r.receivedAt || new Date().toISOString()
      setSlot((cur) => (cur ? { ...cur, submittedAt: at } : cur))
      try {
        const rec = await db.getSave(slot.id)
        if (rec) await db.putSave({ ...rec, submittedAt: at }, { keepTime: true })
      } catch {
        // 記録できなくても送信自体は成功している
      }
    }
    return r
  }

  const handleImportClick = () => {
    fileInputRef.current?.click()
  }

  // ファイルから読み込んだデータは、新しいセーブデータとして追加して開く
  const handleImportChange = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const loaded = await importDesignFromFile(file)
      const metaOk = loaded.meta && loaded.meta.num && loaded.meta.name
      const rec = {
        id: db.newSaveId(),
        num: metaOk ? String(loaded.meta.num) : user?.num || '',
        name: metaOk ? String(loaded.meta.name) : user?.name || '',
        title: file.name.replace(/\.json$/i, '').slice(0, 30) || '読み込んだデータ',
        boards: loaded.boards,
        space: loaded.space ? normalizeSpace(loaded.space) : { ...DEFAULT_SPACE },
        thumbnail: null,
      }
      if (dbOk) {
        const saved = await db.putSave(rec)
        loadIntoEditor(saved)
        // サムネイルを作るため、開いた直後に一度保存する
        dirtyRef.current = true
      } else {
        loadIntoEditor({ ...rec, createdAt: Date.now() })
        dirtyRef.current = true
      }
      flashMsg('読み込みました')
    } catch {
      flashMsg('読み込みに失敗しました', 'warn')
    }
  }

  // 在庫チェック（足りるかどうか）はAddBoardPanel側で追加前に済ませているので、
  // ここでは受け取った内容をそのまま追加する
  // 新しい板を置く場所：ほかの板にめり込まない所を、手前へ少しずつずらして探す
  // 「ここを正面にする」：いま画面で見ている側（カメラのある側）を、作品の正面にする（2026-12-11）
  // 前・後ろ・右・左の4つのうち、いちばん近い向きにそろえる。図面と「見る向き」のボタンはこの正面を基準にする
  const setFrontFromView = () => {
    const cam = cameraRef.current
    if (!cam) return
    const d = new THREE.Vector3()
    cam.getWorldDirection(d)
    const deg = (Math.atan2(-d.x, -d.z) * 180) / Math.PI
    const front = ((Math.round(deg / 90) * 90) % 360 + 360) % 360
    setSpaceDirty({ ...space, front })
    flashMsg(`いま見ている側を正面にしました（床に「正面」の矢印が出ます）`)
  }

  const freeSpot = (spec, start) => {
    for (let i = 0; i < 60; i++) {
      const pos = snapEdges(spec, [start[0] + (i % 6) * 90 * (i % 2 ? -1 : 1), start[1], start[2] + Math.floor(i / 6) * 90])
      if (penetratingIds(spec, pos, boards).size === 0) return pos
    }
    return snapEdges(spec, start)
  }

  const addBoard = ({ thickness, width, length }) => {
    const id = nextId++
    const offsetIndex = boards.length
    const rotation = IDENTITY_QUATERNION
    const board = {
      id,
      thickness,
      width,
      length,
      grainAxis: 'X',
      rotation,
      // 追加した板が重ならないよう、少しずつずらして並べる
      position: freeSpot({ length, thickness, width, rotation }, [
        (offsetIndex % 4) * 60 - 90,
        groundOffsetY(length, thickness, width, rotation),
        Math.floor(offsetIndex / 4) * 60 - 60,
      ]),
    }
    setBoardsDirty((prev) => [...prev, board])
    setSelectedId(id)
  }

  // 選択中の板の長さを変えてよいか調べる。問題がなければ ''、あれば理由の文を返す。
  // 生材より長い板・材料が足りなくなる長さは板に反映しない（Inspector側で止める）
  const checkLength = (id, length) => {
    const b = boards.find((x) => x.id === id)
    if (!b) return ''
    const entry = stock.find((s) => s.thickness === b.thickness && s.width === stockWidthOf(b))
    const stepErr = lengthStepError(length)
    if (stepErr) return stepErr
    if (!entry) return ''
    if (length > entry.stockLength) return `この板の材料は${entry.stockLength}mmまでです`
    // 角の加工が入りきらない長さにはしない
    if (checkCorners(b.corners, length, b.width)) return '角の加工が大きすぎるため、この長さにはできません。先に角の加工を小さくしてください。'
    if (!placeAfterResize(b, { length })) return 'ほかの板にぶつかるため、この長さにはできません。少し離してから変えてください。'
    if (entry.quantity == null) return ''
    const pieces = boards
      .filter((x) => x.thickness === b.thickness && stockWidthOf(x) === stockWidthOf(b))
      .map((x) => ({ id: x.id, length: x.id === id ? length : x.length }))
    if (!packBars(pieces, entry.stockLength, entry.quantity).fits) {
      return '材料が足りないため、この長さにはできません。ほかの板の長さを見直してください。'
    }
    return ''
  }

  // 縦びき：選択中の板の幅を狭くしてよいか調べる。問題がなければ ''、あれば理由の文
  const WIDTH_MIN = 15 // 15mmきざみなので、いちばんせまくて15mm
  const checkWidth = (id, width) => {
    const b = boards.find((x) => x.id === id)
    if (!b) return ''
    const full = stockWidthOf(b)
    if (width > full) return `この板の材料の幅は${full}mmです。それより広くはできません`
    if (width < WIDTH_MIN) return `幅は${WIDTH_MIN}mm以上にしてください`
    // 材料の幅そのまま（縦びきしない）はOK。せまくするときは15mmきざみ
    if (width !== full) {
      const stepErr = widthStepError(width)
      if (stepErr) return stepErr
    }
    if (checkCorners(b.corners, b.length, width)) return '角の加工が大きすぎるため、この幅にはできません。先に角の加工を小さくしてください。'
    if (!placeAfterResize(b, { width })) return 'ほかの板にぶつかるため、この幅にはできません。少し離してから変えてください。'
    return ''
  }
  // 幅を変える。材料の幅と同じなら縦びきなし（stockWidth を持たない）
  const changeWidth = (id, width) => {
    const b = boards.find((x) => x.id === id)
    if (!b) return
    const full = stockWidthOf(b)
    updateBoard(id, { width, stockWidth: width === full ? undefined : full })
  }

  // 長さ・幅を変えたあとの置き場所。板は真ん中を中心にのび縮みするので、のびた先がほかの板に
  // めり込むときは、のびた向きにだけ（のびた量まで）ずらして、相手の面にぴったり接する位置にする。
  // どうしても入らなければ null（2026-12-08）
  const placeAfterResize = (b, patch, list = boards) => {
    const merged = { ...b, ...patch }
    const y = groundOffsetY(merged.length, merged.thickness, merged.width, merged.rotation)
    const bottom = Math.max(0, b.position[1] - groundOffsetY(b.length, b.thickness, b.width, b.rotation))
    const pos = [b.position[0], bottom + y, b.position[2]]
    const others = list.filter((o) => o.id !== b.id)
    const axes = []
    let grow = 0
    if (patch.length !== undefined) { axes.push(worldAxisOfLocal(b.rotation, 'x')); grow = Math.max(grow, Math.abs(patch.length - b.length)) }
    if (patch.width !== undefined) { axes.push(worldAxisOfLocal(b.rotation, 'z')); grow = Math.max(grow, Math.abs(patch.width - b.width)) }
    const horiz = axes.filter((a) => a !== 'y')
    // 板は真ん中を中心にのび縮みするので、15mm変えると端が7.5mmずれる。端をマス目にそろえる
    const snapped = snapEdges(merged, pos, horiz.length ? horiz : [])
    return resolvePenetration(merged, snapped, others, { axes: horiz.length ? horiz : ['x', 'z'], fromPos: b.position, maxPush: grow + 0.01 })
  }

  const updateBoard = (id, patch) => {
    setBoardsDirty((prev) => {
      const next = prev.map((b) => {
        if (b.id !== id || b.locked) return b
        const merged = { ...b, ...patch }
        // 寸法を変えた場合：今乗っている高さを保ち、ほかの板にめり込まない位置にする
        // （以前は床まで下ろしていたため、ほかの板の上に乗せた板の長さを変えると床に落ちていた）
        if (patch.thickness !== undefined || patch.width !== undefined || patch.length !== undefined) {
          const p = placeAfterResize(b, patch, prev)
          if (p) merged.position = p
          else {
            const y = groundOffsetY(merged.length, merged.thickness, merged.width, merged.rotation)
            const bottom = Math.max(0, b.position[1] - groundOffsetY(b.length, b.thickness, b.width, b.rotation))
            merged.position = [merged.position[0], bottom + y, merged.position[2]]
          }
        }
        return merged
      })
      return next
    })
  }

  // 常にワールド座標のX/Y軸まわりに90度ずつ回す（板を立てた後でも効果が変わらないように）。
  // 回転後も「今乗っている高さ」（地面 or 他の板の上）をそのまま保つ。以前は回転のたびに
  // 強制的に地面(y=0)へ戻していたため、他の板の上に乗せた板を回転させると地面まで
  // 落ちてしまう不具合があった。
  // 回したらほかの板にめり込むときは回さずに、理由を出す（2026-12-08）
  const applyRotation = (id, makeRotation) => {
    const b = boards.find((x) => x.id === id)
    if (!b || b.locked) return
    const prevOffset = groundOffsetY(b.length, b.thickness, b.width, b.rotation)
    const bottom = Math.max(0, b.position[1] - prevOffset) // 回転前の底面の高さ
    const rotation = makeRotation(b.rotation)
    const newOffset = groundOffsetY(b.length, b.thickness, b.width, rotation)
    const spec = { ...b, rotation }
    // 回すと板の端がマス目からずれることがある（厚さ15mmの半分＝7.5mm）ので、端をマス目にそろえる
    const pos = snapEdges(spec, [b.position[0], bottom + newOffset, b.position[2]])
    const others = boards.filter((o) => o.id !== id)
    const before = penetratingIds(b, b.position, others)
    const after = penetratingIds(spec, pos, others)
    if ([...after].some((oid) => !before.has(oid))) {
      flashMsg('ほかの板にぶつかるので回せません。少し離してから回してください', 'warn')
      return
    }
    setBoardsDirty((prev) => prev.map((x) => (x.id === id ? { ...x, rotation, position: pos } : x)))
  }

  const rotateBoard = (id, axis, deg) => applyRotation(id, (q) => rotateQuaternion(q, axis, deg))

  // 向きの種類（寝かせる／横に立てる／縦に立てる）を選ぶ。上から見た向きはなるべく保つ
  const setOrientation = (id, kind) => applyRotation(id, (q) => setOrientationQuaternion(q, kind))

  // 固定する／固定を解除する
  const toggleLock = (id) => {
    setBoardsDirty((prev) => prev.map((b) => (b.id === id ? { ...b, locked: !b.locked } : b)))
  }

  // 選んでいる板を、真下にある板のいちばん上に乗せる（なければ床へ）
  const placeOnTop = () => {
    if (!selectedId) return
    setBoardsDirty((prev) =>
      prev.map((b) => {
        if (b.id !== selectedId || b.locked) return b
        const offset = groundOffsetY(b.length, b.thickness, b.width, b.rotation)
        const others = prev.filter((o) => o.id !== b.id)
        const top = topSurfaceUnder({ length: b.length, thickness: b.thickness, width: b.width, rotation: b.rotation }, b.position, others)
        return { ...b, position: [b.position[0], top + offset, b.position[2]] }
      })
    )
  }

  // 選んでいる板を床に下ろす
  const placeOnFloor = () => {
    if (!selectedId) return
    setBoardsDirty((prev) =>
      prev.map((b) => {
        if (b.id !== selectedId || b.locked) return b
        const offset = groundOffsetY(b.length, b.thickness, b.width, b.rotation)
        const others = prev.filter((o) => o.id !== b.id)
        // 下に板があって床まで下ろすとめり込むときは、その板の上で止める
        const p = resolvePenetration(b, [b.position[0], offset, b.position[2]], others, { axes: ['y'], fromPos: b.position })
        if (!p) return b
        return { ...b, position: p }
      })
    )
  }

  const deleteBoard = (id) => {
    setBoardsDirty((prev) => prev.filter((b) => b.id !== id || b.locked))
    if (selectedId === id) setSelectedId(null)
  }

  // 十字キーでの1cmずつの移動。上下移動のときは、近くの板の上面・底面にぴったり乗る
  // 高さがあればそちらへスナップする（1cm刻みだけではぴったり合わせられない高さもあるため）
  // DPad から：right=画面の右へ, up=上へ, forward=画面の奥へ（mm）。
  // 視点の向きに合わせて、いちばん近い X/Z 軸の方向へ変換する
  const moveSelected = (right, dy, forward) => {
    if (!selectedId) return
    let fx = 0
    let fz = -1
    const cam = cameraRef.current
    if (cam) {
      const dir = new THREE.Vector3()
      cam.getWorldDirection(dir)
      if (Math.abs(dir.x) > Math.abs(dir.z)) {
        fx = Math.sign(dir.x)
        fz = 0
      } else {
        fx = 0
        fz = Math.sign(dir.z) || -1
      }
    }
    // 右方向 = 奥方向 × 上方向
    const rx = -fz
    const rz = fx
    const dx = right * rx + forward * fx
    const dz = right * rz + forward * fz
    setBoardsDirty((prev) =>
      prev.map((b) => {
        if (b.id !== selectedId || b.locked) return b
        const [x, y, z] = b.position
        const minY = groundOffsetY(b.length, b.thickness, b.width, b.rotation)
        let newY = Math.max(minY, y + dy)
        if (dy !== 0) {
          const others = prev.filter((o) => o.id !== b.id)
          const verticalGap = findVerticalSnap(
            { length: b.length, thickness: b.thickness, width: b.width, rotation: b.rotation },
            [x + dx, newY, z + dz],
            others,
            15,
            y, // 動く前の高さ（この手前の面へは吸い付かせない）
            dy > 0 ? 1 : -1
          )
          if (verticalGap != null) newY = Math.max(minY, newY + verticalGap)
        }
        // めり込むなら、動かした向きだけ押し戻して、相手の面にぴったり接したところで止める
        const others = prev.filter((o) => o.id !== b.id)
        const axes = dy !== 0 ? ['y'] : dx !== 0 && dz !== 0 ? ['x', 'z'] : dx !== 0 ? ['x'] : ['z']
        // 動かした向きの端を15mmのマス目にそろえる（もともとずれていた板も、1回動かせばそろう）
        const target = snapEdges(b, [x + dx, newY, z + dz], axes)
        const p = resolvePenetration(b, target, others, { axes, fromPos: b.position })
        if (!p) return b
        return { ...b, position: p }
      })
    )
  }

  // マウス/タッチでのドラッグ移動中（XZ平面、Yは変更しない）。なめらかに追従させたいので
  // ドラッグ中はスナップしない
  const moveBoardXZ = (id, x, z) => {
    setBoardsDirty((prev) => prev.map((b) => (b.id === id && !b.locked ? { ...b, position: [x, b.position[1], z] } : b)))
  }

  // ドラッグを離した瞬間に、板の端を15mmのマス目にそろえて確定する（2026-12-11 まで1cmグリッド）
  // axes: { x, z } … マス目に寄せる方向（ほかの板にそろえた方向は寄せない）
  const snapBoardXZ = (id, axes = { x: true, z: true }) => {
    setBoardsDirty((prev) =>
      prev.map((b) => {
        if (b.id !== id || b.locked) return b
        const others = prev.filter((o) => o.id !== b.id)
        const ok = (pos) => penetratingIds(b, pos, others).size <= penetratingIds(b, b.position, others).size
        // 板の端を15mmのマス目にそろえる（2026-12-11）
        const want = [axes.x && 'x', axes.z && 'z'].filter(Boolean)
        let pos = snapEdges(b, b.position, want)
        // マス目に寄せるとめり込むなら、寄せない（その向きだけ）
        if (!ok(pos)) pos = snapEdges(b, b.position, want.filter((a) => a !== 'x'))
        if (!ok(pos)) pos = snapEdges(b, b.position, want.filter((a) => a !== 'z'))
        if (!ok(pos)) pos = b.position
        return { ...b, position: pos }
      })
    )
  }

  const needUser = screen === 'user' || userOpen

  return (
    <div className="app">
      <header className="toolbar">
        <DesignMenu
          title={slot?.title}
          user={user}
          dbOk={dbOk}
          onOpenSaves={openSaves}
          onImport={handleImportClick}
          onExport={handleExport}
          onRename={slot ? (t) => handleRename(slot.id, t) : null}
          onChangeUser={() => setUserOpen(true)}
          onHelp={() => setHelpOpen(true)}
        />
        <div className="toolbar-actions">
          {saveMsg && <span className={saveMsgType === 'warn' ? 'warn-msg' : 'save-msg'}>{saveMsg}</span>}
          <button className="btn-secondary" onClick={() => setCutListOpen(true)}>
            部品図
          </button>
          <button className="btn-secondary" onClick={() => setDrawingOpen(true)}>
            図面
          </button>
          {appConfig.submitUrl ? (
            <button className="btn-send" onClick={openSubmit}>
              先生に送る
            </button>
          ) : (
            <button className="btn-secondary" onClick={handleExport} title="ファイルに書き出す（提出・持ち帰り用）">
              書き出し
            </button>
          )}
          <button className="btn-primary" onClick={() => setAddOpen(true)}>
            ＋ 板を追加
          </button>
        </div>
        <input
          type="file"
          accept=".json,application/json"
          ref={fileInputRef}
          onChange={handleImportChange}
          style={{ display: 'none' }}
        />
      </header>

      <Scene
        boards={boards}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onDeselect={() => setSelectedId(null)}
        onMoveBoardXZ={moveBoardXZ}
        onDragEnd={snapBoardXZ}
        space={space}
        spaceCheck={spaceCheck}
        outsideIds={spaceCheck.outsideIds}
        captureRef={captureRef}
        cameraRef={cameraRef}
        drawRef={drawRef}
        viewRef={viewRef}
        front={space.front || 0}
        cornerMode={!!selectedBoard && !selectedBoard.locked && inspectorTab === 'corner'}
        cornerSel={cornerSel}
        onPickCorner={pickCorner}
      />

      {!dbOk && screen === 'edit' && (
        <div className="nodb-banner">この端末ではデータを保存できません。こまめに「書き出し」でファイルに保存してください</div>
      )}

      {boards.length === 0 && screen === 'edit' && (
        <div className="empty-hint">「＋ 板を追加」から最初の板を置いてください</div>
      )}

      <div className="left-stack">
        <CheckPanel
          stock={stock}
          boards={boards}
          space={space}
          check={spaceCheck}
          onOpenStock={() => setStockModalOpen(true)}
          onOpenSpace={() => setSpaceOpen(true)}
        />
        <PartsList boards={boards} selectedId={selectedId} outsideIds={spaceCheck.outsideIds} onSelect={setSelectedId} />
      </div>

      {screen === 'edit' && helpOpen && !needUser && <HelpPanel onClose={closeHelp} />}

      <Inspector
        board={selectedBoard}
        onChange={updateBoard}
        onRotate={rotateBoard}
        onOrientation={setOrientation}
        onToggleLock={toggleLock}
        onDelete={deleteBoard}
        onDeselect={() => setSelectedId(null)}
        checkLength={checkLength}
        checkWidth={checkWidth}
        onWidth={changeWidth}
        tab={inspectorTab}
        onTab={setInspectorTab}
        cornerSel={cornerSel}
        onCornerSel={setCornerSel}
        cameraRef={cameraRef}
      />

      <DPad visible={!!selectedBoard && !selectedBoard.locked} onMove={moveSelected} onPlaceOnTop={placeOnTop} onPlaceOnFloor={placeOnFloor} />

      {/* 見る向き：ボタンでカメラを等角図・正面・上・右の向きにする */}
      {screen === 'edit' && (
        <div className="view-bar" role="group" aria-label="見る向き">
          {[['iso', '等角図'], ['front', '正面'], ['top', '上'], ['right', '右']].map(([k, label]) => (
            <button key={k} onClick={() => viewRef.current && viewRef.current(k)}>{label}</button>
          ))}
          <button className="view-bar-front" onClick={setFrontFromView} title="いま見ている側を、作品の正面にします">ここを正面にする</button>
        </div>
      )}

      <DrawingSheet open={drawingOpen} onClose={() => setDrawingOpen(false)} boards={boards} drawRef={drawRef} user={owner} title={slot?.title} front={space.front || 0} />

      <AddBoardPanel open={addOpen} onClose={() => setAddOpen(false)} onAdd={addBoard} stock={stock} boards={boards} />

      <CutList
        open={cutListOpen}
        boards={boards}
        stock={stock}
        user={owner}
        title={slot?.title}
        space={space}
        spaceCheck={spaceCheck}
        onClose={() => setCutListOpen(false)}
      />

      <StockModal open={stockModalOpen} stock={stock} boards={boards} onClose={() => setStockModalOpen(false)} />

      <SpaceSheet open={spaceOpen} space={space} onSave={setSpaceDirty} onClose={() => setSpaceOpen(false)} />

      <SubmitSheet
        open={submitOpen}
        owner={owner}
        title={slot?.title || ''}
        boardCount={boards.length}
        thumbnail={submitThumb}
        lastSubmittedAt={slot?.submittedAt}
        onSend={handleSend}
        onExport={handleExport}
        onClose={() => setSubmitOpen(false)}
      />

      {screen === 'loading' && <div className="save-screen loading">読み込み中…</div>}

      {screen === 'saves' && (
        <SaveSelect
          user={user}
          saves={saves}
          showAll={showAll}
          currentId={slot?.id}
          onToggleShowAll={handleToggleShowAll}
          onOpen={handleOpenSave}
          onNew={handleNewSave}
          onDuplicate={handleDuplicate}
          onRename={handleRename}
          onDelete={handleDelete}
          onImport={handleImportClick}
          onExport={handleExportSave}
          onChangeUser={() => setUserOpen(true)}
          onClose={slot ? () => setScreen('edit') : null}
        />
      )}

      {needUser && (
        <UserModal
          open
          initial={user}
          onSubmit={handleUserSubmit}
          onCancel={user && screen !== 'user' ? () => setUserOpen(false) : null}
        />
      )}
    </div>
  )
}
