import { useEffect, useRef, useState, useCallback } from 'react';
import { Device } from 'mediasoup-client';
import { MediaStream } from 'react-native-webrtc';
import { NativeModules } from 'react-native';

const { AudioRoute } = NativeModules;

/**
 * useWebRTC — mediasoup-client consumer hook for React Native.
 *
 * BLACK SCREEN ROOT CAUSE (fixed here):
 * The effect deps [socket, sessionId, routerRtpCapabilities, hasVideo] change
 * in rapid succession during join — socket first, then rtpCaps, then hasVideo.
 * Each change fires the cleanup return (closing transport/consumers), then
 * re-runs the effect. By the time hasVideo arrives, the previous cleanup has
 * already torn everything down, and the new startConsuming may race with the
 * old one's async teardown.
 *
 * FIX: Use a single ref-based approach. The effect only watches sessionId
 * (stable after join). All other values (socket, rtpCaps, hasVideo) are read
 * from refs at consume-time. A separate "trigger" effect watches for the
 * readiness condition (all four values present) and kicks off consuming
 * exactly once per session, with no intermediate cleanups.
 */
export default function useWebRTC(socket, sessionId, routerRtpCapabilities, hasVideo) {
  const [streamUrl, setStreamUrl] = useState(null);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState('idle');
  const [qualityMode, setQualityMode] = useState(-1);
  const [audioMuted, setAudioMutedState] = useState(false);
  const [audioVolume, setAudioVolumeState] = useState(100);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);

  const deviceRef = useRef(null);
  const transportRef = useRef(null);
  const consumersRef = useRef([]);
  const audioTracksRef = useRef([]);
  const videoConsumerIdRef = useRef(null);
  const qualityModeRef = useRef(-1);
  const audioMutedRef = useRef(false);
  const audioVolumeRef = useRef(100);
  // Strong ref keeps the native MediaStream alive and prevents GC invalidating the URL
  const streamRef = useRef(null);

  // Track whether we're currently consuming or have consumed for this session
  const consumingRef = useRef(false);
  const hasConsumedRef = useRef(false);

  // Keep mutable refs for values that change during the join sequence
  const socketRef = useRef(socket);
  const rtpCapsRef = useRef(routerRtpCapabilities);
  const hasVideoRef = useRef(hasVideo);
  const sessionIdRef = useRef(sessionId);

  // Sync refs on every render
  useEffect(() => { socketRef.current = socket; }, [socket]);
  useEffect(() => { rtpCapsRef.current = routerRtpCapabilities; }, [routerRtpCapabilities]);
  useEffect(() => { hasVideoRef.current = hasVideo; }, [hasVideo]);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);

  // ─── Helpers ──────────────────────────────────────────────────

  const emitAsync = useCallback((event, data) => {
    return new Promise((resolve, reject) => {
      const sock = socketRef.current;
      if (!sock) return reject(new Error('No socket'));
      sock.emit(event, data, (response) => {
        if (response) resolve(response);
        else reject(new Error('No response'));
      });
      setTimeout(() => reject(new Error('Timeout')), 10000);
    });
  }, []); // no socket dep — uses ref

  const applyAudioState = useCallback(() => {
    const muted = audioMutedRef.current || audioVolumeRef.current === 0;
    const volume = muted ? 0 : audioVolumeRef.current / 100;
    audioTracksRef.current.forEach((track) => {
      try { track.enabled = !muted; } catch (e) {}
      if (typeof track._setVolume === 'function') {
        try { track._setVolume(volume); } catch (e) {}
      }
    });
  }, []);

  const applyQualityPreference = useCallback(() => {
    if (!videoConsumerIdRef.current) return;
    if (qualityModeRef.current === -1) return;
    const sock = socketRef.current;
    if (!sock) return;
    sock.emit('viewer:layer-preference', {
      consumerId: videoConsumerIdRef.current,
      spatialLayer: qualityModeRef.current,
      temporalLayer: 2,
    });
  }, []); // no socket dep — uses ref

  // ─── Public setters ────────────────────────────────────────────

  const setPreferredQuality = useCallback((layer) => {
    qualityModeRef.current = layer;
    setQualityMode(layer);
    if (layer !== -1) applyQualityPreference();
  }, [applyQualityPreference]);

  const setAudioMuted = useCallback((muted) => {
    audioMutedRef.current = muted;
    setAudioMutedState(muted);
    applyAudioState();
  }, [applyAudioState]);

  const setAudioVolume = useCallback((nextVolume) => {
    const volume = Math.max(0, Math.min(100, nextVolume));
    audioVolumeRef.current = volume;
    audioMutedRef.current = volume === 0;
    setAudioVolumeState(volume);
    setAudioMutedState(volume === 0);
    applyAudioState();
  }, [applyAudioState]);

  // ─── Cleanup ───────────────────────────────────────────────────

  function cleanup() {
    console.log('[useWebRTC] cleanup() called');
    consumersRef.current.forEach((c) => { try { c.close(); } catch (e) {} });
    consumersRef.current = [];
    audioTracksRef.current = [];
    videoConsumerIdRef.current = null;
    streamRef.current = null;
    if (transportRef.current) {
      try { transportRef.current.close(); } catch (e) {}
      transportRef.current = null;
    }
    deviceRef.current = null;
    consumingRef.current = false;
    hasConsumedRef.current = false;
    setStreamUrl(null);
    setConnected(false);
    setHasAudioTrack(false);
    setStatus('idle');
  }

  // ─── Core consume flow ─────────────────────────────────────────

  async function startConsuming() {
    if (consumingRef.current || hasConsumedRef.current) return;

    const sock = socketRef.current;
    const sid = sessionIdRef.current;
    const rtpCaps = rtpCapsRef.current;
    const video = hasVideoRef.current;

    if (!sock || !sid || !rtpCaps || !video) return;

    consumingRef.current = true;
    setStatus('connecting');
    console.log('[useWebRTC] Starting consume flow for session:', sid);

    try {
      // 1. Device
      const device = new Device();
      await device.load({ routerRtpCapabilities: rtpCaps });
      deviceRef.current = device;

      // 2. Receive transport
      const tResult = await emitAsync('viewer:create-transport', { sessionId: sid });
      if (!tResult.success) throw new Error(tResult.error || 'Failed to create transport');

      const recvTransport = device.createRecvTransport(tResult.params);
      transportRef.current = recvTransport;

      recvTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
        try {
          const r = await emitAsync('viewer:connect-transport', {
            transportId: recvTransport.id,
            dtlsParameters,
          });
          if (!r.success) throw new Error(r.error);
          callback();
        } catch (e) { errback(e); }
      });

      // 3. Request consumers
      const cResult = await emitAsync('viewer:consume', {
        sessionId: sid,
        rtpCapabilities: device.rtpCapabilities,
      });
      if (!cResult.success) throw new Error(cResult.error || 'Failed to consume');

      const hasVideoConsumer = Array.isArray(cResult.consumers)
        && cResult.consumers.some((c) => c.kind === 'video');

      if (!hasVideoConsumer) {
        console.warn('[useWebRTC] No video consumer — host may not be sharing yet');
        consumingRef.current = false;
        setStatus('waiting');
        return;
      }

      // 4. Build MediaStream
      // Mirrors the working web receiver order: addTrack → resume
      const stream = new MediaStream();

      for (const consumerData of cResult.consumers) {
        const consumer = await recvTransport.consume({
          id: consumerData.consumerId,
          producerId: consumerData.producerId,
          kind: consumerData.kind,
          rtpParameters: consumerData.rtpParameters,
        });

        // addTrack BEFORE resume — matches proven working order
        stream.addTrack(consumer.track);
        consumersRef.current.push(consumer);

        if (consumerData.kind === 'video') videoConsumerIdRef.current = consumerData.consumerId;
        else if (consumerData.kind === 'audio') audioTracksRef.current.push(consumer.track);

        // Tell server to resume its side of the consumer
        await emitAsync('viewer:resume-consumer', { consumerId: consumerData.consumerId });
      }

      if (stream.getVideoTracks().length === 0) {
        consumingRef.current = false;
        setStatus('waiting');
        return;
      }

      setHasAudioTrack(stream.getAudioTracks().length > 0);
      applyAudioState();
      applyQualityPreference();

      // Hold strong JS reference to prevent native stream GC
      streamRef.current = stream;
      const url = stream.toURL();
      console.log('[useWebRTC] Stream URL:', url);

      setStreamUrl(url);
      setConnected(true);
      setStatus('ready');
      hasConsumedRef.current = true;
      
      // Force audio to loudspeaker immediately after stream connects
      if (AudioRoute) {
        setTimeout(() => {
          AudioRoute.forceSpeakerphone();
        }, 500); // Small delay to ensure WebRTC has finished its own routing
      }
    } catch (error) {
      console.error('[useWebRTC] Consume error:', error);
      setStatus('error');
    } finally {
      consumingRef.current = false;
    }
  }

  // ─── Effect: session lifecycle ─────────────────────────────────
  // This effect only fires when sessionId changes (mount / new session).
  // Cleanup only runs on unmount or session change — NOT on intermediate
  // state transitions of socket/rtpCaps/hasVideo.
  useEffect(() => {
    if (!sessionId) {
      cleanup();
      return;
    }

    // Reset for new session
    hasConsumedRef.current = false;
    consumingRef.current = false;

    return () => {
      console.log('[useWebRTC] Session changed/unmount — cleaning up');
      cleanup();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // ─── Effect: trigger consume when all prerequisites are ready ──
  // This fires on every relevant state change but startConsuming()
  // internally guards with consumingRef + hasConsumedRef so it only
  // executes once per session.
  useEffect(() => {
    if (socket && sessionId && routerRtpCapabilities && hasVideo) {
      startConsuming();
    } else if (socket && sessionId && routerRtpCapabilities && !hasVideo) {
      // Host stopped sharing or hasn't started yet
      if (hasConsumedRef.current) {
        // Was consuming → host stopped sharing → clean up and wait
        console.log('[useWebRTC] hasVideo went false — host stopped sharing, cleaning up media');
        cleanup();
      }
      setStatus('waiting');
    } else if (socket && sessionId && !routerRtpCapabilities) {
      if (!hasConsumedRef.current) {
        setStatus('connecting');
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId, routerRtpCapabilities, hasVideo]);

  // ─── Handle new-producer (host starts sharing after viewer joined) ──
  useEffect(() => {
    if (!socket) return;

    const handleNewProducer = ({ kind }) => {
      console.log('[useWebRTC] new-producer event:', kind);
      if (kind === 'video' && !hasConsumedRef.current && !consumingRef.current) {
        // Host just started sharing — attempt consume
        startConsuming();
      }
    };

    socket.on('session:new-producer', handleNewProducer);
    return () => {
      socket.off('session:new-producer', handleNewProducer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  return {
    streamUrl,
    connected,
    status,
    qualityMode,
    setPreferredQuality,
    audioMuted,
    setAudioMuted,
    audioVolume,
    setAudioVolume,
    hasAudioTrack,
  };
}
