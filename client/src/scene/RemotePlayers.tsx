import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import type { PlayerSyncData } from '../../../shared/src/messages';

interface RemotePlayersProps {
  remotePlayersRef: React.MutableRefObject<Record<string, PlayerSyncData>>;
  selfId: string | null;
}

function RemoteAvatar({ data }: { data: PlayerSyncData }) {
  const groupRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const walkPhaseRef = useRef(0);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);

    // Smoothly interpolate toward latest network coordinates
    groupRef.current.position.lerp(
      new THREE.Vector3(data.x, data.y, data.z),
      Math.min(1, dt * 14)
    );

    let diff = data.facing - groupRef.current.rotation.y;
    while (diff < -Math.PI) diff += Math.PI * 2;
    while (diff > Math.PI) diff -= Math.PI * 2;
    groupRef.current.rotation.y += diff * Math.min(1, dt * 14);

    if (data.isMoving) {
      walkPhaseRef.current += dt * 12;
    } else {
      walkPhaseRef.current = 0;
    }

    const swing = data.isMoving ? Math.sin(walkPhaseRef.current) * 0.55 : 0;
    if (leftLegRef.current) leftLegRef.current.rotation.x = swing;
    if (rightLegRef.current) rightLegRef.current.rotation.x = -swing;
    if (torsoRef.current) {
      torsoRef.current.position.y = data.isCrouching ? 0.75 : 1.12;
    }
  });

  if (data.isPiloting) return null;

  return (
    <group ref={groupRef} position={[data.x, data.y, data.z]}>
      {/* Floating Survivor Name Tag */}
      <Text
        position={[0, 2.25, 0]}
        fontSize={0.28}
        color="#f8fafc"
        outlineWidth={0.03}
        outlineColor="#0f172a"
        anchorX="center"
        anchorY="middle"
      >
        {data.name}
      </Text>

      {/* Legs */}
      <mesh ref={leftLegRef} position={[-0.14, 0.45, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.55, 6, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>
      <mesh ref={rightLegRef} position={[0.14, 0.45, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.55, 6, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>

      {/* Jacket & Identical Backpack */}
      <group ref={torsoRef} position={[0, 1.12, 0]}>
        <mesh castShadow>
          <capsuleGeometry args={[0.24, 0.52, 8, 14]} />
          <meshStandardMaterial color={data.jacketColor} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.03, -0.24]} castShadow>
          <boxGeometry args={[0.38, 0.48, 0.22]} />
          <meshStandardMaterial color="#36393f" roughness={0.8} />
        </mesh>
      </group>

      {/* Head */}
      <mesh position={[0, 1.68, 0]} castShadow>
        <sphereGeometry args={[0.19, 16, 16]} />
        <meshStandardMaterial color="#d6a384" roughness={0.65} />
      </mesh>
    </group>
  );
}

export function RemotePlayers({
  remotePlayersRef,
  selfId,
}: RemotePlayersProps) {
  const others = Object.values(remotePlayersRef.current).filter(
    (p) => p.id !== selfId
  );

  return (
    <>
      {others.map((player) => (
        <RemoteAvatar key={player.id} data={player} />
      ))}
    </>
  );
}