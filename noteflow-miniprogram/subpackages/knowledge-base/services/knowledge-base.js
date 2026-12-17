const { request } = require('../../../utils/request');
const { unwrapResponse } = require('../../../utils/contracts');

function parseAnswer(body) {
  if (typeof body !== 'string') {
    unwrapResponse(body);
    throw new Error('知识库没有返回回答');
  }
  if (body.trim().startsWith('{')) {
    unwrapResponse(JSON.parse(body));
    throw new Error('知识库没有返回回答');
  }
  let content = '';
  let sources = [];
  let done = false;
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const event = JSON.parse(line.slice(5).trim());
    switch (event.type) {
      case 'delta': content += event.content || ''; break;
      case 'sources': sources = Array.isArray(event.sources) ? event.sources : []; break;
      case 'error': throw new Error(event.message || '回答失败，请稍后重试');
      case 'done': done = true; break;
    }
  }
  if (!done || !content.trim()) throw new Error('回答暂未完成，请稍后重试');
  return { role: 'assistant', content, sources: sources.filter((source) => source.task_id) };
}

module.exports = {
  listScopes: () => request({ url: '/api/collections', suppressToast: true }),
  createConversation: () => request({ url: '/api/kb/conversations', method: 'POST', suppressToast: true }),
  async ask(data) {
    const response = await request({
      url: '/api/kb/ask_stream', method: 'POST', data, dataType: 'text', timeout: 120000, suppressToast: true,
    });
    return parseAnswer(response);
  },
};
