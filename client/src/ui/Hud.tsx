import { MATCH_SECONDS, PARTS, SEARCH_SPOTS } from "@lpo/shared";
import { send } from "../net/client";
import { useGame } from "../store/useGame";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const btn = "rounded bg-sunset px-2 py-1 text-sm font-semibold text-dusk disabled:opacity-40";

export function Hud() {
  const { pub, priv, me, tell, dud, result } = useGame();
  if (!pub) return null;
  const nameOf = (id: string | null) => pub.players.find((p) => p.id === id)?.name ?? "-";

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 text-sand">
      {/* Top: phase + timer + plane slots (public) */}
      <div className="pointer-events-auto w-fit rounded bg-dusk/80 p-3">
        <div className="font-bold">{pub.phase} · {mmss(Math.max(0, MATCH_SECONDS - pub.t))}</div>
        <ul className="mt-2 text-sm">
          {PARTS.map((p) => (
            <li key={p}>{p}: {pub.plane[p] ? nameOf(pub.plane[p]) : "empty"}</li>
          ))}
        </ul>
        {dud && <div className="mt-2 text-sm text-red-300">Dud found: {dud}</div>}
      </div>

      {/* Bottom: your actions (private) */}
      <div className="pointer-events-auto w-fit max-w-full rounded bg-dusk/80 p-3">
        {pub.phase === "lobby" && (
          <div>
            <div className="text-sm">Players: {pub.players.map((p) => p.name).join(", ")}</div>
            <button className={btn} disabled={pub.hostId !== me} onClick={() => send("start")}>Start match</button>
          </div>
        )}

        {pub.phase !== "lobby" && !result && (
          <>
            <div className="mb-2 text-sm">Your parts: {priv.holdings.join(", ") || "none"}</div>
            <div className="mb-2 flex flex-wrap gap-1">
              {priv.holdings.map((p) => (
                <button key={p} className={btn} onClick={() => send("install", { part: p })}>Install {p}</button>
              ))}
            </div>
            <div className="mb-2 flex flex-wrap gap-1">
              {Array.from({ length: SEARCH_SPOTS }, (_, i) => (
                <button key={i} className={`${btn} ${tell === i ? "animate-pulse ring-2 ring-white" : ""}`}
                  onClick={() => send("search", { spot: i })}>Spot {i + 1}</button>
              ))}
            </div>
            {pub.phase === "auction" && (
              <button className={btn} disabled={priv.bidPlaced} onClick={() => send("bid", { parts: priv.holdings })}>
                {priv.bidPlaced ? "Bid placed" : "Bid all my parts"}
              </button>
            )}
          </>
        )}

        {result && (
          <div className="font-bold">
            {result.winnerId ? `${nameOf(result.winnerId)} flies away!` : "Nobody escaped."}
          </div>
        )}
      </div>
    </div>
  );
}
