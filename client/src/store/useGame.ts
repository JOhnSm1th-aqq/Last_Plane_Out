import { create } from "zustand";
import type { PrivateState, PublicState, Result } from "@lpo/shared";

type Game = {
  me: string;
  pub: PublicState | null;
  priv: PrivateState;
  tell: number | null; // spot that just flashed
  dud: string | null;
  result: Result | null;
};

export const useGame = create<Game>(() => ({
  me: "",
  pub: null,
  priv: { holdings: [], bidPlaced: false },
  tell: null,
  dud: null,
  result: null,
}));
