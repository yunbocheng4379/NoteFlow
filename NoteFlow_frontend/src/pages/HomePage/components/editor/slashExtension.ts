import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import type { Editor, Range } from '@tiptap/core'

export interface SlashCommandProps {
  onOpen: (payload: {
    editor: Editor
    range: Range
    query: string
    clientRect: () => DOMRect | null
  }) => void
  onUpdate: (payload: { query: string; range: Range; clientRect: () => DOMRect | null }) => void
  onClose: () => void
  /** 返回 true 表示事件已被菜单消费 */
  onKeyDown: (e: KeyboardEvent) => boolean
}

/**
 * `/` 斜杠命令扩展：仅负责捕获输入并把回调抛给 React 侧的 InsertMenu。
 * 实际渲染/选中/执行都在 RichMarkdownEditor 里完成。
 */
export const SlashCommand = Extension.create<SlashCommandProps>({
  name: 'slashCommand',

  addOptions() {
    return {
      onOpen: () => {},
      onUpdate: () => {},
      onClose: () => {},
      onKeyDown: () => false,
    }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: '/',
        startOfLine: false,
        allowSpaces: false,
        command: () => {
          // 具体命令在 React 侧触发，这里保持空
        },
        items: ({ query }) => [query],
        render: () => {
          type SuggestionProps = {
            editor: Editor
            range: Range
            query: string
            clientRect: () => DOMRect | null
          }
          type KeyDownProps = { event: KeyboardEvent }
          return {
            onStart: (props: SuggestionProps) => {
              this.options.onOpen({
                editor: props.editor,
                range: props.range,
                query: props.query,
                clientRect: props.clientRect,
              })
            },
            onUpdate: (props: SuggestionProps) => {
              this.options.onUpdate({
                query: props.query,
                range: props.range,
                clientRect: props.clientRect,
              })
            },
            onKeyDown: (props: KeyDownProps) => this.options.onKeyDown(props.event),
            onExit: () => this.options.onClose(),
          }
        },
      }),
    ]
  },
})
