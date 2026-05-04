# OmniCast

*This project was built with the assistance of AI.*

Real-time screen sharing over your local network. Share your screen from a PC and watch it instantly on any device — phone, tablet, TV, or another browser. Built with **mediasoup** (SFU architecture) for low-latency, adaptive quality streaming.

## Features

- **Instant screen sharing** — No account, no installation for viewers
- **Adaptive quality** — Automatic 360p / 720p / 1080p switching based on network
- **60 FPS streaming** — Smooth, Discord-like performance with L1T3 temporal layers
- **Session codes** — 6-character codes + QR codes for easy joining
- **Multi-viewer** — Multiple viewers can watch the same stream simultaneously
- **Audio support** — Optional system audio sharing (Chrome/Edge)
- **Android app** — Native React Native viewer with fullscreen + landscape
- **TV support** — Android TV compatible with D-pad remote controls
- **Web receiver** — Any browser can join, no download needed

## Architecture

```
┌─────────────┐     WebSocket      ┌──────────────┐     WebSocket     ┌─────────────┐
│  Host (Web)  │ ◄──────────────► │  Node.js SFU  │ ◄─────────────► │  Viewer(s)  │
│  Browser     │     Signaling     │  (mediasoup)  │     Signaling    │  Web/Mobile │
│              │ ───────────────► │               │ ──────────────► │             │
│  Screen      │   WebRTC Media   │   Router +    │   WebRTC Media  │  RTCView /  │
│  Capture     │   (UDP/TCP)      │   Transport   │   (UDP/TCP)     │  <video>    │
└─────────────┘                   └──────────────┘                  └─────────────┘
```

- **Host** captures screen via `getDisplayMedia` and sends it to the mediasoup SFU
- **SFU** receives one stream and distributes it to all viewers — host upload stays constant
- **Viewers** connect via WebRTC and receive the stream with adaptive quality

## Project Structure

```
OmniCast/
├── server.js                  # Express + Socket.io + mediasoup server
├── lib/
│   ├── mediasoupManager.js    # Worker pool, router, transport, producer, consumer
│   ├── sessionManager.js      # Session CRUD, viewer tracking, auto-cleanup
│   └── signalHandlers.js      # All Socket.io signaling events
├── public/
│   ├── host/index.html        # Host page (screen sharing UI)
│   ├── receiver/index.html    # Viewer page (watch stream)
│   └── shared/
│       ├── omnicast.css     # Design system
│       ├── icons.js           # SVG icon library
│       └── mediasoup-client.js # Bundled mediasoup-client for browser
├── mobile/                    # React Native Android/TV app
│   ├── src/
│   │   ├── App.js
│   │   ├── screens/
│   │   │   ├── JoinScreen.js
│   │   │   ├── QRScanScreen.js        # Built-in camera scanner
│   │   │   └── WatchScreen.js
│   │   ├── hooks/
│   │   │   ├── useSignaling.js
│   │   │   └── useWebRTC.js
│   │   ├── components/
│   │   │   ├── QualityBadge.js
│   │   │   ├── TVControls.js
│   │   │   └── VideoPlayer.js
│   │   └── config/
│   │       └── server.js
│   └── android/
├── .env.example               # Environment variable template
├── package.json
└── README.md
```

## Prerequisites

