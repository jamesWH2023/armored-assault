# Armored Assault

[Play in your browser](https://jameswh2023.github.io/tongan-armored-mobile/) · [Controls](#controls) · [Run locally](#run-locally)

Armored Assault is a 3D real-time tactics game for desktop and mobile browsers. Command five armored vehicles from above, then press **F5** to take the wheel of any selected vehicle. Switch back to the overhead view to coordinate the rest of the platoon.

**Language** — Choose **English** in the briefing room or open the **☰** menu during a match. You can switch between English and Simplified Chinese without restarting. The game remembers your choice when browser storage is available.

## Your first match

Start with **Free practice** to try the controls and test how the vehicles handle. Select the tank, right-click a destination, and drag to set the direction its front armor will face when it arrives. The green route shows how it will navigate around obstacles.

In **Wave defense**, fight successive groups of enemy vehicles. Press **Space** to pause the action while you inspect the terrain and issue orders. Clearing a wave restores some health to surviving vehicles and earns a reinforcement.

## The platoon

| Key | Vehicle | Role |
| --- | --- | --- |
| 1 | Main battle tank | Heavy frontal armor and a 120 mm gun for direct fire |
| 2 | Tracked infantry fighting vehicle | Close support and tight turns |
| 3 | 6×6 assault vehicle | Fast flanking moves and three-round bursts |
| 4 | 8×8 infantry fighting vehicle | Mobile support with a rapid-fire turret |
| 5 | 120 mm self-propelled mortar | Indirect fire over ridges and buildings |

Terrain affects both movement and visibility. Vehicles slow down on climbs, gain speed on descents and lean across slopes. A ridge can block direct fire. In the Irpin Valley, a road bridge and a pontoon bridge provide two routes across the river. The game generates terrain elevations procedurally.

## Controls

### Desktop

| Input | Action |
| --- | --- |
| Click or drag a selection box | Select one or more vehicles |
| **1–5** / **Ctrl+A** | Select a vehicle / select the platoon |
| Right-click terrain, an enemy or destructible cover | Move, focus fire or demolish cover |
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

Tap a vehicle or its card to select it. In **Orders** mode, tap the ground to move or an enemy to focus fire. Drag with one finger to pan, pinch to zoom and twist with two fingers to rotate the view.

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
| `node --test scripts/terrain.test.mjs` | Check terrain geometry, vehicle handling and line of sight |
