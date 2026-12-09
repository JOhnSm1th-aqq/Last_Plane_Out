import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { IslandRoom } from "./rooms/IslandRoom";

const port = Number(process.env.PORT ?? 2567);
const gameServer = new Server({ transport: new WebSocketTransport() });
gameServer.define("island", IslandRoom);
gameServer.listen(port).then(() => console.log(`Server ready on ws://localhost:${port}`));
