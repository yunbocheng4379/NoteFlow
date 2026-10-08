import { FC, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X, RotateCw, Check, Square } from 'lucide-react'
import { useAiEditStream, type StartParams } from './useAiEditStream'
import { useModelStore } from '@/store/modelStore'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export interface AiEditPanelProps {
  mode: 'polish' | 'write'
  /** polish 时为选区文本；write 时忽略 */
  selectedText?: string
  before: string
  after: string
  taskId?: string | null
  /** 面板锚点坐标（右键位置或气泡位置）；越界时自动贴近视口 */
  anchor: { x: number; y: number }
  /** 预设指令按钮 */
  presets?: string[]
  /** 自定义面板标题 */
  title?: string
  onAdopt: (text: string) => void
  onClose: () => void
}

const DEFAULT_POLISH_PRESETS = ['更简洁', '更正式', '更口语', '修正语法', '扩写']
const DEFAULT_WRITE_PRESETS = ['延续前文续写', '生成要点列表', '总结上文', '补充细节']

const AiEditPanel: FC<AiEditPanelProps> = ({
  mode,
  selectedText,
  before,
  after,
  taskId,
  anchor,
  presets,
  title,
  onAdopt,
  onClose,
}) => {
  const { state, start, abort, retry, reset } = useAiEditStream()
  const [prompt, setPrompt] = useState('')
  const modelList = useModelStore((s) => s.modelList)
  const loadEnabledModels = useModelStore((s) => s.loadEnabledModels)
  const [selectedKey, setSelectedKey] = useState<string>('')
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState(anchor)

  // 模型列表懒加载
  useEffect(() => {
    if (modelList.length === 0) loadEnabledModels()
  }, [modelList.length, loadEnabledModels])

  // 默认选第一个可用模型
  useEffect(() => {
    if (!selectedKey && modelList[0]) {
      setSelectedKey(`${modelList[0].provider_id}::${modelList[0].model_name}`)
    }
  }, [modelList, selectedKey])

  const selectedModel = useMemo(() => {
    if (!selectedKey) return null
    const [provider_id, model_name] = selectedKey.split('::')
    return modelList.find((m) => m.provider_id === provider_id && m.model_name === model_name) ?? null
  }, [modelList, selectedKey])

  const effectivePresets =
    presets ?? (mode === 'polish' ? DEFAULT_POLISH_PRESETS : DEFAULT_WRITE_PRESETS)

  // 面板关闭时清理 abort
  useEffect(() => () => reset(), [reset])

  // 点击面板外部区域关闭。
  // 关键细节：面板是由另一个 click / mousedown 触发打开的，React 挂载 useEffect 时
  // 原触发事件可能仍在冒泡阶段。如果立刻注册监听器，那个触发事件会被当成"外部点击"
  // 直接把面板关掉。所以延迟一帧再挂监听器，彻底错开本次事件循环。
  useEffect(() => {
    let active = false
    const handler = (e: MouseEvent) => {
      if (!active) return
      const target = e.target as Node | null
      if (!target) return
      if (panelRef.current && panelRef.current.contains(target)) return
      // Radix Select / Popper 内容走 Portal，className 带 data-radix-popper-content-wrapper
      const el = target instanceof Element ? target : (target as Node).parentElement
      if (el && el.closest('[data-radix-popper-content-wrapper]')) return
      onClose()
    }
    const timer = window.setTimeout(() => {
      active = true
    }, 0)
    window.addEventListener('mousedown', handler)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousedown', handler)
    }
  }, [onClose])

  // 视口贴边
  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    let x = anchor.x
    let y = anchor.y
    if (x + rect.width + 8 > window.innerWidth) x = Math.max(8, window.innerWidth - rect.width - 8)
    if (y + rect.height + 8 > window.innerHeight) y = Math.max(8, window.innerHeight - rect.height - 8)
    setPos({ x, y })
  }, [anchor.x, anchor.y])

  const run = (p: string) => {
    const params: StartParams = {
      mode,
      text: selectedText,
      prompt: p,
      before,
      after,
      task_id: taskId,
      providerId: selectedModel?.provider_id,
      modelName: selectedModel?.model_name,
    }
    start(params)
  }

  // 不再自动跑：等用户选择风格/输入要求/切换模型后手动点"生成"

  const canAdopt = !state.streaming && !state.error && state.text.trim().length > 0

  return createPortal(
    <div
      ref={panelRef}
      className="fixed z-[9999] w-[420px] overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-2xl"
      style={{ left: pos.x, top: pos.y }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-neutral-700">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" />
          <span className="shrink-0">{title ?? (mode === 'polish' ? 'AI 润色' : 'AI 帮写')}</span>
          {state.credits != null && (
            <span className="ml-1 text-[11px] text-neutral-400">消耗 {state.credits} 电力</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Select
            value={selectedKey || undefined}
            onValueChange={setSelectedKey}
            disabled={state.streaming || modelList.length === 0}
          >
            <SelectTrigger
              size="sm"
              className="h-7 w-[180px] rounded-md border-neutral-200 bg-white text-xs text-neutral-700 shadow-none hover:bg-neutral-50 focus-visible:border-primary focus-visible:ring-primary/20"
              aria-label="切换模型"
            >
              <SelectValue placeholder={modelList.length === 0 ? '无可用模型' : '选择模型'} />
            </SelectTrigger>
            <SelectContent className="z-[10000] max-h-72">
              {modelList.map((m) => (
                <SelectItem
                  key={`${m.provider_id}::${m.model_name}`}
                  value={`${m.provider_id}::${m.model_name}`}
                  className="text-xs"
                >
                  {m.model_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-2 px-3 py-2">
        <div className="flex flex-wrap gap-1.5">
          {effectivePresets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => run(p)}
              disabled={state.streaming}
              className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-xs text-neutral-700 hover:border-primary hover:text-primary disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !state.streaming) {
                e.preventDefault()
                run(prompt)
              }
            }}
            placeholder={mode === 'polish' ? '自定义润色要求…' : '告诉 AI 要写什么…'}
            className="flex-1 rounded border border-neutral-200 px-2 py-1 text-sm focus:border-primary focus:outline-none"
            autoFocus
          />
          <button
            type="button"
            onClick={() => run(prompt)}
            disabled={state.streaming || (mode === 'write' && !prompt.trim())}
            className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
          >
            {state.streaming ? '生成中…' : '生成'}
          </button>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto border-t border-neutral-100 bg-neutral-50 px-3 py-2">
        {state.text ? (
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-neutral-800">
            {state.text}
            {state.streaming && <span className="inline-block h-3 w-1.5 animate-pulse bg-neutral-400 align-middle" />}
          </pre>
        ) : state.streaming ? (
          <div className="text-xs text-neutral-400">等待模型响应…</div>
        ) : state.error ? (
          <div className="text-xs text-red-500">{state.error}</div>
        ) : (
          <div className="text-xs text-neutral-400">
            {mode === 'polish' ? '选择一个方向或自定义要求开始润色' : '告诉 AI 你想写什么内容'}
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-1.5 border-t border-neutral-100 px-3 py-2">
        {state.streaming ? (
          <button
            type="button"
            onClick={abort}
            className="flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
          >
            <Square className="h-3 w-3" /> 停止
          </button>
        ) : (
          <>
            {state.text && (
              <button
                type="button"
                onClick={retry}
                className="flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
              >
                <RotateCw className="h-3 w-3" /> 重试
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
            >
              丢弃
            </button>
            <button
              type="button"
              disabled={!canAdopt}
              onClick={() => onAdopt(state.text)}
              className="flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
            >
              <Check className="h-3 w-3" /> 采用
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default AiEditPanel
