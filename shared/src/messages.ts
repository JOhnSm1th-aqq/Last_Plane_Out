export type PlaneSlot =
  | 'engine'
  | 'propeller'
  | 'fuel'
  | 'landing_gear'
  | 'radio'
  | 'ignition_key';

export interface PlayerSyncData {
  id: string;
  name: string;
  jacketColor: string;
  x: number;
  y: number;
  z: number;
  facing: number;
  isCrouching: boolean;
  isMoving: boolean;
  isPiloting: boolean;
}

export interface PlaneSyncData {
  pilotId: string | null;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speed: number;
  isAirborne: boolean;
  isBlasted: boolean;
  blastReason: string;
}

export interface RoomSnapshotMessage {
  selfId: string;
  players: Record<string, PlayerSyncData>;
  plane: PlaneSyncData;
  waterLevel: number;
  installedSlots: PlaneSlot[];
}

export interface PlayerMoveMessage {
  x: number;
  y: number;
  z: number;
  facing: number;
  isCrouching: boolean;
  isMoving: boolean;
}

export interface PlaneUpdateMessage {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speed: number;
  isAirborne: boolean;
}