import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import * as THREE from 'three';
import type { PlayerSyncData } from '../../shared/src/messages';
import { mpClient } from './net/client';
import { Island } from './scene/Island';
import { Water } from './scene/Water';
import { Plane, type PlaneTransformState } from './scene/Plane';
import { Player } from './scene/Player';
import { RemotePlayers } from './scene/RemotePlayers';
import { CameraIntro } from './scene/CameraIntro';
import { RUNWAY_ELEVATION, RUNWAY_LENGTH } from './scene/terrain';
import { Hud } from './ui/Hud';
import { Minimap, type PlayerTransformState } from './ui/Minimap';
import { useGame } from './store/useGame';

class SceneErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-slate-900 p-6 text-red-400">
          <pre className="max-w-xl whitespace-pre-wrap text-xs">
            3D Scene Error: {this.state.error.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [introPlayKey, setIntroPlayKey] = useState(0);
  const [isIntroPlaying, setIsIntroPlaying] = useState(true);
  const [isNearPlane, setIsNearPlane] = useState(false);
  const [pilotId, setPilotId] = useState<string | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [playerCount, setPlayerCount] = useState(1);
  const [blastMessage, setBlastMessage] = useState<string | null>(null);
  const [planeResetSignal, setPlaneResetSignal] = useState(0);
  const [netWaterLevel, setNetWaterLevel] = useState<number | null>(null);

  const remotePlayersRef = useRef<Record<string, PlayerSyncData>>({});
  const [, forceRemoteRender] = useState(0);

  const playerStateRef = useRef<PlayerTransformState>({
    position: new THREE.Vector3(-RUNWAY_LENGTH * 0.36, RUNWAY_ELEVATION, 7.5),
    facing: Math.PI,
  });

  const planeStateRef = useRef<PlaneTransformState>({
    position: new THREE.Vector3(
      -RUNWAY_LENGTH * 0.36,
      RUNWAY_ELEVATION + 1.22,
      0
    ),
    quaternion: new THREE.Quaternion(),
    speed: 0,
    pitchDeg: 0,
    isAirborne: false,
    isBlasted: false,
    blastReason: '',
  });

  // Determine whether the local player is currently sitting in the cockpit
  const isLocalPiloting =
    isOnline ? pilotId !== null && pilotId === selfId : pilotId === 'local';
  const isSeatOccupiedByOther =
    isOnline && pilotId !== null && pilotId !== selfId;

  // Connect to Colyseus multiplayer room
  useEffect(() => {
    const guestName = `Survivor ${Math.floor(100 + Math.random() * 900)}`;

    mpClient.connect(guestName, {
      onConnected: (snapshot) => {
        setIsOnline(true);
        setSelfId(snapshot.selfId);
        setPilotId(snapshot.plane.pilotId);
        setNetWaterLevel(snapshot.waterLevel);
        remotePlayersRef.current = snapshot.players;
        setPlayerCount(Object.keys(snapshot.players).length);
        forceRemoteRender((n) => n + 1);
      },
      onWorldTick: (data) => {
        remotePlayersRef.current = data.players;
        setPlayerCount(Object.keys(data.players).length);
        setPilotId(data.plane.pilotId);
        setNetWaterLevel(data.waterLevel);

        // If someone else is piloting, sync the plane's position from the server
        if (data.plane.pilotId !== mpClient.selfId) {
          planeStateRef.current.position.set(
            data.plane.x,
            data.plane.y,
            data.plane.z
          );
          planeStateRef.current.quaternion.set(
            data.plane.qx,
            data.plane.qy,
            data.plane.qz,
            data.plane.qw
          );
          planeStateRef.current.speed = data.plane.speed;
          planeStateRef.current.isAirborne = data.plane.isAirborne;
        }
        forceRemoteRender((n) => n + 1);
      },
      onPlaneSeatChanged: (newPilotId) => {
        setPilotId(newPilotId);
      },
      onPlaneBlasted: (reason) => {
        setBlastMessage(reason);
        setPilotId(null);
      },
      onPlaneRespawned: () => {
        setBlastMessage(null);
        setPilotId(null);
        setPlaneResetSignal((n) => n + 1);
      },
      onDisconnected: () => {
        setIsOnline(false);
        setSelfId(null);
      },
    });

    return () => {
      mpClient.disconnect();
    };
  }, []);

  // Stream local player & piloted plane transforms to server at 20Hz
  useEffect(() => {
    if (!isOnline) return;
    const interval = setInterval(() => {
      mpClient.sendPlayerMove({
        x: playerStateRef.current.position.x,
        y: playerStateRef.current.position.y,
        z: playerStateRef.current.position.z,
        facing: playerStateRef.current.facing,
        isCrouching: false,
        isMoving: true,
      });

      if (isLocalPiloting && !planeStateRef.current.isBlasted) {
        const p = planeStateRef.current.position;
        const q = planeStateRef.current.quaternion;
        mpClient.sendPlaneUpdate({
          x: p.x,
          y: p.y,
          z: p.z,
          qx: q.x,
          qy: q.y,
          qz: q.z,
          qw: q.w,
          speed: planeStateRef.current.speed,
          isAirborne: planeStateRef.current.isAirborne,
        });
      }
    }, 50);

    return () => clearInterval(interval);
  }, [isOnline, isLocalPiloting]);

  const handleIntroStart = useCallback(() => setIsIntroPlaying(true), []);
  const handleIntroComplete = useCallback(() => setIsIntroPlaying(false), []);

  const handlePlaneBlast = useCallback(
    (reason: string) => {
      setBlastMessage(reason);
      if (isOnline) {
        mpClient.sendPlaneBlast(reason);
      }
    },
    [isOnline]
  );

  const handleRespawnPlane = useCallback(() => {
    setBlastMessage(null);
    setPilotId(null);
    setPlaneResetSignal((n) => n + 1);
    if (isOnline) {
      mpClient.requestRespawnPlane();
    }
  }, [isOnline]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'KeyR' && blastMessage) {
        e.preventDefault();
        handleRespawnPlane();
        return;
      }

      if (e.code !== 'Enter' || isIntroPlaying) return;

      if (
        !isLocalPiloting &&
        !isSeatOccupiedByOther &&
        isNearPlane &&
        !planeStateRef.current.isBlasted
      ) {
        e.preventDefault();
        if (isOnline) {
          mpClient.requestBoardPlane();
        } else {
          setPilotId('local');
        }
      } else if (
        isLocalPiloting &&
        (!planeStateRef.current.isAirborne || planeStateRef.current.isBlasted)
      ) {
        e.preventDefault();
        if (isOnline) {
          mpClient.requestExitPlane();
        } else {
          setPilotId(null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isIntroPlaying,
    isNearPlane,
    isLocalPiloting,
    isSeatOccupiedByOther,
    isOnline,
    blastMessage,
    handleRespawnPlane,
  ]);

  const storeWaterLevel = useGame((s: any) => s.waterLevel ?? 0.35);
  const waterLevel = netWaterLevel ?? storeWaterLevel;
  const installedSlots = useGame(
    (s: any) => s.installedSlots ?? ['engine', 'landing_gear', 'radio']
  );
  const isTakingOff = useGame((s: any) => s.phase === 'TAKEOFF');

  const sunPosition: [number, number, number] = [-280, 96, -280];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <SceneErrorBoundary>
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [-260, 125, 245], fov: 46, near: 0.8, far: 3600 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
        >
          <color attach="background" args={['#1c2836']} />
          <fogExp2 attach="fog" args={['#6e5d56', 0.0011]} />

          <Sky
            distance={450000}
            sunPosition={sunPosition}
            turbidity={8.5}
            rayleigh={2.4}
            mieCoefficient={0.008}
            mieDirectionalG={0.82}
          />

          <hemisphereLight args={['#ffd7b5', '#17384d', 0.75]} />
          <directionalLight
            position={sunPosition}
            intensity={2.8}
            color="#ffbe7d"
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-220}
            shadow-camera-right={220}
            shadow-camera-top={220}
            shadow-camera-bottom={-220}
            shadow-camera-near={20}
            shadow-camera-far={850}
            shadow-bias={-0.0004}
          />

          <Island waterLevel={waterLevel} />
          <Water waterLevel={waterLevel} />
          <Plane
            installedSlots={installedSlots}
            isTakingOff={isTakingOff}
            isPiloting={isLocalPiloting}
            waterLevel={waterLevel}
            resetSignal={planeResetSignal}
            planeStateRef={planeStateRef}
            onBlast={handlePlaneBlast}
          />
          <Player
            waterLevel={waterLevel}
            isIntroPlaying={isIntroPlaying}
            isPiloting={isLocalPiloting}
            playerStateRef={playerStateRef}
            planeStateRef={planeStateRef}
            onNearPlaneChange={setIsNearPlane}
          />
          <RemotePlayers remotePlayersRef={remotePlayersRef} selfId={selfId} />

          <CameraIntro
            duration={5.5}
            playKey={introPlayKey}
            onStart={handleIntroStart}
            onComplete={handleIntroComplete}
          />
        </Canvas>
      </SceneErrorBoundary>

      {/* Top-Left Live Minimap */}
      <Minimap
        playerStateRef={playerStateRef}
        planeStateRef={planeStateRef}
        waterLevel={waterLevel}
        isPiloting={isLocalPiloting}
      />

      {/* Top-Right Multiplayer Status Badge */}
      <div className="pointer-events-none absolute right-4 top-4 z-20 flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/85 px-3.5 py-1.5 text-xs text-slate-200 backdrop-blur">
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            isOnline ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
        />
        <span>
          {isOnline
            ? `Online · ${playerCount}/6 Survivors`
            : 'Offline Solo Mode'}
        </span>
      </div>

      <Hud />

      {/* Blast / Explosion Alert Banner */}
      {blastMessage && (
        <div className="absolute left-1/2 top-24 z-30 flex -translate-x-1/2 flex-col items-center gap-2 rounded-xl border border-red-500/60 bg-slate-950/90 px-6 py-4 text-center shadow-2xl backdrop-blur">
          <div className="text-base font-bold tracking-wide text-red-400">
            AIRCRAFT DESTROYED
          </div>
          <div className="text-xs text-slate-200">{blastMessage}</div>
          <button
            onClick={handleRespawnPlane}
            className="mt-1 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow hover:bg-amber-400"
          >
            Respawn Plane on Runway (R)
          </button>
        </div>
      )}

      {/* Board Plane Prompt (Enforces 1-Seat Limit) */}
      {!blastMessage && !isIntroPlaying && !isLocalPiloting && isNearPlane && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full border border-amber-400/40 bg-slate-900/85 px-5 py-2 text-sm font-medium text-amber-200 shadow-lg backdrop-blur">
          {isSeatOccupiedByOther ? (
            <span className="text-red-300">
              Cockpit occupied — only 1 seat available!
            </span>
          ) : (
            <>
              Press <span className="font-bold text-white">Enter</span> to board plane
            </>
          )}
        </div>
      )}

      {/* Bottom Controls Legend */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-20 rounded bg-slate-900/75 px-3 py-1.5 text-xs text-slate-200 backdrop-blur">
        {isLocalPiloting ? (
          <>
            <span className="font-semibold text-amber-300">W / S</span> Throttle ·{' '}
            <span className="font-semibold text-amber-300">A / D</span> Steer & Bank ·{' '}
            <span className="font-semibold text-amber-300">Space / Up</span> Nose Up ·{' '}
            <span className="font-semibold text-amber-300">Ctrl / Down</span> Nose Down ·{' '}
            <span className="font-semibold text-amber-300">Shift</span> Boost ·{' '}
            <span className="font-semibold text-amber-300">Enter</span> Exit (landed)
          </>
        ) : (
          <>
            <span className="font-semibold text-amber-300">WASD / Arrows</span> Move ·{' '}
            <span className="font-semibold text-amber-300">Shift</span> Run ·{' '}
            <span className="font-semibold text-amber-300">Space</span> Jump ·{' '}
            <span className="font-semibold text-amber-300">Ctrl / C</span> Crouch ·{' '}
            <span className="font-semibold text-amber-300">Click + Mouse</span> Look
          </>
        )}
      </div>

      {!isLocalPiloting && (
        <button
          onClick={() => setIntroPlayKey((k) => k + 1)}
          className="absolute bottom-4 right-4 z-20 rounded bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-amber-200 backdrop-blur hover:bg-slate-800"
        >
          Replay Intro Path
        </button>
      )}
    </div>
  );
}

export default App;