- **Node.js** 18+ (required for mediasoup native compilation)
- **Python 3** + **C++ build tools** (for mediasoup — see [mediasoup installation](https://mediasoup.org/documentation/v3/mediasoup/installation/))
- **Chrome or Edge** for host (Firefox doesn't support system audio capture)

### Windows-specific

```powershell
npm install -g windows-build-tools   # if mediasoup compilation fails
```

## Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/Maousunn/OmniCast.git
cd OmniCast
```

### 2. Find your Wi-Fi IP

```powershell
ipconfig
```

Look for your Wi-Fi adapter's **IPv4 Address** (e.g., `192.168.1.23`).

### 3. Configure environment

Copy `.env.example` to `.env` and set your IP:

```env
PORT=3000
MEDIASOUP_LISTEN_IP=0.0.0.0
MEDIASOUP_ANNOUNCED_IP=192.168.1.23    # ← Your Wi-Fi IP
PUBLIC_APP_ORIGIN=http://192.168.1.23:3000
TURN_SECRET=your_turn_secret
SESSION_TIMEOUT_MS=300000
```

> **Important:** `MEDIASOUP_ANNOUNCED_IP` must be your actual Wi-Fi IP, not `127.0.0.1`

### 4. Install and start the server

```bash
npm install
npm start
```

### 5. Share your screen

Open **http://localhost:3000/host/** in Chrome or Edge on your PC.

1. Enter your name → **Start New Session**
2. Click **Share Screen** → select a screen or window
3. Share the 6-character code or QR code with viewers

> Use `localhost` for the host page (required for `getDisplayMedia` secure context).

### 6. Watch from another device

**Web viewer:** Open `http://192.168.1.23:3000/receiver/` on any device on the same Wi-Fi.

**Mobile app:** See [Mobile App Setup](#mobile-app) below.

## Mobile App

### Setup

1. Edit `mobile/src/config/server.js`:
   ```js
   export const SERVER_URL = 'http://YOUR_SERVER_IP:3000'; // Replace with your actual PC Wi-Fi IP
   ```

2. Install dependencies:
   ```bash
   cd mobile
   npm install
   ```

3. Run in Debug Mode (for development):
   ```bash
   npx react-native run-android
   ```

4. Build Release APK (Optimized 30MB Universal App):
   ```bash
   cd android
   gradlew assembleRelease
   ```

### Requirements

- Android device/emulator on the **same Wi-Fi** as the PC
- USB debugging enabled (for `run-android` via USB)
- React Native development environment ([setup guide](https://reactnative.dev/docs/environment-setup))

### Features

- **Built-in QR Scanner** instantly reads host session codes
- Fullscreen with landscape rotation
- Auto-hide overlay controls
- Quality badge showing current resolution
- TV D-pad remote support

## Keyboard Shortcuts (Web Receiver)

| Key | Action |
|-----|--------|
| `F` | Toggle fullscreen |
| `M` | Toggle mute |
| `1` | Set quality to 360p |
| `2` | Set quality to 720p |
| `3` | Set quality to 1080p |
| `0` | Set quality to Auto |
| `Esc` | Exit fullscreen / Leave |

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP server port |
| `MEDIASOUP_LISTEN_IP` | `0.0.0.0` | IP to bind mediasoup transports |
| `MEDIASOUP_ANNOUNCED_IP` | — | Public IP for WebRTC ICE candidates |
| `PUBLIC_APP_ORIGIN` | — | Origin for share links (auto-detected if empty) |
| `TURN_SECRET` | — | TURN server secret (optional) |
| `SESSION_TIMEOUT_MS` | `300000` | Auto-cleanup idle sessions after 5 minutes |

## Troubleshooting

### Screen sharing unavailable
- Host page must be on `localhost` or served over HTTPS
- Use Chrome or Edge (Firefox has limited support)

### Mobile can't connect
- PC and phone must be on the **same Wi-Fi network**
- Phone must not be on a guest/isolated network
- Windows Firewall must allow Node.js on port 3000
- `.env` must have your real Wi-Fi IP
- `mobile/src/config/server.js` must match the same IP

### Stream is laggy
- Reduce quality in the receiver's quality selector
- Check that both devices have strong Wi-Fi signal
- Close other bandwidth-heavy applications

## Tech Stack

- **Backend:** Node.js, Express, Socket.io, mediasoup
- **Web Frontend:** Vanilla HTML/CSS/JS, mediasoup-client
- **Mobile:** React Native 0.73, react-native-webrtc, react-native-camera-kit, mediasoup-client
- **Design:** Custom dark theme, SVG icons, Inter + JetBrains Mono fonts

## License

MIT
