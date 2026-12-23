import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SoundEngine } from './audio';
import { LEVELS, type LevelDef, type PlatformDef } from './levels';
import { createCrateTexture, createDeckTexture, createHazardTexture } from './textures';
import { populateLevelExtraAssets, populateSpaceExtraAssets } from './assetScatter';

type GameState = 'menu' | 'space' | 'playing' | 'paused' | 'death' | 'victory';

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

interface RuntimeBomb {
  label: string;
  group: THREE.Group;
  light: THREE.PointLight;
  x: number;
  y: number;
  z: number;
  defused: boolean;
  progress: number;
}

interface RuntimeTeammate {
  name: string;
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  rescued: boolean;
  mixer?: THREE.AnimationMixer;
  actions?: Map<string, THREE.AnimationAction>;
  activeAnim?: string;
}

interface SquadFollower {
  group: THREE.Group;
  mixer?: THREE.AnimationMixer;
  actions?: Map<string, THREE.AnimationAction>;
  activeAnim?: string;
}

interface RuntimeHostile {
  kind: 'ground' | 'flying' | 'boss';
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  baseX: number;
  hp: number;
  stunTimer: number;
  shootTimer: number;
  phase: number;
  alive: boolean;
}

interface RuntimePickup {
  kind: 'health' | 'energy';
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

interface Projectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  fromPlayer: boolean;
  life: number;
}

interface SpaceAsteroid {
  mesh: THREE.Mesh;
  rotSpeed: THREE.Vector3;
  radius: number;
}

