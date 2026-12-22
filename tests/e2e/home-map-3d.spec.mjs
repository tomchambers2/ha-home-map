import { test, expect } from "@playwright/test";

const open3d = async page => {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => window.__panel?.shadowRoot?.getElementById("v3d"));
  await page.evaluate(() => window.__panel.shadowRoot.getElementById("v3d").click());
  await page.waitForFunction(() => window.__panel._h3d?.root && Object.keys(window.__panel._h3d.tex).length > 0);
  return errors;
};
const h3 = (page, fn, arg) => page.evaluate(([f, a]) => new Function("h", "a", `return (${f})(h, a)`)(window.__panel._h3d, a), [fn.toString(), arg]);
/** screen position of a live object, for clicking it like a person would */
const screenOf = (page, eid) => h3(page, (h, eid) => {
  const it = h._live.find(i => i.el?.entity_id === eid); const v = it.g.getWorldPosition(it.g.position.clone().set(0, 0, 0)).project(h.camera);
  const r = h.renderer.domElement.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, eid);
const shadow = (page, sel, opts) => page.locator("home-map-panel").locator(sel, opts);

test("3D view renders the house with photo textures and room labels", async ({ page }) => {
  const errors = await open3d(page);
  await expect(shadow(page, "#h3d canvas").first()).toBeVisible();
  await expect(shadow(page, ".h3-lbl.room", { hasText: "Lounge" }).first()).toBeVisible();
  await expect(shadow(page, ".h3-lbl.room").filter({ hasText: "Lounge" })).toContainText("20.5°");
  expect(await h3(page, h => !!h.tex.floor_pine)).toBe(true);
  expect(errors).toEqual([]);
});

test("clicking a lamp in 3D toggles it, and the light follows its state", async ({ page }) => {
  await open3d(page);
  expect(await h3(page, h => h._live.find(i => i.el?.entity_id === "light.lounge_lamp").light.intensity)).toBe(0);
  const p = await screenOf(page, "light.lounge_lamp");
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => page.evaluate(() => window.__calls)).toContainEqual({ domain: "light", service: "toggle", data: { entity_id: "light.lounge_lamp" } });
  await expect.poll(() => h3(page, h => h._live.find(i => i.el?.entity_id === "light.lounge_lamp").light.intensity)).toBeGreaterThan(0);
});

test("people, open windows and plugs show from Home Assistant state", async ({ page }) => {
  await open3d(page);
  expect(await h3(page, h => h._live.find(i => i.kind === "presence").fig.visible)).toBe(true);
  await expect(shadow(page, ".h3-lbl", { hasText: "Open" }).first()).toBeVisible();
  await page.evaluate(() => window.__setState("binary_sensor.lounge_presence", "off"));
  await expect.poll(() => h3(page, h => h._live.find(i => i.kind === "presence").fig.visible)).toBe(false);
});

test("clicking a room opens its photos from the house library, fetched with the login", async ({ page }) => {
  await open3d(page);
  const asset = page.waitForResponse(r => r.url().includes("/api/home_map/asset/photos/") && r.status() === 200);
  const p = await h3(page, h => {
    const R = h._rooms[0].find(r => r.rm.name === "Lounge"), r = R.rs[0];
    const v = new h.camera.position.constructor((r.x0 + r.x1) / 2 + 1, 0.05, (r.z0 + r.z1) / 2 + 1).project(h.camera);
    const b = h.renderer.domElement.getBoundingClientRect();
    return { x: b.left + (v.x + 1) / 2 * b.width, y: b.top + (1 - v.y) / 2 * b.height };
  });
  await page.mouse.click(p.x, p.y);
  await asset;
  await expect(shadow(page, ".h3-gal")).toBeVisible();
  await expect(shadow(page, ".h3-gal .top")).toContainText("Lounge");
  await expect(shadow(page, ".h3-gal .top")).toContainText("1 of 2");
  await shadow(page, ".h3-gal .x").click();
  await expect(shadow(page, ".h3-gal")).toBeHidden();
});

test("floor tabs, the roof and walk mode", async ({ page }) => {
  await open3d(page);
  expect(await h3(page, h => h._floorGroups.map(g => g.visible))).toEqual([true, false]);
  await shadow(page, "#ft .tab", { hasText: "First" }).click();
  expect(await h3(page, h => h._floorGroups.map(g => g.visible))).toEqual([true, true]);
  await shadow(page, ".h3-bar button", { hasText: "Roof" }).click();
  expect(await h3(page, h => h._roofGroups[1].visible)).toBe(true);
  await shadow(page, ".h3-bar button", { hasText: "Roof" }).click();
  await shadow(page, "#ft .tab", { hasText: "Ground" }).click();

  await shadow(page, ".h3-bar button", { hasText: "Walk" }).click();
  expect(await h3(page, h => h.mode)).toBe("walk");
  const start = await h3(page, h => ({ y: h.camera.position.y, x: h.camera.position.x, z: h.camera.position.z }));
  expect(start.y).toBeCloseTo(1.6, 1);
  // walking forward for a long time stops at a wall instead of leaving the house
  await page.keyboard.down("w"); await page.waitForTimeout(3000); await page.keyboard.up("w");
  const end = await h3(page, h => ({ x: h.camera.position.x, z: h.camera.position.z }));
  expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThan(0.3);
  expect(end.z).toBeGreaterThan(-0.2); // the back wall of the house is at z = 0
  await page.keyboard.press("Escape");
  expect(await h3(page, h => h.mode)).toBe("orbit");
});

test("leaving 3D puts the 2D map back", async ({ page }) => {
  await open3d(page);
  await page.evaluate(() => window.__panel.shadowRoot.getElementById("v3d").click());
  expect(await page.evaluate(() => window.__panel._h3d)).toBeNull();
  await expect(shadow(page, "#h3d")).toBeHidden();
});
