import { Client, Room } from 'colyseus.js';
import type {
  PlaneSyncData,
  PlaneUpdateMessage,
  PlayerMoveMessage,
  PlayerSyncData,
  RoomSnapshotMessage,
} from '../../../shared/src/messages';

export interface MultiplayerCallbacks {
  onConnected: (snapshot: RoomSnapshotMessage) => void;
  onWorldTick: (data: {
    players: Record<string, PlayerSyncData>;
    plane: PlaneSyncData;
    waterLevel: number;
  }) => void;
  onPlaneSeatChanged: (pilotId: string | null) => void;
  onPlaneBlasted: (reason: string) => void;
  onPlaneRespawned: (plane: PlaneSyncData) => void;
  onDisconnected: () => void;
}

class MultiplayerClient {
  private client: Client;
  public room: Room | null = null;
  public selfId: string | null = null;

  constructor() {
    const serverUrl =
      (import.meta as any).env?.VITE_SERVER_URL || 'ws://localhost:2567';
    this.client = new Client(serverUrl);
  }

  async connect(playerName: string, callbacks: MultiplayerCallbacks) {
    try {
      const room = await this.client.joinOrCreate('island', {
        name: playerName,
      });
      this.room = room;
      this.selfId = room.sessionId;

      room.onMessage('room_snapshot', (snapshot: RoomSnapshotMessage) => {
        callbacks.onConnected(snapshot);
      });

      room.onMessage('world_tick', (data) => {
        callbacks.onWorldTick(data);
      });

      room.onMessage('plane_seat', (data: { pilotId: string | null }) => {
        callbacks.onPlaneSeatChanged(data.pilotId);
      });

      room.onMessage('plane_blasted', (data: { reason: string }) => {
        callbacks.onPlaneBlasted(data.reason);
      });

      room.onMessage('plane_respawned', (data: { plane: PlaneSyncData }) => {
        callbacks.onPlaneRespawned(data.plane);
      });

      room.onLeave(() => {
        this.room = null;
        this.selfId = null;
        callbacks.onDisconnected();
      });
    } catch (err) {
      console.warn('Multiplayer server offline — running in local mode:', err);
      callbacks.onDisconnected();
    }
  }

  sendMessage(type: string, payload?: unknown) {
    this.room?.send(type, payload);
  }

  sendPlayerMove(data: PlayerMoveMessage) {
    this.room?.send('player_move', data);
  }

  requestBoardPlane() {
    this.room?.send('board_plane');
  }

  requestExitPlane() {
    this.room?.send('exit_plane');
  }

  sendPlaneUpdate(data: PlaneUpdateMessage) {
    this.room?.send('plane_update', data);
  }

  sendPlaneBlast(reason: string) {
    this.room?.send('plane_blast', { reason });
  }

  requestRespawnPlane() {
    this.room?.send('respawn_plane');
  }

  disconnect() {
    this.room?.leave();
    this.room = null;
  }
}

export const mpClient = new MultiplayerClient();

/**
 * Named export used by Hud.tsx to send game action messages to the room.
 */
export function send(type: string, payload?: unknown) {
  mpClient.sendMessage(type, payload);
}