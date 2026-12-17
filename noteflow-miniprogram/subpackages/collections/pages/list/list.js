const collections = require('../../services/collection');

Page({
  data: { lists: [], taskId: '', loading: true, error: '', saving: false },

  onLoad(options) { this.setData({ taskId: options.taskId || '' }); },
  onShow() { this.loadCollections(); },

  async loadCollections() {
    this.setData({ error: '', loading: true });
    try {
      const lists = await collections.list();
      this.setData({ lists });
    } catch (error) {
      this.setData({ error: error.message || '无法读取合集' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onSelect(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.taskId) return this.addNote(id);
    wx.navigateTo({ url: `/subpackages/collections/pages/detail/detail?id=${id}` });
  },

  async addNote(id) {
    if (this.data.saving) return;
    this.setData({ saving: true, error: '' });
    try {
      await collections.addItem(id, this.data.taskId);
      wx.navigateBack({ success: () => wx.showToast({ title: '已加入合集', icon: 'success' }) });
    } catch (error) {
      this.setData({ error: error.message || '加入合集失败' });
    } finally {
      this.setData({ saving: false });
    }
  },

  onCreate() {
    if (this.data.saving) return;
    wx.showModal({
      title: '新建合集', editable: true, placeholderText: '输入合集名称',
      success: async ({ confirm, content }) => {
        const name = content?.trim();
        if (!confirm || !name || this.data.saving) return;
        if (name.length > 100) {
          this.setData({ error: '合集名称最多 100 个字符' });
          return;
        }
        this.setData({ saving: true, error: '' });
        try {
          await collections.create(name);
          await this.loadCollections();
        } catch (error) {
          this.setData({ error: error.message || '创建合集失败' });
        } finally {
          this.setData({ saving: false });
        }
      },
    });
  },
});
