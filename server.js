/**
 * StreamDrop — Real-Time Screen Sharing Server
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

const PORT = parseInt(process.env.PORT) || 3000;
const PUBLIC_APP_ORIGIN = process.env.PUBLIC_APP_ORIGIN || '';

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
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log('');
      console.log('╔══════════════════════════════════════════════════╗');
      console.log('║              StreamDrop Server                   ║');
      console.log('╠══════════════════════════════════════════════════╣');
      console.log(`║  Server running on http://0.0.0.0:${PORT}          ║`);
      console.log(`║  Host page:     http://localhost:${PORT}/host/      ║`);
      console.log(`║  Receiver page: http://localhost:${PORT}/receiver/  ║`);
      console.log(`║  Workers: ${mediasoupManager.workers.length} mediasoup worker(s)              ║`);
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
