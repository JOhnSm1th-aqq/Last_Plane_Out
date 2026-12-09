import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ISLAND_OBSTACLES,
  ISLAND_SIZE,
  RUNWAY_ELEVATION,
  RUNWAY_LENGTH,
  getTerrainHeight,
} from './terrain';

export type PlaneSlot =
  | 'engine'
  | 'propeller'
  | 'fuel'
  | 'landing_gear'
  | 'radio'
  | 'ignition_key';

export interface PlaneTransformState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speed: number;
  pitchDeg: number;
  isAirborne: boolean;
  isBlasted: boolean;
  blastReason: string;
}

interface PlaneProps {
  installedSlots?: PlaneSlot[];
  isTakingOff?: boolean;
  isPiloting?: boolean;
  waterLevel?: number;
  resetSignal?: number;
  planeStateRef: React.MutableRefObject<PlaneTransformState>;
  onBlast?: (reason: string) => void;
}

// Local-space contact points on non-wheel parts of the airframe
const AIRFRAME_PROBES = [
  { name: 'Nose', offset: new THREE.Vector3(2.8, -0.15, 0) },
  { name: 'Tail', offset: new THREE.Vector3(-2.8, 0.1, 0) },
  { name: 'Belly', offset: new THREE.Vector3(0.0, -0.72, 0) },
  { name: 'Left Wingtip', offset: new THREE.Vector3(0.35, 0.62, -4.65) },
  { name: 'Right Wingtip', offset: new THREE.Vector3(0.35, 0.62, 4.65) },
];

// Local-space bottom points of the landing gear wheels
const WHEEL_PROBES = [
  new THREE.Vector3(0.55, -1.22, -0.95),
  new THREE.Vector3(0.55, -1.22, 0.95),
  new THREE.Vector3(-2.1, -1.15, 0),
];

// Combined points checked against solid rocks and trees
const SOLID_OBSTACLE_PROBES = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(2.8, -0.15, 0),
  new THREE.Vector3(-2.8, 0.1, 0),
  new THREE.Vector3(0.35, 0.62, -4.65),
  new THREE.Vector3(0.35, 0.62, 4.65),
  new THREE.Vector3(0.35, 0.62, -2.3),
  new THREE.Vector3(0.35, 0.62, 2.3),
  new THREE.Vector3(0.55, -1.1, -0.95),
  new THREE.Vector3(0.55, -1.1, 0.95),
];

