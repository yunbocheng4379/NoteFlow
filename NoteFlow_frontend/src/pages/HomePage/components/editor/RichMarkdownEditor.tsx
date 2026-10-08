import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Range } from '@tiptap/core'
import { useEditor, EditorContent, BubbleMenu } from '@tiptap/react'
import { Sparkles, Highlighter } from 'lucide-react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import Highlight from '@tiptap/extension-highlight'
import { AiSelectionDecoration } from './aiSelectionDecoration'
import { Markdown } from 'tiptap-markdown'
import { createLowlight, common } from 'lowlight'
import toast from 'react-hot-toast'
import { VideoNode } from './videoNode'
import { SlashCommand } from './slashExtension'
import InsertMenu from './InsertMenu'
import { commonLanguages, type ActionHelpers, type InsertAction } from './insertActions'
import { uploadFile } from '@/services/upload'
import AiEditPanel from './AiEditPanel'
import './rich-editor.css'

const AI_CONTEXT_CHARS = 1500

interface AiPanelState {
  open: boolean
  mode: 'polish' | 'write'
  selectedText: string
  before: string
  after: string
  anchor: { x: number; y: number }
  presetPrompt?: string
  // 采用后要替换的区间（polish 时为选区，write 时可能为斜杠命令的 range）
  replaceFrom: number | null
  replaceTo: number | null
}

const INITIAL_AI_PANEL: AiPanelState = {
  open: false,
  mode: 'polish',
  selectedText: '',
  before: '',
  after: '',
  anchor: { x: 0, y: 0 },
  replaceFrom: null,
  replaceTo: null,
}

interface MenuState {
  open: boolean
  mode: 'slash' | 'context'
  anchor: { x: number; y: number }
  query: string
  range: Range | null
}

const INITIAL_MENU: MenuState = {
  open: false,
  mode: 'context',
  anchor: { x: 0, y: 0 },
  query: '',
  range: null,
}

export interface RichMarkdownEditorProps {
  value: string
  onChange: (markdown: string) => void
  disabled?: boolean
  /** 用于把 /uploads/xxx 这类相对路径补成绝对路径，供编辑器内预览使用 */
  assetBaseUrl?: string
  /** 当前笔记的 task_id，透传给后端用于计费 note 文案 */
  taskId?: string | null
}

const lowlight = createLowlight(common)

