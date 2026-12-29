# Armored Assault

[Play in your browser](https://jameswh2023.github.io/armored-assault/) · [Screenshots](https://jameswh2023.github.io/armored-assault/screenshots/) · [Controls](#controls) · [Run locally](#run-locally)

Armored Assault is a 3D real-time tactics game for desktop and mobile browsers. Command up to five armored vehicles from above, then press **F5** to take the wheel of any selected vehicle. Switch back to the overhead view to coordinate the rest of the platoon.

**Language** — Choose **English** in the briefing room or open the **☰** menu during a match. You can switch between English and Simplified Chinese without restarting. The game remembers your choice when browser storage is available.

## City maps

[Start the campaign in Donetsk](https://jameswh2023.github.io/armored-assault/?mode=campaign). Theatre Square links a boulevard, a riverside district and factory streets across two bridges. Its fictional layout is designed for play. The theatre colonnade and the hotel dome draw on [Donetsk opera house photographs](https://commons.wikimedia.org/wiki/Category:Opera_Theatre_in_Donetsk) and [Donbass Palace reference photos](https://framex.ua/wp-content/uploads/2024/10/framex-object-catalog.pdf#page=61).

![Theatre Square and the riverside district in the game](public/screenshots/square.jpg)

| Opera house | Domed hotel |
| --- | --- |
| ![Arched windows and columns](screenshots/opera.jpg) | ![Hotel and copper dome](screenshots/hotel.jpg) |
| **Kyiv** · Irpin Valley | **Kharkiv** · Freedom Square |
| ![Residential blocks](screenshots/kyiv.jpg) | ![Civic buildings](screenshots/kharkiv.jpg) |
| **Briefing room** | **Campaign start** |
| ![Platoon builder and mission selector](public/screenshots/briefing.jpg) | ![Starting formation](public/screenshots/campaign.jpg) |

The three maps use 116 destructible buildings. The engine builds their walls, windows, roof structures and trim in three shared mesh batches from the map footprints. Each triangle tracks its building for localized breaches and collapse. The shared material atlas is generated locally in `src/masonry.js`. To regenerate the Donetsk landscape and map data, run `blender -b --factory-startup --python-exit-code 1 -P scripts/build_donetsk.py`.

## Build your platoon

Use **−** and **+** to choose between one and five vehicles in total. You can take several of the same type. Start with **Clear** to build from scratch or **Reset** to restore the original five vehicles. Select a vehicle name to inspect its stats.

The unit cards show your actual number keys after deployment. Restarting keeps your lineup. Reinforcements replace a lost vehicle of the same type.

| M142 HIMARS · raised pod | Free practice · rocket salvo |
| --- | --- |
| ![M142 HIMARS model](screenshots/himars.png) | ![HIMARS in free practice](public/screenshots/rockets.jpg) |

### Swarm II

Open the game with `?vehicle=swarm` for solo practice, or swap any vehicle for **Swarm II**. The carrier can launch automatically. Right-click an enemy to choose the first target, or take direct control with **F5** and press **Space**. The unit card counts active drones and distinct targets. Drones follow their assigned game pieces, explode once on contact, and switch to another surviving member of the original group if their target disappears.

The original truck and fixed-wing drone are stylized game models. The dark fuselage and orange wing tips reference [public swarm footage](https://www.ithome.com/0/932/471.htm). The cab, spare tire, camouflage and square pod faces reference [Airshow China 2024 photos](https://www.ithome.com/0/810/819.htm). Rebuild both with `blender -b --factory-startup --python-exit-code 1 -P scripts/build_swarm.py`.

| Carrier and drones | Swarm deployed in free practice |
| --- | --- |
| ![Swarm II carrier and drones](screenshots/swarm.png) | ![Drones over Theatre Square](public/screenshots/drones.jpg) |

![Firefly with orange wing tips, V-tail and rear propeller](screenshots/firefly.png)

### Armored recovery vehicle (ARV)

Open `?vehicle=repair` and deploy to practice with a damaged tank and an ARV. In a regular match, swap any vehicle for the ARV in the briefing room.

Park within 18 m of a damaged friendly vehicle with a clear line of sight. The crew chooses the ally with the lowest percentage of armor remaining and restores 60 HP per second until the job is complete. A dashed green line shows the current repair. All eight vehicle types qualify, including other ARVs. Crews work on separate vehicles and can repair themselves at 30 HP per second when idle. Destroyed vehicles still require reinforcements.

Select the ARV and right-click a friendly vehicle to follow it and prioritize its repairs. On touchscreens, tap the ally in **Orders** mode. With only ARVs selected, press **G** to send them to the most damaged ally. **H** cancels the escort and leaves automatic repairs active. The unarmed ARV can also be driven with **F5**.

The tracked chassis, front blade and swiveling crane draw on [Rheinmetall’s Bergepanzer 3 Büffel](https://www.rheinmetall.com/en/media/stories/2022/30-years-bergepanzer-3-bueffel). Rebuild the original game model with `blender -b --factory-startup --python-exit-code 1 -P scripts/build_repair.py`.

| ARV with raised crane | Repairing a tank in free practice |
| --- | --- |
| ![ARV model](screenshots/repair.png) | ![ARV servicing a tank](public/screenshots/repair.jpg) |

## Your first match

Start with **Free practice** to try the controls and test how the vehicles handle. With the default lineup, select the tank, right-click a destination, and drag to set the direction its front armor will face when it arrives. The green route shows how it will navigate around obstacles.

In [**Campaign**](https://jameswh2023.github.io/armored-assault/?mode=campaign), start on any map. Donetsk has five enemy vehicles, Kyiv has six and Kharkiv has seven. All enemies deploy at the start of the mission. Destroyed enemies never respawn. You have one friendly replacement per mission. Destroy all enemies with at least one survivor to win, then choose **Next mission** to deploy the same lineup at full strength on the next map. You can also replay a mission from the results screen.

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
| Optional | Armored recovery vehicle | Follows and repairs friendly vehicles |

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
| **G** / **R** | Switch ammunition or dispatch selected ARVs / emergency repair |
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
