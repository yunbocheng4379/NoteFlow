const shareApi = require('../../../../services/share');
const { parse, readNoteMarkdown } = require('../../../../utils/markdown-parser');

Page({
  data: { note: null, nodes: [], loading: true, error: '' },

  onLoad({ id }) {
    this.shareId = id;
    this.loadSharedNote();
  },

  async loadSharedNote() {
    this.setData({ loading: true, error: '' });
    try {
      if (!this.shareId) throw new Error('无效的分享地址');
      const result = await shareApi.viewSharedNote(this.shareId);
      const note = result?.note;
      if (!note) throw new Error('分享内容暂时不可用');
      this.setData({
        note: { title: note.audio_meta?.title || '分享笔记' },
        nodes: parse(readNoteMarkdown(note)),
      });
    } catch (error) {
      this.setData({ note: null, nodes: [], error: error.message || '暂时无法打开分享' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onShareAppMessage() {
    return this.data.note
      ? { title: this.data.note.title, path: `/subpackages/share/pages/view/view?id=${encodeURIComponent(this.shareId)}` }
      : { title: 'NoteFlow', path: '/pages/home/home' };
  },
});