const RichMarkdownEditor: FC<RichMarkdownEditorProps> = ({ value, onChange, disabled, assetBaseUrl, taskId }) => {
  const [menu, setMenu] = useState<MenuState>(INITIAL_MENU)
  const menuRef = useRef(menu)
  menuRef.current = menu
  const [aiPanel, setAiPanel] = useState<AiPanelState>(INITIAL_AI_PANEL)

  const editor = useEditor({
    editable: !disabled,
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Image.configure({ inline: false, allowBase64: false }),
      Link.configure({ openOnClick: false, autolink: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableCell,
      TableHeader,
      CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' }),
      Highlight.configure({ multicolor: false, HTMLAttributes: { class: 'note-highlight' } }),
      AiSelectionDecoration,
      VideoNode,
      Markdown.configure({
        html: true,
        tightLists: true,
        linkify: true,
        breaks: false,
        transformPastedText: true,
        transformCopiedText: true,
      }),
      SlashCommand.configure({
        onOpen: ({ range, query, clientRect }) => {
          const rect = clientRect?.() ?? null
          setMenu({
            open: true,
            mode: 'slash',
            anchor: rect ? { x: rect.left, y: rect.bottom + 4 } : { x: 100, y: 100 },
            query,
            range,
          })
        },
        onUpdate: ({ query, range, clientRect }) => {
          const rect = clientRect?.() ?? null
          setMenu((prev) =>
            prev.open
              ? {
                  ...prev,
                  query,
                  range,
                  anchor: rect ? { x: rect.left, y: rect.bottom + 4 } : prev.anchor,
                }
              : prev,
          )
        },
        onClose: () => setMenu(INITIAL_MENU),
        // 返回 true 表示吞掉事件；菜单的键盘导航通过全局 keydown 处理
        onKeyDown: (e) => {
          if (!menuRef.current.open) return false
          return ['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(e.key)
        },
      }),
    ],
    content: '',
    editorProps: {
      attributes: {
        class:
          'tiptap-rich-editor prose max-w-none focus:outline-none px-4 py-3 min-h-full',
        spellcheck: 'false',
      },
    },
    onUpdate: ({ editor }) => {
      const md = getMarkdown(editor) ?? editor.getText()
      onChange(md)
    },
  })

  // 外部 value 变化（切换版本、重置草稿）时同步到编辑器
  useEffect(() => {
    if (!editor) return
    const current = getMarkdown(editor) ?? ''
    if (current === value) return
    editor.commands.setContent(value || '', false, { preserveWhitespace: 'full' })
  }, [editor, value])

  const openAiPanelForCursor = useCallback(
    (opts: { mode: 'write' | 'polish'; presetPrompt?: string; deleteRange?: Range | null }) => {
      if (!editor) return
      try {
        const { state } = editor
        const { from, to } = state.selection
        const docSize = state.doc.content.size
        const anchorPos = Math.min(opts.mode === 'write' ? to : from, docSize)
        const { before, after, selected } = pickContext(editor, from, to, opts.mode)
        let anchor = { x: window.innerWidth / 2 - 210, y: 120 }
        try {
          const coords = editor.view.coordsAtPos(anchorPos)
          anchor = { x: coords.left, y: coords.bottom + 4 }
        } catch {
          // 位置不在视图内，退回默认
        }
        // 如果有选区（polish 模式），画持久蓝色底色让目标文字始终可见
        if (opts.mode === 'polish' && from !== to) {
          editor.commands.setAiSelection({ from, to })
        }
        setAiPanel({
          open: true,
          mode: opts.mode,
          selectedText: selected,
          before,
          after,
          anchor,
          presetPrompt: opts.presetPrompt,
          replaceFrom: opts.deleteRange?.from ?? (opts.mode === 'polish' ? from : null),
          replaceTo: opts.deleteRange?.to ?? (opts.mode === 'polish' ? to : null),
        })
      } catch (e) {
        console.error('打开 AI 面板失败：', e)
        toast.error('打开 AI 面板失败')
      }
    },
    [editor],
  )

  const openAiPanelForSelection = useCallback(() => {
    if (!editor) return
    try {
      const { from, to } = editor.state.selection
      if (from === to) return
      const { before, after, selected } = pickContext(editor, from, to, 'polish')
      let anchor = { x: window.innerWidth / 2 - 210, y: 120 }
      try {
        const coords = editor.view.coordsAtPos(to)
        anchor = { x: coords.left, y: coords.bottom + 6 }
      } catch {
        // ignore
      }
      // 在编辑器里画一个持久的蓝色底色，取代会随失焦消失的原生选区
      editor.commands.setAiSelection({ from, to })
      setAiPanel({
        open: true,
        mode: 'polish',
        selectedText: selected,
        before,
        after,
        anchor,
        replaceFrom: from,
        replaceTo: to,
      })
    } catch (e) {
      console.error('打开 AI 润色失败：', e)
      toast.error('打开 AI 润色失败')
    }
  }, [editor])

  const helpers: ActionHelpers = useMemo(
    () => ({
      pickAndUpload: (accept) => pickAndUpload(accept),
      askUrl: (label) => {
        const v = window.prompt(label)
        return v && v.trim() ? v.trim() : null
      },
      toEmbedUrl,
      pickLanguage: pickLanguage,
      openAiPanel: openAiPanelForCursor,
    }),
    [openAiPanelForCursor],
  )

  const runAction = useCallback(
    async (action: InsertAction) => {
      if (!editor) return
      const range = menuRef.current.range
      setMenu(INITIAL_MENU)
      try {
        await action.run({ editor, range, helpers })
      } catch (e) {
        console.error('插入动作失败：', e)
        toast.error('插入失败')
      }
    },
    [editor, helpers],
  )

  const handleContextMenu = (e: React.MouseEvent) => {
    if (disabled || !editor) return
    e.preventDefault()
    // 右键点在哪里就把光标挪到哪里，让插入位置更符合预期
    const view = editor.view as unknown as {
      posAtCoords?: (coords: { left: number; top: number }) => { pos: number } | null
    }
    const posResolver = view.posAtCoords?.({ left: e.clientX, top: e.clientY })
    if (posResolver && typeof posResolver.pos === 'number') {
      editor.commands.focus(posResolver.pos)
    } else {
      editor.commands.focus()
    }
    setMenu({
      open: true,
      mode: 'context',
      anchor: { x: e.clientX, y: e.clientY },
      query: '',
      range: null,
    })
  }

  // 把 /uploads/xxx 自动补上后端 host（仅视觉层面，Markdown 保存的仍是相对路径）
  useEffect(() => {
    if (!editor || !assetBaseUrl) return
    const root = editor.view.dom as HTMLElement
    const fix = () => {
      root.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
        const raw = img.getAttribute('src') || ''
        if (raw.startsWith('/uploads/') || raw.startsWith('/static/')) {
          img.src = assetBaseUrl + raw
        }
      })
      root.querySelectorAll<HTMLSourceElement | HTMLVideoElement>('video').forEach((v) => {
        const raw = v.getAttribute('src') || ''
        if (raw.startsWith('/uploads/') || raw.startsWith('/static/')) {
          ;(v as HTMLVideoElement).src = assetBaseUrl + raw
        }
      })
    }
    fix()
    const mo = new MutationObserver(fix)
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] })
    return () => mo.disconnect()
  }, [editor, assetBaseUrl])

  const handleAdopt = useCallback(
    (textOut: string) => {
      if (!editor) return
      const { replaceFrom, replaceTo, mode } = aiPanel
      const content = mode === 'polish' ? textOut : textOut
      const chain = editor.chain().focus()
      if (replaceFrom != null && replaceTo != null && replaceFrom !== replaceTo) {
        chain.deleteRange({ from: replaceFrom, to: replaceTo }).insertContentAt(replaceFrom, content).run()
      } else if (replaceFrom != null) {
        chain.insertContentAt(replaceFrom, content).run()
      } else {
        chain.insertContent(content).run()
      }
      editor.commands.clearAiSelection()
      setAiPanel(INITIAL_AI_PANEL)
    },
    [editor, aiPanel],
  )

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md border border-neutral-200 bg-white">
      {editor && (
        <BubbleMenu
          editor={editor}
          tippyOptions={{ duration: 100, placement: 'top' }}
          shouldShow={({ editor, from, to }) => {
            if (disabled) return false
            if (from === to) return false
            // 代码块里不显示（可读性考虑）
            if (editor.isActive('codeBlock')) return false
            // 面板打开时让位
            if (aiPanel.open) return false
            return true
          }}
        >
          <div className="flex items-center gap-1 rounded-md bg-neutral-900 p-1 shadow-lg">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                openAiPanelForSelection()
              }}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-white hover:bg-neutral-700"
            >
              <Sparkles className="h-3 w-3" />
              AI 润色
            </button>
            <div className="h-4 w-px bg-neutral-700" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                editor.chain().focus().toggleHighlight().run()
              }}
              className={
                'flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium hover:bg-neutral-700 ' +
                (editor.isActive('highlight') ? 'bg-yellow-500 text-neutral-900 hover:bg-yellow-400' : 'text-white')
              }
              title="高亮（Ctrl/Cmd+Shift+H）"
            >
              <Highlighter className="h-3 w-3" />
              高亮
            </button>
          </div>
        </BubbleMenu>
      )}
      <div className="h-full w-full overflow-auto" onContextMenu={handleContextMenu}>
        <EditorContent editor={editor} className="min-h-full" />
      </div>
      {menu.open && (
        <InsertMenu
          anchor={menu.anchor}
          query={menu.query}
          showSearchBox={menu.mode === 'context'}
          onPick={runAction}
          onClose={() => setMenu(INITIAL_MENU)}
        />
      )}
      {aiPanel.open && (
        <AiEditPanel
          mode={aiPanel.mode}
          selectedText={aiPanel.selectedText}
          before={aiPanel.before}
          after={aiPanel.after}
          anchor={aiPanel.anchor}
          taskId={taskId ?? null}
          presets={aiPanel.presetPrompt ? [aiPanel.presetPrompt] : undefined}
          onAdopt={handleAdopt}
          onClose={() => {
            editor?.commands.clearAiSelection()
            setAiPanel(INITIAL_AI_PANEL)
          }}
        />
      )}
    </div>
  )
}

