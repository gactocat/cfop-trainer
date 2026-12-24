/** Where a build made with the networks has them and their runtime (scripts/build-ios-web.mjs puts them there). */
const FILES = { find: '/video-reader/quad.onnx', colours: '/video-reader/cell.onnx', wasm: '/video-reader/ort.wasm' };
export type ReaderFiles = typeof FILES;

/** Their addresses, for a worker, which may not know the page's. */
export const readerFiles = (): ReaderFiles => Object.fromEntries(Object.entries(FILES).map(([name, path]) => [name, new URL(path, window.location.origin).href])) as ReaderFiles;

async function load(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function loadReaderFiles(files: ReaderFiles) {
  const [find, colours, wasm] = await Promise.all([files.find, files.colours, files.wasm].map(load));
  return { find, colours, wasm };
}
