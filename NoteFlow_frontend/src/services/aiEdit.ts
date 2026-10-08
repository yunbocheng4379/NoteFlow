/**
 * 笔记编辑器的 AI 润色 / 帮写 SSE 客户端。
 * 后端：POST /api/note/ai_edit_stream
 */

export type AiEditMode = 'polish' | 'write'

export interface AiEditRequest {
  mode: AiEditMode
  text?: string
  prompt?: string
  before?: string
  after?: string
  provider_id: string
  model_name: string
  task_id?: string | null
}

export type AiEditEvent =
  | { type: 'billing'; credits_used: number }
  | { type: 'delta'; content: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

export interface AiEditHandlers {
  onBilling?: (credits: number) => void
  onDelta?: (chunk: string) => void
  onDone?: () => void
  onError?: (msg: string) => void
  signal?: AbortSignal
}

export const aiEditStream = async (
  data: AiEditRequest,
  handlers: AiEditHandlers,
): Promise<void> => {
  const baseURL = (import.meta.env.VITE_API_BASE_URL as string) || '/api'

  let token: string | null = null
  try {
    const stored = localStorage.getItem('noteflow-user')
    if (stored) token = JSON.parse(stored)?.state?.token ?? null
  } catch {
    // ignore
  }

  let resp: Response
  try {
    resp = await fetch(`${baseURL.replace(/\/$/, '')}/note/ai_edit_stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(data),
      signal: handlers.signal,
    })
  } catch (e: unknown) {
    if ((e as { name?: string })?.name === 'AbortError') return
    handlers.onError?.('请求失败，请检查网络')
    return
  }

  if (!resp.ok || !resp.body) {
    handlers.onError?.(`请求失败（${resp.status}）`)
    return
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatch = (raw: string) => {
    const line = raw.trim()
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trim()
    if (!payload) return
    let evt: AiEditEvent
    try {
      evt = JSON.parse(payload)
    } catch {
      return
    }
    if (evt.type === 'billing') handlers.onBilling?.(evt.credits_used)
    else if (evt.type === 'delta') handlers.onDelta?.(evt.content)
    else if (evt.type === 'done') handlers.onDone?.()
    else if (evt.type === 'error') handlers.onError?.(evt.message)
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const chunk = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 2)
        chunk.split('\n').forEach(dispatch)
      }
    }
    if (buffer.trim()) buffer.split('\n').forEach(dispatch)
  } catch (e: unknown) {
    if ((e as { name?: string })?.name === 'AbortError') return
    handlers.onError?.('连接中断')
  }
}
