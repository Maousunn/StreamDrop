import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

/**
 * useSignaling - Socket.io session join/leave/events hook
 * Manages the signaling connection and session-level events.
 */
export default function useSignaling(serverUrl, sessionId, displayName) {
  const [socket, setSocket] = useState(null);
  const [quality, setQuality] = useState({ resolution: '1080p', fps: 60, layer: 2 });
  const [viewerCount, setViewerCount] = useState(1);
  const [hostStopped, setHostStopped] = useState(false);
  const [routerRtpCapabilities, setRouterRtpCapabilities] = useState(null);
  const [hasVideo, setHasVideo] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const [hostName, setHostName] = useState('Host');
  const [joined, setJoined] = useState(false);
  const [joinError, setJoinError] = useState('');
  const socketRef = useRef(null);

  useEffect(() => {
    if (!serverUrl || !sessionId) return;

    setQuality({ resolution: '1080p', fps: 60, layer: 2 });
    setViewerCount(1);
    setHostStopped(false);
    setRouterRtpCapabilities(null);
    setHasVideo(false);
    setHasAudio(false);
    setHostName('Host');
    setJoined(false);
    setJoinError('');

    const sock = io(serverUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
    });

    socketRef.current = sock;

    sock.on('connect', () => {
      console.log('[Signaling] Connected to server');
      setJoinError('');
      setJoined(false);

      // Join the session immediately on connect to get RTP capabilities.
      sock.emit('viewer:join-session', { sessionId, displayName }, (result) => {
        if (result && result.success) {
          console.log('[Signaling] Joined session, hasVideo:', result.hasVideo);
          setRouterRtpCapabilities(result.routerRtpCapabilities);
          setHasVideo(!!result.hasVideo);
          setHasAudio(!!result.hasAudio);
          setHostName(result.hostName || 'Host');
          setJoined(true);
          if (result.count != null) setViewerCount(result.count);
        } else {
          const message = result?.error || 'Failed to join session';
          console.error('[Signaling] Failed to join session:', message);
          setJoinError(message);
          setJoined(false);
        }
      });
    });

    sock.on('connect_error', (error) => {
      console.error('[Signaling] Connection error:', error?.message || error);
      setJoinError(error?.message || 'Cannot connect to server');
      setJoined(false);
    });

    sock.on('disconnect', (reason) => {
      console.log('[Signaling] Disconnected:', reason);
      setJoined(false);
    });

    sock.on('session:quality-changed', ({ layer, resolution, fps }) => {
      setQuality({ layer, resolution, fps });
    });

    sock.on('session:viewer-joined', ({ count }) => {
      setViewerCount(count);
    });

    sock.on('session:viewer-left', ({ count }) => {
      setViewerCount(count);
    });

    sock.on('session:host-stopped', () => {
      setHostStopped(true);
      setJoined(false);
    });

    // Host stopped sharing but session is still alive
    sock.on('session:sharing-stopped', () => {
      console.log('[Signaling] Host stopped sharing (session still active)');
      setHasVideo(false);
      setHasAudio(false);
    });

    sock.on('session:new-producer', ({ kind }) => {
      console.log('[Signaling] New producer:', kind);
      if (kind === 'video') setHasVideo(true);
      if (kind === 'audio') setHasAudio(true);
    });

    sock.on('session:error', ({ code, message }) => {
      console.error(`[Signaling] Error ${code}: ${message}`);
      if (message) setJoinError(message);
    });

    setSocket(sock);

    return () => {
      sock.emit('viewer:leave-session', { sessionId });
      sock.disconnect();
      socketRef.current = null;
      setSocket(null);
    };
  }, [serverUrl, sessionId, displayName]);

  return {
    socket,
    quality,
    viewerCount,
    hostStopped,
    routerRtpCapabilities,
    hasVideo,
    hasAudio,
    hostName,
    joined,
    joinError,
  };
}
