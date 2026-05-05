/**
 * OmniCast — Real-Time Screen Sharing Server
 * 
 * SFU architecture using mediasoup for WebRTC media routing.
 * Express serves static files, Socket.io handles signaling,
 * mediasoup manages all media transport, production, and consumption.
 */

require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const sessionManager = require('./lib/sessionManager');
const mediasoupManager = require('./lib/mediasoupManager');
const { registerSignalHandlers } = require('./lib/signalHandlers');

const os = require('os');

const DEFAULT_PORT = 3000;
const DEFAULT_LISTEN_HOST = '0.0.0.0';
const LOOPBACK_IP = '127.0.0.1';
const LOOPBACK_HOSTNAME = 'localhost';
const PLACEHOLDER_IP_PATTERN = /YOUR_[A-Z_]*IP/i;

function parsePort(value, fallback = DEFAULT_PORT) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Get ALL non-internal IPv4 addresses with interface metadata.
 * Returns objects { address, name, hasGateway } for every external interface.
 */
function getLocalInterfaces() {
  const interfaces = os.networkInterfaces();
  const result = [];

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      const familyV4Value = typeof iface.family === 'string' ? 'IPv4' : 4;
      if (iface.family === familyV4Value && !iface.internal) {
        result.push({
          address: iface.address,
          name,
          // An interface with no default gateway usually has 255.255.255.0 mask
          // and is a virtual adapter (VirtualBox, VMware, WSL, etc.)
          // We cannot read the gateway from Node's os.networkInterfaces(),
          // so we heuristically skip well-known virtual adapter subnets.
          isVirtual: isVirtualSubnet(iface.address),
        });
      }
    }
  }

  return result;
}

/**
 * Heuristic: 192.168.56.x (VirtualBox), 172.x host-only, 10.0.2.x (QEMU/VBox NAT)
 * are commonly virtual adapters. The real LAN is typically 192.168.0.x or 192.168.1.x.
 */
function isVirtualSubnet(ip) {
  if (/^192\.168\.56\./.test(ip)) return true;  // VirtualBox host-only
  if (/^192\.168\.33\./.test(ip)) return true;  // Vagrant default
  if (/^10\.0\.2\./.test(ip)) return true;       // QEMU/VirtualBox NAT
  if (/^172\.1[6-9]\./.test(ip) || /^172\.2\d\./.test(ip) || /^172\.3[0-1]\./.test(ip)) return true;
  return false;
}

/**
 * Get all non-internal IPv4 addresses (strings only).
 */
function getLocalIps() {
  return getLocalInterfaces().map(i => i.address);
}

/**
 * Pick the "best" LAN IP for display/QR purposes:
 * Prefer a non-virtual private address (real LAN).
 */
function getLocalIp() {
  const ifaces = getLocalInterfaces();

  // First: non-virtual private address (the real LAN)
  const realLan = ifaces.find(i => !i.isVirtual && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(i.address));
  if (realLan) return realLan.address;

  // Fallback: any non-virtual address
  const anyReal = ifaces.find(i => !i.isVirtual);
  if (anyReal) return anyReal.address;

  // Last resort: any address, even virtual
  if (ifaces.length > 0) return ifaces[0].address;

  return LOOPBACK_IP;
}

const detectedIp = getLocalIp();
const allLocalIps = getLocalIps();
const PORT = parsePort(process.env.PORT);
const LISTEN_HOST = process.env.HOST || process.env.BIND_HOST || DEFAULT_LISTEN_HOST;

function getHostname(value) {
  if (!value) return '';
  try {
    return new URL(value).hostname;
  } catch (err) {
    return String(value).trim();
  }
}

function isLoopbackHost(value) {
  const hostname = getHostname(value).toLowerCase();
  return hostname === LOOPBACK_HOSTNAME || hostname === LOOPBACK_IP;
}

function shouldUseAutoNetworkValue(value) {
  return !value || PLACEHOLDER_IP_PATTERN.test(value) || isLoopbackHost(value);
}

