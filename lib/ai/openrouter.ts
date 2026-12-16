// OpenRouter client (plan D3, §7): OpenAI-compatible chat completions with JSON-schema output or tool calls, a timeout,
// retries and token and cost accounting. The key is OPENROUTER_API_KEY in .env.local and never leaves the
// server. Requests ask OpenRouter to route only to providers that do not collect data, and send no
// identifying headers. Human's OpenAI adapter (lib/ai-extraction.ts) is separate and unchanged.

export const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';
const BASE_URL = 'https://openrouter.ai/api/v1';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type JsonSchema = { name: string; schema: Record<string, unknown> };
export type ChatRequest = { messages: ChatMessage[]; schema: JsonSchema; model?: string; maxTokens?: number; temperature?: number };
export type Usage = { calls: number; input_tokens: number; output_tokens: number; cost_usd: number };
export type ChatResult = { json: unknown; model: string; usage: Usage };

/** A tool the model may call (OpenAI function calling); `parameters` is a JSON schema. */
export type ToolDefinition = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; arguments: string };
/** A message of a conversation with tools: the model's tool calls and the results sent back. */
export type ConversationMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export type ConverseRequest = {
  messages: ConversationMessage[]; tools: ToolDefinition[]; model?: string; maxTokens?: number;
  /** 'none' asks for an answer without further tool calls. */
  toolChoice?: 'auto' | 'none';
  /** Streams the answer: called with each piece of text as the model writes it. */
  onText?: (delta: string) => void;
};
export type ConverseResult = { text: string; toolCalls: ToolCall[]; model: string; usage: Usage };

export class OpenRouterError extends Error {
  constructor(message: string, readonly status: number | null, readonly retryable: boolean) { super(message); }
}

