# DEAD ORBIT — Game Design Document (GDD)

## 1. Project Overview
* **Title:** DEAD ORBIT
* **Genre:** 3D Minimalist Sci-Fi Platformer
* **Engine:** Unity 6 LTS (Universal Render Pipeline - URP)
* **Target Platforms:** WebGL (Desktop Browsers) & Android (Mobile)
* **Target Playtime:** 5–8 minutes (3 tight levels)
* **Scope:** Solo-finishable, zero cutscenes, zero voice acting, high-tension environmental storytelling.

### Premise
Research station *Aegis-9* is falling out of orbit. You play as **UNIT-04**, a lone repair bot carrying the last intact **Fusion Core** across 3 collapsing sectors to launch the Escape Pod before the station burns up in the atmosphere.

---

## 2. Complete Story Script (HUD Radio Logs)

All story beats trigger as **3-second non-blocking text banners** at the bottom of the screen when the player enters invisible trigger zones. Gameplay never pauses for dialogue.

### Title Screen
> `AEGIS-9 // ORBITAL DECAY DETECTED`

### Level 1: Cargo Deck
* **Start:**
  > `MIRA (Station AI): "UNIT-04 online. Hull breach in Sectors 1 to 3. Crew evacuated."`
  > `MIRA: "You are holding the only intact Fusion Core. Reach the Sector 3 Escape Pod."`
* **Midpoint (First Gap):**
  > `MIRA: "Thrusters dead. Gravity stabilizers at 40%. Do not drop the core."`

### Level 2: Reactor Bridge
* **Start:**
  > `MIRA: "Warning: Thermal vents rupturing. Floor plates failing under load."`
* **Midpoint (Power Relay Switch):**
  > `MIRA: "Backup power rerouted. Airlock ahead. Orbit decay accelerating."`

### Level 3: Airlock Spine
* **Start:**
  > `MIRA: "90 seconds until atmospheric burn-up. Move."`
* **Final Stretch (Pod Visible):**
  > `MIRA: "Escape Pod bay open. Slot the core—I will hold the blast doors."`

### Ending (Victory)
> `MIRA: "Core locked. Launch sequence active. Good work, 04."`
* *(Visual beat: Camera pulls back as the Escape Pod launches into space and the station lights cut to black.)*

### Fail State (Fall / Timer 00:00)
> `SIGNAL LOST — REBOOTING LAST CHECKPOINT`
* *(Visual beat: Instant 1-second screen fade and respawn—no slow game-over menus.)*

---

## 3. Game Flow & State Machine

```text
[Main Menu] ──(Play)──> [Active Gameplay] <──(Resume)──> [Pause Overlay]
                                │                               │
                   (Fall / Time 00:00)                    (Restart / Menu)
                                ▼
                         [Death State] ──(1s Auto-Respawn)──> [Active Gameplay]
                                │
                    (Reach Escape Pod in L3)
                                ▼
                        [Victory Screen] ──(Play Again / Menu)──> [Main Menu]
```

1. **Main Menu:** Play button, Sound Toggle (SFX/BGM), and Best Time display (saved via `PlayerPrefs`).
2. **Active Gameplay:** 3D movement, jumping, checkpoint activation, radio log triggers, and countdown timer.
3. **Pause Overlay:** Resume, Restart Level, Return to Main Menu.
4. **Death State:** Instant 1-second reset to the last activated checkpoint.
5. **Victory Screen:** Displays final completion time, compares against Best Time, and offers a "Play Again" button.

---

## 4. Level Breakdown

| Level | Environment & Mood | Core Mechanics Introduced | Hazards & Interactive Elements | Target Clear Time |
| :--- | :--- | :--- | :--- | :--- |
| **1. Cargo Deck** | Dim metal hall, stacked crates, flickering overhead lights | Basic 3D movement, jumping, coyote time, checkpoints | Static gaps, basic platforming | 1–2 min |
| **2. Reactor Bridge** | Red warning lights, narrow walkways, glowing core pit | Collapsing floor tiles, door activation | Floor tiles that shake (0.6s) and drop (0.8s) after stepping, timed steam hazards, 1 Power Relay Switch | 2–3 min |
| **3. Airlock Spine** | Open space backdrop, tilting metal platforms, alarm strobes | Moving platforms, sprint-to-escape finale | Crumbling sprint path, moving platforms, **90-second hard countdown timer** to reach the Escape Pod | 2–3 min |

---

## 5. WebGL & Android Technical Setup Rules

Build for both platforms from Day 1 to avoid rewriting controls, UI, or lighting later.

### Rendering & Performance
* **Render Pipeline:** Use **URP (Universal Render Pipeline)** set to the **Mobile** quality preset.
* **Art Style:** Low-poly primitive or modular meshes with emissive accents (cyan core, red hazards, amber lights).
* **Lighting:** Use **Baked Lighting** for static geometry. Avoid multiple real-time shadow-casting lights to maintain 60 FPS on WebGL and budget Android devices.

