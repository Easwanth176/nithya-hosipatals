require("./tools/env");
const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const api = process.env.DATABASE_URL ? require("./api/index.js") : null;
const blocked = /^(\.|api\/|lib\/|db\/|tools\/|node_modules\/|dist\/|package)/;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".webmanifest": "application/manifest+json"
};

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent((req.url || "/").split("?")[0]);
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (api) return api(req, res);
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "DATABASE_URL is not set. Run `npx vercel env pull .env.local` first." }));
    return;
  }
  let rel = pathname.replace(/^\/+/, "");
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  else if (!path.extname(rel)) rel = fs.existsSync(path.join(root, rel, "index.html")) ? `${rel}/index.html` : `${rel}.html`;
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep) || blocked.test(rel)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const type = types[path.extname(file).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  });
});

server.listen(3000, "127.0.0.1", () => {
  console.log(`Nithya Hospital site running at http://localhost:3000 (staff portal: /staff${api ? "" : ", API disabled"})`);
});
