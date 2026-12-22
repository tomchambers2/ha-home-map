/* Home Map 3D: the house built from the floor plan in real 3D (three.js).
 *
 * Geometry comes from the saved floor plan (rooms, rects, element positions).
 * Surfaces come from Tom's own photos: textures and wall colours cut from them,
 * and every room's photos open from the room itself. Those files live on Home
 * Assistant in /config/home_map_assets and are fetched with the user's login.
 *
 * Live layers: lights are real point lights (click to toggle), plugs, radiators,
 * windows, room temperature/humidity/air quality, people (presence sensors and
 * radar targets) and the solar array.
 */
import * as T from "./three-bundle.js";

const WALL_H = 2.4, FLOOR_H = 2.7, SLAB = 0.25, EYE = 1.6, WALL_T = 0.1;
const DOOR_W = 0.85, DOOR_H = 2.05, WIN_SILL = 0.9, WIN_HEAD = 2.1;
const TOL = 0.16; // metres: rooms closer than this share a wall (the plan snaps to 0.2 m)
const OUTDOOR = /garden|patio|drive|yard/i;

/* ── small geometry helpers ─────────────────────────────── */
function subtractIv(ivs, a, b) {
  const out = [];
  for (const [x, y] of ivs) {
    if (b <= x || a >= y) { out.push([x, y]); continue; }
    if (a > x) out.push([x, a]);
    if (b < y) out.push([b, y]);
  }
  return out.filter(([x, y]) => y - x > 0.02);
}

/** Collects quads per material into one BufferGeometry each. */
class Builder {
  constructor() { this.groups = new Map(); }
  _g(mat) {
    let g = this.groups.get(mat);
    if (!g) { g = { pos: [], nor: [], uv: [], idx: [] }; this.groups.set(mat, g); }
    return g;
  }
  /** quad from 4 corners (counter-clockwise seen from the front), normal n, uvs */
  quad(mat, p, n, uv) {
    const g = this._g(mat), b = g.pos.length / 3;
    for (let i = 0; i < 4; i++) { g.pos.push(p[i].x, p[i].y, p[i].z); g.nor.push(n.x, n.y, n.z); g.uv.push(uv[i][0], uv[i][1]); }
    g.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  meshes() {
    const out = [];
    for (const [mat, g] of this.groups) {
      if (!g.idx.length) continue;
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute("normal", new T.Float32BufferAttribute(g.nor, 3));
      geo.setAttribute("uv", new T.Float32BufferAttribute(g.uv, 2));
      geo.setIndex(g.idx);
      out.push(new T.Mesh(geo, mat));
    }
    return out;
  }
}

/**
 * A vertical wall face along a horizontal edge.
 * e: {axis:"x"|"z", c, n} — runs along `axis` at fixed other coord c, facing n (+1/-1) on the other axis.
 * [a,b]: extent along the axis; [y0,y1] heights; openings: [{a,b,bot,top}] holes.
 * off: offset of the face from the edge line along the facing direction.
 */
function wallFace(bld, mat, e, a, b, y0, y1, openings, off, tile) {
  const cuts = new Set([a, b]);
  for (const o of openings) { if (o.a > a && o.a < b) cuts.add(o.a); if (o.b > a && o.b < b) cuts.add(o.b); }
  const xs = [...cuts].sort((p, q) => p - q);
  const spans = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const s0 = xs[i], s1 = xs[i + 1], mid = (s0 + s1) / 2;
    const o = openings.find(o => mid > o.a && mid < o.b);
    if (!o) spans.push([s0, s1, y0, y1]);
    else { if (o.bot > y0) spans.push([s0, s1, y0, o.bot]); if (o.top < y1) spans.push([s0, s1, o.top, y1]); }
  }
  const c = e.c + e.n * off;
  for (const [s0, s1, h0, h1] of spans) {
    // corners in order so the face looks along +n
    const P = (s, h) => e.axis === "x" ? new T.Vector3(s, h, c) : new T.Vector3(c, h, s);
    const flip = (e.axis === "x") ? e.n < 0 : e.n > 0;
    const pts = flip ? [P(s1, h0), P(s0, h0), P(s0, h1), P(s1, h1)] : [P(s0, h0), P(s1, h0), P(s1, h1), P(s0, h1)];
    const uvs = (flip ? [[s1, h0], [s0, h0], [s0, h1], [s1, h1]] : [[s0, h0], [s1, h0], [s1, h1], [s0, h1]]).map(([u, v]) => [u / tile, v / tile]);
    const n = e.axis === "x" ? new T.Vector3(0, 0, e.n) : new T.Vector3(e.n, 0, 0);
    bld.quad(mat, pts, n, uvs);
  }
}

/** horizontal strip on top of a wall, between offsets o0 and o1 across it */
function cap(bld, mat, e, a, b, y, o0, o1) {
  const c0 = e.c + e.n * o0, c1 = e.c + e.n * o1;
  const lo = Math.min(c0, c1), hi = Math.max(c0, c1);
  if (e.axis === "x") hFace(bld, mat, a, lo, b, hi, y, true, 1); else hFace(bld, mat, lo, a, hi, b, y, true, 1);
}

function hFace(bld, mat, x0, z0, x1, z1, y, up, tile) {
  const pts = up
    ? [new T.Vector3(x0, y, z1), new T.Vector3(x1, y, z1), new T.Vector3(x1, y, z0), new T.Vector3(x0, y, z0)]
    : [new T.Vector3(x0, y, z0), new T.Vector3(x1, y, z0), new T.Vector3(x1, y, z1), new T.Vector3(x0, y, z1)];
  const uvs = pts.map(p => [p.x / tile, -p.z / tile]);
  bld.quad(mat, pts, new T.Vector3(0, up ? 1 : -1, 0), uvs);
}

export class House3D {
  /**
   * host: element to draw into. bridge: functions the panel exposes
   * (hass, floors, upm, layers, floorIdx, radar, solar, heat, resolveAq, popover, hidePopover, colors).
   */
  constructor(host, bridge) {
    this.host = host; this.b = bridge;
    this.mode = "orbit"; this.roof = false; this.floorIdx = bridge.floorIdx();
    this.assets = null; this.tex = {}; this.blobUrls = [];
    this._live = []; this._clickables = []; this._floorMeshes = []; this._cutaway = []; this._walls2d = [];
    this._keys = new Set(); this._dirty = true; this._disposed = false;

    const r = this.renderer = new T.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;touch-action:none";
    r.domElement.tabIndex = 0;
    host.appendChild(r.domElement);
    this.labels = new T.CSS2DRenderer();
    this.labels.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1";
    host.appendChild(this.labels.domElement);

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(50, 1, 0.05, 400);
    this.camera.position.set(14, 16, 22);
    this.controls = new T.OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 2.5; this.controls.maxDistance = 70;
    this.controls.addEventListener("change", () => { this._dirty = true; });

    this.hemi = new T.HemisphereLight(0xdfe8ff, 0x5a5040, 1.2); this.scene.add(this.hemi);
    this.sun = new T.DirectionalLight(0xfff2dd, 1.6); this.sun.position.set(-12, 25, 10); this.scene.add(this.sun);

    this._buildUi();
    this._bindInput();
    this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(host); this._resize();
    this._loop = this._loop.bind(this); this._last = performance.now(); requestAnimationFrame(this._loop);
    this._load();
  }

