const { modelApi } = require('../../services/model');
const { openAccount } = require('../../utils/navigation');
const { getAccessToken, onSessionCleared } = require('../../utils/auth');

Page({
  data: { signedIn: false, modelNames: [], loading: false, error: '' },
  onOpenAccount: openAccount,

  onLoad() {
    this._unsubscribeSession = onSessionCleared(() => this.syncSession(''));
    this.syncSession(getAccessToken());
  },

  onShow() {
    const token = getAccessToken();
    this.syncSession(token);
    if (token) this.loadTools();
  },

  onUnload() {
    this._unsubscribeSession?.();
  },

  syncSession(token) {
    if ((this._token || '') === token) return;
    this._token = token;
    this.setData({ signedIn: Boolean(token), modelNames: [], loading: Boolean(token), error: '' });
  },

  async loadTools() {
    const token = wx.getStorageSync('access_token');
    if (!token || this._loadingToken === token) return;
    this._loadingToken = token;
    if (!this.data.modelNames.length && !this.data.loading) {
      this.setData({ loading: true, error: '' });
    }
    try {
      const models = await modelApi.getAvailableModels();
      if (token !== wx.getStorageSync('access_token')) return;
      const modelNames = [...new Set(models.map(model => model.name))];
      if (this.data.loading || JSON.stringify(modelNames) !== JSON.stringify(this.data.modelNames)) {
        this.setData({ modelNames, loading: false, error: '' });
      }
    } catch (error) {
      if (token === wx.getStorageSync('access_token') && !this.data.modelNames.length) {
        this.setData({ loading: false, error: error.message || '模型列表加载失败' });
      }
    } finally {
      if (this._loadingToken === token) this._loadingToken = null;
    }
  },
});
