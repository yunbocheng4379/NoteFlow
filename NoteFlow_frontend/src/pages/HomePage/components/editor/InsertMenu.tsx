import { FC, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { InsertAction } from './insertActions'
import { filterActions } from './insertActions'

export interface InsertMenuProps {
  /** 浏览器坐标：菜单会尽量贴近该点，并避免溢出视口 */
  anchor: { x: number; y: number }
  /** 外部传入的输入过滤关键字（斜杠命令时跟随 query，右键菜单保持为空） */
  query: string
  /** 支持从外部改变 query（右键菜单内置搜索框） */
  showSearchBox?: boolean
  onPick: (action: InsertAction) => void
  onClose: () => void
}

const InsertMenu: FC<InsertMenuProps> = ({ anchor, query, showSearchBox, onPick, onClose }) => {
  const [innerQuery, setInnerQuery] = useState('')
  const effectiveQuery = showSearchBox ? innerQuery : query
  const items = useMemo(() => filterActions(effectiveQuery), [effectiveQuery])
  const [active, setActive] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: anchor.x, y: anchor.y })

  useEffect(() => {
    setActive(0)
  }, [effectiveQuery])

  // 避免溢出视口
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let x = anchor.x
    let y = anchor.y
    if (x + rect.width + 8 > vw) x = Math.max(8, vw - rect.width - 8)
    if (y + rect.height + 8 > vh) y = Math.max(8, anchor.y - rect.height - 8)
    setPos({ x, y })
  }, [anchor.x, anchor.y, items.length])

  // 全局键盘导航（斜杠命令时由上层转发给我们）
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((a) => (a + 1) % Math.max(items.length, 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => (a - 1 + Math.max(items.length, 1)) % Math.max(items.length, 1))
      } else if (e.key === 'Enter') {
        if (items[active]) {
          e.preventDefault()
          onPick(items[active])
        }
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [items, active, onPick, onClose])

  // 点击外部关闭
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('mousedown', handler)
    return () => window.removeEventListener('mousedown', handler)
  }, [onClose])

  const groups = useMemo(() => {
    const map = new Map<string, InsertAction[]>()
    for (const it of items) {
      const arr = map.get(it.group) || []
      arr.push(it)
      map.set(it.group, arr)
    }
    return Array.from(map.entries())
  }, [items])

  return createPortal(
    <div
      ref={ref}
      className="fixed z-[9999] w-64 overflow-hidden rounded-md border border-neutral-200 bg-white shadow-lg"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {showSearchBox && (
        <div className="border-b border-neutral-100 p-2">
          <input
            autoFocus
            type="text"
            value={innerQuery}
            onChange={(e) => setInnerQuery(e.target.value)}
            placeholder="搜索要插入的内容…"
            className="w-full rounded border border-neutral-200 px-2 py-1 text-sm focus:border-primary focus:outline-none"
          />
        </div>
      )}
      <div className="max-h-80 overflow-y-auto py-1">
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-neutral-400">无匹配项</div>
        ) : (
          groups.map(([group, list]) => (
            <div key={group}>
              <div className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                {group}
              </div>
              {list.map((item) => {
                const idx = items.indexOf(item)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => onPick(item)}
                    className={
                      'flex w-full items-center px-3 py-1.5 text-left text-sm ' +
                      (idx === active ? 'bg-primary/10 text-primary' : 'text-neutral-700 hover:bg-neutral-50')
                    }
                  >
                    {item.title}
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>
    </div>,
    document.body,
  )
}

export default InsertMenu
