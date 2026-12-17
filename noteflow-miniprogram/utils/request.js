/**
 * NoteFlow Mini Program - Unified Network Request Wrapper
 *
 * Features:
 *   - Automatic Bearer token injection
 *   - Clear expired sessions on HTTP 401
 *   - Unified error handling with toast
 *   - Request deduplication for concurrent calls
 */

const ENV = require('../.env.js');
const { clearSession } = require('./auth');
const { unwrapResponse } = require('./contracts');

// Pending request cache for deduplication
const _pendingRequests = {};

/**
 * Core request function
 * @param {Object} options
 * @param {string}  options.url          - API path (e.g. '/api/auth/me')
 * @param {string}  options.method       - HTTP method, default 'GET'
 * @param {Object}  options.data         - Request body
 * @param {Object}  options.header       - Extra headers
 * @param {number}  options.timeout      - Timeout in ms, default 30000
 * @param {boolean} options.suppressToast - Suppress error toast
 * @param {boolean} options.noAuth       - Skip token injection
 * @param {boolean} options.dedup        - Enable request deduplication (default true for GET)
 * @returns {Promise<any>}
 */
function request(options = {}) {
  const {
    url,
    method = 'GET',
    data = {},
    header = {},
    dataType = 'json',
    timeout = ENV.REQUEST_TIMEOUT,
    suppressToast = false,
    noAuth = false,
    dedup = (method === 'GET'),
  } = options;

  // Request deduplication for concurrent GET calls
  const token = noAuth ? '' : wx.getStorageSync('access_token') || '';
  const dedupKey = dedup ? JSON.stringify([method, url, data, dataType, noAuth, token]) : null;
  if (dedupKey && _pendingRequests[dedupKey]) {
    return _pendingRequests[dedupKey];
  }

  const p = _executeRequest({ url, method, data, header, dataType, timeout, suppressToast, noAuth, token });

  if (dedupKey) {
    _pendingRequests[dedupKey] = p;
    const clearPending = () => { delete _pendingRequests[dedupKey]; };
    p.then(clearPending, clearPending);
  }

  return p;
}

function _executeRequest({ url, method, data, header, dataType, timeout, suppressToast, noAuth, token }) {
  return new Promise((resolve, reject) => {
    const fullUrl = url.startsWith('http') ? url : `${ENV.API_BASE}${url}`;
    const headers = {
      'Content-Type': 'application/json',
      ...(token && !noAuth ? { 'Authorization': `Bearer ${token}` } : {}),
      ...header,
    };

    wx.request({
      url: fullUrl,
      method,
      data,
      header: headers,
      ...(dataType !== 'json' ? { dataType } : {}),
      timeout,
      success: (res) => {
        if (res.statusCode === 401 && !noAuth) {
          if (token === (wx.getStorageSync('access_token') || '')) clearSession();
          reject({ code: 401, message: '登录已过期，请重新登录' });
          return;
        }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(unwrapResponse(res.data));
          } catch (error) {
            if (!suppressToast) wx.showToast({ title: error.message, icon: 'none', duration: 2500 });
            reject(error);
          }
        } else {
          let body = res.data;
          if (typeof body === 'string') {
            try { body = JSON.parse(body); } catch { body = null; }
          }
          const detail = body?.detail;
          const msg = body?.msg || (typeof detail === 'string' ? detail : `请求异常 (${res.statusCode})`);
          if (!suppressToast) {
            wx.showToast({ title: msg, icon: 'none', duration: 2500 });
          }
          reject({ code: res.statusCode, message: msg });
        }
      },
      fail: (err) => {
        const detail = err || {};
        const reason = String(detail.errMsg || '');
        const localBackend = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(fullUrl);
        let message = '网络连接失败，请检查网络后重试';
        if (/timeout/i.test(reason)) {
          message = '请求超时，请稍后重试';
        } else if (/url not in domain list|domain.*not.*allow|域名.*不.*合法/i.test(reason)) {
          message = '请求地址未通过域名校验，请检查小程序网络配置';
        } else if (localBackend) {
          message = '无法连接本地服务，请先启动 NoteFlow 后端再重试';
        } else if (/ssl|certificate|cert_/i.test(reason)) {
          message = '安全连接失败，请检查服务端 HTTPS 配置';
        }
        if (!suppressToast) wx.showToast({ title: message, icon: 'none', duration: 2500 });
        reject({ code: -1, message, detail });
      },
    });
  });
}

// Convenience methods
const get = (url, data, options) => request({ ...options, url, method: 'GET', data });
const post = (url, data, options) => request({ ...options, url, method: 'POST', data });
const put = (url, data, options) => request({ ...options, url, method: 'PUT', data });
const del = (url, data, options) => request({ ...options, url, method: 'DELETE', data });

module.exports = { request, get, post, put, del };