function pickContext(
  editor: {
    state: {
      doc: {
        content: { size: number }
        textBetween: (from: number, to: number, sep?: string) => string
      }
    }
  },
  from: number,
  to: number,
  mode: 'polish' | 'write',
): { before: string; after: string; selected: string } {
  const doc = editor.state.doc
  const docSize = doc.content.size
  const beforeStart = Math.max(0, from - AI_CONTEXT_CHARS)
  const safeFrom = Math.min(Math.max(0, from), docSize)
  const safeTo = Math.min(Math.max(safeFrom, to), docSize)
  const afterEnd = Math.min(safeTo + AI_CONTEXT_CHARS, docSize)
  const before = doc.textBetween(beforeStart, safeFrom, '\n')
  const after = doc.textBetween(safeTo, afterEnd, '\n')
  const selected = mode === 'polish' ? doc.textBetween(safeFrom, safeTo, '\n') : ''
  return { before, after, selected }
}

async function pickAndUpload(accept: 'image' | 'video'): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept === 'image' ? 'image/*' : 'video/*'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      const form = new FormData()
      form.append('file', file)
      const toastId = toast.loading(`正在上传${accept === 'image' ? '图片' : '视频'}…`)
      try {
        const res = (await uploadFile(form)) as unknown as { url: string }
        toast.success('上传成功', { id: toastId })
        resolve(res?.url || null)
      } catch (e) {
        console.error('上传失败：', e)
        toast.error('上传失败', { id: toastId })
        resolve(null)
      }
    }
    input.click()
  })
}