// Automatically configure IP if using default or not set
if (shouldUseAutoNetworkValue(process.env.MEDIASOUP_ANNOUNCED_IP)) {
  process.env.MEDIASOUP_ANNOUNCED_IP = detectedIp;
}
if (shouldUseAutoNetworkValue(process.env.PUBLIC_APP_ORIGIN)) {
  process.env.PUBLIC_APP_ORIGIN = `http://${detectedIp}:${PORT}`;
}

// Store ALL IPs for mediasoup multi-listen
process.env._ALL_LOCAL_IPS = JSON.stringify(allLocalIps);

const PUBLIC_APP_ORIGIN = process.env.PUBLIC_APP_ORIGIN;

// ─── Express Setup ──────────────────────────────────────────

const app = express();
app.use(express.json());

// Serve static files from /public
app.use(express.static(path.join(__dirname, 'public')));

// ─── API Endpoints ──────────────────────────────────────────

/**
 * POST /api/sessions — Create a new session
 */
app.post('/api/sessions', (req, res) => {
  // Sessions are created via Socket.io, but this endpoint
  // can be used for RESTful session queries
  res.status(405).json({ error: 'Sessions are created via Socket.io signaling' });
});

/**
 * GET /api/sessions/:id — Check if session exists
 */
app.get('/api/sessions/:id', (req, res) => {
  const sessionId = req.params.id?.toUpperCase();
  const info = sessionManager.getSessionInfo(sessionId);
  res.json(info);
});

/**
 * GET /api/health — Server health check
 */
app.get('/api/health', (req, res) => {
  res.json({
    app: 'omnicast',
    status: 'ok',
    activeSessions: sessionManager.activeCount,
    uptime: Math.round(process.uptime()),
    workers: mediasoupManager.workers.length,
  });
});

/**
 * GET /api/config — Client-safe runtime config
 */
app.get('/api/config', (req, res) => {
  res.json({
    publicAppOrigin: PUBLIC_APP_ORIGIN,
    detectedIp,
    allIps: allLocalIps,
    port: PORT,
  });
});

// ─── Serve Host and Receiver pages ─────────────────────────

app.get('/host', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host', 'index.html'));
});

app.get('/receiver', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'receiver', 'index.html'));
});

// ─── HTTP + Socket.io Server ────────────────────────────────

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 30000,
});

// ─── Start Server ───────────────────────────────────────────

async function start() {
  try {
    // 1. Create mediasoup worker pool
    await mediasoupManager.createWorkerPool();

    // 2. Register all socket.io signaling handlers
    registerSignalHandlers(io);

    // 3. Start HTTP server
    httpServer.listen(PORT, LISTEN_HOST, () => {
      console.log('');
      console.log('╔══════════════════════════════════════════════════╗');
      console.log('║              OmniCast Server                   ║');
      console.log('╠══════════════════════════════════════════════════╣');
      console.log(`║  Primary LAN IP: ${detectedIp}`);
      console.log(`║  All IPs: ${allLocalIps.join(', ')}`);
      console.log(`║  Host page:     http://${LOOPBACK_HOSTNAME}:${PORT}/host/`);
      console.log(`║  Receiver page: http://${detectedIp}:${PORT}/receiver/`);
      console.log(`║  Workers: ${mediasoupManager.workers.length} mediasoup worker(s)`);
      console.log('╚══════════════════════════════════════════════════╝');
      console.log('');
    });
  } catch (error) {
    console.error('[Server] Failed to start:', error);
    process.exit(1);
  }
}

// ─── Graceful Shutdown ──────────────────────────────────────

async function shutdown(signal) {
  console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
  sessionManager.shutdown();
  await mediasoupManager.shutdown();
  httpServer.close(() => {
    console.log('[Server] HTTP server closed');
    process.exit(0);
  });
  // Force exit after 5 seconds
  setTimeout(() => process.exit(1), 5000);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();
