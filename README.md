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
- **Android app** — Native React Native viewer with icon controls, quality dropdown, and landscape rotation
- **TV support** — Android TV compatible with D-pad remote controls
- **Web receiver** — Any browser can join, no download needed
- **Stop & Resume sharing** — Host can stop sharing and restart without ending the session
- **Multi-interface ICE** — WebRTC candidates announced for all network interfaces so mobile devices always connect

## What's New in v1.3.0

- **Native Loudspeaker Audio Routing** — Implemented a custom Android native module (`AudioRouteModule`) to bypass default WebRTC behavior and automatically route stream audio through the device's loudspeaker instead of the earpiece.
- **Audio-Video Sync & Encoding Optimization** — Reconfigured the host's WebRTC encoding pipeline to optimize audio quality for screen sharing. System audio is now captured without aggressive voice-focused processing (echo cancellation, noise suppression), preventing A/V drift and ensuring stable 60 FPS playback.
- **TV Remote Navigation & Focus States** — Radically improved the Android TV viewing experience. The video controls overlay now intelligently wakes up upon pressing any D-pad arrow key on the remote. Missing visual focus highlights have been added to all interactive elements (like the Quality modal) so you always know where you are.
- **Fixed TV Orientation Bug** — Resolved a UI bug where exiting a session on an Android TV would incorrectly trigger a mobile-centric portrait orientation lock, squishing the application constraints. The TV app now permanently maintains its proper landscape aspect ratio.

## What's New in v1.2.0

- **Fixed mobile black screen** — WebRTC media transport now announces ICE candidates for every network interface (Ethernet, Wi-Fi, etc.) rather than just one. Devices with VirtualBox/VMware adapters no longer fail to reach the phone.
- **Separated Stop Sharing from End Session** — Clicking **Stop Sharing** pauses the stream but keeps the session alive; viewers see a waiting screen. A new **End Session** button fully closes the session and disconnects all viewers.
- **Fixed stale preview on new session** — The host preview video is now fully cleared when starting a new session, preventing a ghost frame from the previous share from appearing.
- **Smarter LAN IP selection** — The server now detects virtual/host-only adapters (VirtualBox `192.168.56.x`, VMware, etc.) and prefers the real LAN adapter for the share URL and QR code.
- **Mobile re-consume after host resumes** — When the host stops and then restarts sharing, the mobile viewer automatically reconnects and receives the new stream without needing to re-scan the QR code.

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
- **ICE candidates** include all local interfaces so any device on the LAN can find a working media path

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
│       ├── omnicast.css       # Design system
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
│   │   │   └── TVControls.js
│   │   └── utils/
│   │       └── serverDiscovery.js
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

### 2. Configure environment

Copy `.env.example` to `.env`. Leave the network fields blank for automatic LAN IP detection:

```env
PORT=3000
MEDIASOUP_LISTEN_IP=0.0.0.0
MEDIASOUP_ANNOUNCED_IP=
PUBLIC_APP_ORIGIN=
HOST=
TURN_SECRET=your_turn_secret
SESSION_TIMEOUT_MS=300000
```

The server automatically detects your LAN address at startup. If your PC has multiple network adapters (e.g. an Ethernet connection + a VirtualBox adapter), it will prefer the real LAN interface and announce ICE candidates for all of them.

### 3. Install and start the server

```bash
npm install
npm start
```

### 4. Share your screen

Open **http://localhost:3000/host/** in Chrome or Edge on your PC.

1. Enter your name → **Start New Session**
2. Click **Share Screen** → select a screen or window
3. Share the 6-character code or QR code with viewers

> Use `localhost` for the host page (required for `getDisplayMedia` secure context).

### 5. Watch from another device

**Web viewer:** Scan the QR code or open the receiver link shown by the host.

**Mobile app:** Enter the session code or scan the QR code. The app discovers the server automatically on the same Wi-Fi.

## Host Controls

| Control | Action |
|---------|--------|
| **Share Screen** | Start capturing and streaming your screen |
| **Stop Sharing** | Pause the stream — session stays active, viewers wait |
| **End Session** | Close the session entirely and disconnect all viewers |
| **Start New Session** | Go back to the landing page and create a fresh session |

