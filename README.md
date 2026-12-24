# Andorick Acres

A real neighborhood, rebuilt to walk and drive around in the browser. Step off the porch, and take any parked car for a drive.

- 1,500 buildings with measured roof shapes and heights, trees where trees really stand, real hills
- Surveyed streets, sidewalks, driveways, fences (picket, privacy, vinyl, rail and chain-link), decks, pools, street lights and signs
- The home and the local shops modelled by hand: burgers, gas, groceries, pharmacy, bank and post office
- Cars that crumple, lose their lights and bumpers, smoke and finally give out; fences, signs and mailboxes that break
- Every car can reach 120 mph
- Traffic that keeps right, stops at stop signs and goes around you
- 6 kinds of car (sedan, SUV, pickup, minivan, hatchback, station wagon) in 20 colors each
- Dusk, night, morning fog and afternoon
- Realistic light and materials: soft sun shadows, sun rays, reflections, bump-mapped brick, siding, shingles and asphalt, leafy trees and grass blades
- An optional oil-paint look (press P)

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Walk or drive |
| Mouse | Look (scroll to zoom) |
| Shift | Run |
| E | Get in or out of a car |
| Space | Handbrake |
| R | Fix the car |
| T | Change time of day |
| H | Go home |
| M / P / Q | Map / painted look / picture quality |

On a phone or tablet there are two invisible thumbsticks. Put your left thumb anywhere on the left half of the screen to walk or drive (push further to run), and your right thumb anywhere on the right half to look around. Buttons appear for getting in and out of cars and for the handbrake, and the menu in the corner has the rest.

## Run it locally

There is nothing to build. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Credits

- Layout data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). `data/world.json` is derived from it and is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
- Ground colors, elevation, roof shapes and trees are derived from public-domain USGS imagery and lidar.
- Building outlines, pavement, fences, decks, pools, street lights and signs come from Anne Arundel County open data.
- Roof and driveway colors are sampled from Maryland's public six-inch aerial imagery.
- Building age and style come from state open property assessment data.
- Rendering uses [three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE.txt`).

Siding colors, doors and windows of most houses are invented. Shop names and logos belong to their owners, who have nothing to do with this game.
