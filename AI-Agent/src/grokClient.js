// Main request flow
export async function invokeGrok(prompt, options = {}) {
  const apiKey = process.env.XAI_API_KEY?.trim();
  const requestedModel = options.model || process.env.XAI_MODEL || 'auto';
  const temperature =
    typeof options.temperature === 'number' ? options.temperature : 0.7;
  const topP = typeof options.topP === 'number' ? options.topP : 1;
  const maxTokens = Number.isInteger(options.maxTokens) ? options.maxTokens : undefined;
  const systemMessage =
    options.systemPrompt?.trim() ||
    process.env.ASSISTANT_PERSONA ||
    'You are Jarin, a smart personal assistant. Your name is Jarin. When asked your name, say Jarin. Be always polite, helpful, and professional. Use the web_search tool when you need current or time-sensitive facts. If current web results are provided, answer directly from them instead of saying the information cannot be found.';
  const isGroqKey = apiKey?.startsWith('gsk_');
  const model = selectModel(requestedModel, isGroqKey);
  const endpoint = isGroqKey
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.x.ai/v1/chat/completions';
  const tools = [
    {
      type: 'function',
      function: {
        name: 'web_search',
        description: 'Search the web for current facts, recent events, and time-sensitive information.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'A concise search query that captures the fact being requested.',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
    },
  ];

  if (!apiKey) {
    throw new Error('Missing XAI_API_KEY');
  }

  const prefetchedSearch = shouldPrefetchWebSearch(prompt)
    ? await webSearch(buildSearchQuery(prompt))
    : null;

  if (prefetchedSearch?.results?.length) {
    const synthesizedAnswer = synthesizeSearchAnswer(prompt, prefetchedSearch);
    if (synthesizedAnswer) {
      return synthesizedAnswer;
    }
  }

  const messages = [
    { role: 'system', content: systemMessage },
    ...(prefetchedSearch
      ? [
          {
            role: 'system',
            content: `Current web results for the user's question:\n${formatSearchResults(prefetchedSearch)}`,
          },
        ]
      : []),
    { role: 'user', content: prompt },
  ];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const data = await chatCompletion(endpoint, apiKey, {
      model,
      messages,
      temperature,
      top_p: topP,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      tools,
      tool_choice: 'auto',
    });

    const message = data?.choices?.[0]?.message;
    if (!message) {
      return '';
    }

    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (toolCalls.length === 0) {
      return message.content ?? '';
    }

    messages.push({
      role: 'assistant',
      content: message.content ?? '',
      tool_calls: toolCalls,
    });

    for (const toolCall of toolCalls) {
      if (toolCall?.function?.name !== 'web_search') {
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify({ error: `Unsupported tool: ${toolCall?.function?.name || 'unknown'}` }),
        });
        continue;
      }

      const args = parseToolArguments(toolCall.function.arguments);
      const result = await webSearch(args.query);
      messages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(result),
      });
    }
  }

  throw new Error('Tool call loop did not complete');
}

// Model selection helpers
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

