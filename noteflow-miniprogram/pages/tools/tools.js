const { modelApi } = require('../../services/model');

Page({
  data: { signedIn: false, modelNames: [], loading: false, error: '' },

  onShow() {
    const signedIn = Boolean(wx.getStorageSync('access_token'));
    this.setData({ signedIn });
    if (signedIn) this.loadTools();
    else this.setData({ modelNames: [], error: '' });
  },

  async loadTools() {
    const token = wx.getStorageSync('access_token');
    if (!token || this.data.loading) return;
    this.setData({ loading: true, error: '' });
    try {
      const models = await modelApi.getAvailableModels();
      if (token !== wx.getStorageSync('access_token')) return;
      this.setData({ modelNames: [...new Set(models.map(model => model.name))] });
    } catch (error) {
      this.setData({
        signedIn: Boolean(wx.getStorageSync('access_token')),
        modelNames: [],
        error: error.message || '模型列表加载失败',
      });
    } finally {
      this.setData({ loading: false });
    }
  },
});