interface SpaceEnemy {
  group: THREE.Group;
  hp: number;
  shootTimer: number;
  phase: number;
  alive: boolean;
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
  private spaceGroup = new THREE.Group();
  private playerGroup = new THREE.Group();
  private rigRoot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();
  private headGroup = new THREE.Group();
  private fusionCoreMesh: THREE.Mesh | null = null;
  private fpsWeaponGroup = new THREE.Group();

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
  private flickerLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];
  private contactShadow: THREE.Mesh | null = null;
  private deckTex: THREE.CanvasTexture;
  private hazardTex: THREE.CanvasTexture;
  private crateTex: THREE.CanvasTexture;

  private state: GameState = 'menu';
  private pausedFromState: 'space' | 'playing' = 'playing';
  private deathFromState: 'space' | 'playing' = 'playing';
  private fpsMode = false;
  private currentLevelIdx = 0;
  private currentLevel: LevelDef = LEVELS[0];

  private platforms: RuntimePlatform[] = [];
  private steams: RuntimeSteam[] = [];
  private checkpoints: RuntimeCheckpoint[] = [];
  private logs: RuntimeLog[] = [];
  private bombs: RuntimeBomb[] = [];
  private teammates: RuntimeTeammate[] = [];
  private hostiles: RuntimeHostile[] = [];
  private pickups: RuntimePickup[] = [];
  private projectiles: Projectile[] = [];
  private rescuedCount = 0;
  private followerGroups: SquadFollower[] = [];

  // Space prologue state
  private shipGroup = new THREE.Group();
  private shipPos = new THREE.Vector3(0, 0, 0);
  private shipZ = 0;
  private spaceAsteroids: SpaceAsteroid[] = [];
  private spaceEnemies: SpaceEnemy[] = [];
  private spaceKills = 0;
  private spaceTargetKills = 5;
  private spaceFireCd = 0;

  // Player on-foot state
  private playerPos = new THREE.Vector3(0, 2, 0);
  private playerVel = new THREE.Vector3();
  private checkpointPos = new THREE.Vector3(0, 2, 0);
  private grounded = false;
  private coyoteTimer = 0;
  private standingPlatform: RuntimePlatform | null = null;
  private hp = 100;
  private invulnTimer = 0;
  private fireCooldown = 0;
  private empCooldown = 0;
  private dashCooldown = 0;
  private empRing: THREE.Mesh | null = null;

  private elapsedMs = 0;
  private countdownRemaining = 0;
  private levelClock = 0;
  private radioTimeout: number | null = null;
  private deathTimer = 0;
  private launchAnim = false;

  // Input state
  private keys = new Set<string>();
  private joyVec = { x: 0, y: 0 };
  private jumpQueued = false;

  // Camera smooth state + free 3D mouse look
  private camYaw = 0;
  private camPitch = 0.36;
  private camDist = 12.5;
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
  private hudSquad = document.getElementById('hud-squad')!;
  private hudHp = document.getElementById('hud-hp')!;
  private hudCountdownWrap = document.getElementById('hud-countdown-wrap')!;
  private hudCountdown = document.getElementById('hud-countdown')!;
  private crosshair = document.getElementById('crosshair')!;
  private interactPrompt = document.getElementById('interact-prompt')!;
  private interactLabel = document.getElementById('interact-label')!;
  private interactBarFill = document.getElementById('interact-bar-fill')!;
  private abViewLabel = document.getElementById('ab-view-label')!;
  private chipEmp = document.getElementById('chip-emp')!;
  private abEmpLabel = document.getElementById('ab-emp-label')!;
  private chipDash = document.getElementById('chip-dash')!;
  private abDashLabel = document.getElementById('ab-dash-label')!;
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
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(0, 9, 13);

    this.scene.add(this.levelGroup);
    this.scene.add(this.spaceGroup);
    this.buildPlayer();
    this.scene.add(this.playerGroup);
    this.buildFpsWeapon();
    this.scene.add(this.camera);
    this.buildStarfield();

    this.loadLevel(0, true);
    this.refreshBestTimeUI();
    this.bindEvents();
    this.detectMobileControls();

    requestAnimationFrame(this.loop);
  }

  private buildFpsWeapon(): void {
    const gunBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.12, 0.48),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 }),
    );
    const barrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.05, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.8 }),
    );
    barrel.position.set(0, 0.03, -0.25);
    this.fpsWeaponGroup.add(gunBody, barrel);
    this.fpsWeaponGroup.position.set(0.28, -0.24, -0.48);
    this.fpsWeaponGroup.visible = false;
    this.camera.add(this.fpsWeaponGroup);
  }

  private buildPlayer(): void {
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

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.46), bodyMat);
    torso.position.y = 0.88;
    this.rigRoot.add(torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.5), armorMat);
    chestPlate.position.set(0, 0.96, -0.02);
    this.rigRoot.add(chestPlate);

    const chestLight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.06), amberMat);
    chestLight.position.set(0, 0.98, -0.28);
    this.rigRoot.add(chestLight);

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.38, 0);
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.4), bodyMat);
    this.headGroup.add(headMesh);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), coreMat);
    visor.position.set(0, 0.02, -0.19);
    this.headGroup.add(visor);
    this.rigRoot.add(this.headGroup);

    const armGeo = new THREE.BoxGeometry(0.18, 0.52, 0.18);
    const handGeo = new THREE.SphereGeometry(0.11, 8, 8);

    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.46, 1.14, 0);
    const leftArm = new THREE.Mesh(armGeo, bodyMat);
    leftArm.position.y = -0.26;
    const leftHand = new THREE.Mesh(handGeo, armorMat);
    leftHand.position.y = -0.54;
    this.leftArmPivot.add(leftArm, leftHand);
    this.rigRoot.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.46, 1.14, 0);
    const rightArm = new THREE.Mesh(armGeo, bodyMat);
    rightArm.position.y = -0.26;
    const rightHand = new THREE.Mesh(handGeo, armorMat);
    rightHand.position.y = -0.54;
    this.rightArmPivot.add(rightArm, rightHand);
    this.rigRoot.add(this.rightArmPivot);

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

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 1), coreMat);
    core.position.set(0, 0.9, 0.48);
    core.name = 'fusionCore';
    this.fusionCoreMesh = core;
    this.rigRoot.add(core);

    const coreLight = new THREE.PointLight(0x22d3ee, 4.5, 10);
    coreLight.position.set(0, 0.95, 0.6);
    this.rigRoot.add(coreLight);

    this.gltfLoader.load(
      './models/unit04.gltf',
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0.01 ? 1.85 / size.y : 1;
        model.scale.setScalar(scale);
        model.rotation.y = Math.PI;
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
      () => {},
    );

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

  private playClip(
    actor: { mixer?: THREE.AnimationMixer; actions?: Map<string, THREE.AnimationAction>; activeAnim?: string },
    keyword: string,
  ): void {
    if (!actor.mixer || !actor.actions || actor.actions.size === 0) return;
    let chosen = '';
    for (const key of actor.actions.keys()) {
      if (key.includes(keyword)) {
        chosen = key;
        break;
      }
    }
    if (!chosen) chosen = actor.actions.keys().next().value ?? '';
    if (!chosen || chosen === actor.activeAnim) return;

    const prev = actor.activeAnim ? actor.actions.get(actor.activeAnim) : undefined;
    const next = actor.actions.get(chosen);
    if (next) {
      next.reset().fadeIn(0.15).play();
      if (prev) prev.fadeOut(0.15);
      actor.activeAnim = chosen;
    }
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
    if (!chosenKey) chosenKey = this.playerActions.keys().next().value ?? '';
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
      if (!this.grounded) this.playPlayerAction('jump');
      else if (runFactor > 0.12) this.playPlayerAction('run');
      else this.playPlayerAction('idle');
    }

    if (!this.grounded) {
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -1.1, dt * 10);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -1.1, dt * 10);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.45, dt * 10);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, -0.35, dt * 10);
    } else if (runFactor > 0.08) {
      const stride = Math.sin(this.animTime * 13.5);
      this.leftLegPivot.rotation.x = stride * 0.85 * runFactor;
      this.rightLegPivot.rotation.x = -stride * 0.85 * runFactor;
      this.leftArmPivot.rotation.x = -stride * 0.72 * runFactor;
      this.rightArmPivot.rotation.x = stride * 0.72 * runFactor;
      this.rigRoot.position.y = Math.abs(Math.cos(this.animTime * 13.5)) * 0.09 * runFactor;
    } else {
      const breath = Math.sin(this.animTime * 2.8);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0, dt * 10);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0, dt * 10);
      this.rigRoot.position.y = breath * 0.03;
    }

    const sy = 1 - this.landingSquash * 0.16;
    const sxz = 1 + this.landingSquash * 0.1;
    this.rigRoot.scale.set(sxz, sy, sxz);

    if (this.fusionCoreMesh) {
      this.fusionCoreMesh.rotation.y += dt * 2.6;
      this.fusionCoreMesh.rotation.x += dt * 1.3;
    }
  }

  private buildStarfield(): void {
    const count = 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 200;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 120;
      positions[i * 3 + 2] = -Math.random() * 200 + 30;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.48, transparent: true, opacity: 0.88 });
    this.starfield = new THREE.Points(geo, mat);
    this.scene.add(this.starfield);
  }

  private clearProjectiles(): void {
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
    }
    this.projectiles = [];
  }

  private clearSpaceStage(): void {
    while (this.spaceGroup.children.length > 0) {
      this.spaceGroup.remove(this.spaceGroup.children[0]);
    }
    this.spaceAsteroids = [];
    this.spaceEnemies = [];
  }

  private startSpacePrologue(): void {
    this.clearLevel();
    this.clearSpaceStage();
    this.clearProjectiles();

    this.levelGroup.visible = false;
    this.playerGroup.visible = false;
    this.spaceGroup.visible = true;
    this.fpsWeaponGroup.visible = false;
    if (this.starfield) this.starfield.visible = true;

    this.scene.background = new THREE.Color(0x03060d);
    this.scene.fog = new THREE.Fog(0x03060d, 35, 130);

    const amb = new THREE.AmbientLight(0xdbeafe, 0.85);
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(10, 20, 15);
    this.spaceGroup.add(amb, dir);

    this.shipPos.set(0, 0, 0);
    this.shipZ = 0;
    this.hp = 100;
    this.spaceKills = 0;
    this.hudHp.textContent = '100%';
    this.hudLevel.textContent = '00 / ORBITAL APPROACH';
    this.hudTask.textContent = `DESTROY ALIEN SHIPS (0/${this.spaceTargetKills})`;
    this.hudSquad.textContent = '0 / 2 RESCUED';
    this.hudCountdownWrap.classList.add('hidden');

    this.shipGroup = new THREE.Group();
    const fallbackShip = new THREE.Mesh(
      new THREE.ConeGeometry(0.9, 2.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, metalness: 0.6, roughness: 0.3 }),
    );
    fallbackShip.rotation.x = -Math.PI / 2;
    this.shipGroup.add(fallbackShip);
    this.spaceGroup.add(this.shipGroup);

    this.gltfLoader.load(
      './models/escape_pod.gltf',
      (gltf) => {
        const ship = gltf.scene;
        const box = new THREE.Box3().setFromObject(ship);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        if (maxDim > 0.01) ship.scale.setScalar(3.2 / maxDim);
        ship.rotation.y = Math.PI;
        this.shipGroup.remove(fallbackShip);
        this.shipGroup.add(ship);
      },
      undefined,
      () => {},
    );

    // Giant orbital planets in space backdrop
    const loadPlanet = (url: string, x: number, y: number, z: number, scale: number) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const p = gltf.scene;
          p.scale.setScalar(scale);
          p.position.set(x, y, z);
          this.spaceGroup.add(p);
        },
        undefined,
        () => {},
      );
    };
    loadPlanet('./models/planet_1.gltf', -42, 18, -115, 9);
    loadPlanet('./models/planet_2.gltf', 48, -14, -140, 12);
    populateSpaceExtraAssets(this.gltfLoader, this.spaceGroup);

    // Asteroid field (with centered GLTF rocks + accurate collision radius)
    const astMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, metalness: 0.15 });
    for (let i = 0; i < 36; i++) {
      const r = 1.4 + Math.random() * 1.8;
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), astMat);
      mesh.position.set(
        (Math.random() - 0.5) * 26,
        (Math.random() - 0.5) * 14,
        -25 - Math.random() * 130,
      );
      this.spaceGroup.add(mesh);
      this.spaceAsteroids.push({
        mesh,
        rotSpeed: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
        radius: r,
      });
    }
    this.gltfLoader.load(
      './models/rock_large.gltf',
      (gltf) => {
        for (let i = 0; i < this.spaceAsteroids.length; i++) {
          const clone = gltf.scene.clone();
          const box = new THREE.Box3().setFromObject(clone);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          const targetDiam = this.spaceAsteroids[i].radius * 2.1;
          const scale = maxDim > 0.01 ? targetDiam / maxDim : 1;
          clone.position.sub(center).multiplyScalar(scale);
          clone.scale.setScalar(scale);

          const wrap = new THREE.Mesh(
            new THREE.BoxGeometry(0.01, 0.01, 0.01),
            new THREE.MeshBasicMaterial({ visible: false }),
          );
          wrap.position.copy(this.spaceAsteroids[i].mesh.position);
          wrap.add(clone);
          this.spaceGroup.remove(this.spaceAsteroids[i].mesh);
          this.spaceGroup.add(wrap);
          this.spaceAsteroids[i].mesh = wrap;
        }
      },
      undefined,
      () => {},
    );

    // Alien interceptors
    for (let i = 0; i < this.spaceTargetKills; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.9, 0),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.9 }),
      );
      g.add(core);
      g.position.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 8, -32 - i * 18);
      this.spaceGroup.add(g);

      this.gltfLoader.load(
        './models/enemy_flying.gltf',
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(2.8 / maxDim);
          g.remove(core);
          g.add(obj);
        },
        undefined,
        () => {},
      );

      this.spaceEnemies.push({
        group: g,
        hp: 3,
        shootTimer: 1.2 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        alive: true,
      });
    }

    this.setState('space');
    this.showRadio('MIRA: "Aegis-9 distress beacon locked! Clear the alien interceptors through the asteroid field!"');
  }

  private clearLevel(): void {
    while (this.levelGroup.children.length > 0) {
      this.levelGroup.remove(this.levelGroup.children[0]);
    }
    this.platforms = [];
    this.steams = [];
    this.checkpoints = [];
    this.logs = [];
    this.bombs = [];
    this.teammates = [];
    this.hostiles = [];
    this.pickups = [];
    this.followerGroups = [];
    this.goalGroup = null;
    this.relayMesh = null;
    this.relayActivated = false;
    this.flickerLights = [];
    this.standingPlatform = null;
    this.launchAnim = false;
  }

  private loadLevel(index: number, keepMenuState = false): void {
    this.clearLevel();
    this.clearSpaceStage();
    this.clearProjectiles();

    this.spaceGroup.visible = false;
    this.levelGroup.visible = true;
    this.playerGroup.visible = !this.fpsMode;
    this.fpsWeaponGroup.visible = this.fpsMode && !keepMenuState;

    this.currentLevelIdx = index;
    const def = LEVELS[index];
    this.currentLevel = def;
    this.levelClock = 0;
    this.hp = 100;
    this.hudHp.textContent = '100%';

    this.scene.background = new THREE.Color(def.bgColor);
    this.scene.fog = new THREE.Fog(def.fogColor, def.fogNear, def.fogFar);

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

    if (index === 0 || index === 1) {
      const ribMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.45 });
      const stripMat = new THREE.MeshBasicMaterial({ color: def.accentColor, transparent: true, opacity: 0.55 });
      for (let z = 0; z >= -64; z -= 16) {
        const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.9), ribMat);
        leftPillar.position.set(-7.5, 4.2, z);
        const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.9), ribMat);
        rightPillar.position.set(7.5, 4.2, z);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.8, 1.0), ribMat);
        beam.position.set(0, 9.8, z);
        const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.12, 0.25), stripMat);
        lightStrip.position.set(0, 9.35, z);
        const pt = new THREE.PointLight(def.accentColor, 3.2, 22);
        pt.position.set(0, 8.8, z);
        this.levelGroup.add(leftPillar, rightPillar, beam, lightStrip, pt);
        this.flickerLights.push({ light: pt, baseIntensity: 3.2, phase: Math.abs(z) * 0.37 });
      }
    }

    if (index === 1) {
      const pit = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 95),
        new THREE.MeshBasicMaterial({ color: 0x7f1d1d, transparent: true, opacity: 0.45 }),
      );
      pit.rotation.x = -Math.PI / 2;
      pit.position.set(0, -6.5, -34);
      this.levelGroup.add(pit);
    }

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
        () => {},
      );
    };

    if (index === 0) {
      placeGLTF('./models/cargo_depot.glb', -11.5, 0.5, -24, 14, Math.PI * 0.5);
      placeGLTF('./models/cargo_depot.glb', 11.5, 1.5, -48, 12, -Math.PI * 0.5);
      placeGLTF('./models/rover.gltf', -2.6, 2.55, -65.5, 2.8, Math.PI * 0.35);
      placeGLTF('./models/geodesic_dome.gltf', 14, 0, -14, 10, 0);
      placeGLTF('./models/solar_panel.gltf', -14, 1, -52, 9, Math.PI * 0.25);
      placeGLTF('./models/roof_antenna.gltf', 10, 2, -62, 6, 0);
    } else if (index === 1) {
      placeGLTF('./models/mech.gltf', -3.0, 0.55, -31.5, 3.2, Math.PI * 0.3);
      placeGLTF('./models/rover_2.gltf', 2.8, 1.55, -63.5, 2.8, -Math.PI * 0.4);
      placeGLTF('./models/base_large.gltf', -16, -1, -30, 14, Math.PI * 0.5);
      placeGLTF('./models/roof_radar.gltf', 14, 1, -45, 7, -Math.PI * 0.3);
    } else {
      placeGLTF('./models/planet_1.gltf', -36, 12, -75, 8, 0);
      placeGLTF('./models/planet_2.gltf', 38, -10, -90, 10, 0);
      placeGLTF('./models/solar_panel.gltf', -12, 2, -32, 8, Math.PI * 0.5);
      placeGLTF('./models/roof_antenna.gltf', 12, 2, -64, 7, 0);
    }
    populateLevelExtraAssets(this.gltfLoader, this.levelGroup, index);

    // Platforms
    const solidMat = new THREE.MeshStandardMaterial({ map: this.deckTex, color: 0xcbd5e1, metalness: 0.48, roughness: 0.58 });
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

    // Crates (using real Pickup_Crate GLTF with box fallback)
    const crateMat = new THREE.MeshStandardMaterial({ map: this.crateTex, color: 0xdbeafe, roughness: 0.68, metalness: 0.28 });
    for (const c of def.crates) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), crateMat);
      m.position.set(c.x, c.y, c.z);
      this.levelGroup.add(m);
      this.gltfLoader.load(
        './models/pickup_crate.gltf',
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(c.w / maxDim);
          obj.position.set(c.x, c.y - c.h * 0.45, c.z);
          m.visible = false;
          this.levelGroup.add(obj);
        },
        undefined,
        () => {},
      );
    }

    // Health & Energy Pickups
    const spawnPickup = (kind: 'health' | 'energy', x: number, y: number, z: number) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      this.levelGroup.add(group);
      this.pickups.push({ kind, group, x, y, z, collected: false });
      const url = kind === 'health' ? './models/pickup_health.gltf' : './models/pickup_thunder.gltf';
      this.gltfLoader.load(
        url,
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(1.1 / maxDim);
          group.add(obj);
        },
        undefined,
        () => {},
      );
    };

    if (index === 0) {
      spawnPickup('health', 0, 1.8, -26);
      spawnPickup('energy', 0, 2.8, -48);
    } else if (index === 1) {
      spawnPickup('health', -2.0, 0.9, -31);
      spawnPickup('energy', 0, 1.9, -53.5);
    } else {
      spawnPickup('health', 0, 1.9, -31);
      spawnPickup('energy', 0, 2.9, -66);
      // Alien Boss guarding Escape Pod
      const bossGroup = new THREE.Group();
      bossGroup.position.set(0, 2.5, -67);
      this.levelGroup.add(bossGroup);
      this.gltfLoader.load(
        './models/enemy_large.gltf',
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar(2.6 / maxDim);
          bossGroup.add(obj);
        },
        undefined,
        () => {},
      );
      this.hostiles.push({
        kind: 'boss',
        group: bossGroup,
        x: 0,
        y: 2.5,
        z: -67,
        baseX: 0,
        hp: 6,
        stunTimer: 0,
        shootTimer: 1.2,
        phase: 0,
        alive: true,
      });
    }

    // Checkpoints
    for (const cp of def.checkpoints) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.05, 0.14, 16),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0xf59e0b, emissiveIntensity: 0.8 }),
      );
      pad.position.set(cp.x, cp.y + 0.04, cp.z);
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 2.2, 8),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.55 }),
      );
      beacon.position.set(cp.x, cp.y + 1.2, cp.z);
      this.levelGroup.add(pad, beacon);
      this.checkpoints.push({ x: cp.x, y: cp.y, z: cp.z, beacon, activated: false });
    }

    // Alien Bombs
    for (const b of def.bombs) {
      const group = new THREE.Group();
      group.position.set(b.x, b.y, b.z);
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.45, 0),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 }),
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.65, 0.06, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      ring.rotation.x = Math.PI / 2;
      const light = new THREE.PointLight(0xef4444, 4, 8);
      light.position.y = 0.6;
      group.add(core, ring, light);
      this.levelGroup.add(group);
      this.bombs.push({ label: b.label, group, light, x: b.x, y: b.y, z: b.z, defused: false, progress: 0 });
    }

    // Teammates to rescue
    for (const tm of def.teammates) {
      const group = new THREE.Group();
      group.position.set(tm.x, tm.y, tm.z);
      const marker = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 1.8, 8),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.5 }),
      );
      marker.position.y = 1.2;
      group.add(marker);
      this.levelGroup.add(group);

      const entry: RuntimeTeammate = { name: tm.name, group, x: tm.x, y: tm.y, z: tm.z, rescued: false };
      this.teammates.push(entry);

      this.gltfLoader.load(
        tm.model,
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          box.getSize(size);
          if (size.y > 0.01) model.scale.setScalar(1.75 / size.y);
          group.add(model);
          if (gltf.animations && gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(model);
            const actions = new Map<string, THREE.AnimationAction>();
            for (const clip of gltf.animations) {
              actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
            }
            entry.mixer = mixer;
            entry.actions = actions;
            this.playClip(entry, 'idle');
          }
        },
        undefined,
        () => {},
      );
    }

    // Rescued squad followers already with us
    const squadModels = ['./models/teammate_1.gltf', './models/teammate_2.gltf'];
    for (let i = 0; i < this.rescuedCount; i++) {
      const fg = new THREE.Group();
      fg.position.set(def.spawn.x + (i === 0 ? -1.4 : 1.4), def.spawn.y, def.spawn.z + 1.5);
      this.levelGroup.add(fg);
      const follower: SquadFollower = { group: fg };
      this.followerGroups.push(follower);
      this.gltfLoader.load(
        squadModels[i % squadModels.length],
        (gltf) => {
          const m = gltf.scene;
          const box = new THREE.Box3().setFromObject(m);
          const s = new THREE.Vector3();
          box.getSize(s);
          if (s.y > 0.01) m.scale.setScalar(1.75 / s.y);
          fg.add(m);
          if (gltf.animations && gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(m);
            const actions = new Map<string, THREE.AnimationAction>();
            for (const clip of gltf.animations) {
              actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
            }
            follower.mixer = mixer;
            follower.actions = actions;
            this.playClip(follower, 'idle');
          }
        },
        undefined,
        () => {},
      );
    }

    // Alien Hostiles
    for (const h of def.hostiles) {
      const group = new THREE.Group();
      group.position.set(h.x, h.y, h.z);
      const fallback = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 1.2, 0.8),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.7 }),
      );
      fallback.position.y = 0.6;
      group.add(fallback);
      this.levelGroup.add(group);

      const url = h.kind === 'flying' ? './models/enemy_flying.gltf' : './models/enemy_small.gltf';
      this.gltfLoader.load(
        url,
        (gltf) => {
          const obj = gltf.scene;
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (maxDim > 0.01) obj.scale.setScalar((h.kind === 'flying' ? 1.8 : 1.55) / maxDim);
          group.remove(fallback);
          group.add(obj);
        },
        undefined,
        () => {},
      );

      this.hostiles.push({
        kind: h.kind,
        group,
        x: h.x,
        y: h.y,
        z: h.z,
        baseX: h.x,
        hp: h.hp,
        stunTimer: 0,
        shootTimer: 1.0 + Math.random(),
        phase: Math.random() * Math.PI * 2,
        alive: true,
      });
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

    // Relay Switch
    if (def.relaySwitch) {
      const sw = def.relaySwitch;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.2, 0.55), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
      post.position.set(sw.x, sw.y - 0.1, sw.z);
      this.relayMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.8 }),
      );
      this.relayMesh.position.set(sw.x, sw.y + 0.9, sw.z);
      this.levelGroup.add(post, this.relayMesh);
    }

    this.logs = def.logs.map((l) => ({ ...l, fired: false }));

    // Goal
    const g = def.goal;
    this.goalGroup = new THREE.Group();
    this.goalGroup.position.set(g.x, g.y, g.z);
    if (g.isEscapePod) {
      const glow = new THREE.PointLight(0x22d3ee, 8, 18);
      glow.position.y = 2;
      this.goalGroup.add(glow);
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
          currentGoal.add(ship);
        },
        undefined,
        () => {},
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

    this.checkpointPos.set(def.spawn.x, def.spawn.y, def.spawn.z);
    this.resetPlayerToCheckpoint();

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
    this.hudSquad.textContent = `${this.rescuedCount} / 2 RESCUED`;
    this.updateTaskUI();

    if (!keepMenuState) {
      this.setState('playing');
    }
  }

  private resetPlayerToCheckpoint(): void {
    this.playerPos.copy(this.checkpointPos);
    this.playerVel.set(0, 0, 0);
    this.hp = 100;
    this.hudHp.textContent = '100%';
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
    if (this.radioTimeout !== null) window.clearTimeout(this.radioTimeout);
    this.radioTimeout = window.setTimeout(() => {
      this.radioBanner.classList.add('hidden');
    }, 3600);
  }

  private setState(next: GameState): void {
    this.state = next;
    this.menuOverlay.classList.toggle('hidden', next !== 'menu');
    this.pauseOverlay.classList.toggle('hidden', next !== 'paused');
    this.victoryOverlay.classList.toggle('hidden', next !== 'victory');
    this.deathOverlay.classList.toggle('hidden', next !== 'death');
    this.hud.classList.toggle('hidden', next === 'menu' || next === 'victory');

    const active = next === 'playing' || next === 'space';
    document.body.classList.toggle('playing-cursor', active);
    this.crosshair.classList.toggle('hidden', !(next === 'space' || (next === 'playing' && this.fpsMode)));
    this.fpsWeaponGroup.visible = next === 'playing' && this.fpsMode;
    this.playerGroup.visible = next === 'playing' && !this.fpsMode;
    if (!active) this.interactPrompt.classList.add('hidden');

    if (!active && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.lastMouseX = null;
    this.lastMouseY = null;
  }

  private startGame(): void {
    this.sound.unlock();
    this.elapsedMs = 0;
    this.rescuedCount = 0;
    this.fpsMode = false;
    this.abViewLabel.textContent = '3RD PERSON';
    this.startSpacePrologue();
  }

  private togglePause(): void {
    if (this.state === 'playing' || this.state === 'space') {
      this.pausedFromState = this.state;
      this.setState('paused');
    } else if (this.state === 'paused') {
      this.setState(this.pausedFromState);
    }
  }

  private toggleFpsMode(): void {
    if (this.state !== 'playing') return;
    this.fpsMode = !this.fpsMode;
    this.abViewLabel.textContent = this.fpsMode ? 'RGB FPS' : '3RD PERSON';
    this.playerGroup.visible = !this.fpsMode;
    this.fpsWeaponGroup.visible = this.fpsMode;
    this.crosshair.classList.toggle('hidden', !this.fpsMode);
  }

  private firePlayerShot(): void {
    if (this.state === 'space') {
      if (this.spaceFireCd > 0) return;
      this.spaceFireCd = 0.16;
      this.sound.playShoot();
      const dir = new THREE.Vector3(0, 0, -1).normalize();
      for (const side of [-0.65, 0.65]) {
        const bolt = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0x22d3ee }),
        );
        bolt.position.set(this.shipPos.x + side, this.shipPos.y, this.shipZ - 1.8);
        this.scene.add(bolt);
        this.projectiles.push({ mesh: bolt, vel: dir.clone().multiplyScalar(85), fromPlayer: true, life: 1.5 });
      }
      return;
    }

    if (this.state !== 'playing' || this.fireCooldown > 0) return;
    this.fireCooldown = 0.2;
    this.sound.playShoot();

    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const origin = this.fpsMode
      ? this.camera.position.clone().addScaledVector(camDir, 0.7)
      : this.playerPos.clone().add(new THREE.Vector3(0, 1.15, 0));

    let dir: THREE.Vector3;
    if (this.fpsMode) {
      dir = camDir.clone().normalize();
    } else {
      // Horizontal camera forward in 3rd-person so shots don't dive into the floor
      dir = new THREE.Vector3(camDir.x, 0, camDir.z);
      if (dir.lengthSq() < 0.001) dir.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      dir.normalize();

      // Gentle aim-assist toward any live alien hostile in a forward cone
      let bestScore = 0.86; // ~30 deg cone
      let bestTarget: THREE.Vector3 | null = null;
      for (const h of this.hostiles) {
        if (!h.alive) continue;
        const targetPos = h.group.position.clone().add(new THREE.Vector3(0, 0.85, 0));
        const toEnemy = targetPos.clone().sub(origin);
        const dist = toEnemy.length();
        if (dist > 32 || dist < 0.2) continue;
        toEnemy.normalize();
        const dot = dir.dot(new THREE.Vector3(toEnemy.x, 0, toEnemy.z).normalize());
        if (dot > bestScore) {
          bestScore = dot;
          bestTarget = toEnemy;
        }
      }
      if (bestTarget) dir = bestTarget;
    }

    const bolt = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee }),
    );
    bolt.position.copy(origin).addScaledVector(dir, 0.55);
    this.scene.add(bolt);
    this.projectiles.push({ mesh: bolt, vel: dir.multiplyScalar(48), fromPlayer: true, life: 1.5 });
  }

  private triggerEMP(): void {
    if (this.state !== 'playing' || this.empCooldown > 0) return;
    this.empCooldown = 6.0;
    this.sound.playEMP();

    // Shockwave ring
    if (this.empRing) this.scene.remove(this.empRing);
    this.empRing = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.9, 28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    this.empRing.rotation.x = -Math.PI / 2;
    this.empRing.position.copy(this.playerPos).add(new THREE.Vector3(0, 0.3, 0));
    this.scene.add(this.empRing);

    // Stun & damage nearby hostiles + stabilize collapsing tiles
    for (const h of this.hostiles) {
      if (h.alive && Math.hypot(h.x - this.playerPos.x, h.z - this.playerPos.z) < 11) {
        h.stunTimer = 3.5;
        h.hp -= 1;
        if (h.hp <= 0) {
          h.alive = false;
          h.group.visible = false;
          this.sound.playExplosion();
        }
      }
    }
    for (const p of this.platforms) {
      if (p.def.kind === 'collapsing' && p.collapseState === 'shaking') {
        p.collapseState = 'idle';
        p.mesh.position.copy(p.basePos);
      }
    }
  }

  private triggerDash(): void {
    if (this.state !== 'playing' || this.dashCooldown > 0) return;
    this.dashCooldown = 3.5;
    this.invulnTimer = 0.45;
    this.sound.playDash();

    const dir = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw)).normalize();
    this.playerPos.addScaledVector(dir, 3.8);
    this.playerVel.y = Math.max(this.playerVel.y, 2.5);
  }

  private damagePlayer(amount: number): void {
    if (this.invulnTimer > 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.55;
    this.hudHp.textContent = `${this.hp}%`;
    if (this.hp <= 0) {
      this.triggerDeath();
    }
  }

  private triggerDeath(): void {
    if (this.state !== 'playing' && this.state !== 'space') return;
    this.deathFromState = this.state;
    this.sound.playDeath();
    this.deathTimer = 0.95;
    this.setState('death');
  }

  private triggerVictory(): void {
    this.sound.playVictory();
    this.launchAnim = true;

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

  private allSectorTasksDone(): boolean {
    const bombsDone = this.bombs.every((b) => b.defused);
    const teamDone = this.teammates.every((t) => t.rescued);
    const relayDone = !this.currentLevel.relaySwitch || this.relayActivated;
    return bombsDone && teamDone && relayDone;
  }

  private updateTaskUI(): void {
    const bombPending = this.bombs.find((b) => !b.defused);
    const tmPending = this.teammates.find((t) => !t.rescued);
    if (bombPending) {
      this.hudTask.textContent = `DEFUSE ${bombPending.label} [E]`;
    } else if (this.currentLevel.relaySwitch && !this.relayActivated) {
      this.hudTask.textContent = 'ACTIVATE POWER RELAY SWITCH';
    } else if (tmPending) {
      this.hudTask.textContent = `RESCUE ${tmPending.name} [E]`;
    } else if (this.currentLevelIdx === 2) {
      this.hudTask.textContent = 'BOARD ESCAPE POD WITH SQUAD';
    } else {
      this.hudTask.textContent = 'ENTER AIRLOCK TO NEXT SECTOR';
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
    if (isTouch) this.mobileControls.classList.remove('hidden');
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'Escape' && (this.state === 'playing' || this.state === 'space' || this.state === 'paused')) {
        this.togglePause();
        return;
      }
      if (e.code === 'KeyV' && !e.repeat) this.toggleFpsMode();
      if (e.code === 'KeyQ' && !e.repeat) this.triggerEMP();
      if (e.code === 'KeyR' && !e.repeat) this.triggerDash();
      if (e.code === 'KeyF' && !e.repeat) this.firePlayerShot();
      if (e.code === 'Space' && !this.keys.has('Space')) {
        if (this.state === 'space') this.firePlayerShot();
        else this.jumpQueued = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const canvas = this.renderer.domElement;
    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (this.state === 'playing' || this.state === 'space') {
        this.firePlayerShot();
      }
    });
    canvas.addEventListener('click', () => {
      if ((this.state === 'playing' || this.state === 'space') && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' && this.state !== 'space') return;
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
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0035, -0.35, 1.05);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.012, 6, 22);
    }, { passive: false });

    document.getElementById('btn-play')!.addEventListener('click', () => this.startGame());
    document.getElementById('btn-play-again')!.addEventListener('click', () => this.startGame());
    document.getElementById('btn-pause')!.addEventListener('click', () => this.togglePause());
    document.getElementById('btn-resume')!.addEventListener('click', () => this.setState(this.pausedFromState));
    document.getElementById('btn-restart')!.addEventListener('click', () => {
      if (this.pausedFromState === 'space') this.startSpacePrologue();
      else this.loadLevel(this.currentLevelIdx, false);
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

  private updateJoystick(cx: number, cy: number, origin: { x: number; y: number }, maxDist: number, knob: HTMLElement): void {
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

  private updateSpacePrologue(dt: number): void {
    this.elapsedMs += dt * 1000;
    this.hudTimer.textContent = formatTime(this.elapsedMs);
    this.spaceFireCd = Math.max(0, this.spaceFireCd - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);

    // Move ship forward & steer
    this.shipZ -= dt * 20;
    let sx = 0;
    let sy = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sy += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sy -= 1;

    this.shipPos.x = THREE.MathUtils.clamp(this.shipPos.x + sx * dt * 14, -12, 12);
    this.shipPos.y = THREE.MathUtils.clamp(this.shipPos.y + sy * dt * 10, -7, 7);
    this.shipGroup.position.set(this.shipPos.x, this.shipPos.y, this.shipZ);
    this.shipGroup.rotation.z = THREE.MathUtils.lerp(this.shipGroup.rotation.z, -sx * 0.4, dt * 8);

    // Asteroids
    for (const a of this.spaceAsteroids) {
      a.mesh.rotation.x += a.rotSpeed.x * dt;
      a.mesh.rotation.y += a.rotSpeed.y * dt;
      if (a.mesh.position.z > this.shipZ + 12) {
        a.mesh.position.z -= 150;
        a.mesh.position.x = (Math.random() - 0.5) * 26;
        a.mesh.position.y = (Math.random() - 0.5) * 14;
      }
      if (a.mesh.position.distanceTo(this.shipGroup.position) < a.radius + 1.45) {
        this.sound.playExplosion();
        this.damagePlayer(25);
        this.showRadio('MIRA: "Hull impact! Watch those asteroids!"');
        a.mesh.position.z -= 140;
        a.mesh.position.x = (Math.random() - 0.5) * 26;
        a.mesh.position.y = (Math.random() - 0.5) * 14;
      }
    }

    // Alien interceptors
    for (const e of this.spaceEnemies) {
      if (!e.alive) continue;
      e.group.position.z = this.shipZ - 26 - Math.sin(this.elapsedMs * 0.001 + e.phase) * 5;
      e.group.position.x = Math.sin(this.elapsedMs * 0.0014 + e.phase) * 8;
      e.group.position.y = Math.cos(this.elapsedMs * 0.0011 + e.phase) * 4;
      e.shootTimer -= dt;
      if (e.shootTimer <= 0) {
        e.shootTimer = 2.0 + Math.random() * 1.2;
        const dir = this.shipGroup.position.clone().sub(e.group.position).normalize();
        const bolt = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xef4444 }),
        );
        bolt.position.copy(e.group.position);
        this.scene.add(bolt);
        this.projectiles.push({ mesh: bolt, vel: dir.multiplyScalar(36), fromPlayer: false, life: 2.2 });
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      let remove = p.life <= 0;

      if (p.fromPlayer) {
        for (const e of this.spaceEnemies) {
          if (e.alive && p.mesh.position.distanceTo(e.group.position) < 2.4) {
            e.hp -= 1;
            remove = true;
            if (e.hp <= 0) {
              e.alive = false;
              e.group.visible = false;
              this.spaceKills += 1;
              this.sound.playExplosion();
              this.hudTask.textContent = `DESTROY ALIEN SHIPS (${this.spaceKills}/${this.spaceTargetKills})`;
            }
            break;
          }
        }
        if (!remove) {
          for (const a of this.spaceAsteroids) {
            if (p.mesh.position.distanceTo(a.mesh.position) < a.radius + 0.6) {
              remove = true;
              this.sound.playExplosion();
              a.mesh.position.z -= 140;
              a.mesh.position.x = (Math.random() - 0.5) * 26;
              a.mesh.position.y = (Math.random() - 0.5) * 14;
              break;
            }
          }
        }
      } else if (p.mesh.position.distanceTo(this.shipGroup.position) < 1.5) {
        this.damagePlayer(20);
        remove = true;
      }

      if (remove) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Camera behind ship
    this.camera.position.set(this.shipPos.x * 0.75, this.shipPos.y + 3.2, this.shipZ + 11.5);
    this.camera.lookAt(this.shipPos.x, this.shipPos.y, this.shipZ - 14);

    if (this.spaceKills >= this.spaceTargetKills) {
      this.sound.playExplosion();
      this.loadLevel(0, false);
    }
  }

  private updateSimulation(dt: number): void {
    this.levelClock += dt;
    this.elapsedMs += dt * 1000;
    this.hudTimer.textContent = formatTime(this.elapsedMs);

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.empCooldown = Math.max(0, this.empCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);

    this.chipEmp.classList.toggle('cooldown', this.empCooldown > 0);
    this.abEmpLabel.textContent = this.empCooldown > 0 ? `EMP (${Math.ceil(this.empCooldown)}s)` : 'EMP PULSE';
    this.chipDash.classList.toggle('cooldown', this.dashCooldown > 0);
    this.abDashLabel.textContent = this.dashCooldown > 0 ? `DASH (${Math.ceil(this.dashCooldown)}s)` : 'DASH';

    if (this.empRing) {
      this.empRing.scale.addScalar(dt * 18);
      const mat = this.empRing.material as THREE.MeshBasicMaterial;
      mat.opacity -= dt * 2.2;
      if (mat.opacity <= 0) {
        this.scene.remove(this.empRing);
        this.empRing = null;
      }
    }

    if (this.currentLevel.countdownSeconds) {
      this.countdownRemaining = Math.max(0, this.countdownRemaining - dt);
      this.hudCountdown.textContent = formatTime(this.countdownRemaining * 1000);
      if (this.countdownRemaining <= 0) {
        this.triggerDeath();
        return;
      }
    }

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

    if (this.grounded && this.standingPlatform) {
      this.playerPos.add(this.standingPlatform.vel);
    }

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

    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    const worldX = rightX * ix + forwardX * -iz;
    const worldZ = rightZ * ix + forwardZ * -iz;

    this.playerVel.x = worldX * MOVE_SPEED;
    this.playerVel.z = worldZ * MOVE_SPEED;

    if (mag > 0.08) {
      this.playerGroup.rotation.y = Math.atan2(worldX, worldZ) + Math.PI;
    }

    if (this.grounded) this.coyoteTimer = COYOTE_TIME;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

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

    this.playerVel.y -= GRAVITY * dt;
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
    this.animatePlayer(dt, Math.hypot(this.playerVel.x, this.playerVel.z));

    // Animate stranded teammates (idle) & rescued squad followers (run/idle)
    for (const tm of this.teammates) {
      if (!tm.rescued && tm.mixer) tm.mixer.update(dt);
    }
    for (let i = 0; i < this.followerGroups.length; i++) {
      const f = this.followerGroups[i];
      const offset = new THREE.Vector3(i === 0 ? -1.4 : 1.4, 0, 1.8);
      const target = this.playerPos.clone().add(offset);
      const dist = f.group.position.distanceTo(target);
      if (dist > 0.25) {
        f.group.position.lerp(target, Math.min(1, dt * 4.0));
        f.group.lookAt(target.x, f.group.position.y, target.z);
        this.playClip(f, 'run');
      } else {
        f.group.lookAt(this.playerPos.x, f.group.position.y, this.playerPos.z);
        this.playClip(f, 'idle');
      }
      if (f.mixer) f.mixer.update(dt);
    }

    // Checkpoints
    for (const cp of this.checkpoints) {
      if (!cp.activated && Math.hypot(this.playerPos.x - cp.x, this.playerPos.z - cp.z) < 1.8) {
        cp.activated = true;
        this.checkpointPos.set(cp.x, cp.y + 0.6, cp.z);
        (cp.beacon.material as THREE.MeshBasicMaterial).color.setHex(0x22d3ee);
        this.sound.playCheckpoint();
      }
    }

    // Radio logs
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
      if (Math.hypot(this.playerPos.x - sw.x, this.playerPos.z - sw.z) < 1.7) {
        this.relayActivated = true;
        (this.relayMesh.material as THREE.MeshStandardMaterial).color.setHex(0x22d3ee);
        (this.relayMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x22d3ee);
        for (const p of this.platforms) {
          if (p.def.kind === 'door') p.doorOpen = true;
        }
        this.sound.playRelay();
        this.updateTaskUI();
        this.showRadio('MIRA: "Backup power rerouted! Airlock blast door opening."');
      }
    }

    // Health & Energy Pickups
    for (const pk of this.pickups) {
      if (pk.collected) continue;
      pk.group.rotation.y += dt * 2.2;
      if (Math.hypot(this.playerPos.x - pk.x, this.playerPos.z - pk.z) < 1.5 && Math.abs(this.playerPos.y - pk.y) < 2.0) {
        pk.collected = true;
        pk.group.visible = false;
        this.sound.playCheckpoint();
        if (pk.kind === 'health') {
          this.hp = Math.min(100, this.hp + 35);
          this.hudHp.textContent = `${this.hp}%`;
          this.showRadio('MIRA: "Medkit applied. Suit integrity restored."');
        } else {
          this.empCooldown = 0;
          this.dashCooldown = 0;
          this.showRadio('MIRA: "Energy cell absorbed! EMP & Dash Thruster recharged."');
        }
      }
    }

    // Interactive Prompts: Alien Bombs & Teammate Rescues
    let promptShown = false;
    for (const b of this.bombs) {
      if (b.defused) continue;
      b.group.rotation.y += dt * 2.0;
      b.light.intensity = 3 + Math.sin(this.levelClock * 10) * 2.5;
      if (Math.hypot(this.playerPos.x - b.x, this.playerPos.z - b.z) < 2.6) {
        promptShown = true;
        this.interactLabel.textContent = `HOLD [E] TO DEFUSE ${b.label}`;
        if (this.keys.has('KeyE')) {
          b.progress = Math.min(1, b.progress + dt / 1.15);
          if (b.progress >= 1) {
            b.defused = true;
            b.group.visible = false;
            this.sound.playDefuse();
            this.updateTaskUI();
            this.showRadio(`MIRA: "${b.label} neutralized! Keep moving."`);
          }
        } else {
          b.progress = Math.max(0, b.progress - dt * 0.6);
        }
        this.interactBarFill.style.width = `${Math.round(b.progress * 100)}%`;
        break;
      }
    }

    if (!promptShown) {
      for (const tm of this.teammates) {
        if (tm.rescued) continue;
        if (Math.hypot(this.playerPos.x - tm.x, this.playerPos.z - tm.z) < 2.8) {
          promptShown = true;
          this.interactLabel.textContent = `PRESS [E] TO RESCUE ${tm.name}`;
          this.interactBarFill.style.width = '100%';
          if (this.keys.has('KeyE')) {
            tm.rescued = true;
            this.rescuedCount += 1;
            this.followerGroups.push({
              group: tm.group,
              mixer: tm.mixer,
              actions: tm.actions,
              activeAnim: tm.activeAnim,
            });
            this.hudSquad.textContent = `${this.rescuedCount} / 2 RESCUED`;
            this.sound.playCheckpoint();
            this.updateTaskUI();
            this.showRadio(`MIRA: "${tm.name} is with you! Lead them to the airlock."`);
          }
          break;
        }
      }
    }
    this.interactPrompt.classList.toggle('hidden', !promptShown);

    // Alien Hostiles
    for (const h of this.hostiles) {
      if (!h.alive) continue;
      if (h.stunTimer > 0) {
        h.stunTimer -= dt;
        continue;
      }
      if (h.kind === 'flying') {
        h.x = h.baseX + Math.sin(this.levelClock * 1.8 + h.phase) * 3.0;
        h.group.position.x = h.x;
        h.group.position.y = h.y + Math.cos(this.levelClock * 2.5 + h.phase) * 0.25;
      } else {
        h.group.lookAt(this.playerPos.x, h.y, this.playerPos.z);
      }

      const dist = Math.hypot(this.playerPos.x - h.x, this.playerPos.z - h.z);
      if (dist < 18) {
        h.shootTimer -= dt;
        if (h.shootTimer <= 0) {
          h.shootTimer = 2.1;
          const dir = this.playerPos.clone().add(new THREE.Vector3(0, 0.9, 0)).sub(h.group.position).normalize();
          const bolt = new THREE.Mesh(
            new THREE.SphereGeometry(0.16, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xef4444 }),
          );
          bolt.position.copy(h.group.position).add(new THREE.Vector3(0, 0.7, 0));
          this.scene.add(bolt);
          this.projectiles.push({ mesh: bolt, vel: dir.multiplyScalar(17), fromPlayer: false, life: 2.0 });
        }
      }
      if (dist < 1.25 && Math.abs(this.playerPos.y - h.y) < 1.5) {
        this.damagePlayer(25);
      }
    }

    // Projectiles (segment-to-sphere collision so fast bolts never tunnel)
    const seg = new THREE.Line3();
    const closestPt = new THREE.Vector3();
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      const startPos = p.mesh.position.clone();
      p.mesh.position.addScaledVector(p.vel, dt);
      seg.set(startPos, p.mesh.position);
      let remove = p.life <= 0;

      if (p.fromPlayer) {
        for (const h of this.hostiles) {
          if (!h.alive) continue;
          const center = h.group.position.clone().add(new THREE.Vector3(0, 0.85, 0));
          seg.closestPointToPoint(center, true, closestPt);
          const hitRadius = h.kind === 'boss' ? 2.4 : 1.9;
          if (closestPt.distanceTo(center) < hitRadius) {
            h.hp -= 1;
            remove = true;
            this.sound.playExplosion();
            if (h.hp <= 0) {
              h.alive = false;
              h.group.visible = false;
            }
            break;
          }
        }
      } else {
        const playerCenter = this.playerPos.clone().add(new THREE.Vector3(0, 0.9, 0));
        seg.closestPointToPoint(playerCenter, true, closestPt);
        if (closestPt.distanceTo(playerCenter) < 0.85) {
          this.damagePlayer(20);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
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
          this.damagePlayer(50);
          return;
        }
      }
    }

    if (this.playerPos.y < this.currentLevel.fallY) {
      this.triggerDeath();
      return;
    }

    // Goal check (requires sector bombs defused & teammates rescued)
    const g = this.currentLevel.goal;
    if (Math.hypot(this.playerPos.x - g.x, this.playerPos.z - g.z) < (g.isEscapePod ? 2.8 : 2.1)) {
      if (!this.allSectorTasksDone()) {
        this.showRadio('MIRA: "Airlock sealed! Defuse all alien bombs and rescue your teammate first!"');
      } else if (this.currentLevelIdx < LEVELS.length - 1) {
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

    if (this.state === 'space') {
      this.updateSpacePrologue(dt);
    } else if (this.state === 'playing') {
      this.updateSimulation(dt);
    } else if (this.state === 'menu') {
      this.animatePlayer(dt, 0);
    } else if (this.state === 'death') {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        if (this.deathFromState === 'space') {
          this.startSpacePrologue();
        } else {
          this.resetPlayerToCheckpoint();
          if (this.currentLevel.countdownSeconds && this.countdownRemaining <= 0) {
            this.countdownRemaining = this.currentLevel.countdownSeconds;
          }
          this.setState('playing');
        }
      }
    } else if (this.launchAnim && this.goalGroup) {
      this.goalGroup.position.y += dt * 7.5;
      this.goalGroup.rotation.y += dt * 1.4;
    }

    if (this.state !== 'space') {
      if (this.state === 'playing' && this.fpsMode) {
        // First-Person Shooter Camera
        const eye = this.playerPos.clone().add(new THREE.Vector3(0, 1.55, 0));
        this.camera.position.copy(eye);
        const lookDir = new THREE.Vector3(
          -Math.sin(this.camYaw) * Math.cos(this.camPitch),
          -Math.sin(this.camPitch),
          -Math.cos(this.camYaw) * Math.cos(this.camPitch),
        );
        this.camera.lookAt(eye.clone().add(lookDir));
      } else {
        // 3rd-Person Orbit Follow Camera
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
      }
    }

    for (const f of this.flickerLights) {
      const flicker = Math.sin(now * 0.004 + f.phase) * Math.sin(now * 0.017 + f.phase * 2.1);
      f.light.intensity = f.baseIntensity + (flicker > 0.72 ? -1.4 : flicker * 0.35);
    }

    if (this.contactShadow) {
      this.contactShadow.visible = this.grounded && !this.fpsMode;
    }

    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.loop);
  };
}

new DeadOrbitGame();
