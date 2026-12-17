const { request } = require('../../../utils/request');

module.exports = {
  list: (taskId) => request({
    url: taskId ? `/api/flashcards/sets/${encodeURIComponent(taskId)}` : '/api/flashcards/sets',
    suppressToast: true,
  }),
  get: (id) => request({ url: `/api/flashcards/set/${id}`, suppressToast: true }),
  generate: (data) => request({
    url: '/api/flashcards/generate', method: 'POST', data, timeout: 120000, suppressToast: true,
  }),
};
