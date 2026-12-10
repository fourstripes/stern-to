import { readFile } from 'node:fs/promises';
import { loadGowPreview } from '../../src/gow-preview.js';

export function localGowModel() {
  return withLocalModelEnvironment(loadGowPreview);
}

export async function withLocalModelEnvironment(load) {
  const originalFetch = globalThis.fetch;
  const browserPrimitives = {
    self: globalThis,
    createImageBitmap: async () => ({ width:128, height:128, close() {} }),
    ProgressEvent: class extends Event {
      constructor(type, details) { super(type); Object.assign(this, details); }
    },
    fetch: async (request, options) => {
      const url = new URL(request instanceof Request ? request.url : request);
      if (url.protocol === 'blob:') return originalFetch(request, options);
      if (url.protocol !== 'file:') throw new Error('The test loads only the local yacht model');
      const bytes = await readFile(url);
      return new Response(bytes, { headers:{'Content-Length':String(bytes.length)} });
    },
  };
  const previous = Object.fromEntries(Object.keys(browserPrimitives)
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  try {
    Object.assign(globalThis, browserPrimitives);
    return await load();
  } finally {
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}