  /* ── assets (textures + photos from Tom's library) ─────── */
  async _fetch(path) {
    const hass = this.b.hass();
    const res = await hass.fetchWithAuth(`/api/home_map/asset/${path}`);
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res;
  }
  async _blobUrl(path) {
    const u = URL.createObjectURL(await (await this._fetch(path)).blob());
    this.blobUrls.push(u); return u;
  }
  async _load() {
    try {
      this.assets = await (await this._fetch("manifest.json")).json();
      const loader = new T.TextureLoader();
      await Promise.all(this.assets.textures.map(async name => {
        const t = await loader.loadAsync(await this._blobUrl(`tex/${name}.jpg`));
        t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping;
        t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.tex[name] = t;
      }));
    } catch (e) {
      console.error("home map 3D assets", e);
      this._error(`House photos did not load (${e.message}). Showing plain surfaces.`);
    }
    this.rebuild();
  }
  _error(msg) { this.ui.err.textContent = msg; this.ui.err.style.display = "block"; }

  /* ── UI: mode buttons, room label, photo viewer ─────────── */
  _buildUi() {
    const C = this.b.colors();
    const css = document.createElement("style");
    css.textContent = `
.h3-bar{position:absolute;top:12px;right:12px;display:flex;gap:6px;z-index:3}
.h3-bar button{padding:6px 14px;border-radius:999px;cursor:pointer;font:500 13px ${C.font};background:${C.pillBg};color:${C.textMid};border:1px solid ${C.btnBorder};backdrop-filter:blur(6px)}
.h3-bar button.on{background:${C.accent};color:#fff;border-color:${C.accent}}
.h3-err{position:absolute;bottom:56px;left:50%;transform:translateX(-50%);max-width:440px;padding:8px 12px;border-radius:10px;background:rgba(224,69,37,.92);color:#fff;font:500 13px ${C.font};display:none;z-index:3}
.h3-hint{position:absolute;bottom:14px;right:14px;font:500 12px ${C.font};color:${C.textMuted};background:${C.pillBg};padding:6px 10px;border-radius:8px;pointer-events:none;z-index:3}
.h3-lbl{font:600 12px ${C.font};color:${C.text};background:${C.pillBg};border:1px solid ${C.pillBorder};padding:3px 9px;border-radius:999px;white-space:nowrap;text-align:center;line-height:1.35;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.h3-lbl .v{font-weight:700;font-variant-numeric:tabular-nums}
.h3-lbl.room{font-size:11px;text-transform:uppercase;letter-spacing:.06em}
.h3-gal{position:absolute;inset:0;background:rgba(0,0,0,.96);display:none;flex-direction:column;z-index:5;font-family:${C.font}}
.h3-gal .top{display:flex;align-items:center;gap:12px;padding:12px 16px;color:#fff;font-size:15px;font-weight:600}
.h3-gal .top .sp{flex:1}.h3-gal .top button{background:none;border:1px solid rgba(255,255,255,.3);color:#fff;border-radius:999px;padding:5px 14px;cursor:pointer;font:500 13px ${C.font}}
.h3-gal .big{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;position:relative}
.h3-gal .big img{max-width:100%;max-height:100%;object-fit:contain}
.h3-gal .nav{position:absolute;top:0;bottom:0;width:20%;cursor:pointer}.h3-gal .nav.l{left:0}.h3-gal .nav.r{right:0}
.h3-gal .strip{display:flex;gap:6px;overflow-x:auto;padding:10px 16px;flex-shrink:0}
.h3-gal .strip img{height:64px;width:86px;object-fit:cover;border-radius:6px;cursor:pointer;opacity:.55;border:2px solid transparent}
.h3-gal .strip img.on{opacity:1;border-color:${C.accent}}`;
    this.host.appendChild(css);
    const bar = document.createElement("div"); bar.className = "h3-bar";
    const mk = (id, label, fn) => { const b = document.createElement("button"); b.textContent = label; b.dataset.id = id; b.addEventListener("click", fn); bar.appendChild(b); return b; };
    this.ui = {};
    this.ui.walk = mk("walk", "Walk", () => this.setMode(this.mode === "walk" ? "orbit" : "walk"));
    this.ui.roof = mk("roof", "Roof", () => { this.roof = !this.roof; this.ui.roof.classList.toggle("on", this.roof); this._applyVisibility(); });
    this.ui.photos = mk("photos", "Outside photos", () => this.openGallery("exterior", "Outside"));
    this.host.appendChild(bar);
    this.ui.err = Object.assign(document.createElement("div"), { className: "h3-err" }); this.host.appendChild(this.ui.err);
    this.ui.hint = Object.assign(document.createElement("div"), { className: "h3-hint" }); this.host.appendChild(this.ui.hint);
    const g = this.ui.gal = document.createElement("div"); g.className = "h3-gal";
    g.innerHTML = `<div class="top"><span class="t"></span><span class="d" style="font-weight:400;opacity:.7"></span><span class="sp"></span><button class="x">Close</button></div><div class="big"><img><div class="nav l"></div><div class="nav r"></div></div><div class="strip"></div>`;
    g.querySelector(".x").addEventListener("click", () => this.closeGallery());
    g.querySelector(".nav.l").addEventListener("click", () => this._galGo(-1));
    g.querySelector(".nav.r").addEventListener("click", () => this._galGo(1));
    this.host.appendChild(g);
    this._hint();
  }
  _hint() {
    this.ui.hint.textContent = this.mode === "walk"
      ? "Drag to look · WASD or arrows to move · click the floor to walk there · Esc to leave"
      : "Drag to turn · scroll to zoom · click a light or plug to switch it · click a room for its photos · double-click to walk in";
  }

  async openGallery(area, title) {
    const ph = this.assets?.photos || {};
    const all = area === "exterior" ? [...(ph.exterior || []), ...(ph.garden || [])] : (ph[area] || []);
    if (!all.length) { this._error(`No photos of ${title} yet.`); return; }
    this._gal = { all, i: 0, title, urls: {} };
    const g = this.ui.gal; g.style.display = "flex"; g.querySelector(".t").textContent = title;
    this.host.style.zIndex = "5"; // above the panel's own overlays (people, legend, solar)
    const strip = g.querySelector(".strip"); strip.innerHTML = "";
    all.forEach((p, i) => { const im = document.createElement("img"); im.dataset.i = i; im.addEventListener("click", () => this._galShow(i)); strip.appendChild(im); });
    this._galShow(0);
    // thumbnails load after the first big photo
    for (let i = 0; i < all.length; i++) {
      if (this._gal?.all !== all) return;
      try { strip.children[i].src = await this._galUrl(i); } catch (e) { console.error(e); }
    }
  }
  async _galUrl(i) {
    const g = this._gal; if (!g.urls[i]) g.urls[i] = this._blobUrl(g.all[i].file);
    return g.urls[i];
  }
  async _galShow(i) {
    const g = this._gal; if (!g) return; g.i = (i + g.all.length) % g.all.length;
    const el = this.ui.gal; const p = g.all[g.i];
    el.querySelector(".d").textContent = `${new Date(p.taken).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · ${g.i + 1} of ${g.all.length}`;
    [...el.querySelector(".strip").children].forEach((im, k) => im.classList.toggle("on", k === g.i));
    el.querySelector(".strip").children[g.i]?.scrollIntoView({ block: "nearest", inline: "center" });
    try { el.querySelector(".big img").src = await this._galUrl(g.i); }
    catch (e) { this._error(`Photo did not load (${e.message})`); }
  }
  _galGo(d) { if (this._gal) this._galShow(this._gal.i + d); }
  closeGallery() { this.ui.gal.style.display = "none"; this._gal = null; this.host.style.zIndex = ""; }

  /* ── building the house ────────────────────────────────── */
  _mat(key, make) { this._mats = this._mats || new Map(); if (!this._mats.has(key)) this._mats.set(key, make()); return this._mats.get(key); }
  _texMat(name, colour, opts = {}) {
    return this._mat(`t:${name}:${colour}:${JSON.stringify(opts)}`, () => {
      const t = name && this.tex[name];
      return new T.MeshStandardMaterial({ map: t || null, color: t ? 0xffffff : new T.Color(colour || "#cccccc"), roughness: 0.85, metalness: 0, ...opts });
    });
  }
  _colMat(colour, opts = {}) { return this._mat(`c:${colour}:${JSON.stringify(opts)}`, () => new T.MeshStandardMaterial({ color: new T.Color(colour), roughness: 0.85, ...opts })); }

