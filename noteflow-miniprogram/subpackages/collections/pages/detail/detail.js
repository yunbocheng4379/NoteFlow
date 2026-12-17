const collections = require('../../services/collection');
const { normalizeTask } = require('../../../../utils/contracts');
const { openNote } = require('../../../../utils/navigation');

Page({
  data: { collection: null, notes: [], loading: true, error: '', removing: false },

  onLoad({ id }) { this.id = Number(id); this.loadCollection(); },

  async loadCollection() {
    this.setData({ loading: true, error: '' });
    try {
      if (!Number.isSafeInteger(this.id) || this.id < 1) throw new Error('无效的合集');
      const [collection, items] = await Promise.all([collections.getDetail(this.id), collections.getItems(this.id)]);
      this.setData({ collection, notes: items.map(normalizeTask) });
    } catch (error) {
      this.setData({ error: error.message || '暂时无法打开合集' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onOpen(event) {
    if (event.detail.task.status === 'success') openNote(event.detail.task.id);
    else wx.showToast({ title: '这份笔记还没有生成完成', icon: 'none' });
  },

  onRemove(event) {
    const id = event.detail.task.id;
    wx.showModal({
      title: '从合集移除这份笔记？', content: '仍可在「我的笔记」中查看。',
      success: async ({ confirm }) => {
        if (!confirm || this.data.removing) return;
        this.setData({ removing: true });
        try {
          await collections.removeItem(this.id, id);
          this.setData({ notes: this.data.notes.filter((note) => note.id !== id) });
        } catch (error) {
          wx.showToast({ title: error.message || '移除失败，请重试', icon: 'none' });
        } finally {
          this.setData({ removing: false });
        }
      },
    });
  },
});
