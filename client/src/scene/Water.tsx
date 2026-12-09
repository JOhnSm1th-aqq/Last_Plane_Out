import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ISLAND_SIZE, getTerrainHeight } from './terrain';

interface WaterProps {
  waterLevel?: number;
}

export function Water({ waterLevel = 0 }: WaterProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  // 512x512 terrain heightmap matching the 900m island bounds
  const heightTexture = useMemo(() => {
    const res = 512;
    const data = new Uint8Array(res * res);
    for (let z = 0; z < res; z++) {
      for (let x = 0; x < res; x++) {
        const wx = (x / (res - 1) - 0.5) * ISLAND_SIZE;
        const wz = (z / (res - 1) - 0.5) * ISLAND_SIZE;
        // Encode [-8m, +56m] into [0, 255]
        const h = getTerrainHeight(wx, wz);
        const norm = THREE.MathUtils.clamp((h + 8.0) / 64.0, 0, 1);
        data[z * res + x] = Math.round(norm * 255);
      }
    }
    const tex = new THREE.DataTexture(
      data,
      res,
      res,
      THREE.RedFormat,
      THREE.UnsignedByteType
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, []);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWaterLevel: { value: waterLevel },
      uIslandSize: { value: ISLAND_SIZE },
      uHeightMap: { value: heightTexture },
      uSunDir: { value: new THREE.Vector3(-0.65, 0.38, -0.65).normalize() },
      uSunColor: { value: new THREE.Color('#ffbe7b') },
      uShallowColor: { value: new THREE.Color('#1c7c7d') },
      uDeepColor: { value: new THREE.Color('#071d30') },
    }),
    [heightTexture]
  );

  useEffect(() => {
    uniforms.uWaterLevel.value = waterLevel;
  }, [waterLevel, uniforms]);

  useFrame((_, delta) => {
    uniforms.uTime.value += Math.min(delta, 0.05);
  });

  return (
    <mesh
      position={[0, waterLevel, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
    >
      <planeGeometry args={[3600, 3600, 180, 180]} />
      <shaderMaterial
        ref={matRef}
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={`
          uniform float uTime;
          varying vec3 vWorldPos;

          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            float swell = sin(worldPos.x * 0.12 + uTime * 1.1) * 0.07
                        + cos(worldPos.z * 0.10 + uTime * 0.85) * 0.07;
            worldPos.y += swell;
            vWorldPos = worldPos.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `}
        fragmentShader={`
          uniform float uTime;
          uniform float uWaterLevel;
          uniform float uIslandSize;
          uniform sampler2D uHeightMap;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uShallowColor;
          uniform vec3 uDeepColor;

          varying vec3 vWorldPos;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float waveHeight(vec2 p) {
            float w = 0.0;
            w += noise(p * 0.40 + vec2(uTime * 0.35, -uTime * 0.25)) * 0.55;
            w += noise(p * 1.05 + vec2(-uTime * 0.42, uTime * 0.31)) * 0.30;
            w += noise(p * 2.50 + vec2(uTime * 0.60, uTime * 0.52)) * 0.15;
            return w;
          }

          void main() {
            vec2 uv = (vWorldPos.xz / uIslandSize) + 0.5;
            float terrainY = -8.0;
            if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
              terrainY = texture2D(uHeightMap, uv).r * 64.0 - 8.0;
            }

            float depth = max(0.0, uWaterLevel - terrainY);

            float eps = 0.24;
            float hC = waveHeight(vWorldPos.xz);
            float hX = waveHeight(vWorldPos.xz + vec2(eps, 0.0));
            float hZ = waveHeight(vWorldPos.xz + vec2(0.0, eps));
            vec3 normal = normalize(vec3(hC - hX, eps * 2.2, hC - hZ));

            vec3 viewDir = normalize(cameraPosition - vWorldPos);

            float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 4.0);
            vec3 halfVec = normalize(uSunDir + viewDir);
            float spec = pow(max(dot(normal, halfVec), 0.0), 220.0) * 2.6;

            float depthFactor = 1.0 - exp(-depth * 0.38);
            vec3 waterColor = mix(uShallowColor, uDeepColor, depthFactor);
            vec3 skyReflect = vec3(0.42, 0.52, 0.64);
            waterColor = mix(waterColor, skyReflect, fresnel * 0.65);
            waterColor += uSunColor * spec;

            float shoreMask = 1.0 - smoothstep(0.0, 1.05, depth);
            float wavePulse = sin(depth * 12.0 - uTime * 3.0 + hC * 4.0) * 0.5 + 0.5;
            float foamNoise = noise(vWorldPos.xz * 1.9 + vec2(uTime * 0.2, -uTime * 0.15));
            float foam = smoothstep(0.45, 0.78, shoreMask * (0.55 + 0.45 * wavePulse) * (0.55 + 0.65 * foamNoise));

            waterColor = mix(waterColor, vec3(0.93, 0.95, 0.96), foam * 0.85);

            float edgeAlpha = smoothstep(0.0, 0.12, depth);
            float distFade = 1.0 - smoothstep(900.0, 1780.0, length(vWorldPos.xz));
            float alpha = clamp(mix(0.68, 0.97, depthFactor) * edgeAlpha * distFade, 0.0, 0.98);

            gl_FragColor = vec4(waterColor, alpha);
          }
        `}
      />
    </mesh>
  );
}