  _placement(fi) {
    const floors = this.b.floors(), upm = this.b.upm(), f = floors[fi];
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const rm of f.rooms) for (const r of rects(rm)) { bx0 = Math.min(bx0, r.x); by0 = Math.min(by0, r.y); bx1 = Math.max(bx1, r.x + r.w); by1 = Math.max(by1, r.y + r.h); }
    const p = f.place3d;
    // place3d: where this floor sits over the ground floor (the 2D sketches of each floor are drawn independently)
    const sx = p ? p.w / (bx1 - bx0) : 1, sy = p ? p.h / (by1 - by0) : 1;
    const ox = p ? p.x - bx0 * sx : 0, oy = p ? p.y - by0 * sy : 0;
    return { elev: fi * FLOOR_H, X: x => (ox + x * sx) / upm, Z: y => (oy + y * sy) / upm };
  }

  rebuild() {
    if (this._disposed) return;
    if (this.root) { this.scene.remove(this.root); this.root.traverse(o => { o.geometry?.dispose(); if (o.isCSS2DObject) o.element.remove(); }); }
    this.root = new T.Group(); this.scene.add(this.root);
    this._live = []; this._clickables = []; this._floorMeshes = []; this._cutaway = []; this._walls2d = [];
    this._floorGroups = []; this._roofGroups = []; this._ceilGroups = [];
    const floors = this.b.floors(); if (!floors.length) return;
    const look = this.assets?.rooms || {};

    // house footprint per floor (indoor rooms only), for roofs and the camera
    const fp = [];
    floors.forEach((f, fi) => {
      const P = this._placement(fi);
      const rooms = f.rooms.map(rm => ({
        rm, outdoor: OUTDOOR.test(rm.name || "") || OUTDOOR.test(rm.area_id || ""),
        rs: rects(rm).map(r => ({ x0: P.X(r.x), z0: P.Z(r.y), x1: P.X(r.x + r.w), z1: P.Z(r.y + r.h) })),
        look: look[rm.area_id] || {}, P,
      }));
      fp.push(rooms);
    });
    this._rooms = fp;
    let hx0 = Infinity, hz0 = Infinity, hx1 = -Infinity, hz1 = -Infinity;
    for (const rooms of fp) for (const R of rooms) if (!R.outdoor) for (const r of R.rs) { hx0 = Math.min(hx0, r.x0); hz0 = Math.min(hz0, r.z0); hx1 = Math.max(hx1, r.x1); hz1 = Math.max(hz1, r.z1); }
    this._house = { x0: hx0, z0: hz0, x1: hx1, z1: hz1 };

    this._ground(fp);
    fp.forEach((rooms, fi) => this._buildFloor(fi, rooms, fp));
    this._buildRoof(fp);
    this._buildLive(fp);
    this._applyVisibility();
    this._frameCamera(false);
    this.update();
  }

  _ground(fp) {
    const { x0, z0, x1, z1 } = this._house; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const g = new T.Mesh(new T.PlaneGeometry(120, 120), this._colMat(this.b.colors().bg === "#060608" ? "#2c3326" : "#9aa58c", { roughness: 1 }));
    g.rotation.x = -Math.PI / 2; g.position.set(cx, -0.03, cz); this.root.add(g);
    // front garden gravel and the driveway, out to the pavement
    const bld = new Builder();
    const garage = fp[0]?.find(R => /garage/i.test(R.rm.area_id || R.rm.name || ""));
    const gx0 = garage ? Math.min(...garage.rs.map(r => r.x0)) : x1;
    const gx1 = garage ? Math.max(...garage.rs.map(r => r.x1)) : x1;
    hFace(bld, this._texMat("gravel", "#b8a98a"), x0, z1, gx0, z1 + 5, -0.01, true, 2);
    hFace(bld, this._colMat("#55585b", { roughness: 0.95 }), gx0, z1, gx1 + 0.5, z1 + 5, -0.01, true, 3);
    hFace(bld, this._colMat("#8d8f8f", { roughness: 0.95 }), x0 - 4, z1 + 5, gx1 + 4, z1 + 7, -0.01, true, 3);
    for (const m of bld.meshes()) this.root.add(m);
  }

  _buildFloor(fi, rooms, fp) {
    const grp = new T.Group(); this.root.add(grp); this._floorGroups[fi] = grp;
    const ceil = new T.Group(); grp.add(ceil); this._ceilGroups[fi] = ceil;
    const roofG = new T.Group(); this.root.add(roofG); this._roofGroups[fi] = roofG;
    const y0 = fi * FLOOR_H, bld = new Builder(), ceilB = new Builder(), roofB = new Builder();
    const front = this._house.z1;

    // floors and ceilings
    for (const R of rooms) {
      const L = R.look;
      const fm = R.outdoor ? this._texMat("grass", "#6f8f4a", { roughness: 1 })
        : (L.floor && L.floor.startsWith("#")) ? this._colMat(L.floor) : this._texMat(L.floor || "floor_pine", "#b88b55");
      for (const r of R.rs) {
        const fb = new Builder(); hFace(fb, fm, r.x0, r.z0, r.x1, r.z1, y0 + (R.outdoor ? 0 : 0.02), true, R.outdoor ? 2.5 : 1.4);
        for (const m of fb.meshes()) { m.userData.room = R; grp.add(m); this._floorMeshes.push(m); }
        if (!R.outdoor) {
          hFace(ceilB, this._colMat("#f4f1ea"), r.x0, r.z0, r.x1, r.z1, y0 + WALL_H, false, 2);
          if (fi > 0) { // slab edge under an upper floor
            hFace(bld, this._colMat("#d9d4c9"), r.x0, r.z0, r.x1, r.z1, y0 - 0.01, false, 2);
          }
        }
      }
    }

    // walls
    const edges = [];
    rooms.forEach((R, ri) => {
      for (const r of R.rs) {
        edges.push({ ri, axis: "x", c: r.z0, n: -1, a: r.x0, b: r.x1 }, { ri, axis: "x", c: r.z1, n: 1, a: r.x0, b: r.x1 },
          { ri, axis: "z", c: r.x0, n: -1, a: r.z0, b: r.z1 }, { ri, axis: "z", c: r.x1, n: 1, a: r.z0, b: r.z1 });
      }
    });
    const opp = (e, o) => o.axis === e.axis && o.n === -e.n && Math.abs(o.c - e.c) < TOL;
    const doors = new Map(), pieces = [];
    for (const e of edges) {
      const R = rooms[e.ri];
      let ivs = [[e.a, e.b]];
      // seams between a room's own rects are not walls
      for (const o of edges) if (o !== e && o.ri === e.ri && opp(e, o)) ivs = subtractIv(ivs, Math.max(e.a, o.a), Math.min(e.b, o.b));
      // shared with other rooms
      const shared = [];
      for (const o of edges) {
        if (o.ri === e.ri || !opp(e, o)) continue;
        const a = Math.max(e.a, o.a), b = Math.min(e.b, o.b);
        if (b - a < 0.05) continue;
        const S = rooms[o.ri];
        if (S.outdoor !== R.outdoor) continue; // house wall against the garden is an outside wall
        for (const [x, y] of ivs) { const p = Math.max(a, x), q = Math.min(b, y); if (q - p > 0.05) shared.push({ a: p, b: q, other: o.ri }); }
      }
      let outside = ivs;
      for (const s of shared) outside = subtractIv(outside, s.a, s.b);
      pieces.push({ e, R, shared, outside });
      if (!R.outdoor) for (const [a, b] of outside) if (!R._fw || b - a > R._fw.len) R._fw = { len: b - a, e, a };
    }
    for (const { e, R, shared, outside } of pieces) {
      if (R.outdoor) { // garden: fence round the open sides
        for (const [a, b] of outside) {
          if (this._touchesHouse(e, a, b, fp[fi])) continue;
          const fb = new Builder(), fm = this._texMat("fence", "#6b6560", { side: T.DoubleSide });
          wallFace(fb, fm, e, a, b, y0, y0 + 1.8, [], 0, 1.8);
          for (const m of fb.meshes()) grp.add(m);
        }
        continue;
      }
      const wallMat = this._colMat(R.look.wall || "#e8e2d6");
      const feature = R.look.feature ? this._texMat(R.look.feature, "#888") : null;
      const conserv = /conservator/i.test(R.rm.area_id || R.rm.name || "");
      const garage = /garage/i.test(R.rm.area_id || R.rm.name || "");
      // inner partitions, with one doorway per pair of rooms
      for (const s of shared) {
        const key = [Math.min(e.ri, s.other), Math.max(e.ri, s.other), e.axis, Math.round(e.c * 10)].join(":");
        let d = doors.get(key);
        if (!d) {
          const S = rooms[s.other], wide = conserv || /conservator/i.test(S.rm.area_id || S.rm.name || "");
          const len = s.b - s.a, w = wide ? Math.min(len * 0.6, 2.4) : Math.min(DOOR_W, len - 0.2);
          d = w > 0.5 ? { a: (s.a + s.b) / 2 - w / 2, b: (s.a + s.b) / 2 + w / 2, bot: 0, top: wide ? 2.1 : DOOR_H } : null;
          doors.set(key, d || "none");
        }
        const ops = d && d !== "none" ? [{ ...d, bot: y0 + d.bot, top: y0 + d.top }] : [];
        wallFace(bld, wallMat, { ...e, n: -e.n }, s.a, s.b, y0, y0 + WALL_H, ops, WALL_T / 2, 2.4);
        cap(bld, this._colMat("#cfc8bb"), e, s.a, s.b, y0 + WALL_H, -WALL_T / 2, 0);
        this._wall2d(fi, e, s.a, s.b, ops.map(o => ({ a: o.a, b: o.b })));
      }
      // outside walls: inner face in the room's colour, outer face rendered, with windows and doors
      for (const [a, b] of outside) {
        const len = b - a, ops = [];
        const facingFront = e.axis === "x" && e.n === 1 && Math.abs(e.c - front) < 0.6;
        if (conserv) {
          // low brick wall and glass above
          const gb = new Builder();
          wallFace(gb, this._texMat("brick", "#7a4a3a"), e, a, b, y0, y0 + 0.6, [], WALL_T / 2, 0.9);
          for (const m of gb.meshes()) this._addCutaway(grp, m, e, fi);
          this._glass(grp, e, a, b, y0 + 0.6, y0 + 2.3, fi);
          this._wall2d(fi, e, a, b, []);
          continue;
        }
        if (garage && facingFront) ops.push({ a: a + 0.2, b: b - 0.2, bot: y0, top: y0 + 2.1, garage: true });
        else if (fi === 0 && facingFront && /hall/i.test(R.rm.area_id || R.rm.name || "") && len > 1.1) {
          const m = (a + b) / 2; ops.push({ a: m - 0.45, b: m + 0.45, bot: y0, top: y0 + DOOR_H, frontDoor: true });
        } else if (!garage && len >= 1.2) {
          const win = this._windowAt(R, e, a, b);
          const w = Math.min(1.6, len * 0.55), m = win ?? (a + b) / 2, wa = Math.max(a + 0.15, m - w / 2), wb = Math.min(b - 0.15, wa + w);
          ops.push({ a: wa, b: wb, bot: y0 + WIN_SILL, top: y0 + WIN_HEAD, window: true });
        }
        const inMat = feature && R._fw.e === e && R._fw.a === a ? feature : wallMat;
        wallFace(bld, inMat, { ...e, n: -e.n }, a, b, y0, y0 + WALL_H, ops, WALL_T / 2, inMat === feature ? 1.2 : 2.4);
        const ob = new Builder();
        wallFace(ob, this._texMat("render", "#cbbfa9"), e, a, b, y0, y0 + WALL_H + (fi < this._topFloor(fp) && this._covered(fi, R, fp) ? FLOOR_H - WALL_H : 0.12), ops, WALL_T / 2, 0.6);
        for (const m of ob.meshes()) this._addCutaway(grp, m, e, fi);
        cap(bld, this._colMat("#cfc8bb"), e, a, b, y0 + WALL_H, -WALL_T / 2, WALL_T / 2);
        for (const o of ops) this._opening(grp, e, o, fi);
        this._wall2d(fi, e, a, b, ops.filter(o => o.frontDoor || o.garage).map(o => ({ a: o.a, b: o.b })));
      }
    }
    // flat roofs over rooms with nothing above
    for (const R of rooms) {
      if (R.outdoor || /conservator/i.test(R.rm.area_id || R.rm.name || "")) continue;
      if (fi < fp.length - 1 && this._covered(fi, R, fp)) continue;
      if (fi === fp.length - 1) continue; // the top floor gets the main roof
      for (const r of R.rs) {
        hFace(roofB, this._texMat("roof", "#4d4346"), r.x0 - 0.15, r.z0 - 0.15, r.x1 + 0.15, r.z1 + 0.15, y0 + WALL_H + 0.12, true, 1.2);
        hFace(roofB, this._colMat("#e9e6df"), r.x0 - 0.15, r.z0 - 0.15, r.x1 + 0.15, r.z1 + 0.15, y0 + WALL_H + 0.11, false, 2);
      }
    }
    // conservatory glass roof
    for (const R of rooms) if (/conservator/i.test(R.rm.area_id || R.rm.name || "")) for (const r of R.rs) {
      const m = new T.Mesh(new T.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), this._glassMat());
      m.rotation.x = -Math.PI / 2; m.position.set((r.x0 + r.x1) / 2, y0 + 2.35, (r.z0 + r.z1) / 2); roofG.add(m);
    }
    for (const m of bld.meshes()) grp.add(m);
    for (const m of ceilB.meshes()) ceil.add(m);
    for (const m of roofB.meshes()) roofG.add(m);
    if (fi === 0) this._stairs(grp, rooms);
  }

  _topFloor(fp) { return fp.length - 1; }
  /** is a ground-floor room under the floor above? */
  _covered(fi, R, fp) {
    const up = fp[fi + 1]; if (!up) return false;
    return R.rs.some(r => { const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2; return up.some(U => !U.outdoor && U.rs.some(u => cx > u.x0 - 0.1 && cx < u.x1 + 0.1 && cz > u.z0 - 0.1 && cz < u.z1 + 0.1)); });
  }
  _touchesHouse(e, a, b, rooms) {
    return rooms.some(R => !R.outdoor && R.rs.some(r => {
      const es = e.axis === "x" ? [[r.z0, r.x0, r.x1], [r.z1, r.x0, r.x1]] : [[r.x0, r.z0, r.z1], [r.x1, r.z0, r.z1]];
      return es.some(([c, p, q]) => Math.abs(c - e.c) < TOL && Math.min(b, q) - Math.max(a, p) > 0.3);
    }));
  }
  _windowAt(R, e, a, b) {
    const bnd = bounds(R.rm), P = R.P;
    for (const el of R.rm.windows || []) {
      const x = P.X(bnd.x + el.x * bnd.w), z = P.Z(bnd.y + el.y * bnd.h);
      const along = e.axis === "x" ? x : z, across = e.axis === "x" ? z : x;
      if (Math.abs(across - e.c) < 0.5 && along > a && along < b) return along;
    }
    return null;
  }
  _wall2d(fi, e, a, b, gaps) {
    let ivs = [[a, b]]; for (const g of gaps) ivs = subtractIv(ivs, g.a, g.b);
    for (const [p, q] of ivs) this._walls2d.push(e.axis === "x" ? { fi, x0: p, z0: e.c, x1: q, z1: e.c } : { fi, x0: e.c, z0: p, x1: e.c, z1: q });
  }
  _addCutaway(grp, m, e, fi) {
    m.userData.cut = { n: e.axis === "x" ? new T.Vector3(0, 0, e.n) : new T.Vector3(e.n, 0, 0), fi };
    grp.add(m); this._cutaway.push(m);
  }
  _glassMat() { return this._mat("glass", () => new T.MeshStandardMaterial({ color: 0xbfd8ea, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.1, side: T.DoubleSide, depthWrite: false })); }
  _glass(grp, e, a, b, y0, y1, fi) {
    const gb = new Builder(); wallFace(gb, this._glassMat(), e, a, b, y0, y1, [], WALL_T / 2, 2);
    const fb = new Builder(), frame = this._colMat("#f6f6f4");
    // white uPVC frame: posts every ~0.7 m
    const n = Math.max(1, Math.round((b - a) / 0.7));
    for (let i = 0; i <= n; i++) { const s = a + (b - a) * i / n; wallFace(fb, frame, e, s - 0.03, s + 0.03, y0, y1, [], WALL_T / 2 + 0.01, 1); }
    wallFace(fb, frame, e, a, b, y1 - 0.05, y1, [], WALL_T / 2 + 0.01, 1);
    for (const m of [...gb.meshes(), ...fb.meshes()]) { m.userData.cut = { n: e.axis === "x" ? new T.Vector3(0, 0, e.n) : new T.Vector3(e.n, 0, 0), fi, glass: true }; grp.add(m); }
  }
  _opening(grp, e, o, fi) {
    const mid = (o.a + o.b) / 2, w = o.b - o.a, h = o.top - o.bot;
    const nrm = e.axis === "x" ? new T.Vector3(0, 0, e.n) : new T.Vector3(e.n, 0, 0);
    const pos = e.axis === "x" ? new T.Vector3(mid, o.bot + h / 2, e.c) : new T.Vector3(e.c, o.bot + h / 2, mid);
    const rotY = e.axis === "x" ? (e.n > 0 ? 0 : Math.PI) : (e.n > 0 ? Math.PI / 2 : -Math.PI / 2);
    let mat;
    if (o.garage) mat = this._texMat("garage_door", "#eeeeee", { side: T.DoubleSide });
    else if (o.frontDoor) mat = this._colMat("#f7f7f5", { roughness: 0.5, side: T.DoubleSide });
    if (mat) {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), mat); m.position.copy(pos).addScaledVector(nrm, -0.02); m.rotation.y = rotY;
      m.userData.cut = { n: nrm, fi }; grp.add(m); this._cutaway.push(m);
      if (o.frontDoor) { // glazing strips like the real door
        for (const dx of [-0.12, 0.12]) { const g = new T.Mesh(new T.PlaneGeometry(0.07, 0.75), this._colMat("#2c3138", { roughness: 0.2, side: T.DoubleSide })); g.position.copy(pos).addScaledVector(nrm, -0.01); g.position.y += 0.45; g.rotation.y = rotY; g.translateX(dx); g.userData.cut = { n: nrm, fi }; grp.add(g); this._cutaway.push(g); }
      }
      return;
    }
    // window: glass + white frame
    const g = new T.Mesh(new T.PlaneGeometry(w, h), this._glassMat()); g.position.copy(pos); g.rotation.y = rotY; grp.add(g);
    const fr = this._colMat("#f6f6f4");
    const bar = (bw, bh, dx, dy) => { const m = new T.Mesh(new T.BoxGeometry(bw, bh, WALL_T + 0.04), fr); m.position.copy(pos); m.rotation.y = rotY; m.translateX(dx); m.position.y += dy; grp.add(m); };
    bar(w, 0.06, 0, h / 2 - 0.03); bar(w, 0.08, 0, -h / 2 + 0.04); bar(0.06, h, -w / 2 + 0.03, 0); bar(0.06, h, w / 2 - 0.03, 0); bar(0.05, h, 0, 0);
    o.mesh = g;
  }

  _stairs(grp, rooms) {
    const H = rooms.find(R => /hall/i.test(R.rm.area_id || R.rm.name || "") && !R.outdoor); if (!H) return;
    const r = H.rs.reduce((p, q) => ((q.x1 - q.x0) * (q.z1 - q.z0) > (p.x1 - p.x0) * (p.z1 - p.z0) ? q : p));
    const steps = 13, rise = FLOOR_H / steps, run = Math.min(0.24, (r.z1 - r.z0 - 0.4) / steps), w = 0.85;
    const mat = this._texMat("floor_pine", "#b88b55"), side = this._colMat("#f2f0ea");
    // straight flight up the side wall, climbing towards the back of the house
    for (let i = 0; i < steps; i++) {
      const m = new T.Mesh(new T.BoxGeometry(w, rise * (i + 1), run), [side, side, mat, side, side, side]);
      m.position.set(r.x0 + w / 2 + 0.05, rise * (i + 1) / 2, r.z1 - 0.2 - run * (i + 0.5)); grp.add(m);
    }
  }

  _buildRoof(fp) {
    const top = fp.length - 1, rooms = fp[top].filter(R => !R.outdoor); if (!rooms.length) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const R of rooms) for (const r of R.rs) { x0 = Math.min(x0, r.x0); z0 = Math.min(z0, r.z0); x1 = Math.max(x1, r.x1); z1 = Math.max(z1, r.z1); }
    const o = 0.35; x0 -= o; z0 -= o; x1 += o; z1 += o;
    const y = top * FLOOR_H + WALL_H + 0.12, h = 2.6, w = x1 - x0, d = z1 - z0;
    // hipped roof, ridge along the longer side
    const alongX = w >= d, half = (alongX ? d : w) / 2;
    const r0 = alongX ? new T.Vector3(x0 + half, y + h, (z0 + z1) / 2) : new T.Vector3((x0 + x1) / 2, y + h, z0 + half);
    const r1 = alongX ? new T.Vector3(x1 - half, y + h, (z0 + z1) / 2) : new T.Vector3((x0 + x1) / 2, y + h, z1 - half);
    const A = new T.Vector3(x0, y, z0), B = new T.Vector3(x1, y, z0), Cc = new T.Vector3(x1, y, z1), D = new T.Vector3(x0, y, z1);
    const faces = alongX ? [[D, Cc, r1, r0], [B, A, r0, r1], [A, D, r0], [Cc, B, r1]] : [[A, D, r1, r0], [Cc, B, r0, r1], [B, A, r0], [D, Cc, r1]];
    const pos = [], uv = [];
    for (const f of faces) {
      const tri = f.length === 3 ? [f] : [[f[0], f[1], f[2]], [f[0], f[2], f[3]]];
      const ax = new T.Vector3().subVectors(f[1], f[0]).normalize(), up = new T.Vector3().crossVectors(new T.Vector3().subVectors(f[1], f[0]), new T.Vector3().subVectors(f[2], f[0])).normalize();
      const sl = new T.Vector3().crossVectors(up, ax).normalize();
      for (const t of tri) for (const p of t) { pos.push(p.x, p.y, p.z); const q = new T.Vector3().subVectors(p, f[0]); uv.push(q.dot(ax) / 1.4, q.dot(sl) / 1.4); }
    }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const roof = new T.Mesh(geo, this._texMat("roof", "#4d4346", { side: T.DoubleSide }));
    this._roofGroups[top].add(roof);
    // chimney
    const ch = new T.Mesh(new T.BoxGeometry(0.55, 1.3, 0.75), this._texMat("render", "#cbbfa9")); ch.position.set(x0 + 0.9, y + h - 0.1, (z0 + z1) / 2); this._roofGroups[top].add(ch);
    // solar array on the front slope, right-hand side as seen from the street
    const slope = Math.atan2(h, half), panels = new T.Group();
    const pm = this._mat("pv", () => new T.MeshStandardMaterial({ color: 0x1d2b4a, roughness: 0.25, metalness: 0.4, emissive: 0x2a5bd7, emissiveIntensity: 0 }));
    const len = Math.hypot(h, half), pw = 1.0, pl = 1.65;
    const xr = alongX ? x1 - half : x1 - 0.6; // stay inside the hip
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const t = (0.12 * len + (j + 0.5) * (pl + 0.05)) / len; // fraction up the slope
      const p = new T.Mesh(new T.BoxGeometry(pw, 0.04, pl), pm);
      p.position.set(xr - 0.2 - (i + 0.5) * (pw + 0.05), y + t * h + 0.06, z1 - t * half);
      p.rotation.x = slope; panels.add(p);
    }
    this._roofGroups[top].add(panels); this._pv = { mat: pm, group: panels };
    this._roofTop = new T.Vector3((x0 + x1) / 2, y + h, (z0 + z1) / 2);
  }

  /* ── live entities ──────────────────────────────────────── */
  _buildLive(fp) {
    const hass = this.b.hass();
    fp.forEach((rooms, fi) => {
      const grp = this._floorGroups[fi], y0 = fi * FLOOR_H;
      for (const R of rooms) {
        const bnd = bounds(R.rm), P = R.P;
        const at = (el, h) => new T.Vector3(P.X(bnd.x + el.x * bnd.w), y0 + h, P.Z(bnd.y + el.y * bnd.h));
        // room label (name + sensor values)
        const cx = R.rs.reduce((s, r) => s + (r.x0 + r.x1) / 2 * (r.x1 - r.x0) * (r.z1 - r.z0), 0) / R.rs.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
        const cz = R.rs.reduce((s, r) => s + (r.z0 + r.z1) / 2 * (r.x1 - r.x0) * (r.z1 - r.z0), 0) / R.rs.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
        const lab = this._label("h3-lbl room", R.rm.name || "");
        lab.position.set(cx, y0 + (R.outdoor ? 0.4 : 1.9), cz); grp.add(lab);
        this._live.push({ kind: "room", R, lab, fi });
        // heat overlay on the floor
        const tint = new T.Group();
        for (const r of R.rs) {
          const m = new T.Mesh(new T.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), new T.MeshBasicMaterial({ transparent: true, opacity: 0.32, depthWrite: false, color: 0xffffff }));
          m.rotation.x = -Math.PI / 2; m.position.set((r.x0 + r.x1) / 2, y0 + 0.04, (r.z0 + r.z1) / 2); tint.add(m);
        }
        grp.add(tint); this._live.push({ kind: "tint", R, obj: tint, fi });

        for (const el of R.rm.lights || []) {
          const ceilingLight = /ceiling|pendant|_light$|downlight|spot/i.test(el.entity_id);
          const h = ceilingLight ? WALL_H - 0.35 : 1.25, p = at(el, h);
          const g = new T.Group(); g.position.copy(p);
          if (ceilingLight) {
            const cord = new T.Mesh(new T.CylinderGeometry(0.01, 0.01, 0.3), this._colMat("#ddd")); cord.position.y = 0.2; g.add(cord);
          } else {
            const pole = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, h), this._colMat("#333")); pole.position.y = -h / 2; g.add(pole);
            const shade = new T.Mesh(new T.CylinderGeometry(0.12, 0.2, 0.25, 20, 1, true), new T.MeshStandardMaterial({ color: 0xf1e7d0, side: T.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0 }));
            shade.position.y = 0.1; g.add(shade); g.userData.shade = shade;
          }
          const bulb = new T.Mesh(new T.SphereGeometry(ceilingLight ? 0.09 : 0.07, 16, 12), new T.MeshBasicMaterial({ color: 0xbdbdbd }));
          g.add(bulb);
          const light = new T.PointLight(0xffd9a0, 0, 7, 1.6); light.position.y = -0.05; g.add(light);
          const hit = new T.Mesh(new T.SphereGeometry(0.28, 8, 6), new T.MeshBasicMaterial({ visible: false })); g.add(hit);
          hit.userData.entity = { eid: el.entity_id, el, kind: "light" }; this._clickables.push(hit);
          grp.add(g); this._live.push({ kind: "light", el, g, bulb, light, fi });
        }
        for (const el of R.rm.plugs || []) {
          const p = at(el, 0.25), g = new T.Group(); g.position.copy(p);
          const body = new T.Mesh(new T.BoxGeometry(0.12, 0.12, 0.08), new T.MeshStandardMaterial({ color: 0xf5f5f5, emissive: 0x26c6da, emissiveIntensity: 0 }));
          g.add(body); const hit = new T.Mesh(new T.SphereGeometry(0.25, 8, 6), new T.MeshBasicMaterial({ visible: false })); g.add(hit);
          hit.userData.entity = { eid: el.entity_id, el, kind: "plug" }; this._clickables.push(hit);
          grp.add(g); this._live.push({ kind: "plug", el, g, body, fi });
        }
        for (const el of R.rm.climate || []) {
          const p = at(el, 0.45), g = new T.Group(); g.position.copy(p);
          const rad = new T.Mesh(new T.BoxGeometry(0.7, 0.5, 0.07), new T.MeshStandardMaterial({ color: 0xf2f2f2, emissive: 0xff4a1c, emissiveIntensity: 0 }));
          g.add(rad); const lab = this._label("h3-lbl", ""); lab.position.y = 0.5; g.add(lab);
          grp.add(g); this._live.push({ kind: "climate", el, g, rad, lab, fi });
        }
        for (const el of R.rm.windows || []) {
          const lab = this._label("h3-lbl", "Open"); lab.position.copy(at(el, 1.5)); grp.add(lab);
          this._live.push({ kind: "window", el, lab, fi });
        }
        for (const el of R.rm.sensors?.occupancy || []) {
          const fig = this._figure(); fig.position.copy(at(el, 0)); grp.add(fig);
          this._live.push({ kind: "presence", el, fig, fi });
        }
        if ((R.rm.radar || []).length) this._live.push({ kind: "radar", R, figs: [], grp, fi });
      }
    });
    if (this._roofTop) { const lab = this._label("h3-lbl", ""); lab.position.copy(this._roofTop).add(new T.Vector3(0, 0.8, 0)); this._roofGroups[fp.length - 1].add(lab); this._live.push({ kind: "solar", lab }); }
  }
  _figure() {
    const g = new T.Group(), m = this._mat("person", () => new T.MeshStandardMaterial({ color: 0x4caf50, emissive: 0x2e7d32, emissiveIntensity: 0.5, roughness: 0.6 }));
    const body = new T.Mesh(new T.CapsuleGeometry(0.17, 0.75, 6, 12), m); body.position.y = 0.6; g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(0.13, 16, 12), m); head.position.y = 1.32; g.add(head);
    return g;
  }
  _label(cls, text) {
    const d = document.createElement("div"); d.className = cls; d.textContent = text;
    return new T.CSS2DObject(d);
  }

  /** read Home Assistant states into the scene */
  update() {
    if (!this.root) return;
    const hass = this.b.hass(), st = hass.states, L = this.b.layers();
    const heat = L.temperature ? "temperature" : L.humidity ? "humidity" : L.air_quality ? "air_quality" : null;
    const avg = (R, type) => {
      const vs = (R.rm.sensors?.[type] || []).map(el => { const eid = type === "air_quality" ? this.b.resolveAq(el) : el.entity_id; return parseFloat(st[eid]?.state); }).filter(v => !isNaN(v));
      return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
    };
    let anyOn = 0;
    for (const it of this._live) {
      if (it.kind === "room") {
        const parts = [`<div>${esc(it.R.rm.name || "")}</div>`];
        const t = avg(it.R, "temperature"), h = avg(it.R, "humidity"), aq = heat === "air_quality" ? avg(it.R, "air_quality") : null;
        const vals = [];
        if (L.temperature && t != null) vals.push(`${t.toFixed(1)}°`);
        if (L.humidity && h != null) vals.push(`${Math.round(h)}%`);
        if (aq != null) vals.push(`${aq.toFixed(aq < 10 ? 1 : 0)} ${this.b.aqUnit()}`);
        if (vals.length) parts.push(`<div class="v" style="text-transform:none;letter-spacing:0;font-size:13px">${vals.join(" · ")}</div>`);
        it.lab.element.innerHTML = parts.join("");
      } else if (it.kind === "tint") {
        const v = heat ? avg(it.R, heat) : null;
        it.obj.visible = v != null;
        if (v != null) { const [r, g, b] = this.b.heat(heat, v); it.obj.children.forEach(m => m.material.color.setRGB(r / 255, g / 255, b / 255, T.SRGBColorSpace)); }
      } else if (it.kind === "light") {
        const s = st[it.el.entity_id], on = s?.state === "on";
        it.g.visible = L.lights;
        const bri = (s?.attributes?.brightness ?? 255) / 255, rgb = s?.attributes?.rgb_color || [255, 214, 160];
        const col = new T.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, T.SRGBColorSpace);
        it.light.color.copy(col); it.light.intensity = on && L.lights ? 1.5 + 5 * bri : 0;
        it.bulb.material.color.copy(on ? col : new T.Color(s ? 0xbdbdbd : 0xff3b30));
        if (it.g.userData.shade) it.g.userData.shade.material.emissiveIntensity = on ? 0.9 * bri : 0;
        if (on) anyOn++;
      } else if (it.kind === "plug") {
        const s = st[it.el.entity_id]; it.g.visible = L.plugs;
        it.body.material.emissiveIntensity = s?.state === "on" ? 1.2 : 0;
        it.body.material.color.set(s ? 0xf5f5f5 : 0xff3b30);
      } else if (it.kind === "climate") {
        const s = st[it.el.entity_id]; it.g.visible = true;
        const target = s?.attributes?.temperature, cur = s?.attributes?.current_temperature;
        const active = s?.state === "heat" && target > (cur || 0);
        it.rad.material.emissiveIntensity = active ? 0.8 : 0;
        it.lab.visible = L.heating && target != null;
        it.lab.element.innerHTML = `<span class="v" style="color:${active ? "#E04525" : "inherit"}">${cur != null ? `${cur}→${target}°` : `→${target}°`}</span>`;
      } else if (it.kind === "window") {
        const open = st[it.el.entity_id]?.state === "on";
        it.lab.visible = L.windows && open;
        it.lab.element.style.color = "#E04525";
      } else if (it.kind === "presence") {
        const s = st[it.el.entity_id]; it.fig.visible = L.occupancy && (s?.state === "on" || parseFloat(s?.state) > 0);
      } else if (it.kind === "radar") {
        const pts = []; if (L.occupancy) this.b.radar(it.R.rm, (x, y) => pts.push([it.R.P.X(x), it.R.P.Z(y)]));
        while (it.figs.length < pts.length) { const f = this._figure(); it.grp.add(f); it.figs.push(f); }
        it.figs.forEach((f, i) => { f.visible = i < pts.length; if (f.visible) f.position.set(pts[i][0], it.fi * FLOOR_H, pts[i][1]); });
      } else if (it.kind === "solar") {
        const v = this.b.solar(); const live = v.pv != null && v.pv > 0.01;
        if (this._pv) { this._pv.mat.emissiveIntensity = live ? Math.min(0.9, 0.15 + v.pv / 4) : 0; this._pv.group.visible = L.solar; }
        it.lab.visible = L.solar && this.roof;
        it.lab.element.textContent = v.pv == null ? "Solar –" : `Solar ${v.pv.toFixed(2)} kW`;
      }
    }
    // daylight follows the sun; at night the house is lit by its own lamps
    const elev = parseFloat(st["sun.sun"]?.attributes?.elevation);
    const day = isNaN(elev) ? 1 : Math.max(0, Math.min(1, (elev + 4) / 20));
    this.hemi.intensity = 0.9 + 0.6 * day; this.sun.intensity = 0.35 + 1.5 * day;
    this.hemi.color.setHSL(0.6, 0.4, 0.55 + 0.35 * day);
    const C = this.b.colors();
    this.scene.background = new T.Color(day > 0.3 ? (C.bg === "#060608" ? "#1b2230" : "#cfd9e6") : (C.bg === "#060608" ? "#07090d" : "#2a3242"));
    this._dirty = true;
  }

  /* ── visibility: floor cutaway, roof, walk mode ─────────── */
  setFloor(i) { this.floorIdx = i; this._applyVisibility(); this._frameCamera(true); if (this.mode === "walk") this._enterWalk(); }
  setLayers() { this.update(); }
  _applyVisibility() {
    if (!this._floorGroups) return;
    const walk = this.mode === "walk", top = this._floorGroups.length - 1;
    const show = walk ? top : (this.roof ? top : this.floorIdx);
    this._floorGroups.forEach((g, i) => { g.visible = i <= show; });
    this._ceilGroups.forEach((g, i) => { g.visible = walk; });
    this._roofGroups.forEach((g, i) => { g.visible = walk || this.roof || i < this.floorIdx; });
    this.ui.walk.classList.toggle("on", walk); this.ui.roof.classList.toggle("on", this.roof);
    this._dirty = true;
  }
  /** hide the outside face of walls between the camera and the room, Sims style */
  _cut() {
    const walk = this.mode === "walk", cam = this.camera.position;
    for (const it of this._live) if (it.kind === "room") {
      // walking: only the room you are standing in is named
      it.lab.visible = walk ? it.fi === this.floorIdx && it.R.rs.some(r => cam.x > r.x0 && cam.x < r.x1 && cam.z > r.z0 && cam.z < r.z1) : !this.roof && it.fi === this.floorIdx;
    }
    for (const m of this._cutaway) {
      const c = m.userData.cut;
      if (walk || this.roof || c.fi < this.floorIdx) { m.visible = true; continue; }
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const to = new T.Vector3().subVectors(cam, m.geometry.boundingSphere.center);
      m.visible = to.dot(c.n) < 0;
    }
  }
  _frameCamera(animate) {
    if (!this._house || this.mode === "walk") return;
    const { x0, z0, x1, z1 } = this._house, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, size = Math.max(x1 - x0, z1 - z0);
    const y = (this.roof ? 0 : this.floorIdx) * FLOOR_H;
    this.controls.target.set(cx, y, cz);
    if (!animate || !this._framed) this.camera.position.set(cx + size * 0.55, y + size * 1.15, cz + size * 1.05);
    this._framed = true; this.controls.update(); this._dirty = true;
  }

  setMode(m) {
    this.mode = m; this._hint();
    if (m === "walk") this._enterWalk();
    else { this.controls.enabled = true; this._framed = false; this._frameCamera(false); }
    this._applyVisibility();
  }
  _enterWalk(at) {
    this.controls.enabled = false;
    const rooms = this._rooms?.[this.floorIdx] || [];
    let p = at;
    if (!p) {
      const R = rooms.find(R => /hall/i.test(R.rm.area_id || R.rm.name || "") && !R.outdoor) || rooms.find(R => !R.outdoor);
      if (!R) return;
      const r = R.rs[0]; p = new T.Vector3((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
      this._yaw = 0; this._pitch = 0; // facing into the house from the front door
    } else if (this._yaw == null) { this._yaw = 0; this._pitch = 0; }
    this.camera.position.set(p.x, this.floorIdx * FLOOR_H + EYE, p.z);
    this._walkTo = null; this._applyLook(); this._dirty = true;
  }
  _applyLook() { this.camera.rotation.set(this._pitch, this._yaw, 0, "YXZ"); }
  _blocked(x0, z0, x1, z1) {
    const fi = this.floorIdx, rad = 0.22;
    for (const w of this._walls2d) {
      if (w.fi !== fi) continue;
      if (segDist(x1, z1, w.x0, w.z0, w.x1, w.z1) < rad) return true;
      if (segCross(x0, z0, x1, z1, w.x0, w.z0, w.x1, w.z1)) return true;
    }
    return false;
  }
  _move(dx, dz) {
    const p = this.camera.position;
    if (!this._blocked(p.x, p.z, p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; return true; }
    if (!this._blocked(p.x, p.z, p.x + dx, p.z)) { p.x += dx; return true; }
    if (!this._blocked(p.x, p.z, p.x, p.z + dz)) { p.z += dz; return true; }
    return false;
  }

  /* ── input ─────────────────────────────────────────────── */
  _bindInput() {
    const el = this.renderer.domElement;
    const ray = new T.Raycaster(), ndc = new T.Vector2();
    const pick = (e, list) => {
      const r = el.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      return ray.intersectObjects(list.filter(o => visibleChain(o)), false)[0];
    };
    let down = null;
    el.addEventListener("pointerdown", e => {
      down = { x: e.clientX, y: e.clientY, yaw: this._yaw, pitch: this._pitch, moved: false };
      if (this.mode === "walk") el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", e => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
      if (down && this.mode === "walk" && down.moved) {
        this._yaw = down.yaw + (e.clientX - down.x) * 0.005; this._pitch = Math.max(-1.2, Math.min(1.2, down.pitch + (e.clientY - down.y) * 0.004));
        this._applyLook(); this._dirty = true; return;
      }
      if (!down && e.pointerType === "mouse") {
        const h = pick(e, this._clickables);
        el.style.cursor = h ? "pointer" : (this.mode === "walk" ? "crosshair" : "grab");
        if (h && h.object.userData.entity.kind === "light") {
          const r = el.getBoundingClientRect(); this.b.popover(h.object.userData.entity.el, e.clientX - r.left, e.clientY - r.top);
        } else this.b.hidePopover(false);
      }
    });
    el.addEventListener("pointerup", e => {
      const d = down; down = null; if (!d || d.moved || e.button !== 0) return;
      const h = pick(e, this._clickables);
      if (h) { const { eid } = h.object.userData.entity; const dom = eid.split(".")[0]; if (dom === "light" || dom === "switch") this.b.hass().callService(dom, "toggle", { entity_id: eid }); return; }
      const f = pick(e, this._floorMeshes);
      if (!f) return;
      if (this.mode === "walk") { this._walkTo = f.point.clone(); return; }
      const R = f.object.userData.room;
      clearTimeout(this._clickT);
      this._clickT = setTimeout(() => this.openGallery(R.outdoor ? "garden" : R.rm.area_id, R.rm.name), 260);
    });
    el.addEventListener("dblclick", e => {
      clearTimeout(this._clickT);
      if (this.mode === "walk") return;
      const f = pick(e, this._floorMeshes); if (!f) return;
      const R = f.object.userData.room; if (R.outdoor) return;
      this.floorIdx = this._rooms.indexOf(this._rooms.find(rs => rs.includes(R)));
      this.mode = "walk"; this._hint(); this._yaw = Math.atan2(-(this.camera.position.x - f.point.x), -(this.camera.position.z - f.point.z)) + Math.PI; this._pitch = 0;
      this._enterWalk(f.point); this._applyVisibility(); this.b.floorChanged?.(this.floorIdx);
    });
    el.addEventListener("wheel", e => {
      if (this.mode !== "walk") return; e.preventDefault();
      const f = new T.Vector3(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
      this._move(f.x * -e.deltaY * 0.004, f.z * -e.deltaY * 0.004); this._dirty = true;
    }, { passive: false });
    this._onKey = e => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.type === "keydown" && e.key === "Escape") { if (this._gal) this.closeGallery(); else if (this.mode === "walk") this.setMode("orbit"); return; }
      if (this.mode !== "walk" || !this.host.isConnected || this.host.offsetParent === null) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        e.preventDefault(); if (e.type === "keydown") this._keys.add(k); else this._keys.delete(k);
      }
    };
    window.addEventListener("keydown", this._onKey); window.addEventListener("keyup", this._onKey);
    this._onBlur = () => this._keys.clear(); window.addEventListener("blur", this._onBlur);
  }

  _resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this._dirty = true;
  }

  _loop(now) {
    if (this._disposed) return;
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
    if (this.host.offsetParent === null || document.hidden) return;
    if (this.mode === "orbit") { if (this.controls.update()) this._dirty = true; }
    else {
      const k = this._keys, sp = 2.2 * dt;
      if (k.size) {
        let f = 0, s = 0, turn = 0;
        if (k.has("w") || k.has("arrowup")) f += 1; if (k.has("s") || k.has("arrowdown")) f -= 1;
        if (k.has("a")) s -= 1; if (k.has("d")) s += 1;
        if (k.has("arrowleft")) turn += 1; if (k.has("arrowright")) turn -= 1;
        if (turn) { this._yaw += turn * 1.8 * dt; this._applyLook(); }
        const fw = new T.Vector3(-Math.sin(this._yaw), 0, -Math.cos(this._yaw)), rt = new T.Vector3(Math.cos(this._yaw), 0, -Math.sin(this._yaw));
        this._move((fw.x * f + rt.x * s) * sp, (fw.z * f + rt.z * s) * sp); this._walkTo = null; this._dirty = true;
      } else if (this._walkTo) {
        const p = this.camera.position, dx = this._walkTo.x - p.x, dz = this._walkTo.z - p.z, d = Math.hypot(dx, dz);
        if (d < 0.1 || !this._move(dx / d * Math.min(d, sp * 1.4), dz / d * Math.min(d, sp * 1.4))) this._walkTo = null;
        this._dirty = true;
      }
    }
    if (!this._dirty) return;
    this._dirty = false; this._cut();
    this.renderer.render(this.scene, this.camera); this.labels.render(this.scene, this.camera);
  }

  dispose() {
    this._disposed = true; this._ro.disconnect();
    window.removeEventListener("keydown", this._onKey); window.removeEventListener("keyup", this._onKey); window.removeEventListener("blur", this._onBlur);
    this.controls.dispose(); this.renderer.dispose();
    for (const t of Object.values(this.tex)) t.dispose();
    for (const u of this.blobUrls) URL.revokeObjectURL(u);
    this.host.innerHTML = "";
  }
}

function rects(rm) { return rm.rects && rm.rects.length ? rm.rects : [{ x: rm.x, y: rm.y, w: rm.w, h: rm.h }]; }
function bounds(rm) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects(rm)) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function visibleChain(o) { for (let p = o.parent; p; p = p.parent) if (!p.visible) return false; return true; }
function segDist(px, pz, x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0, l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / l)) : 0;
  return Math.hypot(px - (x0 + t * dx), pz - (z0 + t * dz));
}
function segCross(ax, az, bx, bz, cx, cz, dx, dz) {
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(ax, az, bx, bz, cx, cz) !== o(ax, az, bx, bz, dx, dz) && o(cx, cz, dx, dz, ax, az) !== o(cx, cz, dx, dz, bx, bz);
}

/* exported for unit tests */
export const _geometry = { subtractIv, segCross, segDist };
