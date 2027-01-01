/** Server-sent events: one open response per browser tab. */
const HEARTBEAT = 20_000;
/** A tab that stopped reading (a sleeping laptop) is dropped and reconnects by itself. */
const MAX_WAITING = 500;

export function createEvents() {
  const tabs = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const encoder = new TextEncoder();

  const drop = (tab: ReadableStreamDefaultController<Uint8Array>) => {
    tabs.delete(tab);
    try { tab.close(); } catch { /* already closed by the browser */ }
  };
  const write = (text: string) => {
    const bytes = encoder.encode(text);
    for (const tab of tabs) {
      if ((tab.desiredSize ?? -Infinity) < -MAX_WAITING) { drop(tab); continue; }
      try { tab.enqueue(bytes); } catch { tabs.delete(tab); }
    }
  };
  const heartbeat = setInterval(() => write(': still here\n\n'), HEARTBEAT);
  heartbeat.unref();

  return {
    send: (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    open(): Response {
      let own: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(tab) { own = tab; tabs.add(tab); tab.enqueue(encoder.encode('retry: 2000\n\n')); },
        cancel() { tabs.delete(own); },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
    },
    close() { clearInterval(heartbeat); for (const tab of tabs) drop(tab); },
  };
}
export type Events = ReturnType<typeof createEvents>;
