"""REST API views for Home Map."""

from pathlib import Path

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from .const import ASSETS_DIR, DOMAIN


class HomeMapFloorPlanView(HomeAssistantView):
    """Handle floor plan data requests."""

    url = "/api/home_map/floor_plan"
    name = "api:home_map:floor_plan"

    async def get(self, request: web.Request) -> web.Response:
        """Return saved floor plan data."""
        hass = request.app["hass"]
        store = hass.data[DOMAIN]["store"]
        return self.json(store.data)

    async def post(self, request: web.Request) -> web.Response:
        """Save floor plan data."""
        hass = request.app["hass"]
        store = hass.data[DOMAIN]["store"]
        data = await request.json()
        await store.async_save(data)
        return self.json({"success": True})


class HomeMapAssetView(HomeAssistantView):
    """Serve the house photos and textures for the 3D view.

    They live in /config/home_map_assets (never in the public repo) and need a
    logged-in Home Assistant user, unlike /local which is open to anyone.
    """

    url = "/api/home_map/asset/{path:.+}"
    name = "api:home_map:asset"

    async def get(self, request: web.Request, path: str) -> web.StreamResponse:
        """Return one asset file."""
        hass = request.app["hass"]
        target = await hass.async_add_executor_job(_asset_file, hass.config.path(ASSETS_DIR), path)
        if target is None:
            raise web.HTTPNotFound()
        return web.FileResponse(target, headers={"Cache-Control": "private, max-age=86400"})


def _asset_file(root_dir: str, path: str) -> Path | None:
    """The file for `path` inside root_dir, or None if missing or outside it."""
    root = Path(root_dir).resolve()
    target = (root / path).resolve()
    if root not in target.parents or not target.is_file():
        return None
    return target
