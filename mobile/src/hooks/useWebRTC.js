import { useEffect, useRef, useState, useCallback } from 'react';
import { Device } from 'mediasoup-client';
import { MediaStream } from 'react-native-webrtc';

/**
 * useWebRTC — mediasoup-client consumer hook for React Native
 *
 * Accepts routerRtpCapabilities and hasVideo from useSignaling so it never
 * needs to send a second viewer:join-session, which was the root cause of
 * the "stuck on connecting" bug.
 */
export default function useWebRTC(socket, sessionId, routerRtpCapabilities, hasVideo) {
  const [streamUrl, setStreamUrl] = useState(null);
  const [connected, setConnected] = useState(false);
  const deviceRef = useRef(null);
  const transportRef = useRef(null);
  const consumersRef = useRef([]);
  const statsIntervalRef = useRef(null);
  const consumingRef = useRef(false);

  const emitAsync = useCallback((event, data) => {
    return new Promise((resolve, reject) => {
      if (!socket) return reject(new Error('No socket'));
      socket.emit(event, data, (response) => {
        if (response) resolve(response);
        else reject(new Error('No response'));
      });
      setTimeout(() => reject(new Error('Timeout')), 10000);
    });
  }, [socket]);

  const startConsuming = useCallback(async (rtpCaps) => {
    if (consumingRef.current) return;
    consumingRef.current = true;

    console.log('[useWebRTC] Starting consume flow...');

    try {
      // 1. Create mediasoup Device with the router capabilities from signaling
      const device = new Device();
      await device.load({ routerRtpCapabilities: rtpCaps });
      deviceRef.current = device;

      // 2. Create receive transport
      const tResult = await emitAsync('viewer:create-transport', { sessionId });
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
        } catch (e) {
          errback(e);
        }
      });

      // 3. Request consumers from server
      const cResult = await emitAsync('viewer:consume', {
        sessionId,
        rtpCapabilities: device.rtpCapabilities,
      });
      if (!cResult.success) throw new Error(cResult.error || 'Failed to consume');

      if (!cResult.consumers || cResult.consumers.length === 0) {
        console.warn('[useWebRTC] No consumers returned — host may not be sharing yet');
        consumingRef.current = false;
        return;
      }

      const stream = new MediaStream();

      for (const consumerData of cResult.consumers) {
        const consumer = await recvTransport.consume({
          id: consumerData.consumerId,
          producerId: consumerData.producerId,
          kind: consumerData.kind,
          rtpParameters: consumerData.rtpParameters,
        });

        stream.addTrack(consumer.track);
        consumersRef.current.push(consumer);

        // Resume consumer on server side
        await emitAsync('viewer:resume-consumer', {
          consumerId: consumerData.consumerId,
        });
      }

      // 4. Set stream URL for RTCView
      const url = stream.toURL();
      console.log('[useWebRTC] Stream ready:', url);
      setStreamUrl(url);
      setConnected(true);

      // 5. Start adaptive bitrate monitoring
      startStatsMonitoring();

    } catch (err) {
      console.error('[useWebRTC] Consume error:', err);
    } finally {
      consumingRef.current = false;
    }
  }, [socket, sessionId, emitAsync]);

  // Start consuming when we have socket + RTP capabilities + video is available
  useEffect(() => {
    if (!socket || !sessionId || !routerRtpCapabilities || !hasVideo) return;

    console.log('[useWebRTC] RTP caps + hasVideo received — starting consume');
    startConsuming(routerRtpCapabilities);

    return () => {
      cleanup();
    };
  }, [socket, sessionId, routerRtpCapabilities, hasVideo]);

  // Adaptive bitrate monitoring — check stats every 3 seconds
  function startStatsMonitoring() {
    statsIntervalRef.current = setInterval(async () => {
      if (!transportRef.current || !socket) return;

      try {
        const stats = await transportRef.current.getStats();
        let incomingBitrate = 0;

        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.bytesReceived) {
            incomingBitrate += (report.bytesReceived * 8) / 3;
          }
        });

        const kbps = incomingBitrate / 1000;
        const videoConsumer = consumersRef.current.find(c => c.kind === 'video');

        if (videoConsumer) {
          let spatialLayer = 2;
          if (kbps < 500) spatialLayer = 0;
          else if (kbps < 2000) spatialLayer = 1;

          socket.emit('viewer:layer-preference', {
            consumerId: videoConsumer.id,
            spatialLayer,
            temporalLayer: 2,
          });
        }
      } catch (e) {
        // Stats not always available
      }
    }, 3000);
  }

  function cleanup() {
    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current);
      statsIntervalRef.current = null;
    }
    consumersRef.current.forEach(c => {
      try { c.close(); } catch (e) {}
    });
    consumersRef.current = [];
    if (transportRef.current) {
      try { transportRef.current.close(); } catch (e) {}
      transportRef.current = null;
    }
    deviceRef.current = null;
    consumingRef.current = false;
    setStreamUrl(null);
    setConnected(false);
  }

  return { streamUrl, connected };
}
