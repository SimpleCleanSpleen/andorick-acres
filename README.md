# Andorick Acres

A small, painterly neighborhood to wander and drive around in the browser. Make a character, step off the porch, and take any parked car for a drive.

- 330 houses and buildings, more than 10,000 trees, real hills
- 5 kinds of car (sedan, SUV, pickup, minivan, hatchback) in 20 colors each
- Dusk, night, morning fog and afternoon
- An oil-paint filter applied to every frame

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Walk or drive |
| Mouse | Look (scroll to zoom) |
| Shift | Run |
| E | Get in or out of a car |
| Space | Handbrake |
| T | Change time of day |
| H | Go home |
| C | Edit character |
| M / P / Q | Map / brushwork / picture quality |

It needs a keyboard and mouse.

## Run it locally

There is nothing to build. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Credits

- Layout data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). `data/world.json` is derived from it and is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
- Ground colors and elevation are derived from public-domain USGS data.
- Rendering uses [three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE.txt`).

House styles, colors and details are invented and don't describe anyone's real home.
