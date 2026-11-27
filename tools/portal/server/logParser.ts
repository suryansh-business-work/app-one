export type LogKind = 'info' | 'text' | 'tool' | 'error' | 'result';
export type LogLine = { t: number; kind: LogKind; text: string };

const MAX_TEXT = 4000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncate(text: string, max = MAX_TEXT): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function describeTool(name: unknown, input: unknown): string {
  const tool = typeof name === 'string' ? name : 'tool';
  if (!isRecord(input)) return tool;
  const detail = ['command', 'file_path', 'path', 'pattern', 'skill', 'description', 'url']
    .map((key) => input[key])
    .find((value): value is string => typeof value === 'string' && value.length > 0);
  return detail ? `${tool}: ${truncate(detail, 300)}` : tool;
}

function toolResultError(block: Record<string, unknown>): string | null {
  if (block.type !== 'tool_result' || block.is_error !== true) return null;
  const content = block.content;
  if (typeof content === 'string') return truncate(content, 600);
  if (Array.isArray(content)) {
    return truncate(content.map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join(' '), 600);
  }
  return 'Tool call failed';
}

/** Converts one line of `claude -p --output-format stream-json` output to readable log lines. */
export function parseClaudeLine(raw: string, now = Date.now()): LogLine[] {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return raw.trim() ? [{ t: now, kind: 'text', text: truncate(raw) }] : [];
  }
  if (!isRecord(message)) return [];

  if (message.type === 'system' && message.subtype === 'init') {
    return [{ t: now, kind: 'info', text: `Claude session started (model: ${String(message.model ?? 'default')})` }];
  }

  const body = isRecord(message.message) ? message.message : null;
  const blocks = body && Array.isArray(body.content) ? body.content.filter(isRecord) : [];

  if (message.type === 'assistant') {
    return blocks.flatMap((block): LogLine[] => {
      if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        return [{ t: now, kind: 'text', text: truncate(block.text.trim()) }];
      }
      if (block.type === 'tool_use') return [{ t: now, kind: 'tool', text: describeTool(block.name, block.input) }];
      return [];
    });
  }

  if (message.type === 'user') {
    return blocks.flatMap((block): LogLine[] => {
      const error = toolResultError(block);
      return error ? [{ t: now, kind: 'error', text: error }] : [];
    });
  }

  if (message.type === 'result') {
    const succeeded = message.subtype === 'success' && message.is_error !== true;
    const summary = typeof message.result === 'string' && message.result ? message.result : String(message.subtype ?? 'finished');
    const cost = typeof message.total_cost_usd === 'number' ? ` (cost: $${message.total_cost_usd.toFixed(2)})` : '';
    return [{ t: now, kind: succeeded ? 'result' : 'error', text: truncate(summary) + cost }];
  }

  return [];
}
