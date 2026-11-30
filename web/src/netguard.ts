/**
 * Counts every byte this page tries to SEND, by wrapping each way a page can send data:
 * fetch, XMLHttpRequest, navigator.sendBeacon and WebSocket. The site's Content-Security-Policy
 * (connect-src 'self', form-action 'none') also blocks any connection to another site.
 * The photo is read inside a Web Worker that receives it by postMessage, not over the network.
 */
type Listener = (sent: number, attempts: number) => void;
let sent = 0;
let attempts = 0;
const listeners = new Set<Listener>();

function sizeOf(body: unknown): number {
  if (body === null || body === undefined) return 0;
  if (typeof body === "string") return new TextEncoder().encode(body).length;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString()).length;
  if (body instanceof FormData) {
    let n = 0;
    body.forEach((v, k) => { n += k.length + (typeof v === "string" ? v.length : (v as File).size); });
    return n;
  }
  return 1; // unknown body type: count it as a send attempt
}

function record(n: number) {
  if (n <= 0) return;
  sent += n;
  attempts += 1;
  listeners.forEach((l) => l(sent, attempts));
}

let installed = false;
export function installNetGuard() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const f = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    record(sizeOf(init?.body));
    return f(input, init);
  };
  const xsend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    record(sizeOf(body));
    return xsend.call(this, body as XMLHttpRequestBodyInit);
  };
  if (navigator.sendBeacon) {
    const b = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => { record(Math.max(1, sizeOf(data))); return b(url, data); };
  }
  const wsend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data: string | ArrayBufferLike | Blob | ArrayBufferView) { record(sizeOf(data)); return wsend.call(this, data); };
  document.addEventListener("submit", (e) => { e.preventDefault(); record(1); }, true);
}

export function onNet(l: Listener) {
  listeners.add(l);
  l(sent, attempts);
  return () => { listeners.delete(l); };
}

/** Requests this page has made, all downloads (the reader, fonts, page files). */
export function downloads(): { count: number; hosts: string[] } {
  const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const hosts = Array.from(new Set(entries.map((e) => { try { return new URL(e.name).host; } catch { return "?"; } })));
  return { count: entries.length, hosts };
}
