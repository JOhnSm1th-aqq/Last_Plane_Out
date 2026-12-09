import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RUNWAY_LENGTH, getTerrainHeight } from './terrain';

interface CameraIntroProps {
  duration?: number;
  playKey?: number;
  onStart?: () => void;
  onComplete?: () => void;
}

export function CameraIntro({
  duration = 5.5,
  playKey = 0,
  onStart,
  onComplete,
}: CameraIntroProps) {
  const { camera } = useThree();
  const elapsedRef = useRef(0);
  const finishedRef = useRef(false);

  const { positionCurve, targetCurve } = useMemo(() => {
    const treeX = 125;
    const treeZ = -110;
    const treeGroundY = getTerrainHeight(treeX, treeZ);

    const playerX = -RUNWAY_LENGTH * 0.36;
    const playerZ = 7.5;
    const playerY = getTerrainHeight(playerX, playerZ);

    const posCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-260, 125, 245),
        new THREE.Vector3(-75, 72, 130),
        new THREE.Vector3(treeX + 9.0, treeGroundY + 7.5, treeZ + 12.5),
        new THREE.Vector3(playerX - 11.5, playerY + 6.8, playerZ + 12.5),
      ],
      false,
      'catmullrom',
      0.4
    );

    const lookCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 17.5, 0),
        new THREE.Vector3(treeX, treeGroundY + 3.2, treeZ),
        new THREE.Vector3(playerX, playerY + 1.55, playerZ),
      ],
      false,
      'catmullrom',
      0.4
    );

    return { positionCurve: posCurve, targetCurve: lookCurve };
  }, []);

  useEffect(() => {
    elapsedRef.current = 0;
    finishedRef.current = false;
    onStart?.();
  }, [playKey, onStart]);

  useFrame((_, delta) => {
    if (finishedRef.current) return;

    elapsedRef.current += Math.min(delta, 0.05);
    const rawT = Math.min(elapsedRef.current / duration, 1);

    const easedT =
      rawT < 0.5
        ? 4 * rawT * rawT * rawT
        : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    const currentPos = positionCurve.getPointAt(easedT);
    const currentLook = targetCurve.getPointAt(easedT);

    camera.position.copy(currentPos);
    camera.lookAt(currentLook);

    if (rawT >= 1) {
      finishedRef.current = true;
      onComplete?.();
    }
  });

  return null;
}