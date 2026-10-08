import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * AI 面板打开时为选中的 Range 画一个持久蓝色底色，
 * 这样即使编辑器失焦也能看到当前要润色/替换的目标。
 *
 * 用法：
 *   editor.commands.setAiSelection({ from, to }) // 开启
 *   editor.commands.clearAiSelection()           // 关闭
 */
interface AiRange {
  from: number
  to: number
}

export const AiSelectionPluginKey = new PluginKey<AiRange | null>('aiSelection')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aiSelection: {
      setAiSelection: (range: AiRange) => ReturnType
      clearAiSelection: () => ReturnType
    }
  }
}

export const AiSelectionDecoration = Extension.create({
  name: 'aiSelection',

  addCommands() {
    return {
      setAiSelection:
        (range: AiRange) =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(AiSelectionPluginKey, range)
            dispatch(tr)
          }
          return true
        },
      clearAiSelection:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(AiSelectionPluginKey, null)
            dispatch(tr)
          }
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<AiRange | null>({
        key: AiSelectionPluginKey,
        state: {
          init: () => null,
          apply(tr, prev) {
            const meta = tr.getMeta(AiSelectionPluginKey)
            if (meta !== undefined) return meta as AiRange | null
            if (!prev) return prev
            // 文档变化时把范围映射到新位置，避免错位
            const from = tr.mapping.map(prev.from)
            const to = tr.mapping.map(prev.to)
            return from < to ? { from, to } : null
          },
        },
        props: {
          decorations(state) {
            const range = AiSelectionPluginKey.getState(state)
            if (!range) return null
            if (range.from >= range.to) return null
            return DecorationSet.create(state.doc, [
              Decoration.inline(range.from, range.to, {
                class: 'ai-selection-highlight',
              }),
            ])
          },
        },
      }),
    ]
  },
})
