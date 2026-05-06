/**
 * MediasoupManager — Worker pool, Router, Transport, Producer, Consumer management
 * Implements SFU architecture with simulcast support for screen sharing.
 */

const mediasoup = require('mediasoup');
const os = require('os');

const DEFAULT_LISTEN_IP = '0.0.0.0';
const LOOPBACK_IP = '127.0.0.1';

// Media codecs supported — Opus for audio, VP9 + H264 for video
const mediaCodecs = [
  {
    kind: 'audio',
    mimeType: 'audio/opus',
    clockRate: 48000,
    channels: 2,
    rtcpFeedback: [
      { type: 'nack' },
      { type: 'nack', parameter: 'pli' }
    ],
    parameters: {
      useinbandfec: 1,
      usedtx: 1,
      stereo: 1,
      'sprop-stereo': 1,
      ptime: 60,
      maxptime: 120
    }
  },
  {
    kind: 'video',
    mimeType: 'video/VP9',
    clockRate: 90000,
    parameters: {
      'profile-id': 2, // Profile 2 for 10-bit, better for screen content
    },
  },
  {
    kind: 'video',
    mimeType: 'video/VP8',
    clockRate: 90000,
    parameters: {},
  },
  {
    kind: 'video',
    mimeType: 'video/H264',
    clockRate: 90000,
    parameters: {
      'packetization-mode': 1,
      'profile-level-id': '42e01f', // Constrained Baseline Profile for max compatibility across TVs/Phones
      'level-asymmetry-allowed': 1,
    },
  },
];

// Simulcast encodings — optimized for smooth streaming (Discord-like)
// L1T3 = 1 spatial layer, 3 temporal layers for smoother frame rate adaptation
const SIMULCAST_ENCODINGS = [
  { rid: 'r0', maxBitrate: 500000,  maxFramerate: 30, scalabilityMode: 'L1T3' },
  { rid: 'r1', maxBitrate: 2000000, maxFramerate: 60, scalabilityMode: 'L1T3' },
  { rid: 'r2', maxBitrate: 5000000, maxFramerate: 60, scalabilityMode: 'L1T3' },
];

class MediasoupManager {
  constructor() {
    /** @type {mediasoup.types.Worker[]} */
    this.workers = [];
    this.nextWorkerIdx = 0;
  }

  /**
   * Create one mediasoup Worker per CPU core (round-robin assignment)
   */
  async createWorkerPool() {
    const numWorkers = Math.max(1, os.cpus().length);
    console.log(`[MediasoupManager] Creating ${numWorkers} mediasoup worker(s)...`);

    for (let i = 0; i < numWorkers; i++) {
      const worker = await mediasoup.createWorker({
        rtcMinPort: 40000,
        rtcMaxPort: 49999,
        logLevel: 'warn',
        logTags: ['info', 'ice', 'dtls', 'rtp', 'srtp', 'rtcp'],
      });

      worker.on('died', (error) => {
        console.error(`[MediasoupManager] Worker ${i} died:`, error);
        // Remove dead worker and create a replacement
        const idx = this.workers.indexOf(worker);
        if (idx !== -1) this.workers.splice(idx, 1);
      });

      this.workers.push(worker);
      console.log(`[MediasoupManager] Worker ${i} created (PID: ${worker.pid})`);
    }
  }

  /**
   * Get the next worker in round-robin fashion
   * @returns {mediasoup.types.Worker}
   */
  _getNextWorker() {
    if (this.workers.length === 0) {
      throw new Error('No mediasoup workers available');
    }
    const worker = this.workers[this.nextWorkerIdx];
    this.nextWorkerIdx = (this.nextWorkerIdx + 1) % this.workers.length;
    return worker;
  }

  /**
   * Create or get a Router for a session
   * @param {string} sessionId
   * @param {object} session - Session object from sessionManager
   * @returns {Promise<mediasoup.types.Router>}
   */
  async getOrCreateRouter(session) {
    if (session.router) return session.router;

    const worker = this._getNextWorker();
    const router = await worker.createRouter({ mediaCodecs });
    session.router = router;
    session.routerId = router.id;
    console.log(`[MediasoupManager] Router created for session ${session.id}`);
    return router;
  }