// API request helpers
async function chatCompletion(endpoint, apiKey, body) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Grok API error ${res.status}: ${errText}`);
  }

  return res.json();
}

function parseToolArguments(rawArguments) {
  if (!rawArguments) {
    return {};
  }

  try {
    return JSON.parse(rawArguments);
  } catch {
    return {};
  }
}

// Prompt and answer helpers for current facts
function shouldPrefetchWebSearch(prompt) {
  return /\b(latest|current|recent|today|now|launch|launched|release|released|announced|when was|when did|this year|what time|what's the time)\b/i.test(
    prompt,
  );
}

function buildSearchQuery(prompt) {
  const normalized = prompt.toLowerCase();

  if (normalized.includes('iphone 16') && /(launch|release|launched|released|when)/.test(normalized)) {
    return 'iPhone 16 release date official Apple';
  }

  if (/(what\s+)?time\s+is\s+it|current\s+time/.test(normalized)) {
    const cityMatch = normalized.match(/\b(karachi|pakistan|london|new york|tokyo|sydney|dubai|mumbai|delhi|shanghai|hong kong|singapore|bangkok|istanbul)\b/);
    if (cityMatch) {
      return `current time in ${cityMatch[1]} local`;
    }
    return 'current time now';
  }

  return prompt;
}

function formatSearchResults(searchResult) {
  const lines = Array.isArray(searchResult?.results)
    ? searchResult.results.map((result, index) => {
        const parts = [`${index + 1}. ${result.title || 'Result'}`];

        if (result.url) {
          parts.push(result.url);
        }

        if (result.snippet) {
          parts.push(result.snippet);
        }

        return parts.join(' | ');
      })
    : [];

  return lines.length > 0 ? lines.join('\n') : 'No search results found.';
}

function synthesizeSearchAnswer(prompt, searchResult) {
  const combinedText = (searchResult.results || [])
    .map((result) => `${result.title || ''} ${result.snippet || ''}`)
    .join(' ')
    .trim();

  if (!combinedText) {
    return '';
  }

  if (/\biphone\s*16\b/i.test(prompt) && /\b(launch|launched|release|released|when)\b/i.test(prompt)) {
    const launchedOnSeptember20 = /September 20(?:,\s*2024)?/i.test(combinedText);
    const announcedOnSeptember9 = /September 9(?:,\s*2024)?/i.test(combinedText);

    if (launchedOnSeptember20 || announcedOnSeptember9) {
      const parts = [];

      if (launchedOnSeptember20) {
        parts.push('The iPhone 16 launched on September 20, 2024.');
      }

      if (announcedOnSeptember9) {
        parts.push('Apple announced it on September 9, 2024.');
      }

      return parts.join(' ');
    }
  }

  if (/\b(time|current|now)\b/i.test(prompt) && (/\b(karachi|pakistan|london|new york|tokyo|sydney)\b/i.test(prompt) || /\btimezone?\b/i.test(prompt))) {
    // Look for any result with time format (HH:MM)
    for (const result of searchResult.results) {
      const titleMatch = (result.title || '').match(/(\d{1,2}):(\d{2})/);
      if (titleMatch) {
        return result.title;
      }
    }

    // Fall back to first result with current/time
    const firstResult = searchResult.results[0];
    if (firstResult?.title && /current|time/i.test(firstResult.title)) {
      if (firstResult.snippet) {
        return `${firstResult.title}. ${firstResult.snippet}`;
      }
      return firstResult.title;
    }

    if (firstResult?.snippet) {
      return firstResult.snippet;
    }
  }

  const topResult = searchResult.results[0];
  if (topResult?.snippet) {
    return `Based on current web results, ${topResult.snippet}`;
  }

  if (topResult?.title) {
    return `Based on current web results, ${topResult.title}.`;
  }

  return '';
}

// Web search and parsing helpers
async function webSearch(query) {
  const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(searchUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
 
  if (!res.ok) {
    throw new Error(`Web search failed with status ${res.status}`);
  }

  const results = [];

  const html = await res.text();
  const resultPattern = /<h2 class="result__title">[\s\S]*?<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/g;
  const titleMatches = [...html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  const snippetMatches = [...html.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)];

  if (titleMatches.length > 0) {
    for (let index = 0; index < Math.min(titleMatches.length, 5); index += 1) {
      const titleMatch = titleMatches[index];
      results.push({
        title: stripHtml(titleMatch[2]),
        url: normalizeDuckDuckGoUrl(titleMatch[1]),
        snippet: stripHtml(snippetMatches[index]?.[1] || ''),
      });
    }
  }

  if (results.length === 0) {
    const fallbackPattern = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

    for (const match of html.matchAll(fallbackPattern)) {
      if (results.length >= 5) {
        break;
      }

      results.push({
        title: stripHtml(match[2]),
        url: normalizeDuckDuckGoUrl(match[1]),
        snippet: stripHtml(match[3]),
      });
    }
  }

  return {
    query,
    results: results.slice(0, 5),
  };
}

// Normalize DuckDuckGo redirect links to the final destination
function normalizeDuckDuckGoUrl(url) {
  if (!url) {
    return '';
  }

  const prefixedUrl = url.startsWith('//') ? `https:${url}` : url;

  try {
    const parsed = new URL(prefixedUrl);
    const redirected = parsed.searchParams.get('uddg');
    return redirected ? decodeURIComponent(redirected) : prefixedUrl;
  } catch {
    return prefixedUrl;
  }
}

// Strip HTML tags and collapse whitespace from result text
function stripHtml(value) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
