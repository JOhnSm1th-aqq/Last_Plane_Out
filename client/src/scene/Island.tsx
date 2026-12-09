import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  ISLAND_OBSTACLES,
  ISLAND_SEGMENTS,
  ISLAND_SIZE,
  RUNWAY_ELEVATION,
  RUNWAY_LENGTH,
  RUNWAY_WIDTH,
  createMicroNormalTexture,
  fbm,
  getTerrainHeight,
} from './terrain';

interface IslandProps {
  waterLevel?: number;
}

const CENTERLINE_DASHES = Array.from(
  { length: 13 },
  (_, i) => -42 + i * 7
);

export function Island({ waterLevel = 0 }: IslandProps) {
  const rockMeshRef = useRef<THREE.InstancedMesh>(null);
  const trunkMeshRef = useRef<THREE.InstancedMesh>(null);
  const canopyMeshRef = useRef<THREE.InstancedMesh>(null);
  const waterUniform = useRef({ value: waterLevel });

  useEffect(() => {
    waterUniform.current.value = waterLevel;
  }, [waterLevel]);

  const { geometry, normalMap, rockMatrices, trunkMatrices, canopyMatrices } =
    useMemo(() => {
      const geo = new THREE.PlaneGeometry(
        ISLAND_SIZE,
        ISLAND_SIZE,
        ISLAND_SEGMENTS,
        ISLAND_SEGMENTS
      );
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        pos.setY(i, getTerrainHeight(x, z));
      }
      geo.computeVertexNormals();

      // Biome vertex coloring driven by elevation, slope, and micro-noise
      const norm = geo.attributes.normal;
      const colors = new Float32Array(pos.count * 3);

      const deepSand = new THREE.Color('#4a4339');
      const beachSand = new THREE.Color('#c7b28e');
      const coastalGrass = new THREE.Color('#3b4d2b');
      const highlandMoss = new THREE.Color('#566338');
      const alpineStone = new THREE.Color('#66625c');
      const basaltRock = new THREE.Color('#3c3f42');
      const tmpColor = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const slope = 1.0 - Math.max(0, norm.getY(i));
        const detail = fbm(x * 0.08, z * 0.08, 3);

        if (y < 0.6) {
          tmpColor.copy(deepSand);
        } else if (y < 3.0) {
          const t = THREE.MathUtils.smoothstep(y, 0.6, 3.0);
          tmpColor.copy(deepSand).lerp(beachSand, t);
        } else if (y < 14.0) {
          const t = THREE.MathUtils.smoothstep(y, 3.0, 5.5);
          tmpColor.copy(beachSand).lerp(coastalGrass, t);
        } else if (y < 23.0) {
          const t = THREE.MathUtils.smoothstep(y, 14.0, 23.0);
          tmpColor.copy(coastalGrass).lerp(highlandMoss, t);
        } else {
          const t = THREE.MathUtils.smoothstep(y, 23.0, 32.0);
          tmpColor.copy(highlandMoss).lerp(alpineStone, t);
        }

        // Blend exposed cliff rock on steep slopes
        const rockBlend = THREE.MathUtils.smoothstep(slope, 0.16, 0.36);
        tmpColor.lerp(basaltRock, rockBlend);

        tmpColor.multiplyScalar(0.84 + detail * 0.32);

        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      // Build instanced matrices directly from shared ISLAND_OBSTACLES
      const rocks: THREE.Matrix4[] = [];
      const trunks: THREE.Matrix4[] = [];
      const canopies: THREE.Matrix4[] = [];
      const dummy = new THREE.Object3D();
      const canopyOffset = new THREE.Matrix4().makeTranslation(0, 2.5, 0);

      for (const obs of ISLAND_OBSTACLES) {
        if (obs.type === 'rock') {
          dummy.position.set(obs.x, obs.y, obs.z);
          dummy.rotation.set(obs.rotX, obs.rotY, obs.rotZ);
          dummy.scale.set(obs.scale * 1.35, obs.scale * 0.78, obs.scale);
          dummy.updateMatrix();
          rocks.push(dummy.matrix.clone());
        } else {
          dummy.position.set(obs.x, obs.y + 1.5 * obs.scale, obs.z);
          dummy.rotation.set(obs.rotX, obs.rotY, obs.rotZ);
          dummy.scale.set(obs.scale, obs.scale, obs.scale);
          dummy.updateMatrix();
          trunks.push(dummy.matrix.clone());
          canopies.push(dummy.matrix.clone().multiply(canopyOffset));
        }
      }

      return {
        geometry: geo,
        normalMap: createMicroNormalTexture(256),
        rockMatrices: rocks,
        trunkMatrices: trunks,
        canopyMatrices: canopies,
      };
    }, []);

  useEffect(() => {
    if (rockMeshRef.current) {
      rockMatrices.forEach((mat, idx) => {
        rockMeshRef.current!.setMatrixAt(idx, mat);
      });
      rockMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (trunkMeshRef.current && canopyMeshRef.current) {
      trunkMatrices.forEach((mat, idx) => {
        trunkMeshRef.current!.setMatrixAt(idx, mat);
      });
      canopyMatrices.forEach((mat, idx) => {
        canopyMeshRef.current!.setMatrixAt(idx, mat);
      });
      trunkMeshRef.current.instanceMatrix.needsUpdate = true;
      canopyMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [rockMatrices, trunkMatrices, canopyMatrices]);

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.88,
      metalness: 0.04,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterLevel = waterUniform.current;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vWorldPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWaterLevel;
           varying vec3 vWorldPos;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float heightAboveWater = vWorldPos.y - uWaterLevel;
           float wetness = 1.0 - smoothstep(-0.1, 0.65, heightAboveWater);
           diffuseColor.rgb *= mix(1.0, 0.48, wetness);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float hWater = vWorldPos.y - uWaterLevel;
           float wetSpec = 1.0 - smoothstep(-0.05, 0.55, hWater);
           roughnessFactor = mix(roughnessFactor, 0.14, wetSpec);`
        );
    };

    return mat;
  }, [normalMap]);

  return (
    <group>
      {/* Displaced PBR Island Terrain */}
      <mesh
        geometry={geometry}
        material={material}
        receiveShadow
        castShadow
      />

      {/* 2x Longer Weathered Asphalt Runway Strip on Flat Plateau */}
      <group position={[0, RUNWAY_ELEVATION + 0.03, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[RUNWAY_LENGTH, RUNWAY_WIDTH]} />
          <meshStandardMaterial
            color="#26282b"
            roughness={0.85}
            metalness={0.05}
            normalMap={normalMap}
            normalScale={new THREE.Vector2(0.25, 0.25)}
          />
        </mesh>

        {/* Runway Side Edge Lines */}
        {[-RUNWAY_WIDTH * 0.46, RUNWAY_WIDTH * 0.46].map((zPos) => (
          <mesh
            key={zPos}
            position={[0, 0.015, zPos]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
          >
            <planeGeometry args={[RUNWAY_LENGTH - 2, 0.22]} />
            <meshStandardMaterial
              color="#e2dcd0"
              roughness={0.7}
              transparent
              opacity={0.72}
            />
          </mesh>
        ))}

        {/* Runway Threshold Bars at Both Ends */}
        {[-RUNWAY_LENGTH * 0.5 + 2.5, RUNWAY_LENGTH * 0.5 - 2.5].map(
          (endX) =>
            [-2.8, -1.4, 0, 1.4, 2.8].map((barZ) => (
              <mesh
                key={`${endX}-${barZ}`}
                position={[endX, 0.016, barZ]}
                rotation={[-Math.PI / 2, 0, 0]}
                receiveShadow
              >
                <planeGeometry args={[3.2, 0.55]} />
                <meshStandardMaterial
                  color="#e6e1d6"
                  roughness={0.7}
                  transparent
                  opacity={0.82}
                />
              </mesh>
            ))
        )}

        {/* Dashed Runway Centerline Markings */}
        {CENTERLINE_DASHES.map((xPos) => (
          <mesh
            key={xPos}
            position={[xPos, 0.015, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
          >
            <planeGeometry args={[3.4, 0.3]} />
            <meshStandardMaterial
              color="#d8d2c5"
              roughness={0.7}
              transparent
              opacity={0.8}
            />
          </mesh>
        ))}
      </group>

      {/* Instanced Coastal Boulders */}
      <instancedMesh
        ref={rockMeshRef}
        args={[undefined, undefined, rockMatrices.length]}
        castShadow
        receiveShadow
      >
        <dodecahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          color="#46484a"
          roughness={0.9}
          metalness={0.05}
          normalMap={normalMap}
        />
      </instancedMesh>

      {/* Instanced Tree Trunks */}
      <instancedMesh
        ref={trunkMeshRef}
        args={[undefined, undefined, trunkMatrices.length]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.16, 0.32, 3.6, 7]} />
        <meshStandardMaterial color="#4a3728" roughness={0.92} />
      </instancedMesh>

      {/* Instanced Foliage Canopies */}
      <instancedMesh
        ref={canopyMeshRef}
        args={[undefined, undefined, canopyMatrices.length]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[1.65, 4.1, 8]} />
        <meshStandardMaterial
          color="#2d4724"
          roughness={0.82}
          normalMap={normalMap}
          normalScale={new THREE.Vector2(0.3, 0.3)}
        />
      </instancedMesh>
    </group>
  );
}