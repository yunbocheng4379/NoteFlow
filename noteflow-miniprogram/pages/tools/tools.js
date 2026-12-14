const { getCurrentUser } = require('../../utils/auth');
const { modelApi } = require('../../services/model');

Page({
  data: { signedIn: false, isAdmin: false, models: [], modelOptions: [], selectedIndex: 0, loading: false, error: '' },

  onShow() {
    const signedIn = Boolean(wx.getStorageSync('access_token'));
    this.setData({ signedIn });
    if (signedIn) this.loadTools();
    else this.setData({ models: [], modelOptions: [], isAdmin: false, selectedIndex: 0, error: '' });
  },

  async loadTools() {
    if (this.data.loading) return;
    this.setData({ loading: true, error: '' });
    try {
      const [user, models] = await Promise.all([getCurrentUser(), modelApi.getAvailableModels()]);
      const choices = models.filter(model => model.id != null).map(model => ({
        id: String(model.id),
        name: model.name,
      }));
      this.setData({
        signedIn: true,
        models: choices,
        modelOptions: ['跟随系统', ...choices.map(model => model.name)],
        selectedIndex: choices.findIndex(model => model.id === wx.getStorageSync('preferred_model')) + 1,
        isAdmin: Boolean(user.is_admin),
      });
    } catch (error) {
      this.setData({
        signedIn: Boolean(wx.getStorageSync('access_token')),
        error: error.message || '模型列表加载失败',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  onSelectModel(event) {
    const index = Number(event.detail.value);
    const model = this.data.models[index - 1];
    const selected = model?.id || '';
    wx.setStorageSync('preferred_model', selected);
    this.setData({ selectedIndex: index });
    wx.showToast({ title: '默认模型已更新', icon: 'success' });
  },

  onCopySettings() {
    wx.setClipboardData({ data: 'https://www.noteflow.vip/settings/model' });
  },
});
