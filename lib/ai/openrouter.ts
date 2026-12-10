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
  retries?: number;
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

export function openRouterClient(options: OpenRouterOptions = {}) {
  const apiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set: add it to .env.local.');
  const model = options.model ?? configuredModel();
  const fetcher = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const retries = options.retries ?? 3;
  const sleep = options.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  const usage = emptyUsage();

  type Body = {
    model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] } }[];
  };

  /** One request: sends the body with the privacy settings, counts the usage and returns the parsed answer. */
  async function post(payload: Record<string, unknown>): Promise<{ body: Body; status: number; usage: Usage }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
    } finally {
      clearTimeout(timer);
    }
    const text = await response.text();
    if (!response.ok) {
      // Error bodies carry a message and never the key; keep them short.
      const message = text.replace(/\s+/g, ' ').slice(0, 1000);
      throw new OpenRouterError(`HTTP ${response.status}: ${message}`, response.status, response.status === 429 || response.status >= 500);
    }
    let body: Body;
    try { body = JSON.parse(text); } catch { throw new OpenRouterError('the answer is not JSON', response.status, true); }
    const part: Usage = {
      calls: 1,
      input_tokens: body.usage?.prompt_tokens ?? 0,
      output_tokens: body.usage?.completion_tokens ?? 0,
      cost_usd: body.usage?.cost ?? 0,
    };
    addUsage(usage, part);
    return { body, status: response.status, usage: part };
  }

  async function once(request: ChatRequest): Promise<ChatResult> {
    const { body, status, usage: part } = await post({
      model: request.model ?? model,
      messages: request.messages,
      // Only when asked for: with require_parameters, current Claude endpoints refuse a request that sets it.
      ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
      max_tokens: request.maxTokens ?? 4000,
      response_format: { type: 'json_schema', json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema } },
    });
    const content = body.choices?.[0]?.message?.content ?? '';
    let json: unknown;
    try { json = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch {
      throw new OpenRouterError('the model returned no valid JSON', status, true);
    }
    return { json, model: body.model ?? request.model ?? model, usage: part };
  }

  async function onceWithTools(request: ConverseRequest): Promise<ConverseResult> {
    const { body, usage: part } = await post({
      model: request.model ?? model,
      messages: request.messages,
      tools: request.tools.map(tool => ({ type: 'function', function: tool })),
      tool_choice: request.toolChoice ?? 'auto',
      max_tokens: request.maxTokens ?? 2000,
    });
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
    converse: (request: ConverseRequest): Promise<ConverseResult> => retrying(() => onceWithTools(request)),
  };
}

/** What the pipeline uses: JSON answers. */
export type OpenRouterClient = Omit<ReturnType<typeof openRouterClient>, 'converse'>;
/** What AI Radar uses: a conversation with tools. */
export type ToolClient = Pick<ReturnType<typeof openRouterClient>, 'model' | 'usage' | 'converse'>;
