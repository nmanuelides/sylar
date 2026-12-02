# Sylar build server

Compiles exported Zepp OS watchface projects and serves the resulting `.zpk`
packages so the studio can show an **"Install on watch"** QR code. End users never
touch Node or a terminal — they design, click Install, and scan.

## How installs work

The Zepp app's Developer Mode scanner accepts QR codes of the form
`zpkd1://<host>/<path>` and downloads the `.zpk` over standard **HTTPS** from any
host (this is the same mechanism community sites like AmazFaces use). No Zepp
account, cloud upload, or developer login is involved — but the URL **must** be
HTTPS on the default port and reachable from the phone.

## Setup (once, on the server machine)

```bash
npm install -g @zeppos/zeus-cli @babel/core
cd server
npm install
npm start           # listens on :8787
```

Point the studio at it via `.env`:

```env
VITE_BUILD_SERVER_URL=http://YOUR_SERVER:8787
```

### Making it phone-reachable

- **Production (Render)**: the repo root `render.yaml` blueprint deploys this
  Dockerfile to Render's free web service tier as-is — no env vars to set.
  The server auto-detects Render's `RENDER_EXTERNAL_URL` for the install
  host. Note the free tier sleeps after 15 min idle, so the first build after
  a lull takes ~30-60s longer while it wakes up.
- **Production (other hosts)**: deploy anywhere with HTTPS (Fly.io / Railway /
  Cloud Run) and set `PUBLIC_URL=https://your-host` — install QRs will use
  that host.
- **Local development**: use a quick tunnel and restart with `PUBLIC_URL` set:

  ```bash
  cloudflared tunnel --url http://localhost:8787
  # prints e.g. https://random-words.trycloudflare.com
  PUBLIC_URL=https://random-words.trycloudflare.com npm start
  ```

## Env vars

| Var          | Default            | Purpose                                          |
| ------------ | ------------------ | ------------------------------------------------ |
| `PORT`       | `8787`             | Listen port                                      |
| `ZEUS_CMD`   | `zeus`             | zeus CLI command (absolute path if needed)       |
| `PUBLIC_URL` | request host (or `RENDER_EXTERNAL_URL` on Render) | HTTPS base phones use to download packages (QRs) |

## Garmin (Connect IQ) builds

The Docker image includes Java and the public Linux Connect IQ SDK. Garmin's device
files aren't public, so at startup the server clones them from the private repo
`nmanuelides/sylar-garmin-devices` into `~/.Garmin/ConnectIQ/Devices`.

| Var                    | Purpose                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `GARMIN_DEVICES_TOKEN` | GitHub token with read access (Contents) to the private devices repo       |
| `GARMIN_DEVICES_REPO`  | Defaults to `nmanuelides/sylar-garmin-devices`                             |
| `GARMIN_DEV_KEY`       | base64 of the DER developer key. Keep it stable or each build installs as a new app |

New watch: download it in the SDK Manager, copy its folder from
`%APPDATA%\Garmin\ConnectIQ\Devices` into the devices repo, push, and restart the server.
`GET /api/health` lists the devices the server has.

## API

- `POST /api/build?mode=qr` — body: exported project zip (`application/zip`) → `{ url, size }` with a `zpkd1://` install URL
- `POST /api/build?mode=file` — same body → `{ url, size }` (hosted `.zab` bundle)
- `POST /api/build-garmin?device=<ciqProduct>` — body: Connect IQ export zip → `{ url, size }` (hosted `.prg`)
- `GET /dl/<id>.zpk|.zab|.prg` — compiled packages (kept ~1 hour)
- `GET /api/health` — liveness probe

## Troubleshooting

- **"Cannot find module '@babel/core'"** during build: `npm install -g @babel/core`.
- zeus must be installed globally (`-g`) — a local install breaks its module aliasing.
- Install QR shows then phone says "Download failed: null" → `PUBLIC_URL` isn't
  HTTPS-reachable from the phone (plain http / custom ports are rejected by the app).
