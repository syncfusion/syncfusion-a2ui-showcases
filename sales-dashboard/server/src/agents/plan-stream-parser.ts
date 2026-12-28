// Reads a dashboard plan while the model is still writing it. The plan is one JSON object
// {"title", "summary", "queries": [...], "components": [...]}; this reports the title, the summary and the queries as
// soon as each value is complete, and every component as soon as its object closes. Text outside the object, and
// keys it doesn't know, are ignored. The full answer is still parsed and reviewed once the model has finished.

export type DraftEvent =
  | { type: 'title'; value: string }
  | { type: 'summary'; value: string }
  | { type: 'queries'; value: unknown[] }
  | { type: 'component'; value: Record<string, unknown> };

const SCALAR_KEYS = new Set(['title', 'summary']);

export class PlanStreamParser {
  private text = '';
  private pos = 0;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private stringStart = -1;
  private lastString: [number, number] | null = null;
  /** The top-level key whose value is being read. */
  private key: string | null = null;
  private expectValue = false;
  private valueStart = -1;
  private elementStart = -1;

  /** Adds text and returns what became complete. */
  push(chunk: string): DraftEvent[] {
    this.text += chunk;
    const out: DraftEvent[] = [];
    for (; this.pos < this.text.length; this.pos++) {
      const ch = this.text[this.pos];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === '\\') this.escaped = true;
        else if (ch === '"') {
          this.inString = false;
          this.lastString = [this.stringStart, this.pos + 1];
          if (this.depth === 1 && this.valueStart === this.stringStart && this.key && SCALAR_KEYS.has(this.key)) {
            const value = this.parse(this.stringStart, this.pos + 1);
            if (typeof value === 'string') out.push({ type: this.key as 'title' | 'summary', value });
          }
        }
        continue;
      }
      if (/\s/.test(ch)) continue;
      if (this.depth === 1 && this.expectValue) {
        this.expectValue = false;
        this.valueStart = this.pos;
      }
      switch (ch) {
        case '"':
          this.inString = true;
          this.stringStart = this.pos;
          break;
        case ':':
          if (this.depth === 1 && this.lastString) {
            const k = this.parse(this.lastString[0], this.lastString[1]);
            this.key = typeof k === 'string' ? k : null;
            this.expectValue = true;
            this.valueStart = -1;
          }
          break;
        case '{':
        case '[':
          this.depth++;
          if (this.depth === 3 && ch === '{' && this.key === 'components') this.elementStart = this.pos;
          break;
        case '}':
        case ']':
          if (this.depth === 3 && ch === '}' && this.key === 'components' && this.elementStart >= 0) {
            const value = this.parse(this.elementStart, this.pos + 1);
            if (value && typeof value === 'object' && !Array.isArray(value)) out.push({ type: 'component', value: value as Record<string, unknown> });
            this.elementStart = -1;
          }
          this.depth--;
          if (this.depth === 1 && ch === ']' && this.key === 'queries' && this.valueStart >= 0) {
            const value = this.parse(this.valueStart, this.pos + 1);
            if (Array.isArray(value)) out.push({ type: 'queries', value });
          }
          break;
        case ',':
          if (this.depth === 1) this.key = null;
          break;
      }
    }
    return out;
  }

  private parse(start: number, end: number): unknown {
    try { return JSON.parse(this.text.slice(start, end)); } catch { return undefined; }
  }
}
