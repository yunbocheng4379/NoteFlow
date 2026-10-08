import type { Editor, Range } from '@tiptap/core'

export type InsertActionId =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'quote'
  | 'hr'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'image_upload'
  | 'image_url'
  | 'video_upload'
  | 'video_url'
  | 'code_block'
  | 'link'
  | 'table'
  | 'ai_write'
  | 'ai_continue'

export interface InsertAction {
  id: InsertActionId
  group: '文本' | '媒体' | '代码' | 'AI' | '其他'
  title: string
  keywords: string[]
  /** range 为 null 表示通过右键触发（在当前选区插入），否则为斜杠命令触发 */
  run: (ctx: ActionContext) => void | Promise<void>
}

export interface ActionContext {
  editor: Editor
  range: Range | null
  helpers: ActionHelpers
}

export interface ActionHelpers {
  /** 调起文件选择，返回上传后的 URL。失败返回 null。 */
  pickAndUpload: (accept: 'image' | 'video') => Promise<string | null>
  /** 使用 prompt 向用户要一个 URL；返回 null 表示取消。 */
  askUrl: (label: string) => string | null
  /** 识别 YouTube/Bilibili 等可嵌入站点并返回 iframe 可用的地址，否则返回 null。 */
  toEmbedUrl: (raw: string) => string | null
  /** 弹出小对话框让用户选代码语言，返回类似 'js'、'python' 的字符串。 */
  pickLanguage: () => Promise<string | null>
  /** 唤起 AI 面板：mode=write/polish；range 若非空会在 adopt 后用于替换 */
  openAiPanel: (opts: {
    mode: 'write' | 'polish'
    presetPrompt?: string
    deleteRange?: Range | null
  }) => void
}

const commonLanguages = [
  'plaintext', 'bash', 'javascript', 'typescript', 'python', 'json', 'yaml',
  'sql', 'go', 'rust', 'java', 'cpp', 'c', 'csharp', 'php', 'ruby', 'html', 'css', 'markdown',
]

export { commonLanguages }

/** 把 range（斜杠命令时非空）替换为空，再执行回调。 */
function withRange(editor: Editor, range: Range | null, run: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) {
  const chain = editor.chain().focus()
  const base = range ? chain.deleteRange(range) : chain
  run(base).run()
}

export const INSERT_ACTIONS: InsertAction[] = [
  {
    id: 'paragraph',
    group: '文本',
    title: '正文段落',
    keywords: ['p', 'paragraph', '段落', 'text'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setParagraph()),
  },
  {
    id: 'h1',
    group: '文本',
    title: '一级标题',
    keywords: ['h1', 'heading', '标题'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setHeading({ level: 1 })),
  },
  {
    id: 'h2',
    group: '文本',
    title: '二级标题',
    keywords: ['h2', 'heading', '标题'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setHeading({ level: 2 })),
  },
  {
    id: 'h3',
    group: '文本',
    title: '三级标题',
    keywords: ['h3', 'heading', '标题'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setHeading({ level: 3 })),
  },
  {
    id: 'quote',
    group: '文本',
    title: '引用',
    keywords: ['quote', 'blockquote', '引用'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setBlockquote()),
  },
  {
    id: 'hr',
    group: '文本',
    title: '分割线',
    keywords: ['hr', 'divider', '分割'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.setHorizontalRule()),
  },
  {
    id: 'bullet',
    group: '文本',
    title: '无序列表',
    keywords: ['ul', 'bullet', '列表', '无序'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.toggleBulletList()),
  },
  {
    id: 'ordered',
    group: '文本',
    title: '有序列表',
    keywords: ['ol', 'ordered', '列表', '有序'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.toggleOrderedList()),
  },
  {
    id: 'task',
    group: '文本',
    title: '待办列表',
    keywords: ['task', 'todo', '待办', 'checkbox'],
    run: ({ editor, range }) => withRange(editor, range, (c) => c.toggleTaskList()),
  },
  {
    id: 'image_upload',
    group: '媒体',
    title: '上传图片',
    keywords: ['image', 'img', '图片', '上传'],
    run: async ({ editor, range, helpers }) => {
      const url = await helpers.pickAndUpload('image')
      if (!url) return
      withRange(editor, range, (c) => c.setImage({ src: url }))
    },
  },
  {
    id: 'image_url',
    group: '媒体',
    title: '图片 URL',
    keywords: ['image url', 'img', '图片', '链接'],
    run: ({ editor, range, helpers }) => {
      const url = helpers.askUrl('图片 URL')
      if (!url) return
      withRange(editor, range, (c) => c.setImage({ src: url }))
    },
  },
  {
    id: 'video_upload',
    group: '媒体',
    title: '上传视频',
    keywords: ['video', '视频', '上传'],
    run: async ({ editor, range, helpers }) => {
      const url = await helpers.pickAndUpload('video')
      if (!url) return
      withRange(editor, range, (c) =>
        c.insertContent({ type: 'video', attrs: { src: url, type: 'file' } }),
      )
    },
  },
  {
    id: 'video_url',
    group: '媒体',
    title: '视频 URL',
    keywords: ['video url', '视频', '链接', 'youtube', 'bilibili'],
    run: ({ editor, range, helpers }) => {
      const raw = helpers.askUrl('视频 URL（支持 YouTube / Bilibili / mp4 直链）')
      if (!raw) return
      const embed = helpers.toEmbedUrl(raw)
      const attrs = embed
        ? { src: embed, type: 'iframe' as const }
        : { src: raw, type: 'file' as const }
      withRange(editor, range, (c) => c.insertContent({ type: 'video', attrs }))
    },
  },
  {
    id: 'code_block',
    group: '代码',
    title: '代码块',
    keywords: ['code', '代码', 'snippet'],
    run: async ({ editor, range, helpers }) => {
      const lang = await helpers.pickLanguage()
      if (lang === null) return
      withRange(editor, range, (c) =>
        c.setCodeBlock({ language: lang || 'plaintext' }),
      )
    },
  },
  {
    id: 'link',
    group: '其他',
    title: '链接',
    keywords: ['link', '超链接', 'url'],
    run: ({ editor, range, helpers }) => {
      const url = helpers.askUrl('链接地址')
      if (!url) return
      withRange(editor, range, (c) =>
        c.extendMarkRange('link').setLink({ href: url }),
      )
    },
  },
  {
    id: 'table',
    group: '其他',
    title: '表格 (3×3)',
    keywords: ['table', '表格'],
    run: ({ editor, range }) =>
      withRange(editor, range, (c) =>
        c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
      ),
  },
  {
    id: 'ai_write',
    group: 'AI',
    title: 'AI 帮写',
    keywords: ['ai', '帮写', 'write', '生成'],
    run: ({ range, helpers }) => helpers.openAiPanel({ mode: 'write', deleteRange: range }),
  },
  {
    id: 'ai_continue',
    group: 'AI',
    title: 'AI 续写',
    keywords: ['ai', '续写', 'continue'],
    run: ({ range, helpers }) =>
      helpers.openAiPanel({ mode: 'write', presetPrompt: '延续前文自然续写', deleteRange: range }),
  },
]

export function filterActions(query: string): InsertAction[] {
  if (!query) return INSERT_ACTIONS
  const q = query.toLowerCase()
  return INSERT_ACTIONS.filter(
    (a) =>
      a.title.toLowerCase().includes(q) ||
      a.keywords.some((k) => k.toLowerCase().includes(q)),
  )
}
