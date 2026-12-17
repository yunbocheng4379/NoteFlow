/**
 * NoteFlow Mini Program - Share API Service
 */

const { request } = require('../utils/request');

module.exports = {
  getStatus: (id) => request({ url: `/api/share/status/${encodeURIComponent(id)}`, suppressToast: true }),
  /** Enable sharing for a note, get share token */
  enableShare: (taskId) => request({
    url: `/api/share/enable/${encodeURIComponent(taskId)}`,
    method: 'POST',
  }),

  /** Disable sharing for a note */
  disableShare: (taskId) => request({
    url: `/api/share/disable/${encodeURIComponent(taskId)}`,
    method: 'POST',
  }),

  /** View a shared note (no auth required) */
  viewSharedNote: (token) => request({
    url: `/api/share/view/${encodeURIComponent(token)}`,
    noAuth: true,
    suppressToast: true,
  }),
};
