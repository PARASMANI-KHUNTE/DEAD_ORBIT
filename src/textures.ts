import * as THREE from 'three';

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createDeckTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  // Base brushed dark steel
  ctx.fillStyle = '#2b3648';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle metallic grain
  for (let i = 0; i < 600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 10 + Math.random() * 28;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x, y, w, 1);
  }

  // Panel seams
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 248);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  // Inner highlights
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 112, 112);
  ctx.strokeRect(134, 10, 112, 112);
  ctx.strokeRect(10, 134, 112, 112);
  ctx.strokeRect(134, 134, 112, 112);

  // Corner bolts
  const bolts = [
    [16, 16], [116, 16], [140, 16], [240, 16],
    [16, 116], [116, 116], [140, 116], [240, 116],
    [16, 140], [116, 140], [140, 140], [240, 140],
    [16, 240], [116, 240], [140, 240], [240, 240],
  ];
  ctx.fillStyle = '#0f172a';
  for (const [bx, by] of bolts) {
    ctx.beginPath();
    ctx.arc(bx, by, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHazardTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = '#3b1e22';
  ctx.fillRect(0, 0, 256, 256);

  // Diagonal warning stripes
  ctx.fillStyle = '#b91c1c';
  for (let i = -256; i < 512; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 20, 0);
    ctx.lineTo(i - 108, 256);
    ctx.lineTo(i - 128, 256);
    ctx.closePath();
    ctx.fill();
  }

  // Dark inner plate
  ctx.fillStyle = 'rgba(30, 41, 59, 0.78)';
  ctx.fillRect(22, 22, 212, 212);

  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, 212, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCrateTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#0b1220';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);

  // Cross brace
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(24, 24);
  ctx.lineTo(232, 232);
  ctx.moveTo(232, 24);
  ctx.lineTo(24, 232);
  ctx.stroke();

  // Small amber stencil stripe
  ctx.fillStyle = '#d97706';
  ctx.fillRect(36, 118, 184, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
