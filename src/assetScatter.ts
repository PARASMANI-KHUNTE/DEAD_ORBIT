import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

function loadProp(
  loader: GLTFLoader,
  parent: THREE.Object3D,
  filename: string,
  x: number,
  y: number,
  z: number,
  targetSize: number,
  rotY = 0,
): void {
  loader.load(
    `./models/${filename}`,
    (gltf) => {
      const obj = gltf.scene;
      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z);
      if (maxDim > 0.01) obj.scale.setScalar(targetSize / maxDim);
      obj.position.set(x, y, z);
      obj.rotation.y = rotY;
      parent.add(obj);
    },
    undefined,
    () => {},
  );
}

export function populateSpaceExtraAssets(loader: GLTFLoader, spaceGroup: THREE.Group): void {
  const planets = [
    'Planet_3.gltf', 'Planet_4.gltf', 'Planet_5.gltf', 'Planet_6.gltf',
    'Planet_7.gltf', 'Planet_8.gltf', 'Planet_9.gltf', 'Planet_10.gltf', 'Planet_11.gltf',
  ];
  planets.forEach((p, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    loadProp(loader, spaceGroup, p, side * (32 + (i % 3) * 14), ((i % 5) - 2) * 10, -45 - i * 16, 12 + (i % 4) * 3);
  });

  const rocks = ['Rock_1.gltf', 'Rock_2.gltf', 'Rock_3.gltf', 'Rock_4.gltf', 'Rock_Large_2.gltf', 'Rock_Large_3.gltf'];
  rocks.forEach((r, i) => {
    loadProp(loader, spaceGroup, r, ((i % 2 === 0 ? -1 : 1) * (10 + i * 3)), ((i % 3) - 1) * 5, -30 - i * 18, 3.2);
  });

  const ships = ['Spaceship_BarbaraTheBee.gltf', 'Spaceship_FernandoTheFlamingo.gltf', 'Spaceship_RaeTheRedPanda.gltf'];
  ships.forEach((s, i) => {
    loadProp(loader, spaceGroup, s, (i - 1) * 14, 5 + i * 2, -55 - i * 22, 3.5, Math.PI);
  });
}

export function populateLevelExtraAssets(loader: GLTFLoader, levelGroup: THREE.Group, levelIndex: number): void {
  if (levelIndex === 0) {
    const structures = [
      'Building_L.gltf', 'Connector.gltf', 'House_Cylinder.gltf', 'House_Long.gltf',
      'House_Open.gltf', 'House_OpenBack.gltf', 'House_Single.gltf', 'House_Single_Support.gltf',
      'MetalSupport.gltf', 'Ramp.gltf', 'Stairs.gltf',
    ];
    structures.forEach((s, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      loadProp(loader, levelGroup, s, side * 12.5, 0.5, -6 - i * 5.5, 5.5, side * Math.PI * 0.5);
    });

    const flora = [
      'Bush_1.gltf', 'Bush_2.gltf', 'Bush_3.gltf',
      'Grass_1.gltf', 'Grass_2.gltf', 'Grass_3.gltf',
      'Plant_1.gltf', 'Plant_2.gltf', 'Plant_3.gltf',
      'Tree_Blob_1.gltf', 'Tree_Blob_2.gltf', 'Tree_Blob_3.gltf',
      'Tree_Light_1.gltf', 'Tree_Light_2.gltf',
    ];
    flora.forEach((f, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      loadProp(loader, levelGroup, f, side * 8.2, 0.5, -4 - i * 4.2, 2.2);
    });

    const extraUnits = [
      'Astronaut_RaeTheRedPanda.gltf', 'Mech_BarbaraTheBee.gltf',
      'Mech_FernandoTheFlamingo.gltf', 'Mech_RaeTheRedPanda.gltf', 'Rover_Round.gltf',
    ];
    extraUnits.forEach((u, i) => {
      loadProp(loader, levelGroup, u, (i % 2 === 0 ? -3.0 : 3.0), 1.5, -24 - i * 9, 2.0, Math.PI * 0.25);
    });

    const items = ['Pickup_Bullets.gltf', 'Pickup_Jar.gltf', 'Pickup_KeyCard.gltf'];
    items.forEach((it, i) => {
      loadProp(loader, levelGroup, it, (i - 1) * 1.5, 2.6, -63, 0.9);
    });
  } else if (levelIndex === 1) {
    const reactorProps = [
      'Roof_Opening.gltf', 'Roof_VentL.gltf', 'Roof_VentR.gltf',
      'SolarPanel_Ground.gltf', 'SolarPanel_Roof.gltf',
      'Tree_Lava_1.gltf', 'Tree_Lava_2.gltf', 'Tree_Lava_3.gltf',
      'Tree_Spikes_1.gltf', 'Tree_Spikes_2.gltf',
      'Tree_Swirl_1.gltf', 'Tree_Swirl_2.gltf',
      'Enemy_ExtraSmall.gltf',
    ];
    reactorProps.forEach((p, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      loadProp(loader, levelGroup, p, side * 9.5, 0.5, -5 - i * 4.6, 3.2);
    });
  } else {
    const spaceFlora = [
      'Tree_Floating_1.gltf', 'Tree_Floating_2.gltf', 'Tree_Floating_3.gltf',
      'Tree_Spiral_1.gltf', 'Tree_Spiral_2.gltf', 'Tree_Spiral_3.gltf',
    ];
    spaceFlora.forEach((p, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      loadProp(loader, levelGroup, p, side * 11, 2 + (i % 3), -10 - i * 9, 3.8);
    });
  }
}
