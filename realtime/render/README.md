# Render multiplayer trial

Use the repository root, Node 24, Free web service in Virginia, branch `codex/render-multiplayer`. Run `bash realtime/render/build.sh` for the build and `node realtime/dist/server.mjs` to start. Check `/health`. The service serves its own static client. The existing GitHub Pages game and Cloudflare worker remain independent.

For local development, run `npm --prefix realtime ci`, `npm --prefix realtime run build:render`, then `npm --prefix realtime run start:render`. Run the Next development server separately. Select Render Free under Online. The local Render endpoint defaults to port 10000. Set NEXT_PUBLIC_RENDER_URL before building for a separate client. Set PLAY_ORIGIN to that client's origin on the server. Invitations select a provider identifier, never an arbitrary server URL.

Run `npm --prefix realtime run test:render` locally or append `-- https://your-service.onrender.com` for a dedicated remote trial. This creates a room with eight WebSocket clients, moves a worm while one client is disconnected, then verifies the recovered client and all peers agree at the next turn.

The service simulates one active match in memory at 60 steps per second. Clients follow the confirmed input log and the server clock. A disconnect does not pause the turn. Returning clients replay inputs with their original session credential. Closing all clients leaves one minute to reconnect. Restarting the instance discards rooms. A cold start may delay the first request. Never scale this stateful trial across multiple instances.
