export async function invokeGrok(prompt, options = {}) {
  const apiKey = process.env.XAI_API_KEY?.trim();
  const requestedModel = options.model || process.env.XAI_MODEL || 'auto';
  const temperature =
    typeof options.temperature === 'number' ? options.temperature : 0.7;
  const isGroqKey = apiKey?.startsWith('gsk_');
  const model = selectModel(requestedModel, isGroqKey);
  const endpoint = isGroqKey
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.x.ai/v1/chat/completions';

  if (!apiKey) {
    throw new Error('Missing XAI_API_KEY');
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Grok API error ${res.status}: ${errText}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? '';
}

function selectModel(requestedModel, isGroqKey) {
  if (isGroqKey) {
    if (!requestedModel || requestedModel === 'auto' || requestedModel.startsWith('grok-')) {
      return process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
    }

    return requestedModel;
  }

  if (!requestedModel || requestedModel === 'auto') {
    return process.env.XAI_MODEL || 'grok-3-mini';
  }

  return requestedModel;
}
