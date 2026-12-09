import { Room, type Client } from '@colyseus/core';
import type {
  PlaneSlot,
  PlaneSyncData,
  PlaneUpdateMessage,
  PlayerMoveMessage,
  PlayerSyncData,
  RoomSnapshotMessage,
} from '../../../shared/src/messages';

const RUNWAY_ELEVATION = 16.5;
const RUNWAY_LENGTH = 96;

const JACKET_PALETTE = [
  '#e0532c', // Rescue Orange
  '#eab308', // Storm Yellow
  '#06b6d4', // Coast Guard Cyan
  '#22c55e', // Signal Green
  '#a855f7', // Flare Violet
  '#ec4899', // Coral Pink
];

export class IslandRoom extends Room {
  maxClients = 6;

  private players = new Map<string, PlayerSyncData>();
  private waterLevel = 0.35;
  private installedSlots: PlaneSlot[] = ['engine', 'landing_gear', 'radio'];

  private plane: PlaneSyncData = {
    pilotId: null,
    x: -RUNWAY_LENGTH * 0.36,
    y: RUNWAY_ELEVATION + 1.22,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    speed: 0,
    isAirborne: false,
    isBlasted: false,
    blastReason: '',
  };

  onCreate() {
    // 1. Receive player movement updates
    this.onMessage('player_move', (client: Client, data: PlayerMoveMessage) => {
      const p = this.players.get(client.sessionId);
      if (!p) return;
      p.x = data.x;
      p.y = data.y;
      p.z = data.z;
      p.facing = data.facing;
      p.isCrouching = data.isCrouching;
      p.isMoving = data.isMoving;
    });

    // 2. Request to board the single cockpit seat
    this.onMessage('board_plane', (client: Client) => {
      if (this.plane.isBlasted) return;
      if (this.plane.pilotId !== null) return;

      this.plane.pilotId = client.sessionId;
      const p = this.players.get(client.sessionId);
      if (p) p.isPiloting = true;

      this.broadcast('plane_seat', {
        pilotId: this.plane.pilotId,
      });
    });

    // 3. Exit the cockpit seat (only allowed when landed)
    this.onMessage('exit_plane', (client: Client) => {
      if (this.plane.pilotId !== client.sessionId) return;
      if (this.plane.isAirborne && !this.plane.isBlasted) return;

      this.plane.pilotId = null;
      const p = this.players.get(client.sessionId);
      if (p) p.isPiloting = false;

      this.broadcast('plane_seat', {
        pilotId: null,
      });
    });

    // 4. Pilot streams live plane transform
    this.onMessage('plane_update', (client: Client, data: PlaneUpdateMessage) => {
      if (this.plane.pilotId !== client.sessionId || this.plane.isBlasted) {
        return;
      }
      this.plane.x = data.x;
      this.plane.y = data.y;
      this.plane.z = data.z;
      this.plane.qx = data.qx;
      this.plane.qy = data.qy;
      this.plane.qz = data.qz;
      this.plane.qw = data.qw;
      this.plane.speed = data.speed;
      this.plane.isAirborne = data.isAirborne;
    });

    // 5. Plane blast event
    this.onMessage('plane_blast', (client: Client, data: { reason: string }) => {
      if (this.plane.isBlasted) return;
      this.plane.isBlasted = true;
      this.plane.blastReason = data.reason || 'Aircraft destroyed!';
      this.plane.speed = 0;
      this.plane.isAirborne = false;

      if (this.plane.pilotId) {
        const pilot = this.players.get(this.plane.pilotId);
        if (pilot) pilot.isPiloting = false;
        this.plane.pilotId = null;
      }

      this.broadcast('plane_blasted', {
        reason: this.plane.blastReason,
      });
    });

    // 6. Respawn plane on runway
    this.onMessage('respawn_plane', () => {
      this.plane = {
        pilotId: null,
        x: -RUNWAY_LENGTH * 0.36,
        y: RUNWAY_ELEVATION + 1.22,
        z: 0,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        speed: 0,
        isAirborne: false,
        isBlasted: false,
        blastReason: '',
      };

      for (const p of this.players.values()) {
        p.isPiloting = false;
      }

      this.broadcast('plane_respawned', {
        plane: this.plane,
      });
    });

    // 7. Broadcast world state snapshot at 20Hz + slowly raise water level
    this.setSimulationInterval((deltaTime: number) => {
      this.waterLevel = Math.min(
        24.0,
        this.waterLevel + (deltaTime / 1000) * 0.016
      );

      const playersObj: Record<string, PlayerSyncData> = {};
      for (const [id, data] of this.players.entries()) {
        playersObj[id] = data;
      }

      this.broadcast('world_tick', {
        players: playersObj,
        plane: this.plane,
        waterLevel: this.waterLevel,
      });
    }, 50);
  }

  onJoin(client: Client, options?: { name?: string }) {
    const slotIndex = this.players.size % JACKET_PALETTE.length;
    const spawnOffsetZ = 6.5 + slotIndex * 1.4;

    const player: PlayerSyncData = {
      id: client.sessionId,
      name: options?.name?.trim() || `Survivor ${this.players.size + 1}`,
      jacketColor: JACKET_PALETTE[slotIndex],
      x: -RUNWAY_LENGTH * 0.36 + slotIndex * 1.2,
      y: RUNWAY_ELEVATION,
      z: spawnOffsetZ,
      facing: Math.PI,
      isCrouching: false,
      isMoving: false,
      isPiloting: false,
    };

    this.players.set(client.sessionId, player);

    const snapshot: RoomSnapshotMessage = {
      selfId: client.sessionId,
      players: Object.fromEntries(this.players.entries()),
      plane: this.plane,
      waterLevel: this.waterLevel,
      installedSlots: this.installedSlots,
    };

    client.send('room_snapshot', snapshot);
  }

  onLeave(client: Client) {
    if (this.plane.pilotId === client.sessionId) {
      this.plane.pilotId = null;
      this.broadcast('plane_seat', { pilotId: null });
    }
    this.players.delete(client.sessionId);
  }
}