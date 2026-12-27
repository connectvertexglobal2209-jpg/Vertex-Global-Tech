/**
 * 13_AIAutomationService.gs
 * Secure server-side connector for Anthropic (Claude) & OpenAI (ChatGPT).
 * Store keys in Google Apps Script -> Project Settings -> Script Properties:
 *   - ANTHROPIC_API_KEY
 *   - OPENAI_API_KEY
 * Never expose API keys in frontend HTML/JS.
 */
var AIAutomation = {
  _getKey: function (propName) {
    try {
      return PropertiesService.getScriptProperties().getProperty(propName) || '';
    } catch (e) {
      return '';
    }
  },

  askClaude: function (prompt, systemPrompt) {
    var key = AIAutomation._getKey('ANTHROPIC_API_KEY');
    if (!key) return { ok: false, error: 'Missing ANTHROPIC_API_KEY in Script Properties.' };
    var payload = {
      model: 'claude-3-5-sonnet-latest',
      max_tokens: 700,
      system: systemPrompt || 'You are an operations assistant for Vertex Global Tech. Be concise and professional.',
      messages: [{ role: 'user', content: String(prompt || '') }]
    };
    var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    var body = Utils.parseJsonSafe(res.getContentText(), {});
    if (code >= 200 && code < 300 && body.content && body.content[0]) {
      return { ok: true, provider: 'claude', text: body.content[0].text || '' };
    }
    return { ok: false, provider: 'claude', status: code, error: (body.error && body.error.message) || 'Claude API error' };
  },

  askChatGPT: function (prompt, systemPrompt) {
    var key = AIAutomation._getKey('OPENAI_API_KEY');
    if (!key) return { ok: false, error: 'Missing OPENAI_API_KEY in Script Properties.' };
    var payload = {
      model: 'gpt-4o-mini',
      max_tokens: 700,
      messages: [
        { role: 'system', content: systemPrompt || 'You are an operations assistant for Vertex Global Tech. Be concise and professional.' },
        { role: 'user', content: String(prompt || '') }
      ]
    };
    var res = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    var body = Utils.parseJsonSafe(res.getContentText(), {});
    if (code >= 200 && code < 300 && body.choices && body.choices[0] && body.choices[0].message) {
      return { ok: true, provider: 'openai', text: body.choices[0].message.content || '' };
    }
    return { ok: false, provider: 'openai', status: code, error: (body.error && body.error.message) || 'OpenAI API error' };
  },

  ask: function (prompt, provider, systemPrompt) {
    if (provider === 'openai') return AIAutomation.askChatGPT(prompt, systemPrompt);
    if (provider === 'claude') return AIAutomation.askClaude(prompt, systemPrompt);
    var c = AIAutomation.askClaude(prompt, systemPrompt);
    if (c.ok) return c;
    return AIAutomation.askChatGPT(prompt, systemPrompt);
  },

  draftQuoteSummary: function (serviceName, requirementsText, provider) {
    var prompt = 'Service: ' + (serviceName || 'General') + '\nClient Requirements:\n' + String(requirementsText || '') +
      '\n\nDraft a crisp 4-bullet scope summary, suggested timeline, and 3 key deliverables for a quotation. Keep it concise.';
    return AIAutomation.ask(prompt, provider);
  },

  summarizeLead: function (inquiryText, provider) {
    var prompt = 'Summarize this incoming business lead in 3 short bullets (Need, Urgency/Size, Recommended Service/Plan):\n\n' + String(inquiryText || '');
    return AIAutomation.ask(prompt, provider);
  }
};