export type OpenRouterOptions = {
  apiKey?: string;
  model?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** A streamed request that sends nothing for this long is given up, long before timeoutMs. */
  stallMs?: number;
  retries?: number;
  /** Told why a request is sent again. */
  onRetry?: (reason: string) => void;
  /** Waits between retries; tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
};

export const emptyUsage = (): Usage => ({ calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
export function addUsage(total: Usage, part: Usage) {
  total.calls += part.calls;
  total.input_tokens += part.input_tokens;
  total.output_tokens += part.output_tokens;
  total.cost_usd = Math.round((total.cost_usd + part.cost_usd) * 1e6) / 1e6;
  return total;
}

/** The configured model: OPENROUTER_MODEL, otherwise the default. */
export const configuredModel = () => process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;

export type KeyStatus = { limit: number | null; remaining: number | null; used: number };

/** The spending limit of the key and what is left of it: numbers only, the key itself is never shown. */
export async function keyStatus(options: { apiKey?: string; fetch?: typeof fetch } = {}): Promise<KeyStatus> {
  const apiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set: add it to .env.local.');
  const response = await (options.fetch ?? fetch)(`${BASE_URL}/key`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new OpenRouterError(`HTTP ${response.status} when reading the key's limit`, response.status, false);
  const data = ((await response.json()) as { data?: { limit?: number | null; limit_remaining?: number | null; usage?: number } }).data ?? {};
  return { limit: data.limit ?? null, remaining: data.limit_remaining ?? null, used: data.usage ?? 0 };
}

export function openRouterClient(options: OpenRouterOptions = {}) {
  const apiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set: add it to .env.local.');
  const model = options.model ?? configuredModel();
  const fetcher = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const stallMs = options.stallMs ?? 25_000;
  const retries = options.retries ?? 3;
  const sleep = options.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  const usage = emptyUsage();

  type Body = {
    model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    choices?: { finish_reason?: string | null; message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] } }[];
  };

  /** Sends the body with the privacy settings; throws on a network error or an error status. */
  async function send(payload: Record<string, unknown>, controller: AbortController): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, provider: { data_collection: 'deny', require_parameters: true }, usage: { include: true } }),
      });
    } catch (error) {
      const timedOut = (error as Error).name === 'AbortError';
      throw new OpenRouterError(timedOut ? `no answer within ${timeoutMs / 1000} s` : `request failed: ${(error as Error).message}`, null, true);
    }
    if (!response.ok) {
      // Error bodies carry a message and never the key; keep them short.
      const message = (await response.text()).replace(/\s+/g, ' ').slice(0, 1000);
      throw new OpenRouterError(`HTTP ${response.status}: ${message}`, response.status, response.status === 429 || response.status >= 500);
    }
    return response;
  }

  const usageOf = (body: Body): Usage => ({
    calls: 1,
    input_tokens: body.usage?.prompt_tokens ?? 0,
    output_tokens: body.usage?.completion_tokens ?? 0,
    cost_usd: body.usage?.cost ?? 0,
  });

  /** One request: sends the body, counts the usage and returns the parsed answer. */
  async function post(payload: Record<string, unknown>): Promise<{ body: Body; status: number; usage: Usage }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await send(payload, controller);
      const text = await response.text();
      let body: Body;
      try { body = JSON.parse(text); } catch { throw new OpenRouterError('the answer is not JSON', response.status, true); }
      const part = usageOf(body);
      addUsage(usage, part);
      return { body, status: response.status, usage: part };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * One streamed request (server-sent events): text pieces go to `onText` as they come, tool calls are put
   * together from their pieces, and the last event carries the usage. Returns the same shape as `post`.
   */
  async function postStream(payload: Record<string, unknown>, onText: (delta: string) => void, started: { text: boolean }): Promise<{ body: Body; usage: Usage }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // OpenRouter's keep-alive comments do not count: only data shows that the model is still answering.
    let stalled = false;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(() => { stalled = true; controller.abort(); }, stallMs);
    };
    const gaveUp = () => stalled ? `nothing received for ${stallMs / 1000} s` : `no answer within ${timeoutMs / 1000} s`;
    try {
      heard();
      const response = await send({ ...payload, stream: true }, controller);
      if (!response.body) throw new OpenRouterError('the answer has no body', response.status, true);
      type Chunk = Body & { choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] };
      let content = '', model: string | undefined, last: Body['usage'];
      const calls: { id?: string; name: string; arguments: string }[] = [];
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split('\n');
        buffer = done ? '' : lines.pop() ?? '';
        for (const line of lines) {
          // Comments (": OPENROUTER PROCESSING") keep the connection alive; "[DONE]" ends the stream.
          if (!line.startsWith('data:')) continue;
          heard();
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let chunk: Chunk & { error?: { message?: string } };
          try { chunk = JSON.parse(data); } catch { continue; }
          if (chunk.error) throw new OpenRouterError(`stream error: ${String(chunk.error.message ?? '').slice(0, 300)}`, response.status, !started.text);
          model ??= chunk.model;
          if (chunk.usage) last = chunk.usage;
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.content) { content += delta.content; started.text = true; onText(delta.content); }
          for (const piece of delta?.tool_calls ?? []) {
            const at = piece.index ?? calls.length;
            calls[at] ??= { name: '', arguments: '' };
            if (piece.id) calls[at].id = piece.id;
            if (piece.function?.name) calls[at].name += piece.function.name;
            if (piece.function?.arguments) calls[at].arguments += piece.function.arguments;
          }
        }
        if (done) break;
      }
      const body: Body = {
        model, usage: last,
        choices: [{ message: { content, tool_calls: calls.filter(Boolean).map(call => ({ id: call.id, function: { name: call.name, arguments: call.arguments } })) } }],
      };
      const part = usageOf(body);
      addUsage(usage, part);
      return { body, usage: part };
    } catch (error) {
      // A stall before the response arrives comes from `send` as a timeout: say what it was.
      if (error instanceof OpenRouterError && !stalled) throw error;
      const timedOut = stalled || (error as Error).name === 'AbortError';
      // Once text has been shown, a retry would show it twice: the caller decides what to do.
      throw new OpenRouterError(timedOut ? gaveUp() : `stream failed: ${(error as Error).message}`, null, !started.text);
    } finally {
      clearTimeout(silence);
      clearTimeout(timer);
    }
  }

  /** A long posting can need a longer answer than the usual limit: an answer cut off at the limit is asked for again with twice the room. */
  const LONGEST_ANSWER = 16_000;
  async function once(request: ChatRequest): Promise<ChatResult> {
    let maxTokens = request.maxTokens ?? 4000;
    for (;;) {
      const { body, status, usage: part } = await post({
        model: request.model ?? model,
        messages: request.messages,
        // Only when asked for: with require_parameters, current Claude endpoints refuse a request that sets it.
        ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema } },
      });
      const choice = body.choices?.[0];
      const content = choice?.message?.content ?? '';
      let json: unknown;
      try { json = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch {
        if (choice?.finish_reason === 'length' && maxTokens < LONGEST_ANSWER) { maxTokens = Math.min(maxTokens * 2, LONGEST_ANSWER); continue; }
        throw new OpenRouterError(choice?.finish_reason === 'length' ? 'the answer was cut off at the length limit' : 'the model returned no valid JSON', status, true);
      }
      return { json, model: body.model ?? request.model ?? model, usage: part };
    }
  }

  async function onceWithTools(request: ConverseRequest, started: { text: boolean }): Promise<ConverseResult> {
    const payload = {
      model: request.model ?? model,
      messages: request.messages,
      tools: request.tools.map(tool => ({ type: 'function', function: tool })),
      tool_choice: request.toolChoice ?? 'auto',
      max_tokens: request.maxTokens ?? 2000,
    };
    const { body, usage: part } = request.onText ? await postStream(payload, request.onText, started) : await post(payload);
    const message = body.choices?.[0]?.message;
    const toolCalls = (message?.tool_calls ?? []).map((call, index) => ({
      id: call.id || `call_${index}`, name: call.function?.name ?? '', arguments: call.function?.arguments || '{}',
    }));
    return { text: message?.content ?? '', toolCalls, model: body.model ?? request.model ?? model, usage: part };
  }

  /** Retries what can be retried: timeouts, rate limits and server errors, with a growing wait. */
  async function retrying<T>(run: () => Promise<T>): Promise<T> {
    let attempt = 0;
    for (;;) {
      try {
        return await run();
      } catch (error) {
        const retryable = error instanceof OpenRouterError && error.retryable;
        if (!retryable || attempt >= retries) throw error;
        options.onRetry?.((error as OpenRouterError).message);
        await sleep(1000 * 2 ** attempt);
        attempt++;
      }
    }
  }

  return {
    model,
    /** Everything this client has used so far. */
    usage,
    /** One answer as JSON that follows the schema. */
    chat: (request: ChatRequest): Promise<ChatResult> => retrying(() => once(request)),
    /** One turn of a conversation with tools: the model's text, or the tools it wants to call. */
    converse: (request: ConverseRequest): Promise<ConverseResult> => {
      // A streamed answer is retried only until its first text was shown.
      const started = { text: false };
      return retrying(() => onceWithTools(request, started));
    },
  };
}

/** What the pipeline uses: JSON answers. */
export type OpenRouterClient = Omit<ReturnType<typeof openRouterClient>, 'converse'>;
/** What AI Radar uses: a conversation with tools. */
export type ToolClient = Pick<ReturnType<typeof openRouterClient>, 'model' | 'usage' | 'converse'>;