function toEmbedUrl(raw: string): string | null {
  try {
    const u = new URL(raw)
    // YouTube
    if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      const vid = u.searchParams.get('v')
      if (vid) return `https://www.youtube.com/embed/${vid}`
    }
    if (u.hostname === 'youtu.be') {
      const vid = u.pathname.replace(/^\//, '')
      if (vid) return `https://www.youtube.com/embed/${vid}`
    }
    // Bilibili
    if (/(^|\.)bilibili\.com$/.test(u.hostname)) {
      const m = u.pathname.match(/\/video\/(BV[\w]+|av\d+)/i)
      if (m) {
        const id = m[1]
        const prefix = id.toLowerCase().startsWith('av') ? `aid=${id.slice(2)}` : `bvid=${id}`
        return `https://player.bilibili.com/player.html?${prefix}&high_quality=1&autoplay=0`
      }
    }
    return null
  } catch {
    return null
  }
}

function pickLanguage(): Promise<string | null> {
  return new Promise((resolve) => {
    const list = commonLanguages.join(' / ')
    const v = window.prompt(`代码语言（可选）：${list}`, 'plaintext')
    if (v === null) {
      resolve(null)
      return
    }
    resolve(v.trim() || 'plaintext')
  })
}

function getMarkdown(editor: { storage: Record<string, unknown> }): string | null {
  const md = editor.storage?.markdown as { getMarkdown?: () => string } | undefined
  if (md && typeof md.getMarkdown === 'function') return md.getMarkdown()
  return null
}

export default RichMarkdownEditor
