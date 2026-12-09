import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { PlaneTransformState } from '../scene/Plane';
import {
  ISLAND_SIZE,
  RUNWAY_LENGTH,
  RUNWAY_WIDTH,
  getTerrainHeight,
} from '../scene/terrain';

export interface PlayerTransformState {
  position: THREE.Vector3;
  facing: number;
}

interface MinimapProps {
  playerStateRef: React.MutableRefObject<PlayerTransformState>;
  planeStateRef: React.MutableRefObject<PlaneTransformState>;
  waterLevel?: number;
  isPiloting?: boolean;
}

const MAP_PX = 176;

export function Minimap({
  playerStateRef,
  planeStateRef,
  waterLevel = 0.35,
  isPiloting = false,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Pre-bake static island topography + height lookup grid once
  const { terrainCanvas, heightGrid } = useMemo(() => {
    const offscreen = document.createElement('canvas');
    offscreen.width = MAP_PX;
    offscreen.height = MAP_PX;
    const ctx = offscreen.getContext('2d')!;
    const imgData = ctx.createImageData(MAP_PX, MAP_PX);
    const heights = new Float32Array(MAP_PX * MAP_PX);

    for (let py = 0; py < MAP_PX; py++) {
      for (let px = 0; px < MAP_PX; px++) {
        const wx = (px / (MAP_PX - 1) - 0.5) * ISLAND_SIZE;
        const wz = (py / (MAP_PX - 1) - 0.5) * ISLAND_SIZE;
        const h = getTerrainHeight(wx, wz);
        heights[py * MAP_PX + px] = h;

        let r = 12;
        let g = 34;
        let b = 54;

        if (h < 0.0) {
          // Deep to shallow coastal water
          const t = THREE.MathUtils.clamp((h + 5.5) / 5.5, 0, 1);
          r = Math.round(10 + t * 22);
          g = Math.round(30 + t * 65);
          b = Math.round(52 + t * 68);
        } else if (h < 3.0) {
          // Beach sand
          r = 194;
          g = 173;
          b = 136;
        } else if (h < 14.0) {
          // Coastal forest & grass
          r = 56;
          g = 84;
          b = 45;
        } else if (h < 23.0) {
          // Highland moss
          r = 86;
          g = 99;
          b = 58;
        } else {
          // Mountain ridge rock
          r = 112;
          g = 108;
          b = 102;
        }

        // Subtle contour lines every 4 meters above sea level
        if (h > 0 && Math.abs((h % 4) - 2) < 0.18) {
          r = Math.max(0, r - 18);
          g = Math.max(0, g - 18);
          b = Math.max(0, b - 18);
        }

        const idx = (py * MAP_PX + px) * 4;
        imgData.data[idx] = r;
        imgData.data[idx + 1] = g;
        imgData.data[idx + 2] = b;
        imgData.data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { terrainCanvas: offscreen, heightGrid: heights };
  }, []);

  useEffect(() => {
    let animId = 0;

    const worldToMap = (wx: number, wz: number) => {
      const mx = ((wx / ISLAND_SIZE) + 0.5) * MAP_PX;
      const my = ((wz / ISLAND_SIZE) + 0.5) * MAP_PX;
      return { x: mx, y: my };
    };

    const renderLoop = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, MAP_PX, MAP_PX);

        // 1. Draw pre-baked island terrain
        ctx.drawImage(terrainCanvas, 0, 0);

        // 2. Overlay rising floodwater wherever waterLevel exceeds terrain height
        if (waterLevel > 0.05) {
          ctx.fillStyle = 'rgba(20, 118, 138, 0.58)';
          for (let py = 0; py < MAP_PX; py += 2) {
            for (let px = 0; px < MAP_PX; px += 2) {
              const h = heightGrid[py * MAP_PX + px];
              if (h >= 0 && h < waterLevel) {
                ctx.fillRect(px, py, 2, 2);
              }
            }
          }
        }

        // 3. Draw central runway strip
        const runwayTopLeft = worldToMap(
          -RUNWAY_LENGTH * 0.5,
          -RUNWAY_WIDTH * 0.5
        );
        const runwayW = (RUNWAY_LENGTH / ISLAND_SIZE) * MAP_PX;
        const runwayH = Math.max(2.5, (RUNWAY_WIDTH / ISLAND_SIZE) * MAP_PX);

        ctx.fillStyle = '#1e2229';
        ctx.fillRect(runwayTopLeft.x, runwayTopLeft.y, runwayW, runwayH);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 0.75;
        ctx.strokeRect(runwayTopLeft.x, runwayTopLeft.y, runwayW, runwayH);

        // 4. Draw Plane marker
        const planePos = planeStateRef.current.position;
        const planeMap = worldToMap(planePos.x, planePos.z);

        if (planeStateRef.current.isBlasted) {
          // Red X where the plane crashed
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(planeMap.x - 4, planeMap.y - 4);
          ctx.lineTo(planeMap.x + 4, planeMap.y + 4);
          ctx.moveTo(planeMap.x + 4, planeMap.y - 4);
          ctx.lineTo(planeMap.x - 4, planeMap.y + 4);
          ctx.stroke();
        } else {
          // Extract plane heading (+X is nose)
          const noseDir = new THREE.Vector3(1, 0, 0).applyQuaternion(
            planeStateRef.current.quaternion
          );
          const planeAngle = Math.atan2(noseDir.z, noseDir.x);

          ctx.save();
          ctx.translate(planeMap.x, planeMap.y);
          ctx.rotate(planeAngle);
          ctx.fillStyle = isPiloting ? '#38bdf8' : '#f8fafc';
          ctx.beginPath();
          ctx.moveTo(6, 0);
          ctx.lineTo(-4, -3.5);
          ctx.lineTo(-2, 0);
          ctx.lineTo(-4, 3.5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // 5. Draw Player position & heading cone (when on foot)
        if (!isPiloting) {
          const pPos = playerStateRef.current.position;
          const pMap = worldToMap(pPos.x, pPos.z);
          // Convert Three.js Y-rotation (0 = +Z, PI/2 = +X) to 2D canvas angle (0 = +X, PI/2 = +Z)
          const canvasHeading =
            Math.PI / 2 - playerStateRef.current.facing;

          ctx.save();
          ctx.translate(pMap.x, pMap.y);

          // Field-of-view direction cone
          ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 14, canvasHeading - 0.45, canvasHeading + 0.45);
          ctx.closePath();
          ctx.fill();

          // Player dot with crisp white border
          ctx.fillStyle = '#fbbf24';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.restore();
        }
      }

      animId = requestAnimationFrame(renderLoop);
    };

    animId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animId);
  }, [terrainCanvas, heightGrid, waterLevel, isPiloting, playerStateRef, planeStateRef]);

  return (
    <div className="pointer-events-none absolute left-4 top-4 z-20 flex flex-col items-center">
      <div className="relative overflow-hidden rounded-full border-2 border-slate-700/80 bg-slate-950/90 shadow-2xl ring-1 ring-amber-400/20">
        <canvas
          ref={canvasRef}
          width={MAP_PX}
          height={MAP_PX}
          className="block h-40 w-40"
        />
        {/* Cardinal North Indicator */}
        <span className="absolute left-1/2 top-1 -translate-x-1/2 rounded bg-slate-950/75 px-1 text-[9px] font-bold tracking-wider text-amber-300">
          N
        </span>
      </div>

      {/* Compact Legend */}
      <div className="mt-1.5 flex items-center gap-2.5 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[10px] text-slate-300 backdrop-blur">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
          You
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rotate-45 bg-sky-400" />
          Plane
        </span>
      </div>
    </div>
  );
}