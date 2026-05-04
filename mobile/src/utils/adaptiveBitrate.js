/**
 * adaptiveBitrate — Parse RTCP stats and request simulcast layer switches
 * Monitors incoming bitrate and maps to appropriate quality layers.
 */

// Layer thresholds (bits per second)
const THRESHOLDS = {
  LOW: 500000,    // Below 500 kbps → Layer 0 (360p)
  MID: 2000000,   // 500-2000 kbps → Layer 1 (720p)
  // Above 2000 kbps → Layer 2 (1080p)
};

const LAYER_INFO = {
  0: { resolution: '360p', fps: 15, maxBitrate: 400000 },
  1: { resolution: '720p', fps: 30, maxBitrate: 1500000 },
  2: { resolution: '1080p', fps: 60, maxBitrate: 4000000 },
};

/**
 * Determine the best spatial layer based on available bandwidth
 * @param {number} availableBitrate - Available incoming bitrate in bps
 * @returns {number} Recommended spatial layer (0, 1, or 2)
 */
export function getRecommendedLayer(availableBitrate) {
  if (availableBitrate < THRESHOLDS.LOW) return 0;
  if (availableBitrate < THRESHOLDS.MID) return 1;
  return 2;
}

/**
 * Parse WebRTC stats to estimate available incoming bitrate
 * @param {RTCStatsReport} stats - Stats report from getStats()
 * @param {object} prevStats - Previous stats snapshot for delta calculation
 * @returns {{ bitrate: number, prevStats: object }}
 */
export function parseIncomingBitrate(stats, prevStats = {}) {
  let totalBytes = 0;
  let timestamp = 0;
  const currentStats = {};

  stats.forEach((report) => {
    if (report.type === 'inbound-rtp') {
      const key = report.id;
      currentStats[key] = {
        bytesReceived: report.bytesReceived || 0,
        timestamp: report.timestamp,
      };

      if (prevStats[key]) {
        const deltaBytes = report.bytesReceived - prevStats[key].bytesReceived;
        const deltaTime = (report.timestamp - prevStats[key].timestamp) / 1000; // seconds
        if (deltaTime > 0) {
          totalBytes += (deltaBytes * 8) / deltaTime; // bits per second
        }
      }

      timestamp = report.timestamp;
    }
  });

  return { bitrate: totalBytes, prevStats: currentStats };
}

/**
 * Get human-readable info for a layer
 * @param {number} layer
 * @returns {object}
 */
export function getLayerInfo(layer) {
  return LAYER_INFO[layer] || LAYER_INFO[2];
}

export default { getRecommendedLayer, parseIncomingBitrate, getLayerInfo };
