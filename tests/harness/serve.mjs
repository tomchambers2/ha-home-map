// Serves panel.js with a fake Home Assistant around it, for Playwright tests and local checks.
// node tests/harness/serve.mjs --plan <floor_plan.json> --states <states.json> --assets <dir> [--ws <registries.json>] [--port 8765]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const comp = path.resolve(here, "../../custom_components/home_map");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const plan = path.resolve(arg("plan")), states = path.resolve(arg("states")), assets = path.resolve(arg("assets"));
const ws = arg("ws") ? path.resolve(arg("ws")) : null; // registries keyed by websocket command type
const port = +arg("port", 8765);
const types = { ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".html": "text/html" };
const send = (res, file) => {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
};
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") return send(res, path.join(here, "index.html"));
  if (u.pathname === "/home_map/panel.js") return send(res, path.join(comp, "panel.js"));
  if (u.pathname.startsWith("/home_map/static/")) return send(res, path.join(comp, "static", path.basename(u.pathname)));
  if (u.pathname === "/fixture/plan.json") return send(res, plan);
  if (u.pathname === "/fixture/states.json") return send(res, states);
  if (u.pathname === "/fixture/ws.json") { if (ws) return send(res, ws); res.writeHead(200, { "Content-Type": "application/json" }); return res.end("{}"); }
  if (u.pathname.startsWith("/api/home_map/asset/")) {
    if (req.headers.authorization !== "Bearer test-token") { res.writeHead(401); return res.end(); }
    const rel = decodeURIComponent(u.pathname.slice("/api/home_map/asset/".length));
    const f = path.resolve(assets, rel);
    if (!f.startsWith(assets + path.sep)) { res.writeHead(404); return res.end(); }
    return send(res, f);
  }
  res.writeHead(404); res.end();
}).listen(port, () => console.log(`harness on http://localhost:${port}`));
