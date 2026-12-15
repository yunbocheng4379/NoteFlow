/**
 * NoteFlow Mini Program - Model API Service
 */

const { request } = require('../utils/request');

const modelApi = {
  async getAvailableModels() {
    const catalog = await request({ url: '/api/model_list', suppressToast: true });
    if (!Array.isArray(catalog)) return [];
    return catalog
      .map(model => ({
        id: model?.id,
        provider_id: model?.provider_id,
        name: model?.model_name || model?.name || '',
      }))
      .filter(model => model.id != null && model.provider_id && model.name);
  },

  /** Get available note styles */
  getNoteStyles: () => request({
    url: '/api/note_styles',
    suppressToast: true,
  }),

  /** Get supported platforms */
  getPlatforms: () => request({
    url: '/api/platforms',
    suppressToast: true,
  }),

  /** Export note (MD/PDF) */
  exportNote: (taskId, format = 'markdown') => request({
    url: `/api/export/${taskId}`,
    method: 'POST',
    data: { format },
  }),
};

module.exports = { modelApi };
