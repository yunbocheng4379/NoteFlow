/**
 * NoteFlow Mini Program - Model & Provider API Service
 */

const { request } = require('../utils/request');

function normalizeModels(models, providerId) {
  return (Array.isArray(models) ? models : []).map(model => ({
    ...model,
    name: model.model_name || model.name || '',
    provider_id: model.provider_id || providerId,
  }));
}

const modelApi = {
  getAvailableModels: async () => normalizeModels(await request({
    url: '/api/model_list',
    suppressToast: true,
  })),
  /** Get all LLM providers */
  getProviders: () => request({
    url: '/api/get_all_providers',
    suppressToast: true,
  }),

  /** Get models for a specific provider */
  getModels: async (providerId) => {
    const models = await request({
      url: `/api/model_enable/${providerId}`,
      suppressToast: true,
    });
    return normalizeModels(models, providerId);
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
