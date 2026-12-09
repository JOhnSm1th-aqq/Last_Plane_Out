import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerTransformState } from '../ui/Minimap';
import type { PlaneTransformState } from './Plane';
import {
  ISLAND_OBSTACLES,
  ISLAND_SIZE,
  RUNWAY_LENGTH,
  getTerrainHeight,
} from './terrain';

interface PlayerProps {
  waterLevel?: number;
  isIntroPlaying?: boolean;
  isPiloting?: boolean;
  playerStateRef: React.MutableRefObject<PlayerTransformState>;
  planeStateRef: React.MutableRefObject<PlaneTransformState>;
  onNearPlaneChange?: (isNear: boolean) => void;
  jacketColor?: string;
}

const PLAYER_RADIUS = 0.42;
const PLAYER_HEIGHT = 1.85;

export function Player({
  waterLevel = 0.35,
  isIntroPlaying = false,
  isPiloting = false,
  playerStateRef,
  planeStateRef,
  onNearPlaneChange,
  jacketColor = '#e0532c',
}: PlayerProps) {
  const { camera, gl } = useThree();

  const groupRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Mesh>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);

  // Spawn beside the west end of the 96m runway on the flat plateau
  const spawnX = -RUNWAY_LENGTH * 0.36;
  const spawnZ = 7.5;
  const spawnY = getTerrainHeight(spawnX, spawnZ);
  const posRef = useRef(new THREE.Vector3(spawnX, spawnY, spawnZ));
  const verticalVelRef = useRef(0);
  const isGroundedRef = useRef(true);
  const facingRef = useRef(Math.PI);
  const walkCycleRef = useRef(0);
  const crouchBlendRef = useRef(0);

  const yawRef = useRef(0.62);
  const pitchRef = useRef(0.42);
  const camDistanceRef = useRef(15.5);
  const wasIntroPlayingRef = useRef(isIntroPlaying);
  const wasPilotingRef = useRef(isPiloting);
  const isDraggingRef = useRef(false);
  const lastNearRef = useRef(false);

  const keysRef = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    crouch: false,
    jumpRequested: false,
  });

  useEffect(() => {
    const isTypingInInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput(e.target)) return;

      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keysRef.current.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keysRef.current.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keysRef.current.sprint = true;
          break;
        case 'ControlLeft':
        case 'ControlRight':
        case 'KeyC':
          e.preventDefault();
          keysRef.current.crouch = true;
          break;
        case 'Space':
          e.preventDefault();
          if (!e.repeat) {
            keysRef.current.jumpRequested = true;
          }
          break;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          keysRef.current.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          keysRef.current.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keysRef.current.sprint = false;
          break;
        case 'ControlLeft':
        case 'ControlRight':
        case 'KeyC':
          keysRef.current.crouch = false;
          break;
      }
    };

    const handleBlur = () => {
      keysRef.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        sprint: false,
        crouch: false,
        jumpRequested: false,
      };
      isDraggingRef.current = false;
    };

    const canvas = gl.domElement;

    const handleCanvasClick = () => {
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) isDraggingRef.current = true;
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (isPiloting) return;
      const isLocked = document.pointerLockElement === canvas;
      if (!isLocked && !isDraggingRef.current) return;

      const sensitivity = isLocked ? 0.0024 : 0.0042;
      yawRef.current -= e.movementX * sensitivity;
      pitchRef.current = THREE.MathUtils.clamp(
        pitchRef.current + e.movementY * sensitivity,
        0.08,
        1.32
      );
    };

    const handleWheel = (e: WheelEvent) => {
      if (isPiloting) return;
      camDistanceRef.current = THREE.MathUtils.clamp(
        camDistanceRef.current + e.deltaY * 0.012,
        4.5,
        55
      );
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    canvas.addEventListener('click', handleCanvasClick);
    canvas.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      canvas.removeEventListener('click', handleCanvasClick);
      canvas.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [gl, isPiloting]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);

    if (isPiloting) {
      posRef.current.copy(planeStateRef.current.position);
      groupRef.current.position.copy(posRef.current);
      playerStateRef.current.position.copy(posRef.current);
      wasPilotingRef.current = true;
      return;
    }

    if (wasPilotingRef.current && !isPiloting) {
      const sideOffset = new THREE.Vector3(0, 0, 4.2).applyQuaternion(
        planeStateRef.current.quaternion
      );
      const exitX = planeStateRef.current.position.x + sideOffset.x;
      const exitZ = planeStateRef.current.position.z + sideOffset.z;
      const exitY = Math.max(
        getTerrainHeight(exitX, exitZ),
        waterLevel - 0.85
      );
      posRef.current.set(exitX, exitY, exitZ);
      verticalVelRef.current = 0;
      isGroundedRef.current = true;
      wasPilotingRef.current = false;
    }

    if (wasIntroPlayingRef.current && !isIntroPlaying) {
      const offset = new THREE.Vector3().subVectors(
        camera.position,
        new THREE.Vector3(
          posRef.current.x,
          posRef.current.y + 1.4,
          posRef.current.z
        )
      );
      const dist = Math.max(4.5, offset.length());
      camDistanceRef.current = dist;
      pitchRef.current = THREE.MathUtils.clamp(
        Math.asin(THREE.MathUtils.clamp(offset.y / dist, -0.95, 0.95)),
        0.08,
        1.32
      );
      yawRef.current = Math.atan2(offset.x, offset.z);
    }
    wasIntroPlayingRef.current = isIntroPlaying;

    const { forward, backward, left, right, sprint, crouch } = keysRef.current;
    const inputZ = (backward ? 1 : 0) - (forward ? 1 : 0);
    const inputX = (right ? 1 : 0) - (left ? 1 : 0);
    const isMoving = !isIntroPlaying && (inputX !== 0 || inputZ !== 0);
    const isCrouching = !isIntroPlaying && crouch;
    const isRunning = isMoving && sprint && !isCrouching;

    crouchBlendRef.current = THREE.MathUtils.lerp(
      crouchBlendRef.current,
      isCrouching ? 1 : 0,
      Math.min(1, dt * 14)
    );

    if (isMoving) {
      const forwardDir = new THREE.Vector3(
        -Math.sin(yawRef.current),
        0,
        -Math.cos(yawRef.current)
      );
      const rightDir = new THREE.Vector3(
        Math.cos(yawRef.current),
        0,
        -Math.sin(yawRef.current)
      );

      const moveDir = new THREE.Vector3()
        .addScaledVector(forwardDir, -inputZ)
        .addScaledVector(rightDir, inputX)
        .normalize();

      const groundY = getTerrainHeight(posRef.current.x, posRef.current.z);
      const waterDepth = Math.max(0, waterLevel - groundY);

      let speed = isRunning ? 17.5 : isCrouching ? 5.0 : 10.0;
      if (waterDepth > 0.6) speed *= 0.55;
      else if (waterDepth > 0.1) speed *= 0.78;

      const maxBound = ISLAND_SIZE * 0.46;
      posRef.current.x = THREE.MathUtils.clamp(
        posRef.current.x + moveDir.x * speed * dt,
        -maxBound,
        maxBound
      );
      posRef.current.z = THREE.MathUtils.clamp(
        posRef.current.z + moveDir.z * speed * dt,
        -maxBound,
        maxBound
      );

      const targetAngle = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetAngle - facingRef.current;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      facingRef.current += diff * Math.min(1, dt * 14);

      walkCycleRef.current += dt * speed * (isRunning ? 1.15 : 1.35);
    } else {
      walkCycleRef.current = 0;
    }

    // Solid cylinder/sphere collision against all island rocks and trees
    let supportSurfaceY = Math.max(
      getTerrainHeight(posRef.current.x, posRef.current.z),
      waterLevel - 0.85
    );
    const currentPlayerHeight = isCrouching ? 1.25 : PLAYER_HEIGHT;

    for (let i = 0; i < ISLAND_OBSTACLES.length; i++) {
      const obs = ISLAND_OBSTACLES[i];
      const dx = posRef.current.x - obs.x;
      const dz = posRef.current.z - obs.z;
      const minDist = obs.colliderRadius + PLAYER_RADIUS;

      // Fast bounding-box reject before sqrt
      if (Math.abs(dx) >= minDist || Math.abs(dz) >= minDist) continue;

      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      // Allow standing/landing on top of rocks if above their top surface
      if (obs.type === 'rock' && posRef.current.y >= obs.topY - 0.25) {
        supportSurfaceY = Math.max(supportSurfaceY, obs.topY);
        continue;
      }

      // Check vertical overlap with the solid trunk or boulder
      if (
        posRef.current.y < obs.topY &&
        posRef.current.y + currentPlayerHeight > obs.y - 0.5
      ) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = (minDist - dist) / dist;
          posRef.current.x += dx * push;
          posRef.current.z += dz * push;
        } else {
          posRef.current.x += minDist;
        }
      }
    }

    // Jump & gravity
    if (!isIntroPlaying && keysRef.current.jumpRequested && isGroundedRef.current) {
      verticalVelRef.current = isCrouching ? 7.2 : 9.4;
      isGroundedRef.current = false;
    }
    keysRef.current.jumpRequested = false;

    verticalVelRef.current -= 23.0 * dt;
    posRef.current.y += verticalVelRef.current * dt;

    if (posRef.current.y <= supportSurfaceY) {
      posRef.current.y = supportSurfaceY;
      verticalVelRef.current = 0;
      isGroundedRef.current = true;
    }

    groupRef.current.position.copy(posRef.current);
    groupRef.current.rotation.y = facingRef.current;

    // Publish live position & heading to the top-left minimap
    playerStateRef.current.position.copy(posRef.current);
    playerStateRef.current.facing = facingRef.current;

    // Proximity check to plane (disabled if plane is blasted)
    const distToPlane = posRef.current.distanceTo(
      planeStateRef.current.position
    );
    const isNear = !planeStateRef.current.isBlasted && distToPlane < 10.5;
    if (isNear !== lastNearRef.current) {
      lastNearRef.current = isNear;
      onNearPlaneChange?.(isNear);
    }

    const c = crouchBlendRef.current;
    const strideAmp = isRunning ? 0.85 : isCrouching ? 0.38 : 0.55;
    const swing =
      isMoving && isGroundedRef.current
        ? Math.sin(walkCycleRef.current) * strideAmp
        : 0;

    if (torsoRef.current) {
      torsoRef.current.position.y = 1.12 - c * 0.42;
      torsoRef.current.rotation.x = c * 0.35 + (isRunning ? 0.14 : 0);
    }
    if (headRef.current) {
      headRef.current.position.y = 1.68 - c * 0.46;
      headRef.current.position.z = c * 0.16;
    }
    if (leftLegRef.current) {
      leftLegRef.current.position.y = 0.45 - c * 0.16;
      leftLegRef.current.rotation.x = swing - c * 0.45;
    }
    if (rightLegRef.current) {
      rightLegRef.current.position.y = 0.45 - c * 0.16;
      rightLegRef.current.rotation.x = -swing - c * 0.45;
    }
    if (leftArmRef.current) {
      leftArmRef.current.position.y = 1.12 - c * 0.42;
      leftArmRef.current.rotation.x = -swing * 0.85;
    }
    if (rightArmRef.current) {
      rightArmRef.current.position.y = 1.12 - c * 0.42;
      rightArmRef.current.rotation.x = swing * 0.85;
    }

    if (!isIntroPlaying) {
      const eyeHeight = 1.55 - c * 0.45;
      const lookTarget = new THREE.Vector3(
        posRef.current.x,
        posRef.current.y + eyeHeight,
        posRef.current.z
      );

      const horizDist = camDistanceRef.current * Math.cos(pitchRef.current);
      const vertDist = camDistanceRef.current * Math.sin(pitchRef.current);

      const desiredCamPos = new THREE.Vector3(
        lookTarget.x + horizDist * Math.sin(yawRef.current),
        lookTarget.y + vertDist,
        lookTarget.z + horizDist * Math.cos(yawRef.current)
      );

      const camGroundY = getTerrainHeight(desiredCamPos.x, desiredCamPos.z);
      if (desiredCamPos.y < camGroundY + 1.2) {
        desiredCamPos.y = camGroundY + 1.2;
      }

      camera.position.lerp(desiredCamPos, Math.min(1, dt * 16));
      camera.lookAt(lookTarget);
    }
  });

  if (isPiloting) return null;

  return (
    <group
      ref={groupRef}
      position={[posRef.current.x, posRef.current.y, posRef.current.z]}
    >
      {/* Boots & Legs */}
      <mesh ref={leftLegRef} position={[-0.14, 0.45, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.55, 6, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>
      <mesh ref={rightLegRef} position={[0.14, 0.45, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.55, 6, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>

      {/* Torso & Identical Survivor Backpack */}
      <group ref={torsoRef} position={[0, 1.12, 0]}>
        <mesh castShadow>
          <capsuleGeometry args={[0.24, 0.52, 8, 14]} />
          <meshStandardMaterial color={jacketColor} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.03, -0.24]} castShadow>
          <boxGeometry args={[0.38, 0.48, 0.22]} />
          <meshStandardMaterial color="#36393f" roughness={0.8} />
        </mesh>
      </group>

      {/* Arms */}
      <mesh ref={leftArmRef} position={[-0.31, 1.12, 0]} castShadow>
        <capsuleGeometry args={[0.075, 0.48, 6, 10]} />
        <meshStandardMaterial color={jacketColor} roughness={0.55} />
      </mesh>
      <mesh ref={rightArmRef} position={[0.31, 1.12, 0]} castShadow>
        <capsuleGeometry args={[0.075, 0.48, 6, 10]} />
        <meshStandardMaterial color={jacketColor} roughness={0.55} />
      </mesh>

      {/* Head */}
      <mesh ref={headRef} position={[0, 1.68, 0]} castShadow>
        <sphereGeometry args={[0.19, 16, 16]} />
        <meshStandardMaterial color="#d6a384" roughness={0.65} />
      </mesh>
    </group>
  );
}