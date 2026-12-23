// Serves a built site the way GitHub Pages does: under a base path, with 404.html for unknown addresses.
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export async function serve(folder, base) {
  const server = createServer(async (request, response) => {
    const send = (status, type, body) => response.writeHead(status, { "content-type": type }).end(body);
    try {
      const { pathname } = new URL(request.url, "http://localhost");
      if (!pathname.startsWith(base)) throw new Error("outside the site");
      const file = join(folder, normalize(`/${decodeURIComponent(pathname.slice(base.length))}`));
      const folderAsked = (await stat(file)).isDirectory();
      if (folderAsked && !pathname.endsWith("/")) {
        response.writeHead(301, { location: `${pathname}/` }).end();
        return;
      }
      const found = folderAsked ? join(file, "index.html") : file;
      send(200, TYPES[extname(found)] ?? "application/octet-stream", await readFile(found));
    } catch {
      send(404, TYPES[".html"], await readFile(join(folder, "404.html")));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}${base}`, close: () => server.close() };
}
