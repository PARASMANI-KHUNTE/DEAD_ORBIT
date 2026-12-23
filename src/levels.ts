export interface PlatformDef {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind?: 'solid' | 'collapsing' | 'moving' | 'door';
  moveAxis?: 'x' | 'y' | 'z';
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
  color?: number;
}

export interface CrateDef {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

export interface CheckpointDef {
  x: number;
  y: number;
  z: number;
}

export interface LogTriggerDef {
  x: number;
  y: number;
  z: number;
  radius: number;
  message: string;
}

export interface SteamHazardDef {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  cycle: number;
  onDuration: number;
  phase: number;
}

export interface SwitchDef {
  x: number;
  y: number;
  z: number;
}

export interface BombDef {
  x: number;
  y: number;
  z: number;
  label: string;
}

export interface TeammateDef {
  x: number;
  y: number;
  z: number;
  name: string;
  model: string;
}

export interface HostileDef {
  x: number;
  y: number;
  z: number;
  kind: 'ground' | 'flying';
  hp: number;
}

export interface GoalDef {
  x: number;
  y: number;
  z: number;
  isEscapePod?: boolean;
}

export interface LevelDef {
  index: number;
  code: string;
  name: string;
  bgColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  accentColor: number;
  ambientIntensity: number;
  countdownSeconds?: number;
  spawn: { x: number; y: number; z: number };
  fallY: number;
  platforms: PlatformDef[];
  crates: CrateDef[];
  checkpoints: CheckpointDef[];
  logs: LogTriggerDef[];
  steam: SteamHazardDef[];
  relaySwitch?: SwitchDef;
  bombs: BombDef[];
  teammates: TeammateDef[];
  hostiles: HostileDef[];
  goal: GoalDef;
}

export const LEVELS: LevelDef[] = [
  // LEVEL 1: CARGO DECK
  {
    index: 0,
    code: '01',
    name: 'CARGO DECK',
    bgColor: 0x0a111d,
    fogColor: 0x0a111d,
    fogNear: 18,
    fogFar: 62,
    accentColor: 0x22d3ee,
    ambientIntensity: 0.72,
    spawn: { x: 0, y: 1.5, z: 0 },
    fallY: -10,
    platforms: [
      { x: 0, y: 0, z: 0, w: 7, h: 1, d: 8 },
      { x: 0, y: 0, z: -9, w: 5.5, h: 1, d: 6 },
      { x: 0, y: 0.5, z: -17.5, w: 5, h: 1, d: 5 },
      // Checkpoint 1 platform
      { x: 0, y: 1, z: -26, w: 7, h: 1, d: 7 },
      // Sideways stepping crates/plates
      { x: -3.5, y: 1.5, z: -34, w: 4, h: 1, d: 4.5 },
      { x: 2.5, y: 2, z: -40.5, w: 4, h: 1, d: 4.5 },
      { x: 0, y: 2, z: -48, w: 6, h: 1, d: 6 },
      // Final stretch to Sector 2 airlock
      { x: 0, y: 2, z: -57, w: 4.2, h: 1, d: 6 },
      { x: 0, y: 2, z: -66, w: 8, h: 1, d: 8 },
    ],
    crates: [
      { x: -2.4, y: 1.1, z: -1.5, w: 1.2, h: 1.2, d: 1.2 },
      { x: 2.3, y: 1.25, z: 1.4, w: 1.4, h: 1.5, d: 1.4 },
      { x: 1.9, y: 1.0, z: -10, w: 1.1, h: 1.0, d: 1.1 },
      { x: -2.2, y: 2.1, z: -27, w: 1.2, h: 1.2, d: 1.2 },
      { x: 2.7, y: 3.1, z: -65, w: 1.3, h: 1.3, d: 1.3 },
    ],
    checkpoints: [{ x: 0, y: 1.5, z: -26 }],
    logs: [
      {
        x: 0,
        y: 1.5,
        z: 0,
        radius: 3.5,
        message: 'MIRA: "Crash-landing complete! Alien raiders boarded Aegis-9. Defuse their cargo bomb and rescue Barbara!"',
      },
      {
        x: 0,
        y: 1.5,
        z: -9,
        radius: 3.5,
        message: 'MIRA: "Press [V] for RGB FPS view, [LMB] to fire Plasma, [Q] EMP, [R] Dash."',
      },
    ],
    steam: [],
    bombs: [{ x: 0, y: 2.6, z: -48, label: 'CARGO PLASMA BOMB' }],
    teammates: [{ x: -1.8, y: 2.5, z: -64, name: 'BARBARA', model: './models/teammate_1.gltf' }],
    hostiles: [
      { x: 0, y: 1.6, z: -26, kind: 'ground', hp: 2 },
      { x: 0, y: 3.1, z: -48, kind: 'flying', hp: 2 },
      { x: 1.6, y: 2.6, z: -64, kind: 'ground', hp: 3 },
    ],
    goal: { x: 0, y: 3.2, z: -68 },
  },

  // LEVEL 2: REACTOR BRIDGE
  {
    index: 1,
    code: '02',
    name: 'REACTOR BRIDGE',
    bgColor: 0x160a0d,
    fogColor: 0x160a0d,
    fogNear: 16,
    fogFar: 58,
    accentColor: 0xef4444,
    ambientIntensity: 0.68,
    spawn: { x: 0, y: 1.5, z: 0 },
    fallY: -10,
    platforms: [
      { x: 0, y: 0, z: 0, w: 7, h: 1, d: 7 },
      // Collapsing floor plates
      { x: 0, y: 0, z: -7.5, w: 4, h: 0.7, d: 4, kind: 'collapsing' },
      { x: 0, y: 0, z: -13, w: 4, h: 0.7, d: 4, kind: 'collapsing' },
      // Solid platform with steam vent
      { x: 0, y: 0, z: -21, w: 5.5, h: 1, d: 8 },
      // Checkpoint & Power Relay hub
      { x: 0, y: 0, z: -31, w: 8, h: 1, d: 8 },
      // Collapsing bridge after relay
      { x: -3.2, y: 0.5, z: -39, w: 3.8, h: 0.7, d: 4, kind: 'collapsing' },
      { x: 2.2, y: 1, z: -45, w: 3.8, h: 0.7, d: 4, kind: 'collapsing' },
      // Steam walkway
      { x: 0, y: 1, z: -53.5, w: 5, h: 1, d: 8 },
      // Locked Airlock Door (opens via Power Relay Switch)
      { x: 0, y: 3.5, z: -60.2, w: 5.2, h: 4.6, d: 0.8, kind: 'door', color: 0xef4444 },
      // Exit bay
      { x: 0, y: 1, z: -64, w: 8, h: 1, d: 8 },
    ],
    crates: [
      { x: -2.4, y: 1.1, z: 1.5, w: 1.2, h: 1.2, d: 1.2 },
      { x: 2.5, y: 1.0, z: -29, w: 1.1, h: 1.0, d: 1.1 },
    ],
    checkpoints: [{ x: 0, y: 0.5, z: -31 }],
    logs: [
      {
        x: 0,
        y: 1.5,
        z: 0,
        radius: 3.5,
        message: 'MIRA: "Thermal vents rupturing! Defuse the reactor bomb, flip the Power Relay, and rescue Fernando."',
      },
    ],
    steam: [
      { x: 0, y: 1.8, z: -21, w: 4.4, h: 2.6, d: 1.6, cycle: 3.2, onDuration: 1.2, phase: 0 },
      { x: 0, y: 2.8, z: -53.5, w: 4.2, h: 2.6, d: 1.6, cycle: 2.8, onDuration: 1.1, phase: 1.1 },
    ],
    relaySwitch: { x: 2.8, y: 1.2, z: -31 },
    bombs: [{ x: 0, y: 1.6, z: -53.5, label: 'REACTOR CORE BOMB' }],
    teammates: [{ x: -1.8, y: 1.5, z: -63.5, name: 'FERNANDO', model: './models/teammate_2.gltf' }],
    hostiles: [
      { x: 0, y: 1.1, z: -31, kind: 'ground', hp: 3 },
      { x: 1.4, y: 1.6, z: -63.5, kind: 'ground', hp: 3 },
    ],
    goal: { x: 0, y: 2.2, z: -66 },
  },

  // LEVEL 3: AIRLOCK SPINE
  {
    index: 2,
    code: '03',
    name: 'AIRLOCK SPINE',
    bgColor: 0x05070e,
    fogColor: 0x05070e,
    fogNear: 24,
    fogFar: 90,
    accentColor: 0xf59e0b,
    ambientIntensity: 0.65,
    countdownSeconds: 90,
    spawn: { x: 0, y: 1.5, z: 0 },
    fallY: -11,
    platforms: [
      { x: 0, y: 0, z: 0, w: 7, h: 1, d: 7 },
      // Moving platform 1 (horizontal)
      { x: 0, y: 0, z: -9, w: 4.2, h: 0.8, d: 4.2, kind: 'moving', moveAxis: 'x', moveAmp: 3.6, moveSpeed: 1.35, movePhase: 0 },
      // Collapsing sprint path
      { x: 0, y: 0.4, z: -17.5, w: 4, h: 0.7, d: 4.2, kind: 'collapsing' },
      { x: 0, y: 0.8, z: -23.5, w: 4, h: 0.7, d: 4.2, kind: 'collapsing' },
      // Checkpoint 1
      { x: 0, y: 1, z: -31, w: 7, h: 1, d: 7 },
      // Moving platform 2 (horizontal opposite)
      { x: 0, y: 1.2, z: -40, w: 4, h: 0.8, d: 4, kind: 'moving', moveAxis: 'x', moveAmp: 4.0, moveSpeed: 1.55, movePhase: Math.PI },
      // Moving platform 3 (forward/back)
      { x: 0, y: 1.6, z: -50, w: 4.2, h: 0.8, d: 4.2, kind: 'moving', moveAxis: 'z', moveAmp: 2.2, moveSpeed: 1.4, movePhase: 0.7 },
      // Final sprint collapsing tiles
      { x: 0, y: 2, z: -59, w: 3.8, h: 0.7, d: 4, kind: 'collapsing' },
      // Escape Pod Bay
      { x: 0, y: 2, z: -69, w: 10, h: 1, d: 10 },
    ],
    crates: [
      { x: -3.2, y: 3.1, z: -66, w: 1.2, h: 1.2, d: 1.2 },
      { x: 3.2, y: 3.1, z: -66, w: 1.2, h: 1.2, d: 1.2 },
    ],
    checkpoints: [{ x: 0, y: 1.5, z: -31 }],
    logs: [
      {
        x: 0,
        y: 1.5,
        z: 0,
        radius: 3.5,
        message: 'MIRA: "90 seconds until atmospheric burn-up! Escort your squad to the Escape Pod!"',
      },
      {
        x: 0,
        y: 2.5,
        z: -50,
        radius: 4.5,
        message: 'MIRA: "Escape Pod bay ahead! Clear the alien ambush and get everyone aboard!"',
      },
    ],
    steam: [],
    bombs: [{ x: 0, y: 2.6, z: -31, label: 'AIRLOCK LOCKDOWN BOMB' }],
    teammates: [],
    hostiles: [
      { x: 0, y: 1.6, z: -31, kind: 'ground', hp: 3 },
      { x: -2.2, y: 2.6, z: -68, kind: 'ground', hp: 3 },
      { x: 2.2, y: 2.6, z: -68, kind: 'ground', hp: 3 },
    ],
    goal: { x: 0, y: 3.5, z: -71.5, isEscapePod: true },
  },
];
