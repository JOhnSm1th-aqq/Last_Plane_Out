import * as THREE from 'three';

export const ISLAND_SIZE = 900;
export const ISLAND_SEGMENTS = 384;
export const RUNWAY_ELEVATION = 16.5;
export const RUNWAY_LENGTH = 96;
export const RUNWAY_WIDTH = 9.0;

export interface IslandObstacle {
  type: 'rock' | 'tree';
  x: number;
  y: number;
  z: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  /** Solid horizontal collision radius (trunk radius for trees, boulder radius for rocks) */
  colliderRadius: number;
  /** Top elevation of the solid collider */
  topY: number;
  /** Canopy base Y (trees only) */
  canopyBottomY: number;
  /** Canopy max radius (trees only) */
  canopyRadius: number;
}

function hash2D(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uz = fz * fz * (3.0 - 2.0 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise(x * frequency, z * frequency);
    frequency *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}

/**
 * Deterministic elevation at world (x, z) for the 900m coastal island.
 * Features a wide, elevated flat plateau for the 2x-longer runway (no valley walls).
 */
export function getTerrainHeight(x: number, z: number): number {
  const nx = x / (ISLAND_SIZE * 0.44);
  const nz = z / (ISLAND_SIZE * 0.44);
  const warp = (fbm(x * 0.0052 + 11.3, z * 0.0052 - 4.7, 3) - 0.5) * 0.5;
  const radial = Math.sqrt(nx * nx + nz * nz) + warp;

  // Massive island landmass dropping into deep coastal shelf (-5.5m)
  const mask = THREE.MathUtils.smoothstep(1.16 - radial, 0.0, 0.88);

  // Rolling coastal terrain kept moderate so the runway plateau stands above surrounding flats
  const baseNoise = fbm(x * 0.007, z * 0.007, 5);
  const detailNoise = fbm(x * 0.024, z * 0.024, 3);
  const ridge =
    1.0 - Math.abs(fbm(x * 0.011 + 3.1, z * 0.011 + 8.4, 4) * 2.0 - 1.0);

  let naturalHeight =
    -5.5 +
    mask * (9.5 + baseNoise * 16.0 + ridge * ridge * 11.5 + detailNoise * 2.5);

  // Broad flat plateau & clear approach corridors along the X-axis runway
  const halfRunwayX = RUNWAY_LENGTH * 0.5 + 10.0;
  const halfRunwayZ = RUNWAY_WIDTH * 0.5 + 10.0;
  const dxPlateau = Math.max(0, Math.abs(x) - halfRunwayX);
  const dzPlateau = Math.max(0, Math.abs(z) - halfRunwayZ);
  const plateauDist = Math.sqrt(dxPlateau * dxPlateau + dzPlateau * dzPlateau);

  // Wide 55m flat apron blending smoothly outward so the runway sits on open flat land
  const plateauBlend = THREE.MathUtils.smoothstep(plateauDist, 0.0, 55.0);

  // Keep approach lanes at both ends of the runway free of high hills
  const approachZ = Math.max(0, Math.abs(z) - 24.0);
  const approachCorridor = THREE.MathUtils.smoothstep(approachZ, 0.0, 45.0);
  const safeSurroundingHeight = Math.min(
    naturalHeight,
    RUNWAY_ELEVATION - 1.5 + approachCorridor * 22.0
  );

  return THREE.MathUtils.lerp(
    RUNWAY_ELEVATION,
    safeSurroundingHeight,
    plateauBlend
  );
}

/**
 * Shared deterministic list of all solid rocks and trees on the island.
 * Consumed by Island.tsx (rendering), Player.tsx (character collision), and Plane.tsx (crash detection).
 */
export const ISLAND_OBSTACLES: IslandObstacle[] = (() => {
  const obstacles: IslandObstacle[] = [];

  // 1. Coastal boulders
  for (let i = 0; i < 650; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const radius = 32 + ((i * 73.7) % 335);
    const rx = Math.cos(angle) * radius;
    const rz = Math.sin(angle) * radius;

    if (Math.abs(rx) < 88 && Math.abs(rz) < 26) continue;

    const ry = getTerrainHeight(rx, rz);
    if (ry < -0.8 || ry > 36) continue;

    const s = 0.85 + (i % 7) * 0.45;
    obstacles.push({
      type: 'rock',
      x: rx,
      y: ry - 0.25,
      z: rz,
      scale: s,
      rotX: (i * 1.3) % Math.PI,
      rotY: (i * 2.7) % Math.PI,
      rotZ: (i * 0.9) % Math.PI,
      colliderRadius: s * 1.05,
      topY: ry - 0.25 + s * 0.72,
      canopyBottomY: 0,
      canopyRadius: 0,
    });
  }

  // 2. Coastal forest trees
  for (let i = 0; i < 950; i++) {
    const angle = (i * 1.73205) % (Math.PI * 2);
    const radius = 34 + ((i * 83.3) % 315);
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;

    // Keep clear of the expanded runway plateau and both approach corridors
    if (Math.abs(tx) < 110 && Math.abs(tz) < 30) continue;

    const ty = getTerrainHeight(tx, tz);
    if (ty < 3.1 || ty > 28.0) continue;

    const scale = 1.15 + (i % 6) * 0.32;
    obstacles.push({
      type: 'tree',
      x: tx,
      y: ty,
      z: tz,
      scale,
      rotX: ((i % 3) - 1) * 0.05,
      rotY: (i * 2.1) % (Math.PI * 2),
      rotZ: ((i % 4) - 1.5) * 0.04,
      colliderRadius: 0.36 * scale,
      topY: ty + 6.05 * scale,
      canopyBottomY: ty + 1.95 * scale,
      canopyRadius: 1.65 * scale,
    });
  }

  return obstacles;
})();

/**
 * Procedural micro-normal texture for rock/sand surface detail.
 */
export function createMicroNormalTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n =
        fbm((x / size) * 24, (y / size) * 24, 3) * 0.7 + hash2D(x, y) * 0.3;
      heights[y * size + x] = n;
    }
  }

  const strength = 2.4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dX = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dY = (heights[yp * size + x] - heights[ym * size + x]) * strength;

      const invLen = 1.0 / Math.sqrt(dX * dX + dY * dY + 1.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(140, 140);
  tex.needsUpdate = true;
  return tex;
}