  /**
   * Create a WebRTC transport (for both host and viewers)
   * Uses ALL available local IPs so ICE candidates are generated for every
   * network interface — this is critical when the host PC has multiple adapters
   * (e.g. Ethernet + VirtualBox host-only). Without this, a mobile device on
   * a different subnet than the announced IP will get a black screen because
   * the UDP media path is unreachable.
   *
   * @param {mediasoup.types.Router} router
   * @returns {Promise<mediasoup.types.WebRtcTransport>}
   */
  async createWebRtcTransport(router) {
    const listenIp = process.env.MEDIASOUP_LISTEN_IP || DEFAULT_LISTEN_IP;

    // Build listenIps array — one entry per local IP for multi-interface ICE
    let listenIps;
    try {
      const allIps = JSON.parse(process.env._ALL_LOCAL_IPS || '[]');
      if (allIps.length > 0) {
        // Each IP gets an entry: listen on 0.0.0.0 but announce the specific IP
        listenIps = allIps.map(ip => ({
          ip: listenIp,
          announcedIp: ip,
        }));
        console.log(`[MediasoupManager] Multi-listen IPs: ${allIps.join(', ')}`);
      }
    } catch (e) {
      // JSON parse failure — fall through to single-IP mode
    }

    // Fallback: single IP from env
    if (!listenIps || listenIps.length === 0) {
      const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP || null;
      listenIps = [{
        ip: listenIp,
        announcedIp: announcedIp !== LOOPBACK_IP ? announcedIp : undefined,
      }];
    }

    const transport = await router.createWebRtcTransport({
      listenIps,
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      enableSctp: false,
      initialAvailableOutgoingBitrate: 4000000,
    });

    // Set max incoming bitrate (10 Mbps ceiling)
    try {
      await transport.setMaxIncomingBitrate(10000000);
    } catch (e) {
      // Not critical
    }

    console.log(`[MediasoupManager] WebRTC transport created: ${transport.id}`);
    return transport;
  }

  /**
   * Get transport parameters to send to client
   * @param {mediasoup.types.WebRtcTransport} transport
   * @returns {object}
   */
  getTransportParams(transport) {
    return {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
      sctpParameters: transport.sctpParameters,
    };
  }

  /**
   * Create a Producer on the host's transport (video or audio)
   * @param {mediasoup.types.WebRtcTransport} transport
   * @param {string} kind - 'video' or 'audio'
   * @param {object} rtpParameters
   * @param {object} appData
   * @returns {Promise<mediasoup.types.Producer>}
   */
  async createProducer(transport, kind, rtpParameters, appData = {}) {
    const producerOptions = {
      kind,
      rtpParameters,
      appData,
    };

    const producer = await transport.produce(producerOptions);

    console.log(`[MediasoupManager] Producer created: ${producer.id} (${kind})`);

    producer.on('transportclose', () => {
      console.log(`[MediasoupManager] Producer ${producer.id} transport closed`);
    });

    return producer;
  }

  /**
   * Create a Consumer for a viewer to receive the host's stream
   * @param {mediasoup.types.Router} router
   * @param {mediasoup.types.WebRtcTransport} transport
   * @param {mediasoup.types.Producer} producer
   * @param {object} rtpCapabilities - Viewer's RTP capabilities
   * @returns {Promise<mediasoup.types.Consumer|null>}
   */
  async createConsumer(router, transport, producer, rtpCapabilities) {
    // Check if the viewer can consume this producer
    if (!router.canConsume({ producerId: producer.id, rtpCapabilities })) {
      console.warn(`[MediasoupManager] Viewer cannot consume producer ${producer.id}`);
      return null;
    }

    const consumer = await transport.consume({
      producerId: producer.id,
      rtpCapabilities,
      paused: true, // Client resumes after receiving the track
    });

    console.log(`[MediasoupManager] Consumer created: ${consumer.id} (${consumer.kind})`);

    consumer.on('transportclose', () => {
      console.log(`[MediasoupManager] Consumer ${consumer.id} transport closed`);
    });

    consumer.on('producerclose', () => {
      console.log(`[MediasoupManager] Consumer ${consumer.id} producer closed`);
    });

    return consumer;
  }

  /**
   * Monitor consumer layer changes and notify viewer
   * @param {mediasoup.types.Consumer} consumer
   * @param {string} socketId
   * @param {function} io - Socket.io server instance
   */
  monitorConsumerLayers(consumer, socketId, io) {
    consumer.on('layerschange', (layers) => {
      if (!layers) return;

      const { spatialLayer, temporalLayer } = layers;
      let resolution = 'Unknown';
      let fps = 0;

      // Map spatial layer to resolution
      switch (spatialLayer) {
        case 0:
          resolution = '360p';
          fps = 15;
          break;
        case 1:
          resolution = '720p';
          fps = 30;
          break;
        case 2:
          resolution = '1080p';
          fps = 60;
          break;
      }

      io.to(socketId).emit('session:quality-changed', {
        layer: spatialLayer,
        temporalLayer,
        resolution,
        fps,
      });

      console.log(`[MediasoupManager] Consumer ${consumer.id} layer changed → ${resolution} ${fps}fps`);
    });
  }

  /**
   * Get simulcast encodings config
   */
  getSimulcastEncodings() {
    return SIMULCAST_ENCODINGS;
  }

  /**
   * Shutdown all workers
   */
  async shutdown() {
    for (const worker of this.workers) {
      worker.close();
    }
    this.workers = [];
    console.log('[MediasoupManager] All workers shut down');
  }
}

module.exports = new MediasoupManager();
