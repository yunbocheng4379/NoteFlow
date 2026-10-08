import { Node, mergeAttributes } from '@tiptap/core'

/**
 * 自定义视频节点：支持 <video> 和 <iframe> 两种渲染形式。
 *
 * - type="file"：输出 <video controls src="..."></video>
 * - type="iframe"：输出 <iframe src="..." allowfullscreen></iframe>
 *
 * Markdown 侧没有原生视频语法，保存时通过 Tiptap-Markdown 的 HTML passthrough
 * 以 raw HTML 的形式持久化，预览侧 ReactMarkdown + rehype-raw 已经支持直接渲染。
 */
export interface VideoAttributes {
  src: string
  type: 'file' | 'iframe'
  width?: string | null
  height?: string | null
}

export const VideoNode = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      type: { default: 'file' as const },
      width: { default: null },
      height: { default: null },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'video[src]',
        getAttrs: (el) => ({
          src: (el as HTMLElement).getAttribute('src') || '',
          type: 'file',
          width: (el as HTMLElement).getAttribute('width'),
          height: (el as HTMLElement).getAttribute('height'),
        }),
      },
      {
        tag: 'iframe[src]',
        getAttrs: (el) => ({
          src: (el as HTMLElement).getAttribute('src') || '',
          type: 'iframe',
          width: (el as HTMLElement).getAttribute('width'),
          height: (el as HTMLElement).getAttribute('height'),
        }),
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    const { type, src, width, height } = HTMLAttributes as VideoAttributes
    if (type === 'iframe') {
      return [
        'iframe',
        mergeAttributes(
          { src, allowfullscreen: 'true', frameborder: '0', width, height },
        ),
      ]
    }
    return [
      'video',
      mergeAttributes({ src, controls: 'true', width, height }),
    ]
  },

  // tiptap-markdown 的 HTML passthrough：原样输出 renderHTML 的 DOM
  // 为避免跨渲染路径差异，提供显式的 markdown 序列化
  addStorage() {
    type MdState = { write: (s: string) => void; closeBlock: (node: unknown) => void }
    type MdNode = { attrs: VideoAttributes }
    return {
      markdown: {
        serialize(state: MdState, node: MdNode) {
          const { type, src, width, height } = node.attrs
          const attrs = [
            `src="${escapeAttr(src)}"`,
            width ? `width="${escapeAttr(String(width))}"` : '',
            height ? `height="${escapeAttr(String(height))}"` : '',
          ]
            .filter(Boolean)
            .join(' ')
          if (type === 'iframe') {
            state.write(`<iframe ${attrs} allowfullscreen frameborder="0"></iframe>`)
          } else {
            state.write(`<video ${attrs} controls></video>`)
          }
          state.closeBlock(node)
        },
        parse: {},
      },
    }
  },
})

function escapeAttr(s: string): string {
  return String(s).replace(/"/g, '&quot;')
}