> **Stop Sharing** vs **End Session**: Stopping sharing keeps the session code alive. You can click **Share Screen** again to resume without viewers needing to rejoin. Ending the session kicks all viewers and frees all server resources.

## Mobile App

### Setup

1. Install dependencies:
   ```bash
   cd mobile
   npm install
   ```

2. Run in Debug Mode (for development):
   ```bash
   npx react-native run-android
   ```

3. Build Release APK:
   ```bash
   cd android
   gradlew assembleRelease
   ```

### Requirements

- Android device/emulator on the **same Wi-Fi or LAN** as the PC
- USB debugging enabled (for `run-android` via USB)
- React Native development environment ([setup guide](https://reactnative.dev/docs/environment-setup))

### Features

- **Built-in QR Scanner** instantly reads host session codes
- Automatic LAN server discovery; no manual IP entry
- **Landscape rotation** — tap the rotate icon (⟳) in the control bar to switch orientation
- **Quality dropdown** — tap the quality button to pick 360p / 720p / 1080p / Auto from a bottom-sheet picker
- Auto-hide overlay controls (tap screen to show/hide)
- **Icon-based controls** matching the web receiver: 🔊 mute, ⟳ rotate, ✕ leave
- Volume step bar with live VOL readout
- Quality badge showing current stream resolution in the top overlay
- TV D-pad remote support
- **Auto-reconnect** — if the host stops and restarts sharing, the app reconnects automatically

### Mobile Watch Screen Controls

| Control | Action |
|---------|--------|
| Tap screen | Show/hide controls |
| 🔊 / 🔇 icon | Toggle mute |
| VOL bar | Tap a segment to set volume (0–100) |
| Quality button (e.g. `Auto ▾`) | Open quality picker dropdown |
| ⟳ icon | Rotate between portrait and landscape |
| ✕ icon | Leave the session |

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
| `HOST` | `0.0.0.0` | HTTP server bind host |
| `MEDIASOUP_LISTEN_IP` | `0.0.0.0` | IP to bind mediasoup transports |
| `MEDIASOUP_ANNOUNCED_IP` | auto-detected | Primary IP for WebRTC ICE candidates (all adapters are also included) |
| `PUBLIC_APP_ORIGIN` | auto-detected | Origin for share links and QR codes |
| `TURN_SECRET` | — | TURN server secret (optional) |
| `SESSION_TIMEOUT_MS` | `300000` | Auto-cleanup idle sessions after 5 minutes |

## Troubleshooting

### Screen sharing unavailable
- Host page must be on `localhost` or served over HTTPS
- Use Chrome or Edge (Firefox has limited support)

### Mobile can't connect
- PC and phone must be on the **same Wi-Fi / LAN** — same router, same subnet
- Phone must not be on a guest/isolated network
- Windows Firewall must allow Node.js on port 3000 (both private and public networks)
- Restart the server after changing networks so it picks up the new LAN IP

### Mobile shows black screen after connecting
- Check the server startup log — it will print **All IPs** including all detected adapters
- The phone needs to reach at least one of those IPs on a UDP port (40000–49999)
- On Windows: allow Node.js through the firewall for **both private and public** networks
- If you have VirtualBox or VMware installed, the server will list their virtual adapter IPs too — this is fine, ICE will pick the working one automatically
- Try restarting both the server and the app, then re-scan the QR code

### Viewer shows "waiting" after host clicks Stop Sharing
- This is expected behaviour. Click **Share Screen** again on the host — viewers will automatically reconnect to the new stream within a few seconds.

### Stream is laggy
- Use the quality dropdown in the receiver to select a lower resolution (e.g. 360p)
- Check that both devices have strong Wi-Fi signal
- Close other bandwidth-heavy applications

## Tech Stack

- **Backend:** Node.js, Express, Socket.io, mediasoup
- **Web Frontend:** Vanilla HTML/CSS/JS, mediasoup-client
- **Mobile:** React Native 0.73, react-native-webrtc, react-native-camera-kit, mediasoup-client
- **Design:** Custom dark theme, SVG icons, Inter + JetBrains Mono fonts

## License

MIT
