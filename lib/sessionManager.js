/**
 * SessionManager — Create/destroy/lookup streaming sessions
 * Stores session state in-memory with auto-cleanup for stale sessions.
 */

const crypto = require('crypto');

// Characters excluding ambiguous 0/O and 1/I
const SAFE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class SessionManager {
  constructor() {
    /** @type {Map<string, SessionData>} */
    this.sessions = new Map();

    // Cleanup stale sessions every 60 seconds
    this._cleanupInterval = setInterval(() => this.cleanupStale(), 60000);
  }

  /**
   * Mark a session as active.
   * @param {string|SessionData|null} sessionOrId
   * @returns {SessionData|null}
   */
  touchSession(sessionOrId) {
    if (!sessionOrId) return null;

    const session = typeof sessionOrId === 'string'
      ? this.sessions.get(sessionOrId.toUpperCase())
      : sessionOrId;

    if (session) {
      session.lastActivity = Date.now();
    }

    return session || null;
  }

  /**
   * Generate a 6-character session ID using crypto-safe random bytes
   * Excludes ambiguous characters (0/O, 1/I)
   */
  _generateSessionId() {
    let id;
    do {
      const bytes = crypto.randomBytes(6);
      id = Array.from(bytes)
        .map(b => SAFE_CHARS[b % SAFE_CHARS.length])
        .join('');
    } while (this.sessions.has(id));
    return id;
  }

  /**
   * Create a new streaming session
   * @param {string} hostSocketId - Socket ID of the host
   * @param {string} hostName - Display name of the host
   * @returns {{ sessionId: string, hostToken: string }}
   */
  createSession(hostSocketId, hostName) {
    const sessionId = this._generateSessionId();
    const hostToken = crypto.randomBytes(16).toString('hex');

    const session = {
      id: sessionId,
      hostSocketId,
      hostName: hostName || 'Host',
      hostToken,
      routerId: null,
      router: null,
      hostTransportId: null,
      videoProducerId: null,
      audioProducerId: null,
      videoProducer: null,
      audioProducer: null,
      viewers: new Map(), // socketId → { name, consumerId, transportId, transport, consumers: [] }
      createdAt: Date.now(),
      lastActivity: Date.now(),
      peakViewerCount: 0,
    };

    this.sessions.set(sessionId, session);
    console.log(`[SessionManager] Created session ${sessionId} for host "${hostName}"`);
    return { sessionId, hostToken };
  }

  /**
   * Get a session by ID
   * @param {string} sessionId
   * @returns {SessionData|null}
   */
  getSession(sessionId) {
    return this.touchSession(this.sessions.get(sessionId?.toUpperCase())) || null;
  }

  /**
   * Find session by host socket ID
   * @param {string} socketId
   * @returns {SessionData|null}
   */
  getSessionByHost(socketId) {
    for (const session of this.sessions.values()) {
      if (session.hostSocketId === socketId) {
        return this.touchSession(session);
      }
    }
    return null;
  }

  /**
   * Find session by any viewer socket ID
   * @param {string} socketId
   * @returns {{ session: SessionData, viewer: object }|null}
   */
  getSessionByViewer(socketId) {
    for (const session of this.sessions.values()) {
      if (session.viewers.has(socketId)) {
        this.touchSession(session);
        return { session, viewer: session.viewers.get(socketId) };
      }
    }
    return null;
  }

  /**
   * Add a viewer to a session
   * @param {string} sessionId
   * @param {string} socketId
   * @param {string} name
   * @returns {{ success: boolean, count: number }}
   */
  addViewer(sessionId, socketId, name) {
    const session = this.getSession(sessionId);
    if (!session) return { success: false, count: 0 };

    session.viewers.set(socketId, {
      name: name || 'Viewer',
      transportId: null,
      transport: null,
      consumers: [],
      joinedAt: Date.now(),
    });

    const count = session.viewers.size;
    if (count > session.peakViewerCount) {
      session.peakViewerCount = count;
    }

    session.lastActivity = Date.now();
    console.log(`[SessionManager] Viewer "${name}" joined session ${sessionId} (${count} viewers)`);
    return { success: true, count };
  }

  /**
   * Remove a viewer from a session
   * @param {string} sessionId
   * @param {string} socketId
   * @returns {{ success: boolean, name: string, count: number }}
   */
  removeViewer(sessionId, socketId) {
    const session = this.getSession(sessionId);
    if (!session) return { success: false, name: '', count: 0 };

    const viewer = session.viewers.get(socketId);
    if (!viewer) return { success: false, name: '', count: 0 };

    // Close viewer's transport and consumers
    if (viewer.transport) {
      try { viewer.transport.close(); } catch (e) { /* ignore */ }
    }

    session.viewers.delete(socketId);
    const count = session.viewers.size;
    console.log(`[SessionManager] Viewer "${viewer.name}" left session ${sessionId} (${count} viewers)`);
    return { success: true, name: viewer.name, count };
  }

  /**
   * Destroy a session and clean up all mediasoup resources
   * @param {string} sessionId
   */
  destroySession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    // Close all viewer transports
    for (const [, viewer] of session.viewers) {
      if (viewer.transport) {
        try { viewer.transport.close(); } catch (e) { /* ignore */ }
      }
    }

    // Close router (closes all transports/producers/consumers)
    if (session.router) {
      try { session.router.close(); } catch (e) { /* ignore */ }
    }

    this.sessions.delete(sessionId);
    const duration = Math.round((Date.now() - session.createdAt) / 1000);
    console.log(`[SessionManager] Destroyed session ${sessionId} (duration: ${duration}s, peak viewers: ${session.peakViewerCount})`);
  }

  /**
   * Destroy sessions inactive for more than SESSION_TIMEOUT_MS
   */
  cleanupStale() {
    const timeout = parseInt(process.env.SESSION_TIMEOUT_MS) || 300000;
    const now = Date.now();
    let cleaned = 0;

    for (const [sessionId, session] of this.sessions) {
      if (now - session.lastActivity > timeout) {
        this.destroySession(sessionId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      console.log(`[SessionManager] Cleaned up ${cleaned} stale session(s)`);
    }
  }

  /**
   * Get summary info for API
   */
  getSessionInfo(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) return { exists: false };
    return {
      exists: true,
      participantCount: session.viewers.size,
      hostName: session.hostName,
    };
  }

  /**
   * Get total active sessions count
   */
  get activeCount() {
    return this.sessions.size;
  }

  /**
   * Cleanup on shutdown
   */
  shutdown() {
    clearInterval(this._cleanupInterval);
    for (const sessionId of this.sessions.keys()) {
      this.destroySession(sessionId);
    }
  }
}

module.exports = new SessionManager();
