const form = document.getElementById('grokForm');
const submitBtn = document.getElementById('submitBtn');
const statusEl = document.getElementById('status');
const outputEl = document.getElementById('output');
const promptEl = document.getElementById('prompt');
const modelEl = document.getElementById('model');
const temperatureEl = document.getElementById('temperature');
const topPEl = document.getElementById('topP');
const maxTokensEl = document.getElementById('maxTokens');
const systemPromptEl = document.getElementById('systemPrompt');

function setStatus(text, mode = '') {
  statusEl.textContent = text;
  statusEl.className = `status ${mode}`.trim();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const prompt = promptEl.value.trim();
  const model = modelEl.value.trim();
  const temperature = Number(temperatureEl.value);
  const topP = Number(topPEl.value);
  const maxTokensValue = maxTokensEl.value.trim();
  const systemPrompt = systemPromptEl.value.trim();
  const maxTokens = maxTokensValue ? Number(maxTokensValue) : undefined;

  if (!prompt) {
    setStatus('Prompt required', 'err');
    return;
  }

  submitBtn.disabled = true;
  setStatus('Thinking...');
  outputEl.textContent = 'Waiting for response...';

  try {
    const response = await fetch('/grok', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt,
        model,
        temperature,
        topP,
        maxTokens,
        systemPrompt,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Request failed');
    }

    outputEl.textContent = data.reply || '(empty response)';
    setStatus('Success', 'ok');
  } catch (error) {
    outputEl.textContent = error.message;
    setStatus('Error', 'err');
  } finally {
    submitBtn.disabled = false;
  }
});
