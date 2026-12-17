const { request } = require('../../../utils/request');

const options = { suppressToast: true };
module.exports = {
  list: () => request({ url: '/api/collections', ...options }),
  create: (name) => request({ url: '/api/collections', method: 'POST', data: { name }, ...options }),
  getDetail: (id) => request({ url: `/api/collections/${id}`, ...options }),
  getItems: (id) => request({ url: `/api/collections/${id}/items`, ...options }),
  addItem: (id, taskId) => request({
    url: `/api/collections/${id}/items`, method: 'POST', data: { task_ids: [taskId] }, ...options,
  }),
  removeItem: (id, taskId) => request({
    url: `/api/collections/${id}/items`, method: 'DELETE', data: { task_ids: [taskId] }, ...options,
  }),
};
