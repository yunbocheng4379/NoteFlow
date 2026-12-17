const cards = require('../../services/flashcard');
const { modelApi } = require('../../../../services/model');

Page({
  data: { sets: [], models: [], modelIndex: 0, counts: [5, 10, 15, 20], countIndex: 1, loading: true, generating: false, error: '' },

  onLoad({ id }) { this.taskId = id; },
  onShow() { if (!this.data.generating) this.loadOptions(); },

  async loadOptions() {
    this.setData({ loading: true, error: '' });
    try {
      if (!this.taskId) throw new Error('找不到对应的笔记');
      const results = await Promise.allSettled([cards.list(this.taskId), modelApi.getAvailableModels()]);
      const [sets, models] = results;
      this.setData({
        sets: sets.value || [], models: models.value || [], modelIndex: 0,
        error: (sets.reason || models.reason)?.message || '',
      });
    } catch (error) {
      this.setData({ error: error.message || '闪记卡加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },

  onModelChange(event) { this.setData({ modelIndex: Number(event.detail.value) }); },
  onCountChange(event) { this.setData({ countIndex: Number(event.detail.value) }); },

  async onGenerate() {
    const { models, modelIndex, counts, countIndex, generating } = this.data;
    const model = models[modelIndex];
    if (!this.taskId || !model || generating) return;
    this.setData({ generating: true, error: '' });
    try {
      const { set_id: id } = await cards.generate({
        task_id: this.taskId, provider_id: model.provider_id, model_name: model.name, card_count: counts[countIndex],
      });
      if (!id) throw new Error('没有生成可复习的闪记卡');
      wx.navigateTo({ url: `/subpackages/flashcards/pages/study/study?id=${id}` });
    } catch (error) {
      this.setData({ error: error.message || '生成失败，请重试' });
    } finally {
      this.setData({ generating: false });
    }
  },
});
