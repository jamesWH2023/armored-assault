# Armored Assault

[Play in your browser](https://jameswh2023.github.io/armored-assault/) · [Controls](#controls) · [Run locally](#run-locally)

Armored Assault is a 3D real-time tactics game for desktop and mobile browsers. Command up to five armored vehicles from above, then press **F5** to take the wheel of any selected vehicle. Switch back to the overhead view to coordinate the rest of the platoon.

**Language** — Choose **English** in the briefing room or open the **☰** menu during a match. You can switch between English and Simplified Chinese without restarting. The game remembers your choice when browser storage is available.

## Screenshots

| Briefing room & custom platoon | Wuhan · Tong'an Jiayuan |
| --- | --- |
| ![Briefing room and custom platoon builder](screenshots/briefing-room.png) | ![Tong'an Jiayuan tactical command view](screenshots/tongan-overview.png) |

| Kyiv · Irpin Valley crossing | Exposed interior after breach |
| --- | --- |
| ![Irpin Valley bridge crossing under fire](screenshots/kyiv-valley.png) | ![Damaged apartment revealing interior slabs and columns with windows removed](screenshots/building-interior-damage.png) |

| Collapsed high-rise foundation & core | Collapsed cottage & depot ruins |
| --- | --- |
| ![Destroyed residential building leaving stepped foundation, grade beams, jagged walls and rebar](screenshots/building-ruins-tongan.png) | ![Destroyed cottage leaving brick walls, chimney and fallen charred rafters](screenshots/building-ruins-cottage.png) |

![Destroyed warehouse leaving concrete slab, knee-walls, steel columns and fallen roof girders](screenshots/building-ruins-depot.png)

## Build your platoon

Use **−** and **+** to choose between one and five vehicles in total. You can take several of the same type. Start with **Clear** to build from scratch or **Reset** to restore the original five vehicles. Select a vehicle name to inspect its stats.

The unit cards show your actual number keys after deployment. Restarting keeps your lineup. Reinforcements replace a lost vehicle of the same type.

| M142 HIMARS · raised pod | Free practice · direct control |
| --- | --- |
| ![M142 HIMARS model](screenshots/himars.png) | ![HIMARS in free practice](screenshots/himars-game.png) |

### Swarm II

Open the game with `?vehicle=swarm` for solo practice, or swap any vehicle for **Swarm II**. The carrier can launch automatically. Right-click an enemy to choose the first target, or take direct control with **F5** and press **Space**. The unit card counts active drones and distinct targets. Drones follow their assigned game pieces, explode once on contact, and switch to another surviving member of the original group if their target disappears.

The original truck and fixed-wing drone are stylized game models. The dark fuselage and orange wing tips reference [public swarm footage](https://www.ithome.com/0/932/471.htm). The cab, spare tire, camouflage and square pod faces reference [Airshow China 2024 photos](https://www.ithome.com/0/810/819.htm). Rebuild both with `blender -b --factory-startup --python-exit-code 1 -P scripts/build_swarm.py`.

| Carrier and drones | Swarm deployed in free practice |
| --- | --- |
| ![Swarm II carrier and drones](screenshots/swarm.png) | ![Eight drones pursuing three targets](screenshots/swarm-game.png) |

![Firefly with orange wing tips, V-tail and rear propeller](screenshots/firefly.png)

## Your first match

Start with **Free practice** to try the controls and test how the vehicles handle. With the default lineup, select the tank, right-click a destination, and drag to set the direction its front armor will face when it arrives. The green route shows how it will navigate around obstacles.

In **Wave defense**, fight successive groups of enemy vehicles. Press **Space** to pause the action while you inspect the terrain and issue orders. Clearing a wave restores some health to surviving vehicles and earns a reinforcement.

Buildings can be destroyed. Right-click a building to order high-explosive fire, or hit it with mortar shells and airstrikes. Armor-piercing rounds chip structures more slowly. Once a building collapses, vehicles can drive through the rubble and direct fire can pass the former footprint. Restarting the match restores every building.

## The platoon

| Default key | Vehicle | Role |
| --- | --- | --- |
| 1 | Main battle tank | Heavy frontal armor and a 120 mm gun for direct fire |
| 2 | Tracked infantry fighting vehicle | Close support and tight turns |
| 3 | 6×6 assault vehicle | Fast flanking moves and three-round bursts |
| 4 | 8×8 infantry fighting vehicle | Mobile support with a rapid-fire turret |
| 5 | 120 mm self-propelled mortar | Indirect fire over ridges and buildings |
| Optional | Swarm II drone carrier | Eight single-use drones spread across moving vehicles |
| Optional | M142 HIMARS | Six HE rockets per salvo, light armor and a long reload |

Append `?vehicle=himars` to the game URL for a solo free-practice lineup. To add HIMARS to the default platoon, remove one vehicle with **−** and press **+** on the M142 row. It uses HE rockets only, including in mixed selections. Rebuild the original model with `blender -b --factory-startup --python-exit-code 1 -P scripts/build_himars.py` (Blender 5.1).

Terrain affects both movement and visibility. Vehicles slow down on climbs, gain speed on descents and lean across slopes. A ridge can block direct fire. In the Irpin Valley, a road bridge and a pontoon bridge provide two routes across the river. The game generates terrain elevations procedurally.

## Controls

### Desktop

| Input | Action |
| --- | --- |
| Click or drag a selection box | Select one or more vehicles |
| **1–5** / **Ctrl+A** | Select a vehicle / select the platoon |
| Right-click terrain, an enemy, a building or destructible cover | Move, focus fire or demolish |
| Right-drag | Set the final facing direction |
| **WASD** or arrow keys / mouse wheel | Pan / zoom |
| Middle-drag or **Alt** + left-drag / **Q** and **E** | Orbit and tilt / rotate |
| **C** or double-click a unit card | Focus the camera |
| **Space** | Toggle tactical pause in command view |
| **X** / **H** | Advance and engage / hold position |
| **G** / **R** | Switch between AP and HE shells / repair |
| **B**, then click or drag | Set the target and direction of an airstrike |
| **F5** | Switch between command view and direct driving |

In direct control, drive with **WASD**, aim with the mouse and left-click to fire. The unit card shows speed and grade. A positive grade means the vehicle faces uphill.

### Touch

Tap a vehicle or its card to select it. In **Orders** mode, tap the ground to move, an enemy to focus fire, or a building to demolish it. Drag with one finger to pan, pinch to zoom and twist with two fingers to rotate the view.

## Run locally

Use Node.js 22 and npm. From the project directory, run the following commands.

```sh
npm ci
npm run dev
```

Open [localhost:8080](http://localhost:8080/). The game uses Three.js and Vite, with local Draco decoders for the 3D assets.

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the production version in `dist/` |
| `npm run preview` | Serve the production build after stopping the development server |
| `npm run desktop` | Launch the built game in a dedicated Chrome or Edge window on Windows |
| `node --test scripts/*.test.mjs` | Check terrain geometry, vehicle handling and line of sight |
