import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SoundEngine } from './audio';
import { LEVELS, type LevelDef, type PlatformDef } from './levels';
import { createCrateTexture, createDeckTexture, createHazardTexture } from './textures';

type GameState = 'menu' | 'playing' | 'paused' | 'death' | 'victory';

interface RuntimePlatform {
  def: PlatformDef;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  collapseState: 'idle' | 'shaking' | 'dropped';
  collapseTimer: number;
  active: boolean;
  doorOpen: boolean;
}

interface RuntimeSteam {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  cycle: number;
  onDuration: number;
  phase: number;
  active: boolean;
}

interface RuntimeCheckpoint {
  x: number;
  y: number;
  z: number;
  beacon: THREE.Mesh;
  activated: boolean;
}

interface RuntimeLog {
  x: number;
  y: number;
  z: number;
  radius: number;
  message: string;
  fired: boolean;
}

const BEST_TIME_KEY = 'dead_orbit_best_time_ms';
const GRAVITY = 28;
const MOVE_SPEED = 9.2;
const JUMP_SPEED = 11.4;
const COYOTE_TIME = 0.1;
const PLAYER_RADIUS = 0.48;
const PLAYER_HEIGHT = 1.4;

function formatTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = clamped / 1000;
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const tenths = Math.floor((clamped % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatTimePrecise(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = clamped / 1000;
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const hundredths = Math.floor((clamped % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

class DeadOrbitGame {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sound = new SoundEngine();

  private levelGroup = new THREE.Group();
  private playerGroup = new THREE.Group();
  private rigRoot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();
  private headGroup = new THREE.Group();
  private fusionCoreMesh: THREE.Mesh | null = null;
  private gltfLoader = new GLTFLoader();
  private playerMixer: THREE.AnimationMixer | null = null;
  private playerActions: Map<string, THREE.AnimationAction> = new Map();
  private activeActionName = '';
  private gltfPlayerLoaded = false;
  private animTime = 0;
  private landingSquash = 0;
  private starfield: THREE.Points | null = null;
  private goalGroup: THREE.Group | null = null;
  private relayMesh: THREE.Mesh | null = null;
  private relayActivated = false;
  private drones: { group: THREE.Group; baseX: number; baseY: number; baseZ: number; amp: number; speed: number; phase: number }[] = [];
  private flickerLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];
  private contactShadow: THREE.Mesh | null = null;
  private deckTex: THREE.CanvasTexture;
  private hazardTex: THREE.CanvasTexture;
  private crateTex: THREE.CanvasTexture;

  private state: GameState = 'menu';
  private currentLevelIdx = 0;
  private currentLevel: LevelDef = LEVELS[0];

  private platforms: RuntimePlatform[] = [];
  private steams: RuntimeSteam[] = [];
  private checkpoints: RuntimeCheckpoint[] = [];
  private logs: RuntimeLog[] = [];

  private playerPos = new THREE.Vector3(0, 2, 0);
  private playerVel = new THREE.Vector3();
  private checkpointPos = new THREE.Vector3(0, 2, 0);
  private grounded = false;
  private coyoteTimer = 0;
  private standingPlatform: RuntimePlatform | null = null;

  private elapsedMs = 0;
  private countdownRemaining = 0;
  private levelClock = 0;
  private radioTimeout: number | null = null;
  private deathTimer = 0;
  private launchAnim = false;
  private launchProgress = 0;

  // Input state
  private keys = new Set<string>();
  private joyVec = { x: 0, y: 0 };
  private jumpQueued = false;

  // Camera smooth state + free 3D mouse look
  private camYaw = 0;
  private camPitch = 0.42;
  private camDist = 13.5;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private camLookTarget = new THREE.Vector3();

  // DOM refs
  private menuOverlay = document.getElementById('menu-overlay')!;
  private pauseOverlay = document.getElementById('pause-overlay')!;
  private victoryOverlay = document.getElementById('victory-overlay')!;
  private deathOverlay = document.getElementById('death-overlay')!;
  private hud = document.getElementById('hud')!;
  private hudLevel = document.getElementById('hud-level')!;
  private hudTimer = document.getElementById('hud-timer')!;
  private hudTask = document.getElementById('hud-task')!;
  private hudCountdownWrap = document.getElementById('hud-countdown-wrap')!;
  private hudCountdown = document.getElementById('hud-countdown')!;
  private radioBanner = document.getElementById('radio-banner')!;
  private radioText = document.getElementById('radio-text')!;
  private menuBestTime = document.getElementById('menu-best-time')!;
  private victoryTime = document.getElementById('victory-time')!;
  private victoryBestTime = document.getElementById('victory-best-time')!;
  private btnSoundMenu = document.getElementById('btn-sound-menu')!;
  private btnSoundPause = document.getElementById('btn-sound-pause')!;
  private mobileControls = document.getElementById('mobile-controls')!;

  private lastFrameTime = performance.now();

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.deckTex = createDeckTexture();
    this.hazardTex = createHazardTexture();
    this.crateTex = createCrateTexture();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 180);
    this.camera.position.set(0, 9, 13);

    this.scene.add(this.levelGroup);
    this.buildPlayer();
    this.scene.add(this.playerGroup);
    this.buildStarfield();

    this.loadLevel(0, true);
    this.refreshBestTimeUI();
    this.bindEvents();
    this.detectMobileControls();

    requestAnimationFrame(this.loop);
  }

  private buildPlayer(): void {
    // Articulated 3D UNIT-04 repair bot carrying the Fusion Core
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.32 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38 });
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.4 });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });

    this.rigRoot = new THREE.Group();
    this.playerGroup.add(this.rigRoot);

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.46), bodyMat);
    torso.position.y = 0.88;
    this.rigRoot.add(torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.5), armorMat);
    chestPlate.position.set(0, 0.96, -0.02);
    this.rigRoot.add(chestPlate);

    const chestLight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.06), amberMat);
    chestLight.position.set(0, 0.98, -0.28);
    this.rigRoot.add(chestLight);

    // Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.38, 0);
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.4), bodyMat);
    this.headGroup.add(headMesh);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), coreMat);
    visor.position.set(0, 0.02, -0.19);
    this.headGroup.add(visor);
    const antennaStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 6), jointMat);
    antennaStem.position.set(0.16, 0.28, 0.04);
    this.headGroup.add(antennaStem);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), amberMat);
    antennaTip.position.set(0.16, 0.41, 0.04);
    this.headGroup.add(antennaTip);
    this.rigRoot.add(this.headGroup);

    // Articulated Arms
    const armGeo = new THREE.BoxGeometry(0.18, 0.52, 0.18);
    const handGeo = new THREE.SphereGeometry(0.11, 8, 8);

    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.46, 1.14, 0);
    const leftShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), jointMat);
    const leftArm = new THREE.Mesh(armGeo, bodyMat);
    leftArm.position.y = -0.26;
    const leftHand = new THREE.Mesh(handGeo, armorMat);
    leftHand.position.y = -0.54;
    this.leftArmPivot.add(leftShoulder, leftArm, leftHand);
    this.rigRoot.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.46, 1.14, 0);
    const rightShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), jointMat);
    const rightArm = new THREE.Mesh(armGeo, bodyMat);
    rightArm.position.y = -0.26;
    const rightHand = new THREE.Mesh(handGeo, armorMat);
    rightHand.position.y = -0.54;
    this.rightArmPivot.add(rightShoulder, rightArm, rightHand);
    this.rigRoot.add(this.rightArmPivot);

    // Articulated Legs
    const legGeo = new THREE.BoxGeometry(0.22, 0.48, 0.22);
    const bootGeo = new THREE.BoxGeometry(0.26, 0.14, 0.34);

    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.19, 0.52, 0);
    const leftLeg = new THREE.Mesh(legGeo, armorMat);
    leftLeg.position.y = -0.22;
    const leftBoot = new THREE.Mesh(bootGeo, jointMat);
    leftBoot.position.set(0, -0.46, -0.05);
    this.leftLegPivot.add(leftLeg, leftBoot);
    this.rigRoot.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.19, 0.52, 0);
    const rightLeg = new THREE.Mesh(legGeo, armorMat);
    rightLeg.position.y = -0.22;
    const rightBoot = new THREE.Mesh(bootGeo, jointMat);
    rightBoot.position.set(0, -0.46, -0.05);
    this.rightLegPivot.add(rightLeg, rightBoot);
    this.rigRoot.add(this.rightLegPivot);

    // Fusion Core harness + glowing spinning core on back
    const harness = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 10), jointMat);
    harness.rotation.x = Math.PI / 2;
    harness.position.set(0, 0.9, 0.28);
    this.rigRoot.add(harness);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 1), coreMat);
    core.position.set(0, 0.9, 0.48);
    core.name = 'fusionCore';
    this.fusionCoreMesh = core;
    this.rigRoot.add(core);

    const coreLight = new THREE.PointLight(0x22d3ee, 4.5, 10);
    coreLight.position.set(0, 0.95, 0.6);
    this.rigRoot.add(coreLight);

    // Load real downloaded GLTF astronaut model for UNIT-04
    this.gltfLoader.load(
      './models/unit04.gltf',
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0.01 ? 1.85 / size.y : 1;
        model.scale.setScalar(scale);
        model.rotation.y = Math.PI; // face forward (-Z)

        // Hide procedural limbs/torso, keep Fusion Core + harness + light
        this.rigRoot.visible = false;
        this.playerGroup.add(model);
        if (this.fusionCoreMesh) {
          this.fusionCoreMesh.position.set(0, 1.05, 0.42);
          this.playerGroup.add(this.fusionCoreMesh);
        }
        this.gltfPlayerLoaded = true;

        if (gltf.animations && gltf.animations.length > 0) {
          this.playerMixer = new THREE.AnimationMixer(model);
          for (const clip of gltf.animations) {
            this.playerActions.set(clip.name.toLowerCase(), this.playerMixer.clipAction(clip));
          }
          this.playPlayerAction('idle');
        }
      },
      undefined,
      () => {
        // Fallback to procedural rig silently
      },
    );

    // Subtle grounded contact shadow beneath UNIT-04
    const shadowGeo = new THREE.CircleGeometry(0.55, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.position.y = 0.03;
    this.playerGroup.add(this.contactShadow);
  }

  private playPlayerAction(keyword: string): void {
    if (!this.playerMixer || this.playerActions.size === 0) return;
    let chosenKey = '';
    for (const key of this.playerActions.keys()) {
      if (key.includes(keyword)) {
        chosenKey = key;
        break;
      }
    }
    if (!chosenKey) {
      chosenKey = this.playerActions.keys().next().value ?? '';
    }
    if (!chosenKey || chosenKey === this.activeActionName) return;

    const prev = this.playerActions.get(this.activeActionName);
    const next = this.playerActions.get(chosenKey);
    if (next) {
      next.reset().fadeIn(0.15).play();
      if (prev) prev.fadeOut(0.15);
      this.activeActionName = chosenKey;
    }
  }

  private animatePlayer(dt: number, speed: number): void {
    this.animTime += dt;
    this.landingSquash = Math.max(0, this.landingSquash - dt * 5.0);

    const runFactor = THREE.MathUtils.clamp(speed / MOVE_SPEED, 0, 1);

    if (this.gltfPlayerLoaded && this.playerMixer) {
      this.playerMixer.update(dt);
      if (!this.grounded) {
        this.playPlayerAction('jump');
      } else if (runFactor > 0.12) {
        this.playPlayerAction('run');
      } else {
        this.playPlayerAction('idle');
      }
    }

    if (!this.grounded) {
      // Airborne jump/fall pose
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -1.1, dt * 10);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -1.1, dt * 10);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.45, dt * 10);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, -0.35, dt * 10);
      this.rigRoot.position.y = THREE.MathUtils.lerp(this.rigRoot.position.y, 0.04, dt * 8);
    } else if (runFactor > 0.08) {
      // Run stride cycle
      const stride = Math.sin(this.animTime * 13.5);
      const bob = Math.abs(Math.cos(this.animTime * 13.5)) * 0.09 * runFactor;
      this.leftLegPivot.rotation.x = stride * 0.85 * runFactor;
      this.rightLegPivot.rotation.x = -stride * 0.85 * runFactor;
      this.leftArmPivot.rotation.x = -stride * 0.72 * runFactor;
      this.rightArmPivot.rotation.x = stride * 0.72 * runFactor;
      this.rigRoot.position.y = bob;
      this.headGroup.rotation.x = 0.08 * runFactor;
    } else {
      // Idle breathing animation
      const breath = Math.sin(this.animTime * 2.8);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0, dt * 10);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0, dt * 10);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, breath * 0.08, dt * 8);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -breath * 0.08, dt * 8);
      this.rigRoot.position.y = breath * 0.03;
      this.headGroup.rotation.x = breath * 0.04;
    }

    // Subtle landing squash & stretch
    const sy = 1 - this.landingSquash * 0.16;
    const sxz = 1 + this.landingSquash * 0.1;
    this.rigRoot.scale.set(sxz, sy, sxz);

    // Fusion Core spin & pulse
    if (this.fusionCoreMesh) {
      this.fusionCoreMesh.rotation.y += dt * 2.6;
      this.fusionCoreMesh.rotation.x += dt * 1.3;
      const pulse = 1 + Math.sin(this.animTime * 4.5) * 0.08;
      this.fusionCoreMesh.scale.setScalar(pulse);
    }
  }

  private buildStarfield(): void {
    const count = 750;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 180;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 110;
      positions[i * 3 + 2] = -Math.random() * 140 + 25;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.45, transparent: true, opacity: 0.85 });
    this.starfield = new THREE.Points(geo, mat);
    this.scene.add(this.starfield);
  }

  private clearLevel(): void {
    while (this.levelGroup.children.length > 0) {
      this.levelGroup.remove(this.levelGroup.children[0]);
    }
    this.platforms = [];
    this.steams = [];
    this.checkpoints = [];
    this.logs = [];
    this.goalGroup = null;
    this.relayMesh = null;
    this.relayActivated = false;
    this.drones = [];
    this.flickerLights = [];
    this.standingPlatform = null;
    this.launchAnim = false;
    this.launchProgress = 0;
  }

  private loadLevel(index: number, keepMenuState = false): void {
    this.clearLevel();
    this.currentLevelIdx = index;
    const def = LEVELS[index];
    this.currentLevel = def;
    this.levelClock = 0;

    this.scene.background = new THREE.Color(def.bgColor);
    this.scene.fog = new THREE.Fog(def.fogColor, def.fogNear, def.fogFar);

    // Lighting
    const amb = new THREE.AmbientLight(0xdbeafe, def.ambientIntensity);
    this.levelGroup.add(amb);

    const dir = new THREE.DirectionalLight(0xffffff, 1.0);
    dir.position.set(12, 24, 14);
    this.levelGroup.add(dir);

    const accent = new THREE.PointLight(def.accentColor, 6, 48);
    accent.position.set(0, 9, -28);
    this.levelGroup.add(accent);

    if (this.starfield) {
      this.starfield.visible = index === 2;
    }

    // Environmental storytelling: structural corridor ribs/arches & flickering overhead lights
    if (index === 0 || index === 1) {
      const ribMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.45 });
      const stripMat = new THREE.MeshBasicMaterial({ color: def.accentColor, transparent: true, opacity: 0.55 });
      for (let z = 0; z >= -64; z -= 16) {
        const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.9), ribMat);
        leftPillar.position.set(-7.5, 4.2, z);
        this.levelGroup.add(leftPillar);

        const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.9), ribMat);
        rightPillar.position.set(7.5, 4.2, z);
        this.levelGroup.add(rightPillar);

        const beam = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.8, 1.0), ribMat);
        beam.position.set(0, 9.8, z);
        this.levelGroup.add(beam);

        const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.12, 0.25), stripMat);
        lightStrip.position.set(0, 9.35, z);
        this.levelGroup.add(lightStrip);

        const pt = new THREE.PointLight(def.accentColor, 3.2, 22);
        pt.position.set(0, 8.8, z);
        this.levelGroup.add(pt);
        this.flickerLights.push({ light: pt, baseIntensity: 3.2, phase: Math.abs(z) * 0.37 });
      }
    }

    // Reactor Core Pit glow under Level 2
    if (index === 1) {
      const pit = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 95),
        new THREE.MeshBasicMaterial({ color: 0x7f1d1d, transparent: true, opacity: 0.45 }),
      );
      pit.rotation.x = -Math.PI / 2;
      pit.position.set(0, -6.5, -34);
      this.levelGroup.add(pit);
    }

    // Place downloaded 3D props & patrolling drones per sector
    const placeGLTF = (url: string, x: number, y: number, z: number, targetSize: number, rotY = 0) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(targetSize / maxDim);
          obj.position.set(x, y, z);
          obj.rotation.y = rotY;
          this.levelGroup.add(obj);
        },
        undefined,
        () => {
          // ignore load errors
        },
      );
    };

    const spawnDrone = (x: number, y: number, z: number, amp: number, speed: number, phase: number) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      this.levelGroup.add(group);
      this.drones.push({ group, baseX: x, baseY: y, baseZ: z, amp, speed, phase });
      this.gltfLoader.load(
        './models/enemy_flying.gltf',
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(1.9 / maxDim);
          group.add(obj);
        },
        undefined,
        () => {
          // ignore load errors
        },
      );
    };

    if (index === 0) {
      // Cargo Deck: Cargo Depot landmark + parked maintenance Rover
      placeGLTF('./models/cargo_depot.glb', -11.5, 0.5, -24, 14, Math.PI * 0.5);
      placeGLTF('./models/cargo_depot.glb', 11.5, 1.5, -48, 12, -Math.PI * 0.5);
      placeGLTF('./models/rover.gltf', -2.2, 2.55, -65.5, 3.0, Math.PI * 0.35);
    } else if (index === 1) {
      // Reactor Bridge: decommissioned Mech + patrolling flying drone
      placeGLTF('./models/mech.gltf', -2.8, 0.55, -31.5, 3.4, Math.PI * 0.3);
      spawnDrone(0, 2.6, -15, 3.2, 1.6, 0);
      spawnDrone(0, 3.1, -46, 3.4, 1.9, Math.PI);
    } else {
      // Airlock Spine: patrolling flying drones guarding the sprint path
      spawnDrone(0, 3.2, -20.5, 3.5, 2.1, 0.5);
      spawnDrone(0, 3.8, -54.5, 3.8, 2.2, 2.1);
    }

    // Platforms
    const solidMat = new THREE.MeshStandardMaterial({
      map: this.deckTex,
      color: 0xcbd5e1,
      metalness: 0.48,
      roughness: 0.58,
    });
    const movingMat = new THREE.MeshStandardMaterial({
      map: this.deckTex,
      color: 0x94a3b8,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.2,
      metalness: 0.55,
      roughness: 0.42,
    });

    for (const p of def.platforms) {
      const geo = new THREE.BoxGeometry(p.w, p.h, p.d);
      let mat = solidMat;
      if (p.kind === 'collapsing') {
        mat = new THREE.MeshStandardMaterial({
          map: this.hazardTex,
          color: 0xffffff,
          emissive: 0x991b1b,
          emissiveIntensity: 0.25,
          roughness: 0.5,
          metalness: 0.35,
        });
      } else if (p.kind === 'moving') {
        mat = movingMat;
      } else if (p.kind === 'door') {
        mat = new THREE.MeshStandardMaterial({
          color: p.color ?? 0xef4444,
          emissive: p.color ?? 0xef4444,
          emissiveIntensity: 0.5,
          roughness: 0.35,
        });
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, p.y, p.z);
      this.levelGroup.add(mesh);

      // Subtle edge trim on solid platforms
      if (!p.kind || p.kind === 'solid') {
        const trimGeo = new THREE.BoxGeometry(p.w + 0.08, 0.08, p.d + 0.08);
        const trimMat = new THREE.MeshBasicMaterial({ color: def.accentColor, transparent: true, opacity: 0.32 });
        const trim = new THREE.Mesh(trimGeo, trimMat);
        trim.position.y = p.h * 0.5 - 0.02;
        mesh.add(trim);
      }

      this.platforms.push({
        def: p,
        mesh,
        basePos: new THREE.Vector3(p.x, p.y, p.z),
        prevPos: new THREE.Vector3(p.x, p.y, p.z),
        vel: new THREE.Vector3(),
        collapseState: 'idle',
        collapseTimer: 0,
        active: true,
        doorOpen: false,
      });
    }

    // Crates
    const crateMat = new THREE.MeshStandardMaterial({
      map: this.crateTex,
      color: 0xdbeafe,
      roughness: 0.68,
      metalness: 0.28,
    });
    for (const c of def.crates) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), crateMat);
      m.position.set(c.x, c.y, c.z);
      this.levelGroup.add(m);
    }

    // Checkpoints
    for (const cp of def.checkpoints) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.05, 0.14, 16),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0xf59e0b, emissiveIntensity: 0.8 }),
      );
      pad.position.set(cp.x, cp.y + 0.04, cp.z);
      this.levelGroup.add(pad);

      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 2.2, 8),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.55 }),
      );
      beacon.position.set(cp.x, cp.y + 1.2, cp.z);
      this.levelGroup.add(beacon);

      this.checkpoints.push({ x: cp.x, y: cp.y, z: cp.z, beacon, activated: false });
    }

    // Steam hazards
    for (const s of def.steam) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(s.w, s.h, s.d),
        new THREE.MeshBasicMaterial({ color: 0xfca5a5, transparent: true, opacity: 0.65 }),
      );
      mesh.position.set(s.x, s.y, s.z);
      mesh.visible = false;
      this.levelGroup.add(mesh);
      this.steams.push({ ...s, mesh, active: false });
    }

    // Power relay switch (Level 2)
    if (def.relaySwitch) {
      const sw = def.relaySwitch;
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 1.2, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1e293b }),
      );
      post.position.set(sw.x, sw.y - 0.1, sw.z);
      this.levelGroup.add(post);

      this.relayMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.8 }),
      );
      this.relayMesh.position.set(sw.x, sw.y + 0.9, sw.z);
      this.levelGroup.add(this.relayMesh);
    }

    // Logs
    this.logs = def.logs.map((l) => ({ ...l, fired: false }));

    // Goal (Airlock Portal or Escape Pod)
    const g = def.goal;
    this.goalGroup = new THREE.Group();
    this.goalGroup.position.set(g.x, g.y, g.z);
    if (g.isEscapePod) {
      const glow = new THREE.PointLight(0x22d3ee, 8, 18);
      glow.position.y = 2;
      this.goalGroup.add(glow);

      // Try loading downloaded Spaceship Escape Pod GLTF
      const fallbackGroup = new THREE.Group();
      const hull = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.45, 3.6, 12),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.55, roughness: 0.3 }),
      );
      hull.position.y = 1.2;
      fallbackGroup.add(hull);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.15, 1.6, 12),
        new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 0.7 }),
      );
      cone.position.y = 3.8;
      fallbackGroup.add(cone);
      this.goalGroup.add(fallbackGroup);

      const currentGoal = this.goalGroup;
      this.gltfLoader.load(
        './models/escape_pod.gltf',
        (gltf) => {
          const ship = gltf.scene;
          const box = new THREE.Box3().setFromObject(ship);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) ship.scale.setScalar(5.5 / maxDim);
          ship.position.y = 0.6;
          currentGoal.remove(fallbackGroup);
          currentGoal.add(ship);
        },
        undefined,
        () => {
          // keep procedural fallback
        },
      );
    } else {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.8, 0.22, 12, 24),
        new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.6 }),
      );
      ring.position.y = 0.8;
      this.goalGroup.add(ring);
    }
    this.levelGroup.add(this.goalGroup);

    // Spawn player
    this.checkpointPos.set(def.spawn.x, def.spawn.y, def.spawn.z);
    this.resetPlayerToCheckpoint();

    // Countdown
    if (def.countdownSeconds) {
      this.countdownRemaining = def.countdownSeconds;
      this.hudCountdownWrap.classList.remove('hidden');
      this.sound.setAlarmPitch(true);
    } else {
      this.countdownRemaining = 0;
      this.hudCountdownWrap.classList.add('hidden');
      this.sound.setAlarmPitch(false);
    }

    this.hudLevel.textContent = `${def.code} / ${def.name}`;
    this.updateTaskUI();

    if (!keepMenuState) {
      this.setState('playing');
    }
  }

  private resetPlayerToCheckpoint(): void {
    this.playerPos.copy(this.checkpointPos);
    this.playerVel.set(0, 0, 0);
    this.grounded = false;
    this.coyoteTimer = 0;
    this.standingPlatform = null;
    this.playerGroup.position.copy(this.playerPos);

    for (const p of this.platforms) {
      if (p.def.kind === 'collapsing') {
        p.collapseState = 'idle';
        p.collapseTimer = 0;
        p.active = true;
        p.mesh.visible = true;
        p.mesh.position.copy(p.basePos);
      }
    }
  }

  private showRadio(message: string): void {
    this.sound.playRadio();
    this.radioText.textContent = message;
    this.radioBanner.classList.remove('hidden');
    if (this.radioTimeout !== null) {
      window.clearTimeout(this.radioTimeout);
    }
    this.radioTimeout = window.setTimeout(() => {
      this.radioBanner.classList.add('hidden');
    }, 3400);
  }

  private setState(next: GameState): void {
    this.state = next;
    this.menuOverlay.classList.toggle('hidden', next !== 'menu');
    this.pauseOverlay.classList.toggle('hidden', next !== 'paused');
    this.victoryOverlay.classList.toggle('hidden', next !== 'victory');
    this.deathOverlay.classList.toggle('hidden', next !== 'death');
    this.hud.classList.toggle('hidden', next === 'menu' || next === 'victory');
    document.body.classList.toggle('playing-cursor', next === 'playing');
    if (next !== 'playing' && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.lastMouseX = null;
    this.lastMouseY = null;
  }

  private startGame(): void {
    this.sound.unlock();
    this.elapsedMs = 0;
    this.loadLevel(0, false);
    this.setState('playing');
  }

  private togglePause(): void {
    if (this.state === 'playing') {
      this.setState('paused');
    } else if (this.state === 'paused') {
      this.setState('playing');
    }
  }

  private triggerDeath(): void {
    if (this.state !== 'playing') return;
    this.sound.playDeath();
    this.deathTimer = 0.95;
    this.setState('death');
  }

  private triggerVictory(): void {
    this.sound.playVictory();
    this.launchAnim = true;
    this.launchProgress = 0;

    const prevBest = Number(localStorage.getItem(BEST_TIME_KEY) || '0');
    let best = prevBest;
    if (!prevBest || this.elapsedMs < prevBest) {
      best = this.elapsedMs;
      localStorage.setItem(BEST_TIME_KEY, String(best));
    }
    this.victoryTime.textContent = formatTimePrecise(this.elapsedMs);
    this.victoryBestTime.textContent = formatTimePrecise(best);
    this.refreshBestTimeUI();
    this.setState('victory');
  }

  private updateTaskUI(): void {
    if (this.currentLevelIdx === 0) {
      this.hudTask.textContent = 'CROSS CARGO DECK TO AIRLOCK';
    } else if (this.currentLevelIdx === 1) {
      this.hudTask.textContent = this.relayActivated
        ? 'GATE OPEN — ENTER AIRLOCK'
        : 'ACTIVATE POWER RELAY SWITCH';
    } else {
      this.hudTask.textContent = 'REACH ESCAPE POD BEFORE 00:00';
    }
  }

  private refreshBestTimeUI(): void {
    const prevBest = Number(localStorage.getItem(BEST_TIME_KEY) || '0');
    this.menuBestTime.textContent = prevBest > 0 ? formatTimePrecise(prevBest) : '--:--.--';
  }

  private updateAudioButtons(): void {
    const label = `AUDIO: ${this.sound.isEnabled() ? 'ON' : 'OFF'}`;
    this.btnSoundMenu.textContent = label;
    this.btnSoundPause.textContent = label;
  }

  private detectMobileControls(): void {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (isTouch) {
      this.mobileControls.classList.remove('hidden');
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Escape' && (this.state === 'playing' || this.state === 'paused')) {
        this.togglePause();
        return;
      }
      if (e.code === 'Space' && !this.keys.has('Space')) {
        this.jumpQueued = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Free 3D mouse look (no left-click hold needed) + optional pointer lock on click
    const canvas = this.renderer.domElement;
    canvas.addEventListener('click', () => {
      if (this.state === 'playing' && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing') return;
      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === canvas) {
        dx = e.movementX;
        dy = e.movementY;
      } else {
        if (this.lastMouseX !== null && this.lastMouseY !== null) {
          dx = e.clientX - this.lastMouseX;
          dy = e.clientY - this.lastMouseY;
        }
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
      this.camYaw -= dx * 0.0045;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0035, 0.16, 1.05);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.012, 7, 22);
    }, { passive: false });

    document.getElementById('btn-play')!.addEventListener('click', () => this.startGame());
    document.getElementById('btn-play-again')!.addEventListener('click', () => this.startGame());
    document.getElementById('btn-pause')!.addEventListener('click', () => this.togglePause());
    document.getElementById('btn-resume')!.addEventListener('click', () => this.setState('playing'));
    document.getElementById('btn-restart')!.addEventListener('click', () => {
      this.loadLevel(this.currentLevelIdx, false);
    });
    document.getElementById('btn-menu-from-pause')!.addEventListener('click', () => {
      this.loadLevel(0, true);
      this.setState('menu');
    });
    document.getElementById('btn-menu-from-victory')!.addEventListener('click', () => {
      this.loadLevel(0, true);
      this.setState('menu');
    });

    const onSoundToggle = () => {
      this.sound.unlock();
      this.sound.toggle();
      this.updateAudioButtons();
    };
    this.btnSoundMenu.addEventListener('click', onSoundToggle);
    this.btnSoundPause.addEventListener('click', onSoundToggle);

    // Mobile virtual joystick
    const joyZone = document.getElementById('joystick-zone')!;
    const joyKnob = document.getElementById('joystick-knob')!;
    let joyOrigin: { x: number; y: number } | null = null;
    const maxDist = 40;

    joyZone.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      const rect = joyZone.getBoundingClientRect();
      joyOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      this.updateJoystick(t.clientX, t.clientY, joyOrigin, maxDist, joyKnob);
    }, { passive: true });

    joyZone.addEventListener('touchmove', (e) => {
      if (!joyOrigin) return;
      const t = e.touches[0];
      this.updateJoystick(t.clientX, t.clientY, joyOrigin, maxDist, joyKnob);
    }, { passive: true });

    const resetJoy = () => {
      joyOrigin = null;
      this.joyVec.x = 0;
      this.joyVec.y = 0;
      joyKnob.style.transform = 'translate(0px, 0px)';
    };
    joyZone.addEventListener('touchend', resetJoy);
    joyZone.addEventListener('touchcancel', resetJoy);

    document.getElementById('btn-mobile-jump')!.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.sound.unlock();
      this.jumpQueued = true;
    });
  }

  private updateJoystick(
    cx: number,
    cy: number,
    origin: { x: number; y: number },
    maxDist: number,
    knob: HTMLElement,
  ): void {
    let dx = cx - origin.x;
    let dy = cy - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) {
      dx = (dx / dist) * maxDist;
      dy = (dy / dist) * maxDist;
    }
    this.joyVec.x = dx / maxDist;
    this.joyVec.y = dy / maxDist;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private updateSimulation(dt: number): void {
    this.levelClock += dt;
    this.elapsedMs += dt * 1000;
    this.hudTimer.textContent = formatTime(this.elapsedMs);

    // Countdown timer for Level 3
    if (this.currentLevel.countdownSeconds) {
      this.countdownRemaining = Math.max(0, this.countdownRemaining - dt);
      this.hudCountdown.textContent = formatTime(this.countdownRemaining * 1000);
      if (this.countdownRemaining <= 0) {
        this.triggerDeath();
        return;
      }
    }

    // Update platforms
    for (const p of this.platforms) {
      p.prevPos.copy(p.mesh.position);

      if (p.def.kind === 'moving') {
        const amp = p.def.moveAmp ?? 3;
        const speed = p.def.moveSpeed ?? 1.2;
        const phase = p.def.movePhase ?? 0;
        const offset = Math.sin(this.levelClock * speed + phase) * amp;
        if (p.def.moveAxis === 'x') p.mesh.position.x = p.basePos.x + offset;
        else if (p.def.moveAxis === 'y') p.mesh.position.y = p.basePos.y + offset;
        else if (p.def.moveAxis === 'z') p.mesh.position.z = p.basePos.z + offset;
      } else if (p.def.kind === 'collapsing') {
        if (p.collapseState === 'shaking') {
          p.collapseTimer -= dt;
          p.mesh.position.x = p.basePos.x + (Math.random() - 0.5) * 0.14;
          p.mesh.position.z = p.basePos.z + (Math.random() - 0.5) * 0.14;
          if (p.collapseTimer <= 0) {
            p.collapseState = 'dropped';
            p.collapseTimer = 4.0;
            p.active = false;
            p.mesh.visible = false;
          }
        } else if (p.collapseState === 'dropped') {
          p.collapseTimer -= dt;
          if (p.collapseTimer <= 0) {
            p.collapseState = 'idle';
            p.active = true;
            p.mesh.visible = true;
            p.mesh.position.copy(p.basePos);
          }
        }
      } else if (p.def.kind === 'door' && p.doorOpen) {
        const targetY = p.basePos.y + 6.5;
        p.mesh.position.y = THREE.MathUtils.lerp(p.mesh.position.y, targetY, Math.min(1, dt * 4.5));
        if (p.mesh.position.y > p.basePos.y + 3.2) p.active = false;
      }

      p.vel.subVectors(p.mesh.position, p.prevPos);
    }

    // Carry player with moving platform
    if (this.grounded && this.standingPlatform) {
      this.playerPos.add(this.standingPlatform.vel);
    }

    // Read movement input
    let ix = this.joyVec.x;
    let iz = this.joyVec.y;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    const mag = Math.hypot(ix, iz);
    if (mag > 1) {
      ix /= mag;
      iz /= mag;
    }

    // Camera-relative movement direction
    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    const worldX = rightX * ix + forwardX * -iz;
    const worldZ = rightZ * ix + forwardZ * -iz;

    this.playerVel.x = worldX * MOVE_SPEED;
    this.playerVel.z = worldZ * MOVE_SPEED;

    // Face movement direction
    if (mag > 0.08) {
      const targetAngle = Math.atan2(worldX, worldZ) + Math.PI;
      this.playerGroup.rotation.y = targetAngle;
    }

    // Coyote time + jump
    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.coyoteTimer > 0) {
        this.playerVel.y = JUMP_SPEED;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.standingPlatform = null;
        this.sound.playJump();
      }
    }

    // Gravity
    this.playerVel.y -= GRAVITY * dt;

    // Integrate & resolve collisions
    const prevY = this.playerPos.y;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    this.playerPos.y += this.playerVel.y * dt;

    const wasGrounded = this.grounded;
    this.grounded = false;
    this.standingPlatform = null;

    for (const p of this.platforms) {
      if (!p.active) continue;
      const hx = p.def.w * 0.5 + PLAYER_RADIUS;
      const hz = p.def.d * 0.5 + PLAYER_RADIUS;
      const top = p.mesh.position.y + p.def.h * 0.5;
      const bottom = p.mesh.position.y - p.def.h * 0.5;

      const insideXZ =
        Math.abs(this.playerPos.x - p.mesh.position.x) < hx &&
        Math.abs(this.playerPos.z - p.mesh.position.z) < hz;

      if (!insideXZ) continue;

      if (p.def.kind === 'door') {
        if (this.playerPos.y < top && this.playerPos.y + PLAYER_HEIGHT > bottom) {
          this.playerPos.z = p.mesh.position.z + hz;
        }
        continue;
      }

      if (this.playerVel.y <= 0 && prevY >= top - 0.35 && this.playerPos.y <= top) {
        this.playerPos.y = top;
        this.playerVel.y = 0;
        this.grounded = true;
        this.standingPlatform = p;
        if (!wasGrounded) {
          this.landingSquash = 1.0;
          this.sound.playLand();
        }
        if (p.def.kind === 'collapsing' && p.collapseState === 'idle') {
          p.collapseState = 'shaking';
          p.collapseTimer = 0.6;
          this.sound.playTileShake();
        }
      }
    }

    this.playerGroup.position.copy(this.playerPos);

    // Update articulated 3D character animation
    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    this.animatePlayer(dt, moveSpeed);

    // Checkpoints
    for (const cp of this.checkpoints) {
      if (!cp.activated && Math.hypot(this.playerPos.x - cp.x, this.playerPos.z - cp.z) < 1.8) {
        cp.activated = true;
        this.checkpointPos.set(cp.x, cp.y + 0.6, cp.z);
        (cp.beacon.material as THREE.MeshBasicMaterial).color.setHex(0x22d3ee);
        this.sound.playCheckpoint();
      }
    }

    // Radio log triggers
    for (const l of this.logs) {
      if (!l.fired && Math.hypot(this.playerPos.x - l.x, this.playerPos.z - l.z) < l.radius) {
        l.fired = true;
        this.showRadio(l.message);
      }
    }

    // Relay switch
    if (this.currentLevel.relaySwitch && this.relayMesh && !this.relayActivated) {
      const sw = this.currentLevel.relaySwitch;
      this.relayMesh.rotation.y += dt * 2.5;
      if (Math.hypot(this.playerPos.x - sw.x, this.playerPos.z - sw.z) < 1.6) {
        this.relayActivated = true;
        (this.relayMesh.material as THREE.MeshStandardMaterial).color.setHex(0x22d3ee);
        (this.relayMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x22d3ee);
        for (const p of this.platforms) {
          if (p.def.kind === 'door') p.doorOpen = true;
        }
        this.sound.playRelay();
        this.updateTaskUI();
        this.showRadio('MIRA: "Backup power rerouted. Airlock ahead. Orbit decay accelerating."');
      }
    }

    // Steam hazards
    for (const s of this.steams) {
      const t = (this.levelClock + s.phase) % s.cycle;
      s.active = t < s.onDuration;
      s.mesh.visible = s.active;
      if (s.active) {
        const hitX = Math.abs(this.playerPos.x - s.x) < s.w * 0.5 + 0.2;
        const hitZ = Math.abs(this.playerPos.z - s.z) < s.d * 0.5 + 0.2;
        const hitY = this.playerPos.y < s.y + s.h * 0.5 && this.playerPos.y + PLAYER_HEIGHT > s.y - s.h * 0.5;
        if (hitX && hitZ && hitY) {
          this.triggerDeath();
          return;
        }
      }
    }

    // Patrolling flying drones
    for (const d of this.drones) {
      d.group.position.x = d.baseX + Math.sin(this.levelClock * d.speed + d.phase) * d.amp;
      d.group.position.y = d.baseY + Math.cos(this.levelClock * 2.5 + d.phase) * 0.25;
      d.group.rotation.y += dt * 1.2;
      if (this.playerPos.distanceTo(d.group.position) < 1.35) {
        this.triggerDeath();
        return;
      }
    }

    // Fall check
    if (this.playerPos.y < this.currentLevel.fallY) {
      this.triggerDeath();
      return;
    }

    // Goal check
    const g = this.currentLevel.goal;
    if (Math.hypot(this.playerPos.x - g.x, this.playerPos.z - g.z) < (g.isEscapePod ? 2.6 : 2.1)) {
      if (this.currentLevelIdx < LEVELS.length - 1) {
        this.sound.playCheckpoint();
        this.loadLevel(this.currentLevelIdx + 1, false);
      } else {
        this.triggerVictory();
      }
    }
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.state === 'playing') {
      this.updateSimulation(dt);
    } else if (this.state === 'menu') {
      this.animatePlayer(dt, 0);
    } else if (this.state === 'death') {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        this.resetPlayerToCheckpoint();
        if (this.currentLevel.countdownSeconds && this.countdownRemaining <= 0) {
          this.countdownRemaining = this.currentLevel.countdownSeconds;
        }
        this.setState('playing');
      }
    } else if (this.launchAnim && this.goalGroup) {
      this.launchProgress += dt;
      this.goalGroup.position.y += dt * 7.5;
      this.goalGroup.rotation.y += dt * 1.4;
    }

    // Smooth 3D orbit camera follow
    const offsetX = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const offsetY = Math.sin(this.camPitch) * this.camDist;
    const offsetZ = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const desiredCam = this.playerPos.clone().add(new THREE.Vector3(offsetX, offsetY, offsetZ));
    if (this.state === 'menu') {
      desiredCam.set(Math.sin(now * 0.0003) * 4, 8, 12);
    }
    this.camera.position.lerp(desiredCam, Math.min(1, dt * 7));
    this.camLookTarget.lerp(this.playerPos.clone().add(new THREE.Vector3(0, 1.15, 0)), Math.min(1, dt * 8));
    this.camera.lookAt(this.camLookTarget);

    // Subtle flickering emergency lights
    for (const f of this.flickerLights) {
      const flicker = Math.sin(now * 0.004 + f.phase) * Math.sin(now * 0.017 + f.phase * 2.1);
      f.light.intensity = f.baseIntensity + (flicker > 0.72 ? -1.4 : flicker * 0.35);
    }

    // Contact shadow visibility when airborne
    if (this.contactShadow) {
      this.contactShadow.visible = this.grounded;
    }

    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.loop);
  };
}

new DeadOrbitGame();
