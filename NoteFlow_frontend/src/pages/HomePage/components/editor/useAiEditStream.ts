import { useCallback, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { aiEditStream, type AiEditMode } from '@/services/aiEdit'
import { useModelStore } from '@/store/modelStore'

export interface StartParams {
  mode: AiEditMode
  text?: string
  prompt?: string
  before?: string
  after?: string
  task_id?: string | null
  /** 覆盖 modelStore 的默认 provider/model，一般不需要 */
  providerId?: string
  modelName?: string
}

export interface AiEditState {
  streaming: boolean
  text: string
  error: string | null
  credits: number | null
}

const INITIAL: AiEditState = { streaming: false, text: '', error: null, credits: null }

/** 封装 AI 润色 / 帮写的流式状态管理，带 abort/retry。 */
export function useAiEditStream() {
  const [state, setState] = useState<AiEditState>(INITIAL)
  const abortRef = useRef<AbortController | null>(null)
  const lastParamsRef = useRef<StartParams | null>(null)

  const abort = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setState((s) => ({ ...s, streaming: false }))
  }, [])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setState(INITIAL)
    lastParamsRef.current = null
  }, [])

  const start = useCallback(async (params: StartParams) => {
    let { modelList } = useModelStore.getState()
    if (modelList.length === 0) {
      try {
        await useModelStore.getState().loadEnabledModels()
      } catch {
        // 忽略错误，下方统一处理
      }
      modelList = useModelStore.getState().modelList
    }
    const first = modelList[0]
    const providerId = params.providerId || first?.provider_id
    const modelName = params.modelName || first?.model_name
    if (!providerId || !modelName) {
      const msg = '尚未配置可用模型，请先在设置中启用一个'
      setState({ ...INITIAL, error: msg })
      toast.error(msg)
      return
    }

    lastParamsRef.current = params
    const ac = new AbortController()
    abortRef.current = ac
    setState({ streaming: true, text: '', error: null, credits: null })

    await aiEditStream(
      {
        mode: params.mode,
        text: params.text || '',
        prompt: params.prompt || '',
        before: params.before || '',
        after: params.after || '',
        provider_id: providerId,
        model_name: modelName,
        task_id: params.task_id ?? null,
      },
      {
        signal: ac.signal,
        onBilling: (credits) => setState((s) => ({ ...s, credits })),
        onDelta: (chunk) =>
          setState((s) => ({ ...s, text: s.text + chunk })),
        onDone: () => setState((s) => ({ ...s, streaming: false })),
        onError: (msg) => {
          setState((s) => ({ ...s, streaming: false, error: msg }))
          toast.error(msg)
        },
      },
    )
    if (abortRef.current === ac) abortRef.current = null
  }, [])

  const retry = useCallback(async () => {
    const last = lastParamsRef.current
    if (!last) return
    await start(last)
  }, [start])

  return { state, start, abort, retry, reset }
}