export function Plane({
  installedSlots = ['engine', 'landing_gear', 'radio'],
  isTakingOff = false,
  isPiloting = false,
  waterLevel = 0.35,
  resetSignal = 0,
  planeStateRef,
  onBlast,
}: PlaneProps) {
  const { camera, gl } = useThree();

  const planeRef = useRef<THREE.Group>(null);
  const leftPropRef = useRef<THREE.Group>(null);
  const rightPropRef = useRef<THREE.Group>(null);
  const blastGroupRef = useRef<THREE.Group>(null);
  const fireballRef = useRef<THREE.Mesh>(null);
  const shockwaveRef = useRef<THREE.Mesh>(null);

  const has = (slot: PlaneSlot) => installedSlots.includes(slot);
  const hasGear = has('landing_gear');
  const groundOffset = hasGear ? 1.22 : 0.72;

  // Start near the west threshold of the 96m runway facing +X
  const startX = -RUNWAY_LENGTH * 0.36;
  const posRef = useRef(
    new THREE.Vector3(startX, RUNWAY_ELEVATION + groundOffset, 0)
  );
  // Order 'YZX': Y = Yaw, Z = Pitch (+Z tilts +X nose UP, -Z tilts +X nose DOWN), X = Roll
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, 'YZX'));
  const speedRef = useRef(0);
  const verticalVelRef = useRef(0);
  const isBlastedRef = useRef(false);
  const blastTimerRef = useRef(0);
  const blastPosRef = useRef(new THREE.Vector3());

  // Chase camera controls
  const camYawOffsetRef = useRef(0);
  const camPitchOffsetRef = useRef(0.22);
  const camDistRef = useRef(19);
  const isDraggingRef = useRef(false);

  const keysRef = useRef({
    throttleUp: false,
    throttleDown: false,
    turnLeft: false,
    turnRight: false,
    noseUp: false,
    noseDown: false,
    boost: false,
  });

  // Reset plane back onto the runway when resetSignal increments
  useEffect(() => {
    if (resetSignal === 0) return;
    isBlastedRef.current = false;
    blastTimerRef.current = 0;
    speedRef.current = 0;
    verticalVelRef.current = 0;
    eulerRef.current.set(0, 0, 0, 'YZX');
    posRef.current.set(startX, RUNWAY_ELEVATION + groundOffset, 0);

    planeStateRef.current.isBlasted = false;
    planeStateRef.current.blastReason = '';
    planeStateRef.current.isAirborne = false;
    planeStateRef.current.speed = 0;
    planeStateRef.current.pitchDeg = 0;
    planeStateRef.current.position.copy(posRef.current);
    planeStateRef.current.quaternion.identity();
  }, [resetSignal, startX, groundOffset, planeStateRef]);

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
          keysRef.current.throttleUp = true;
          break;
        case 'KeyS':
          keysRef.current.throttleDown = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.turnLeft = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.turnRight = true;
          break;
        case 'Space':
        case 'ArrowUp':
          if (isPiloting) e.preventDefault();
          keysRef.current.noseUp = true;
          break;
        case 'ControlLeft':
        case 'ControlRight':
        case 'KeyC':
        case 'ArrowDown':
          if (isPiloting) e.preventDefault();
          keysRef.current.noseDown = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keysRef.current.boost = true;
          break;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW':
          keysRef.current.throttleUp = false;
          break;
        case 'KeyS':
          keysRef.current.throttleDown = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          keysRef.current.turnLeft = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          keysRef.current.turnRight = false;
          break;
        case 'Space':
        case 'ArrowUp':
          keysRef.current.noseUp = false;
          break;
        case 'ControlLeft':
        case 'ControlRight':
        case 'KeyC':
        case 'ArrowDown':
          keysRef.current.noseDown = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          keysRef.current.boost = false;
          break;
      }
    };

    const handleBlur = () => {
      keysRef.current = {
        throttleUp: false,
        throttleDown: false,
        turnLeft: false,
        turnRight: false,
        noseUp: false,
        noseDown: false,
        boost: false,
      };
      isDraggingRef.current = false;
    };

    const canvas = gl.domElement;

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) isDraggingRef.current = true;
    };
    const handleMouseUp = () => {
      isDraggingRef.current = false;
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (!isPiloting) return;
      const isLocked = document.pointerLockElement === canvas;
      if (!isLocked && !isDraggingRef.current) return;

      const sens = isLocked ? 0.0022 : 0.004;
      camYawOffsetRef.current -= e.movementX * sens;
      camPitchOffsetRef.current = THREE.MathUtils.clamp(
        camPitchOffsetRef.current + e.movementY * sens,
        -0.15,
        1.15
      );
    };
    const handleWheel = (e: WheelEvent) => {
      if (!isPiloting) return;
      camDistRef.current = THREE.MathUtils.clamp(
        camDistRef.current + e.deltaY * 0.015,
        8,
        65
      );
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    canvas.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      canvas.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [gl, isPiloting]);

  const triggerBlast = (reason: string) => {
    if (isBlastedRef.current) return;
    isBlastedRef.current = true;
    blastTimerRef.current = 0;
    blastPosRef.current.copy(posRef.current);
    speedRef.current = 0;
    verticalVelRef.current = 0;

    planeStateRef.current.isBlasted = true;
    planeStateRef.current.blastReason = reason;
    planeStateRef.current.speed = 0;
    planeStateRef.current.isAirborne = false;
    onBlast?.(reason);
  };

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);

    // Animate explosion fireball & shockwave if blasted
    if (isBlastedRef.current) {
      blastTimerRef.current += dt;
      const t = blastTimerRef.current;

      if (blastGroupRef.current) {
        blastGroupRef.current.position.copy(blastPosRef.current);
      }
      if (fireballRef.current) {
        const scale = Math.min(14, 1.5 + t * 18);
        fireballRef.current.scale.setScalar(scale);
        const mat = fireballRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 1 - t * 0.85);
      }
      if (shockwaveRef.current) {
        const ringScale = 1 + t * 28;
        shockwaveRef.current.scale.set(ringScale, ringScale, 1);
        const mat = shockwaveRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 0.85 - t * 0.75);
      }

      if (isPiloting) {
        const desiredCam = new THREE.Vector3(
          blastPosRef.current.x - 22,
          blastPosRef.current.y + 11,
          blastPosRef.current.z + 22
        );
        camera.position.lerp(desiredCam, Math.min(1, dt * 5));
        camera.lookAt(blastPosRef.current);
      }
      return;
    }

    if (!planeRef.current) return;

    const terrainUnderCenter = getTerrainHeight(
      posRef.current.x,
      posRef.current.z
    );
    const minWheelCenterY = terrainUnderCenter + groundOffset;
    const isAirborne = posRef.current.y > minWheelCenterY + 0.35;

    if (isPiloting) {
      const {
        throttleUp,
        throttleDown,
        turnLeft,
        turnRight,
        noseUp,
        noseDown,
        boost,
      } = keysRef.current;

      // 1. Throttle & Braking (W / S)
      const maxSpeed = boost ? 62 : 42;
      if (throttleUp) {
        speedRef.current = THREE.MathUtils.lerp(
          speedRef.current,
          maxSpeed,
          dt * 1.4
        );
      } else if (throttleDown) {
        speedRef.current = THREE.MathUtils.lerp(
          speedRef.current,
          isAirborne ? 14 : -8,
          dt * 2.2
        );
      } else {
        speedRef.current = THREE.MathUtils.lerp(
          speedRef.current,
          isAirborne ? 18 : 0,
          dt * (isAirborne ? 0.3 : 1.5)
        );
      }

      // 2. Yaw Steering (A / D) & Roll Banking (X-axis)
      const steerInput = (turnLeft ? 1 : 0) - (turnRight ? 1 : 0);
      const steerAuthority = isAirborne
        ? 1.15
        : THREE.MathUtils.clamp(Math.abs(speedRef.current) / 8, 0, 1) * 1.1;
      eulerRef.current.y += steerInput * steerAuthority * dt;

      const targetRoll = isAirborne ? -steerInput * 0.45 : 0;
      eulerRef.current.x = THREE.MathUtils.lerp(
        eulerRef.current.x,
        targetRoll,
        dt * 4.5
      );

      // 3. Nose Up & Nose Down Pitch (Z-axis, since +X is the plane's nose)
      const pitchInput = (noseUp ? 1 : 0) - (noseDown ? 1 : 0);
      if (pitchInput !== 0) {
        const canPitch = isAirborne || speedRef.current > 12 || pitchInput < 0;
        if (canPitch) {
          eulerRef.current.z = THREE.MathUtils.clamp(
            eulerRef.current.z + pitchInput * 0.95 * dt,
            -0.68,
            0.72
          );
        }
      } else {
        eulerRef.current.z = THREE.MathUtils.lerp(
          eulerRef.current.z,
          0,
          dt * (isAirborne ? 1.2 : 4.5)
        );
      }

      // 4. Forward thrust along plane's +X nose vector
      const quat = new THREE.Quaternion().setFromEuler(eulerRef.current);
      const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
      posRef.current.addScaledVector(forward, speedRef.current * dt);

      // 5. Aerodynamic lift driven by airspeed & nose pitch angle
      const pitchLift = Math.sin(eulerRef.current.z) * speedRef.current * 0.72;
      const speedLift =
        speedRef.current > 18 ? (speedRef.current - 18) * 0.14 : 0;
      const totalLift = speedLift + pitchLift;
      const gravity = isAirborne ? 9.8 : 0;

      verticalVelRef.current = THREE.MathUtils.lerp(
        verticalVelRef.current,
        totalLift - gravity,
        dt * 3.2
      );
      posRef.current.y += verticalVelRef.current * dt;

      // Keep inside world ocean bounds
      const maxWorld = ISLAND_SIZE * 0.92;
      posRef.current.x = THREE.MathUtils.clamp(
        posRef.current.x,
        -maxWorld,
        maxWorld
      );
      posRef.current.z = THREE.MathUtils.clamp(
        posRef.current.z,
        -maxWorld,
        maxWorld
      );

      const worldPoint = new THREE.Vector3();

      // 6A. Solid Obstacle Collision Check (Trees & Rocks)
      for (let i = 0; i < ISLAND_OBSTACLES.length; i++) {
        const obs = ISLAND_OBSTACLES[i];
        const dxCenter = posRef.current.x - obs.x;
        const dzCenter = posRef.current.z - obs.z;

        // Broad-phase reject (plane wingspan + max obstacle radius < 9m)
        if (Math.abs(dxCenter) > 9 || Math.abs(dzCenter) > 9) continue;
        if (posRef.current.y - 2.0 > obs.topY) continue;

        for (let p = 0; p < SOLID_OBSTACLE_PROBES.length; p++) {
          worldPoint
            .copy(SOLID_OBSTACLE_PROBES[p])
            .applyQuaternion(quat)
            .add(posRef.current);

          if (worldPoint.y > obs.topY || worldPoint.y < obs.y - 0.6) continue;

          const pdx = worldPoint.x - obs.x;
          const pdz = worldPoint.z - obs.z;
          const distSq = pdx * pdx + pdz * pdz;

          if (obs.type === 'rock') {
            const r = obs.colliderRadius + 0.35;
            if (distSq < r * r) {
              triggerBlast('Crash! Aircraft struck a solid boulder.');
              return;
            }
          } else {
            // Check tree trunk
            const trunkR = obs.colliderRadius + 0.35;
            if (distSq < trunkR * trunkR) {
              triggerBlast('Crash! Aircraft struck a tree trunk.');
              return;
            }

            // Check conical foliage canopy
            if (worldPoint.y >= obs.canopyBottomY) {
              const canopyH = obs.topY - obs.canopyBottomY;
              const hRatio = THREE.MathUtils.clamp(
                1 - (worldPoint.y - obs.canopyBottomY) / Math.max(0.1, canopyH),
                0,
                1
              );
              const coneR = obs.canopyRadius * hRatio + 0.3;
              if (distSq < coneR * coneR) {
                triggerBlast('Crash! Aircraft crashed into the trees.');
                return;
              }
            }
          }
        }
      }

      // 6B. Non-Wheel Airframe Contact Check (Water & Ground)
      for (const probe of AIRFRAME_PROBES) {
        worldPoint
          .copy(probe.offset)
          .applyQuaternion(quat)
          .add(posRef.current);

        if (worldPoint.y <= waterLevel + 0.08) {
          triggerBlast(`Plane crashed into the water (${probe.name} submerged)!`);
          return;
        }

        const groundAtProbe = getTerrainHeight(worldPoint.x, worldPoint.z);
        if (worldPoint.y <= groundAtProbe + 0.05) {
          triggerBlast(
            `Crash! ${probe.name} struck the ground instead of the wheels.`
          );
          return;
        }
      }

      // 6C. Landing Gear Wheels Check
      let wheelTouchedGround = false;
      let maxWheelPenetration = 0;

      for (const wheelOffset of WHEEL_PROBES) {
        worldPoint
          .copy(wheelOffset)
          .applyQuaternion(quat)
          .add(posRef.current);

        if (worldPoint.y <= waterLevel + 0.05) {
          triggerBlast('Plane rolled into the ocean and exploded!');
          return;
        }

        const groundAtWheel = getTerrainHeight(worldPoint.x, worldPoint.z);
        const penetration = groundAtWheel - worldPoint.y;
        if (penetration >= 0) {
          wheelTouchedGround = true;
          maxWheelPenetration = Math.max(maxWheelPenetration, penetration);
        }
      }

      if (wheelTouchedGround) {
        if (!hasGear) {
          triggerBlast('Crash! No landing gear installed on touchdown.');
          return;
        }

        if (
          eulerRef.current.z < -0.24 ||
          Math.abs(eulerRef.current.x) > 0.32 ||
          verticalVelRef.current < -14
        ) {
          triggerBlast('Hard impact! Airframe struck the ground on landing.');
          return;
        }

        posRef.current.y += maxWheelPenetration;
        verticalVelRef.current = Math.max(0, verticalVelRef.current);
        if (eulerRef.current.z < 0) eulerRef.current.z = 0;
        eulerRef.current.x = THREE.MathUtils.lerp(
          eulerRef.current.x,
          0,
          dt * 10
        );
      }

      const finalQuat = new THREE.Quaternion().setFromEuler(eulerRef.current);
      planeRef.current.position.copy(posRef.current);
      planeRef.current.quaternion.copy(finalQuat);

      // Chase camera behind the tail (-X)
      const camYaw = eulerRef.current.y + camYawOffsetRef.current;
      const horiz = camDistRef.current * Math.cos(camPitchOffsetRef.current);
      const vert = camDistRef.current * Math.sin(camPitchOffsetRef.current);

      const desiredCam = new THREE.Vector3(
        posRef.current.x - horiz * Math.cos(camYaw),
        posRef.current.y + vert + 2.0,
        posRef.current.z + horiz * Math.sin(camYaw)
      );

      const camFloor = Math.max(
        getTerrainHeight(desiredCam.x, desiredCam.z) + 1.5,
        waterLevel + 1.5
      );
      if (desiredCam.y < camFloor) {
        desiredCam.y = camFloor;
      }

      camera.position.lerp(desiredCam, Math.min(1, dt * 10));
      camera.lookAt(
        posRef.current.x,
        posRef.current.y + 1.2,
        posRef.current.z
      );
    } else if (isTakingOff) {
      posRef.current.x += 14 * dt;
      posRef.current.y += 2.6 * dt;
      eulerRef.current.z = THREE.MathUtils.lerp(
        eulerRef.current.z,
        0.18,
        dt * 1.5
      );
      planeRef.current.position.copy(posRef.current);
      planeRef.current.rotation.copy(eulerRef.current);
    } else {
      // Parked state on runway
      posRef.current.y = THREE.MathUtils.lerp(
        posRef.current.y,
        minWheelCenterY,
        dt * 8
      );
      planeRef.current.position.copy(posRef.current);
      planeRef.current.rotation.set(
        hasGear ? 0 : -0.05,
        eulerRef.current.y,
        0,
        'YZX'
      );
    }

    // Propeller spin
    const propSpeed = isTakingOff
      ? 42
      : isPiloting
      ? 10 + Math.abs(speedRef.current) * 0.85
      : has('propeller') && has('engine')
      ? 6
      : 0;

    if (leftPropRef.current) leftPropRef.current.rotation.x += propSpeed * dt;
    if (rightPropRef.current) rightPropRef.current.rotation.x += propSpeed * dt;

    // Publish telemetry to App & Player
    planeStateRef.current.position.copy(posRef.current);
    planeStateRef.current.quaternion.copy(planeRef.current.quaternion);
    planeStateRef.current.speed = speedRef.current;
    planeStateRef.current.pitchDeg = Math.round(
      THREE.MathUtils.radToDeg(eulerRef.current.z)
    );
    planeStateRef.current.isAirborne = isAirborne;
  });

  return (
    <>
      {/* Explosion Fireball & Shockwave Effect on Crash */}
      {isBlastedRef.current && (
        <group ref={blastGroupRef}>
          <mesh ref={fireballRef}>
            <sphereGeometry args={[1, 20, 20]} />
            <meshBasicMaterial color="#ff6b1a" transparent opacity={1} />
          </mesh>
          <mesh ref={shockwaveRef} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.7, 1.0, 32]} />
            <meshBasicMaterial
              color="#ffd166"
              side={THREE.DoubleSide}
              transparent
              opacity={0.85}
            />
          </mesh>
          <pointLight color="#ff5500" intensity={18} distance={65} />
        </group>
      )}

      {/* Aircraft Mesh (Hidden once blasted) */}
      {!isBlastedRef.current && (
        <group
          ref={planeRef}
          position={[posRef.current.x, posRef.current.y, posRef.current.z]}
        >
          {/* Brushed Aluminum Fuselage */}
          <mesh castShadow receiveShadow rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.72, 4.4, 12, 24]} />
            <meshStandardMaterial
              color="#c8cdd2"
              metalness={0.78}
              roughness={0.32}
            />
          </mesh>

          {/* Rescue Orange Tail & Horizontal Stabilizer */}
          <mesh position={[-2.4, 0.65, 0]} castShadow>
            <boxGeometry args={[1.1, 1.35, 0.1]} />
            <meshStandardMaterial
              color="#d94e28"
              metalness={0.35}
              roughness={0.45}
            />
          </mesh>
          <mesh position={[-2.5, 0.15, 0]} castShadow>
            <boxGeometry args={[0.9, 0.1, 2.6]} />
            <meshStandardMaterial
              color="#c8cdd2"
              metalness={0.78}
              roughness={0.32}
            />
          </mesh>

          {/* Tinted Cockpit Glass */}
          <mesh position={[1.15, 0.48, 0]} castShadow>
            <sphereGeometry args={[0.68, 20, 16]} />
            <meshPhysicalMaterial
              color="#13222e"
              metalness={0.1}
              roughness={0.08}
              transmission={0.35}
              ior={1.45}
            />
          </mesh>

          {/* Pilot Seated Inside Cockpit When Piloting */}
          {isPiloting && (
            <group position={[1.05, 0.35, 0]}>
              <mesh>
                <capsuleGeometry args={[0.18, 0.32, 6, 10]} />
                <meshStandardMaterial color="#e0532c" roughness={0.5} />
              </mesh>
              <mesh position={[0.04, 0.36, 0]}>
                <sphereGeometry args={[0.15, 12, 12]} />
                <meshStandardMaterial color="#d6a384" roughness={0.6} />
              </mesh>
            </group>
          )}

          {/* High-Mounted Main Wing */}
          <mesh position={[0.35, 0.68, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.65, 0.14, 9.4]} />
            <meshStandardMaterial
              color="#b9bec4"
              metalness={0.72}
              roughness={0.36}
            />
          </mesh>

          {/* SLOT 1: Twin Wing Engines */}
          {[-1.95, 1.95].map((zOffset, idx) => (
            <group key={zOffset} position={[0.75, 0.58, zOffset]}>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry
                  args={[0.34, 0.38, has('engine') ? 1.15 : 0.65, 18]}
                />
                <meshStandardMaterial
                  color={has('engine') ? '#383d42' : '#1b1d1f'}
                  metalness={0.85}
                  roughness={has('engine') ? 0.3 : 0.75}
                />
              </mesh>

              {/* SLOT 2: Propellers */}
              {(has('propeller') || isPiloting) && (
                <group
                  ref={idx === 0 ? leftPropRef : rightPropRef}
                  position={[0.64, 0, 0]}
                >
                  <mesh castShadow>
                    <boxGeometry args={[0.05, 1.65, 0.14]} />
                    <meshStandardMaterial
                      color="#1f2124"
                      roughness={0.35}
                      metalness={0.6}
                    />
                  </mesh>
                  <mesh castShadow>
                    <boxGeometry args={[0.05, 0.14, 1.65]} />
                    <meshStandardMaterial
                      color="#1f2124"
                      roughness={0.35}
                      metalness={0.6}
                    />
                  </mesh>
                </group>
              )}
            </group>
          ))}

          {/* SLOT 3: Under-Wing Auxiliary Fuel Pods */}
          {has('fuel') &&
            [-2.8, 2.8].map((zOffset) => (
              <mesh
                key={zOffset}
                position={[0.35, 0.34, zOffset]}
                rotation={[0, 0, Math.PI / 2]}
                castShadow
              >
                <capsuleGeometry args={[0.18, 1.1, 8, 14]} />
                <meshStandardMaterial
                  color="#b8332a"
                  metalness={0.45}
                  roughness={0.4}
                />
              </mesh>
            ))}

          {/* SLOT 4: Main Landing Gear + Tail Wheel */}
          {hasGear && (
            <>
              {[-0.95, 0.95].map((zOffset) => (
                <group key={zOffset} position={[0.55, -0.78, zOffset]}>
                  <mesh
                    rotation={[zOffset > 0 ? -0.35 : 0.35, 0, 0]}
                    castShadow
                  >
                    <cylinderGeometry args={[0.05, 0.05, 0.85, 8]} />
                    <meshStandardMaterial
                      color="#4b5056"
                      metalness={0.8}
                      roughness={0.3}
                    />
                  </mesh>
                  <mesh position={[0, -0.34, zOffset * 0.15]} castShadow>
                    <cylinderGeometry args={[0.26, 0.26, 0.16, 16]} />
                    <meshStandardMaterial color="#18191b" roughness={0.85} />
                  </mesh>
                </group>
              ))}
              {/* Rear Tail Wheel */}
              <group position={[-2.1, -0.78, 0]}>
                <mesh castShadow>
                  <cylinderGeometry args={[0.035, 0.035, 0.65, 8]} />
                  <meshStandardMaterial
                    color="#4b5056"
                    metalness={0.8}
                    roughness={0.3}
                  />
                </mesh>
                <mesh position={[0, -0.28, 0]} castShadow>
                  <cylinderGeometry args={[0.16, 0.16, 0.12, 14]} />
                  <meshStandardMaterial color="#18191b" roughness={0.85} />
                </mesh>
              </group>
            </>
          )}

          {/* SLOT 5: Roof Radio Antenna + Blinking Beacon */}
          <group position={[-0.45, 0.85, 0]}>
            <mesh castShadow>
              <cylinderGeometry
                args={[0.02, 0.03, has('radio') ? 0.95 : 0.25, 8]}
              />
              <meshStandardMaterial
                color="#d0d5da"
                metalness={0.9}
                roughness={0.2}
              />
            </mesh>
            <mesh position={[0, has('radio') ? 0.5 : 0.15, 0]}>
              <sphereGeometry args={[0.06, 12, 12]} />
              <meshStandardMaterial
                color={has('radio') ? '#22c55e' : '#f59e0b'}
                emissive={has('radio') ? '#22c55e' : '#f59e0b'}
                emissiveIntensity={2.8}
              />
            </mesh>
          </group>

          {/* SLOT 6: Cockpit Ignition Warmup Glow */}
          {(has('ignition_key') || isPiloting) && (
            <pointLight
              position={[1.1, 0.55, 0]}
              color="#38bdf8"
              intensity={2.2}
              distance={3.5}
            />
          )}
        </group>
      )}
    </>
  );
}