### Dual Controls (Unity New Input System)
* **Web (Desktop):**
  * Move: `WASD` or `Arrow Keys`
  * Jump: `Space`
  * Pause: `Esc`
* **Android (Mobile):**
  * Move: Left-thumb on-screen virtual joystick
  * Jump: Right-thumb on-screen Jump button
  * Pause: Top-right Pause icon button
* **Platform Detection:** Automatically hide touch controls on desktop using `Application.isMobilePlatform` (include a debug boolean toggle in the Inspector for testing mobile UI in the Unity Editor).

### Responsive UI
* Set every `Canvas Scaler` to **Scale With Screen Size**.
* Reference Resolution: `1920 x 1080`.
* Screen Match Mode: **Match Width Or Height** (`Match = 0.5`).
* Anchor HUD elements (timer, radio log banner, pause button, touch controls) cleanly to screen edges so they adapt to both 16:9 browsers and tall 20:9 Android screens.

### Build & Export Budgets
* **WebGL:**
  * Target total build size: **Under 30 MB**.
  * Compression Format: **Brotli** (fallback to Gzip if hosting requires it).
  * Strip unused engine code (`Managed Stripping Level: Medium`).
* **Android:**
  * Scripting Backend: **IL2CPP**.
  * Target Architectures: **ARM64** (required for modern devices and Google Play).
  * Texture Compression: **ASTC**.

---

## 6. Core C# Scripts Architecture (Build Order)

Keep the v1 codebase lean with **6 focused scripts**:

1. **`PlayerController.cs`**
   * Uses Unity's `CharacterController` component.
   * Handles camera-relative 3D movement, gravity, jumping, and a **0.1s coyote-time buffer** (allows jumping slightly after walking off a ledge to prevent frustrating edge falls).
   * Reads input from Unity's New Input System (seamless support for keyboard and on-screen controls).
2. **`CameraFollow.cs`**
   * Smooth, fixed-angle 3rd-person follow camera (`Vector3.SmoothDamp`).
   * *Design Note:* Avoids mouse-look camera rotation, which is clunky on mobile touchscreens.
3. **`GameManager.cs`**
   * Singleton managing global game state (Menu, Playing, Paused, Victory).
   * Tracks active checkpoint position, handles instant player respawn, manages the Level 3 90-second countdown timer, and handles scene/level transitions.
4. **`CollapsingTile.cs`**
   * Attached to unstable floor plates in Levels 2 and 3.
   * Detects player contact -> shakes for `0.6s` -> disables mesh/collider (drops) -> resets cleanly after `4.0s`.
5. **`LogTrigger.cs`**
   * Attached to invisible `BoxCollider` (`Is Trigger = true`) zones.
   * Sends a string message to the HUD Radio Banner when the player enters, then disables itself so it only fires once.
6. **`MobileUIManager.cs`**
   * Checks `Application.isMobilePlatform` (plus a debug override) on `Start()` to enable or disable the on-screen joystick and jump button canvas group.

---

## 7. Recommended Unity Project Folder Structure

```text
Assets/
├── _Project/
│   ├── Art/
│   │   ├── Materials/
│   │   └── Models/
│   ├── Audio/
│   │   ├── BGM/
│   │   └── SFX/
│   ├── Prefabs/
│   │   ├── Player/
│   │   ├── Environment/
│   │   ├── Hazards/
│   │   └── UI/
│   ├── Scenes/
│   │   ├── 00_MainMenu.unity
│   │   ├── 01_CargoDeck.unity
│   │   ├── 02_ReactorBridge.unity
│   │   └── 03_AirlockSpine.unity
│   └── Scripts/
│       ├── PlayerController.cs
│       ├── CameraFollow.cs
│       ├── GameManager.cs
│       ├── CollapsingTile.cs
│       ├── LogTrigger.cs
│       └── MobileUIManager.cs
```

---

## 8. Production Checklist (Start-to-Finish)

- [ ] **Phase 1: Setup** — Create Unity 6 URP project, install New Input System, configure WebGL & Android build profiles.
- [ ] **Phase 2: Core Mechanics** — Build `PlayerController.cs` + `CameraFollow.cs` + `MobileUIManager.cs` in a greybox test scene.
- [ ] **Phase 3: Game Loop** — Implement `GameManager.cs`, checkpoints, instant respawn, and `LogTrigger.cs` HUD banner.
- [ ] **Phase 4: Hazards & Levels** — Build `CollapsingTile.cs`, steam hazards, moving platforms, and assemble Levels 1, 2, and 3.
- [ ] **Phase 5: Polish & Audio** — Add emissive lighting, ambient hum, jump/alarm SFX, Main Menu, and Victory Screen.
- [ ] **Phase 6: Export & Test** — Test WebGL build in a browser and APK build on an Android device.