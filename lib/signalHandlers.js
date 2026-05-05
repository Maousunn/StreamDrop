/**
 * SignalHandlers — All Socket.io event handlers for OmniCast
 * Handles host and viewer signaling for mediasoup WebRTC connections.
 */

const sessionManager = require('./sessionManager');
const mediasoupManager = require('./mediasoupManager');

/**
 * Register all socket.io event handlers
 * @param {import('socket.io').Server} io
 */
function registerSignalHandlers(io) {
  io.on('connection', (socket) => {
    console.log(`[Signal] Client connected: ${socket.id}`);

    // ─── HOST EVENTS ───────────────────────────────────────────

    /**
     * Host creates a new session
     */
    socket.on('host:create-session', async ({ displayName }, callback) => {
      try {
        const { sessionId, hostToken } = sessionManager.createSession(socket.id, displayName);
        const session = sessionManager.getSession(sessionId);

        // Create mediasoup Router for this session
        await mediasoupManager.getOrCreateRouter(session);

        // Join a socket.io room for broadcasting
        socket.join(sessionId);

        callback({
          success: true,
          sessionId,
          hostToken,
          publicAppOrigin: process.env.PUBLIC_APP_ORIGIN || '',
        });
      } catch (error) {
        console.error('[Signal] host:create-session error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Host requests Router RTP capabilities
     */
    socket.on('host:get-rtp-capabilities', async (data, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session) {
          return callback({ success: false, error: 'No session found' });
        }
        const router = await mediasoupManager.getOrCreateRouter(session);
        callback({
          success: true,
          rtpCapabilities: router.rtpCapabilities,
        });
      } catch (error) {
        console.error('[Signal] host:get-rtp-capabilities error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Host creates a send transport
     */
    socket.on('host:create-transport', async ({ producing }, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session) {
          return callback({ success: false, error: 'No session found' });
        }
        const router = session.router;
        const transport = await mediasoupManager.createWebRtcTransport(router);
        session.hostTransportId = transport.id;
        session.hostTransport = transport;

        const params = mediasoupManager.getTransportParams(transport);
        callback({ success: true, params });
      } catch (error) {
        console.error('[Signal] host:create-transport error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Host connects their transport (DTLS handshake)
     */
    socket.on('host:connect-transport', async ({ transportId, dtlsParameters }, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session || !session.hostTransport) {
          return callback({ success: false, error: 'No transport found' });
        }
        await session.hostTransport.connect({ dtlsParameters });
        callback({ success: true });
      } catch (error) {
        console.error('[Signal] host:connect-transport error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Host starts producing (sends media to SFU)
     */
    socket.on('host:produce', async ({ transportId, kind, rtpParameters, appData }, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session || !session.hostTransport) {
          return callback({ success: false, error: 'No transport found' });
        }

        const producer = await mediasoupManager.createProducer(
          session.hostTransport, kind, rtpParameters, appData
        );

        if (kind === 'video') {
          session.videoProducerId = producer.id;
          session.videoProducer = producer;
        } else if (kind === 'audio') {
          session.audioProducerId = producer.id;
          session.audioProducer = producer;
        }

        // Notify existing viewers that a new producer is available
        socket.to(session.id).emit('session:new-producer', {
          producerId: producer.id,
          kind,
        });

        callback({ success: true, producerId: producer.id });
      } catch (error) {
        console.error('[Signal] host:produce error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Host stops sharing — closes producers but keeps the session alive.
     * Viewers see "Waiting for host to share..." until host shares again.
     */
    socket.on('host:stop-sharing', async (data, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session) {
          return callback?.({ success: false, error: 'No session found' });
        }

        // Close video producer
        if (session.videoProducer) {
          try { session.videoProducer.close(); } catch (e) {}
          session.videoProducer = null;
          session.videoProducerId = null;
        }

        // Close audio producer
        if (session.audioProducer) {
          try { session.audioProducer.close(); } catch (e) {}
          session.audioProducer = null;
          session.audioProducerId = null;
        }

        // Close host transport (will be recreated on next share)
        if (session.hostTransport) {
          try { session.hostTransport.close(); } catch (e) {}
          session.hostTransport = null;
          session.hostTransportId = null;
        }

        // Notify viewers that sharing stopped (not session ended)
        io.to(session.id).emit('session:sharing-stopped');

        console.log(`[Signal] Host stopped sharing in session ${session.id} (session remains active)`);
        callback?.({ success: true });
      } catch (error) {
        console.error('[Signal] host:stop-sharing error:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    /**
     * Host ends the entire session — kicks all viewers and destroys resources
     */
    socket.on('host:end-session', async (data, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session) {
          return callback?.({ success: false, error: 'No session found' });
        }

        const sessionId = session.id;
        const duration = Math.round((Date.now() - session.createdAt) / 1000);
        const peakViewers = session.peakViewerCount;

        // Notify all viewers that host ended the session
        io.to(sessionId).emit('session:host-stopped', {
          duration,
          peakViewers,
        });

        // Destroy session
        sessionManager.destroySession(sessionId);

        callback?.({
          success: true,
          summary: { duration, peakViewers },
        });
      } catch (error) {
        console.error('[Signal] host:end-session error:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    /**
     * Host heartbeat keeps an open session alive even before viewers join.
     */
    socket.on('host:heartbeat', ({ sessionId } = {}, callback) => {
      try {
        const session = sessionManager.getSessionByHost(socket.id);
        if (!session) {
          return callback?.({ success: false, error: 'No session found' });
        }
        if (sessionId && session.id !== sessionId.toUpperCase()) {
          return callback?.({ success: false, error: 'Session mismatch' });
        }

        sessionManager.touchSession(session);
        callback?.({ success: true });
      } catch (error) {
        console.error('[Signal] host:heartbeat error:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    // ─── VIEWER EVENTS ─────────────────────────────────────────

    /**
     * Viewer joins a session
     */
    socket.on('viewer:join-session', async ({ sessionId, displayName }, callback) => {
      try {
        sessionId = sessionId?.toUpperCase();
        const session = sessionManager.getSession(sessionId);
        if (!session) {
          return callback({ success: false, error: 'Session not found' });
        }

        // Idempotent: if already joined with this socket, just return current state
        // without overwriting transport/consumer data
        const alreadyJoined = session.viewers.has(socket.id);
        let count;

        if (alreadyJoined) {
          count = session.viewers.size;
          console.log(`[Signal] viewer:join-session — socket ${socket.id} already in session ${sessionId}, returning state`);
        } else {
          const result = sessionManager.addViewer(sessionId, socket.id, displayName);
          if (!result.success) {
            return callback({ success: false, error: 'Failed to join session' });
          }
          count = result.count;

          // Join socket.io room
          socket.join(sessionId);

          // Notify host about new viewer
          io.to(session.hostSocketId).emit('session:viewer-joined', {
            name: displayName,
            count,
          });
        }

        const router = session.router;
        callback({
          success: true,
          sessionId,
          routerRtpCapabilities: router.rtpCapabilities,
          participantCount: count,
          count,
          hostName: session.hostName,
          hasVideo: !!session.videoProducerId,
          hasAudio: !!session.audioProducerId,
        });
      } catch (error) {
        console.error('[Signal] viewer:join-session error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Viewer creates a receive transport
     */
    socket.on('viewer:create-transport', async ({ sessionId }, callback) => {
      try {
        sessionId = sessionId?.toUpperCase();
        const session = sessionManager.getSession(sessionId);
        if (!session) {
          return callback({ success: false, error: 'Session not found' });
        }

        const router = session.router;
        const transport = await mediasoupManager.createWebRtcTransport(router);

        // Store transport reference on the viewer
        const viewer = session.viewers.get(socket.id);
        if (viewer) {
          viewer.transportId = transport.id;
          viewer.transport = transport;
        }

        const params = mediasoupManager.getTransportParams(transport);
        callback({ success: true, params });
      } catch (error) {
        console.error('[Signal] viewer:create-transport error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Viewer connects their transport (DTLS handshake)
     */
    socket.on('viewer:connect-transport', async ({ transportId, dtlsParameters }, callback) => {
      try {
        const result = sessionManager.getSessionByViewer(socket.id);
        if (!result) {
          return callback({ success: false, error: 'No session found' });
        }
        const { viewer } = result;
        if (!viewer.transport) {
          return callback({ success: false, error: 'No transport found' });
        }
        await viewer.transport.connect({ dtlsParameters });
        callback({ success: true });
      } catch (error) {
        console.error('[Signal] viewer:connect-transport error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Viewer requests to consume the host's stream
     */
    socket.on('viewer:consume', async ({ sessionId, rtpCapabilities }, callback) => {
      try {
        sessionId = sessionId?.toUpperCase();
        const session = sessionManager.getSession(sessionId);
        if (!session) {
          return callback({ success: false, error: 'Session not found' });
        }

        const viewer = session.viewers.get(socket.id);
        if (!viewer || !viewer.transport) {
          return callback({ success: false, error: 'No transport found' });
        }

        const consumers = [];

        // Consume video if available
        if (session.videoProducer) {
          const videoConsumer = await mediasoupManager.createConsumer(
            session.router, viewer.transport, session.videoProducer, rtpCapabilities
          );
          if (videoConsumer) {
            viewer.consumers.push(videoConsumer);
            mediasoupManager.monitorConsumerLayers(videoConsumer, socket.id, io);
            consumers.push({
              consumerId: videoConsumer.id,
              producerId: session.videoProducerId,
              kind: 'video',
              rtpParameters: videoConsumer.rtpParameters,
            });
          }
        }

        // Consume audio if available
        if (session.audioProducer) {
          const audioConsumer = await mediasoupManager.createConsumer(
            session.router, viewer.transport, session.audioProducer, rtpCapabilities
          );
          if (audioConsumer) {
            viewer.consumers.push(audioConsumer);
            consumers.push({
              consumerId: audioConsumer.id,
              producerId: session.audioProducerId,
              kind: 'audio',
              rtpParameters: audioConsumer.rtpParameters,
            });
          }
        }

        callback({ success: true, consumers });
      } catch (error) {
        console.error('[Signal] viewer:consume error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Viewer resumes a consumer (starts receiving media)
     */
    socket.on('viewer:resume-consumer', async ({ consumerId }, callback) => {
      try {
        const result = sessionManager.getSessionByViewer(socket.id);
        if (!result) {
          return callback({ success: false, error: 'No session found' });
        }

        const { viewer } = result;
        const consumer = viewer.consumers.find(c => c.id === consumerId);
        if (!consumer) {
          return callback({ success: false, error: 'Consumer not found' });
        }

        await consumer.resume();
        callback({ success: true });
      } catch (error) {
        console.error('[Signal] viewer:resume-consumer error:', error);
        callback({ success: false, error: error.message });
      }
    });

    /**
     * Viewer requests a specific quality layer
     */
    socket.on('viewer:layer-preference', async ({ consumerId, spatialLayer, temporalLayer }, callback) => {
      try {
        const result = sessionManager.getSessionByViewer(socket.id);
        if (!result) {
          return callback?.({ success: false, error: 'No session found' });
        }

        const { viewer } = result;
        const consumer = viewer.consumers.find(c => c.id === consumerId);
        if (!consumer) {
          return callback?.({ success: false, error: 'Consumer not found' });
        }

        await consumer.setPreferredLayers({
          spatialLayer: spatialLayer ?? 2,
          temporalLayer: temporalLayer ?? 2,
        });

        callback?.({ success: true });
      } catch (error) {
        console.error('[Signal] viewer:layer-preference error:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    /**
     * Viewer leaves a session
     */
    socket.on('viewer:leave-session', async ({ sessionId }, callback) => {
      try {
        sessionId = sessionId?.toUpperCase();
        const session = sessionManager.getSession(sessionId);
        if (!session) {
          return callback?.({ success: false, error: 'Session not found' });
        }

        const { success, name, count } = sessionManager.removeViewer(sessionId, socket.id);
        socket.leave(sessionId);

        if (success) {
          // Notify host
          io.to(session.hostSocketId).emit('session:viewer-left', { name, count });
        }

        callback?.({ success: true, count });
      } catch (error) {
        console.error('[Signal] viewer:leave-session error:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    // ─── DISCONNECT HANDLING ────────────────────────────────────

    socket.on('disconnect', () => {
      console.log(`[Signal] Client disconnected: ${socket.id}`);

      // Check if disconnected client was a host
      const hostSession = sessionManager.getSessionByHost(socket.id);
      if (hostSession) {
        console.log(`[Signal] Host of session ${hostSession.id} disconnected`);
        // Give 5 seconds for reconnect before destroying
        setTimeout(() => {
          const session = sessionManager.getSession(hostSession.id);
          if (session && session.hostSocketId === socket.id) {
            io.to(session.id).emit('session:host-stopped', {
              reason: 'Host disconnected',
            });
            sessionManager.destroySession(session.id);
          }
        }, 5000);
        return;
      }

      // Check if disconnected client was a viewer
      const viewerResult = sessionManager.getSessionByViewer(socket.id);
      if (viewerResult) {
        const { session } = viewerResult;
        const { success, name, count } = sessionManager.removeViewer(session.id, socket.id);
        if (success) {
          io.to(session.hostSocketId).emit('session:viewer-left', { name, count });
        }
      }
    });
  });
}

module.exports = { registerSignalHandlers };
