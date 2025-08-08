import { useCallback, useMemo, useRef, useState } from 'react'

function randomColor() {
  const h = Math.floor(Math.random() * 360)
  const s = 70 + Math.floor(Math.random() * 20)
  const l = 55 + Math.floor(Math.random() * 10)
  return `hsl(${h} ${s}% ${l}%)`
}

function randomPosition(containerWidth, containerHeight, width, height) {
  const pad = 24
  const maxX = Math.max(pad, containerWidth - width - pad)
  const maxY = Math.max(pad, containerHeight - height - pad)
  const x = Math.floor(Math.random() * maxX)
  const y = Math.floor(Math.random() * maxY)
  return { x, y }
}

const DEFAULT_SIZE = { width: 300, height: 200 }
const SNAP_THRESHOLD_PX = 30

// Leaf container: a rectangular area that may hold ONE window
function createContainer(id, bounds, windowId = null) {
  return { id, bounds, windowId }
}

export default function App() {
  const rootRef = useRef(null)
  const [windows, setWindows] = useState([])
  const [drag, setDrag] = useState(null) // { id, offsetX, offsetY, originalSize }
  const [zOrder, setZOrder] = useState([])
  const [potentialSnap, setPotentialSnap] = useState(null) // null | 'top' | 'bottom' | 'left' | 'right'
  const [containers, setContainers] = useState(new Map()) // Map<id, {id,bounds,windowId}>
  const [rootContainerId, setRootContainerId] = useState(null)

  // Initialize single root container that covers the viewport
  useMemo(() => {
    if (!rootContainerId) {
      const rootId = 'root'
      const rootBounds = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
      setContainers(new Map([[rootId, createContainer(rootId, rootBounds, null)]]))
      setRootContainerId(rootId)
    }
  }, [rootContainerId])

  const bringToFront = useCallback((id) => {
    setZOrder((prev) => {
      const next = prev.filter((w) => w !== id)
      next.push(id)
      return next
    })
  }, [])

  const handleAddWindow = useCallback(() => {
    const container = rootRef.current
    const rect = container?.getBoundingClientRect()
    const containerWidth = rect?.width ?? window.innerWidth
    const containerHeight = rect?.height ?? window.innerHeight

    const id = crypto.randomUUID()
    const size = { ...DEFAULT_SIZE }
    const pos = randomPosition(containerWidth, containerHeight, size.width, size.height)

    const newWindow = {
      id,
      color: randomColor(),
      position: pos,
      size,
      snapped: null,
      parentId: null,
    }
    setWindows((prev) => [...prev, newWindow])
    setZOrder((prev) => [...prev, id])
  }, [])


  const findContainerAtPosition = useCallback((x, y, windowSize = DEFAULT_SIZE) => {
    // iterate most recently added first (deepest)
    const arr = Array.from(containers.values())
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      const c = arr[i]
      const b = c.bounds
      if (
        x >= b.x && y >= b.y &&
        x + windowSize.width <= b.x + b.width &&
        y + windowSize.height <= b.y + b.height
      ) {
        return c
      }
    }
    return containers.get(rootContainerId)
  }, [containers, rootContainerId])

  const handleClose = useCallback((id) => {
    setWindows((prev) => prev.filter((w) => w.id !== id))
    // Clear container occupancy if this window owns one
    setContainers((prev) => {
      const next = new Map(prev)
      for (const [cid, c] of next) {
        if (c.windowId === id) next.set(cid, { ...c, windowId: null })
      }
      return next
    })
    setZOrder((prev) => prev.filter((w) => w !== id))
  }, [])

  const onMouseDownTitle = useCallback((e, id) => {
    e.stopPropagation()
    const target = e.currentTarget
    const winEl = target.closest('[data-window-id]')
    const rect = winEl.getBoundingClientRect()
    const offsetX = e.clientX - rect.left
    const offsetY = e.clientY - rect.top

    const w = windows.find((x) => x.id === id)
    const originalSize = w?.snapped ? DEFAULT_SIZE : w?.size
    setDrag({ id, offsetX, offsetY, originalSize })
    bringToFront(id)
  }, [windows, bringToFront])

  const onMouseMove = useCallback((e) => {
    if (!drag) return

    const containerEl = rootRef.current
    const bounds = containerEl?.getBoundingClientRect()
    const offsetLeft = bounds?.left ?? 0
    const offsetTop = bounds?.top ?? 0

    const curX = e.clientX - drag.offsetX - offsetLeft
    const curY = e.clientY - drag.offsetY - offsetTop

    const targetContainer = findContainerAtPosition(curX, curY, drag.originalSize || DEFAULT_SIZE)
    const snapBounds = targetContainer?.bounds ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }

    setWindows((prev) => prev.map((w) => {
      if (w.id !== drag.id) return w
      const windowSize = drag.originalSize || w.size
      const maxX = snapBounds.width - windowSize.width
      const maxY = snapBounds.height - windowSize.height
      const newX = Math.min(Math.max(snapBounds.x, curX), Math.max(snapBounds.x, snapBounds.x + maxX))
      const newY = Math.min(Math.max(snapBounds.y, curY), Math.max(snapBounds.y, snapBounds.y + maxY))
      return { ...w, position: { x: newX, y: newY }, size: windowSize, snapped: null }
    }))

    // compute potential snap side
    const windowSize = drag.originalSize || DEFAULT_SIZE
    const x = Math.min(Math.max(snapBounds.x, curX), Math.max(snapBounds.x, snapBounds.x + snapBounds.width - windowSize.width))
    const y = Math.min(Math.max(snapBounds.y, curY), Math.max(snapBounds.y, snapBounds.y + snapBounds.height - windowSize.height))

    const distTop = y - snapBounds.y
    const distLeft = x - snapBounds.x
    const distRight = (snapBounds.x + snapBounds.width) - (x + windowSize.width)
    const distBottom = (snapBounds.y + snapBounds.height) - (y + windowSize.height)

    let snap = null
    let min = SNAP_THRESHOLD_PX + 1
    const candidates = [
      { side: 'top', d: distTop },
      { side: 'left', d: distLeft },
      { side: 'right', d: distRight },
      { side: 'bottom', d: distBottom },
    ]
    for (const c of candidates) {
      if (c.d <= SNAP_THRESHOLD_PX && c.d < min) { min = c.d; snap = c.side }
    }
    setPotentialSnap(snap)
  }, [drag, findContainerAtPosition])

  const onMouseUp = useCallback(() => {
    if (!drag) return

    const w = windows.find((x) => x.id === drag.id)
    if (!w) { setDrag(null); setPotentialSnap(null); return }

    const target = findContainerAtPosition(w.position.x, w.position.y, drag.originalSize || w.size)
    const area = target?.bounds ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }

    if (!potentialSnap) {
      // If window was previously occupying a container, free it
      setContainers((prev) => {
        const next = new Map(prev)
        for (const [cid, c] of next) {
          if (c.windowId === w.id) next.set(cid, { ...c, windowId: null })
        }
        return next
      })
      setDrag(null); setPotentialSnap(null); return
    }

    // compute split
    const placeInA = potentialSnap === 'left' || potentialSnap === 'top'
    const vertical = potentialSnap === 'left' || potentialSnap === 'right'

    const aBounds = vertical
      ? { x: area.x, y: area.y, width: Math.floor(area.width / 2), height: area.height }
      : { x: area.x, y: area.y, width: area.width, height: Math.floor(area.height / 2) }

    const bBounds = vertical
      ? { x: area.x + Math.floor(area.width / 2), y: area.y, width: Math.ceil(area.width / 2), height: area.height }
      : { x: area.x, y: area.y + Math.floor(area.height / 2), width: area.width, height: Math.ceil(area.height / 2) }

    // determine existing occupant of target area (if any)
    const targetContainer = target
    const targetOccupantId = targetContainer?.windowId ?? null

    // create two new leaf containers to replace target
    const aId = crypto.randomUUID()
    const bId = crypto.randomUUID()

    setContainers((prev) => {
      const next = new Map(prev)
      if (targetContainer) next.delete(targetContainer.id)
      next.set(aId, createContainer(aId, aBounds, placeInA ? w.id : targetOccupantId))
      next.set(bId, createContainer(bId, bBounds, placeInA ? targetOccupantId : w.id))
      return next
    })

    // position windows into their halves
    setWindows((prev) => prev.map((win) => {
      if (win.id === w.id) {
        const bounds = placeInA ? aBounds : bBounds
        return { ...win, snapped: potentialSnap, position: { x: bounds.x, y: bounds.y }, size: { width: bounds.width, height: bounds.height }, parentId: placeInA ? aId : bId }
      }
      if (targetOccupantId && win.id === targetOccupantId) {
        const bounds = placeInA ? bBounds : aBounds
        const side = vertical ? (placeInA ? 'right' : 'left') : (placeInA ? 'bottom' : 'top')
        return { ...win, snapped: side, position: { x: bounds.x, y: bounds.y }, size: { width: bounds.width, height: bounds.height }, parentId: placeInA ? bId : aId }
      }
      return win
    }))

    setDrag(null)
    setPotentialSnap(null)
  }, [drag, windows, potentialSnap, findContainerAtPosition])

  const handleRootMouseDown = useCallback(() => {
    setDrag(null)
    setPotentialSnap(null)
  }, [])

  const handleWindowClick = useCallback((e, id) => {
    e.stopPropagation(); bringToFront(id)
  }, [bringToFront])

  const zIndexById = useMemo(() => {
    const map = new Map(); zOrder.forEach((id, i) => map.set(id, 100 + i)); return map
  }, [zOrder])

  const overlayStyle = useMemo(() => {
    if (!drag || !potentialSnap) return null
    const w = windows.find((x) => x.id === drag.id); if (!w) return null
    const target = findContainerAtPosition(w.position.x, w.position.y, drag.originalSize || w.size)
    const area = target?.bounds ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }

    if (potentialSnap === 'left') return { left: area.x, top: area.y, width: Math.floor(area.width / 2), height: area.height }
    if (potentialSnap === 'right') return { left: area.x + Math.floor(area.width / 2), top: area.y, width: Math.ceil(area.width / 2), height: area.height }
    if (potentialSnap === 'top') return { left: area.x, top: area.y, width: area.width, height: Math.floor(area.height / 2) }
    if (potentialSnap === 'bottom') return { left: area.x, top: area.y + Math.floor(area.height / 2), width: area.width, height: Math.ceil(area.height / 2) }
    return null
  }, [drag, potentialSnap, windows, findContainerAtPosition])

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full bg-neutral-900 text-neutral-100 overflow-hidden select-none"
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseDown={handleRootMouseDown}
    >
      {overlayStyle && (
        <div className="absolute pointer-events-none border-2 border-dashed border-emerald-400/70 bg-emerald-400/10 transition-all" style={{ left: overlayStyle.left, top: overlayStyle.top, width: overlayStyle.width, height: overlayStyle.height, zIndex: 10000 }} />
      )}

      {windows.map((w) => {
        const isDragging = drag?.id === w.id
        const style = { left: w.position.x, top: w.position.y, width: w.size.width, height: w.size.height, zIndex: zIndexById.get(w.id) ?? 0 }
        return (
          <div key={w.id} data-window-id={w.id} className={`absolute rounded-md shadow-lg border border-white/10 bg-white/10 backdrop-blur-sm transition-[box-shadow,transform] cursor-pointer ${isDragging ? 'shadow-2xl scale-[1.01]' : ''}`} style={style} onClick={(e) => handleWindowClick(e, w.id)} onMouseDown={() => bringToFront(w.id)}>
            <div className="h-8 w-full cursor-move flex items-center justify-between px-2 rounded-t-md" style={{ backgroundColor: w.color }} onMouseDown={(e) => onMouseDownTitle(e, w.id)}>
              <div className="text-sm font-medium drop-shadow">Window</div>
              <button className="h-6 w-6 grid place-items-center rounded hover:bg-black/20" onClick={(e) => { e.stopPropagation(); handleClose(w.id) }} aria-label="Close" title="Close">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4"><path fillRule="evenodd" d="M5.47 5.47a.75.75 0 011.06 0L12 10.94l5.47-5.47a.75.75 0 111.06 1.06L13.06 12l5.47 5.47a.75.75 0 11-1.06 1.06L12 13.06l-5.47 5.47a.75.75 0 01-1.06-1.06L10.94 12 5.47 6.53a.75.75 0 010-1.06z" clipRule="evenodd" /></svg>
              </button>
            </div>
            <div className="p-3 text-sm">Content</div>
          </div>
        )
      })}

      <button onClick={handleAddWindow} className="fixed bottom-4 right-4 h-12 w-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-2xl leading-none grid place-items-center shadow-lg z-[99999]" aria-label="Add Window" title="Add Window">+</button>
    </div>
  )
}
