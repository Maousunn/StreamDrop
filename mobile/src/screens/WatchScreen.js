import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, TouchableWithoutFeedback,
  StyleSheet, StatusBar, BackHandler, Platform, Dimensions,
} from 'react-native';
import { RTCView } from 'react-native-webrtc';
import Orientation from 'react-native-orientation-locker';
import useWebRTC from '../hooks/useWebRTC';
import useSignaling from '../hooks/useSignaling';
import QualityBadge from '../components/QualityBadge';
import TVControls from '../components/TVControls';

const C = {
  bg: '#09090B',
  surface: '#1E1E22',
  border: '#2E2E33',
  accent: '#3B82F6',
  text: '#FAFAFA',
  text2: '#A1A1AA',
  text3: '#52525B',
  red: '#EF4444',
  green: '#22C55E',
};

export default function WatchScreen({ navigation, route }) {
  const { sessionId, displayName, serverUrl } = route.params;
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  const overlayTimer = useRef(null);
  const isTV = Platform.isTV || false;

  const { socket, quality, viewerCount, hostStopped, routerRtpCapabilities, hasVideo } = useSignaling(serverUrl, sessionId, displayName);
  const { streamUrl, connected } = useWebRTC(socket, sessionId, routerRtpCapabilities, hasVideo);

  // Auto-hide overlay
  const showOverlay = useCallback(() => {
    setOverlayVisible(true);
    clearTimeout(overlayTimer.current);
    overlayTimer.current = setTimeout(() => setOverlayVisible(false), 4000);
  }, []);

  useEffect(() => {
    StatusBar.setHidden(true);
    showOverlay();
    return () => {
      StatusBar.setHidden(false);
      clearTimeout(overlayTimer.current);
      // Reset orientation when leaving
      try { Orientation.lockToPortrait(); } catch(e) {}
    };
  }, [showOverlay]);

  useEffect(() => {
    if (hostStopped) {
      setSessionEnded(true);
      // Reset orientation
      try { Orientation.lockToPortrait(); } catch(e) {}
    }
  }, [hostStopped]);

  // TV: auto-enter landscape when stream starts
  useEffect(() => {
    if (isTV && streamUrl) {
      try { Orientation.lockToLandscape(); } catch(e) {}
      setIsLandscape(true);
    }
  }, [isTV, streamUrl]);

  // Back button
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isLandscape) {
        toggleOrientation();
        return true;
      }
      handleLeave();
      return true;
    });
    return () => handler.remove();
  }, [isLandscape]);

  const handleLeave = useCallback(() => {
    if (socket) {
      socket.emit('viewer:leave-session', { sessionId });
      socket.disconnect();
    }
    try { Orientation.lockToPortrait(); } catch(e) {}
    navigation.goBack();
  }, [socket, sessionId, navigation]);

  // Toggle between portrait and landscape
  const toggleOrientation = useCallback(() => {
    if (isLandscape) {
      try { Orientation.lockToPortrait(); } catch(e) {}
      setIsLandscape(false);
    } else {
      try { Orientation.lockToLandscape(); } catch(e) {}
      setIsLandscape(true);
    }
    showOverlay();
  }, [isLandscape, showOverlay]);

  // ─── Session Ended ─────────────────────────────────────
  if (sessionEnded) {
    return (
      <View style={styles.endedContainer}>
        <View style={styles.endedIcon}>
          <Text style={styles.endedIconText}>S</Text>
        </View>
        <Text style={styles.endedTitle}>Host ended the session</Text>
        <Text style={styles.endedSubtitle}>The stream has been stopped.</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.primaryBtnText}>Back to Join</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ─── Render ────────────────────────────────────────────
  return (
    <TVControls onBack={handleLeave} onSelect={() => showOverlay()}>
      <TouchableWithoutFeedback onPress={showOverlay}>
        <View style={styles.container}>
          {streamUrl ? (
            <RTCView
              streamURL={streamUrl}
              style={styles.video}
              objectFit="contain"
              mirror={false}
            />
          ) : (
            <View style={styles.loadingContainer}>
              <View style={styles.spinner} />
              <Text style={styles.loadingText}>
                {socket && routerRtpCapabilities && !hasVideo
                  ? 'Waiting for host to share screen...'
                  : 'Connecting to stream...'}
              </Text>
            </View>
          )}

          {/* Top Overlay */}
          {overlayVisible && (
            <View style={styles.overlayTop}>
              <View style={styles.overlayLeft}>
                <View style={styles.logoSmall}>
                  <Text style={styles.logoSmallText}>S</Text>
                </View>
                <View style={styles.sessionChip}>
                  <Text style={styles.sessionChipText}>{sessionId}</Text>
                </View>
                <View style={styles.viewerPill}>
                  <View style={styles.greenDot} />
                  <Text style={styles.viewerText}>{viewerCount}</Text>
                </View>
              </View>
              <View style={styles.overlayRight}>
                <QualityBadge quality={quality} />
              </View>
            </View>
          )}

          {/* Bottom Overlay with controls */}
          {overlayVisible && streamUrl && (
            <View style={styles.overlayBottom}>
              {/* Fullscreen / Orientation button */}
              <TouchableOpacity
                style={styles.controlBtn}
                onPress={toggleOrientation}
                accessible={true}
                accessibilityLabel={isLandscape ? 'Switch to portrait' : 'Switch to landscape'}
                hasTVPreferredFocus={isTV}
              >
                <Text style={styles.controlBtnText}>{isLandscape ? '⊡' : '⊞'}</Text>
              </TouchableOpacity>

              {/* Leave button */}
              <TouchableOpacity
                style={[styles.controlBtn, styles.dangerBtn]}
                onPress={handleLeave}
                accessible={true}
                accessibilityLabel="Leave session"
              >
                <Text style={styles.dangerBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </TouchableWithoutFeedback>
    </TVControls>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1, backgroundColor: '#000' },
  loadingContainer: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16,
  },
  spinner: {
    width: 40, height: 40, borderRadius: 20,
    borderWidth: 3, borderColor: C.border, borderTopColor: C.accent,
  },
  loadingText: { color: C.text2, fontSize: 14 },

  // Overlays
  overlayTop: {
    position: 'absolute', top: 0, left: 0, right: 0,
    paddingTop: Platform.OS === 'android' ? 12 : 48,
    paddingHorizontal: 16, paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  overlayBottom: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: 16, paddingVertical: 16,
    backgroundColor: 'rgba(0,0,0,0.5)',
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12,
  },
  overlayLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  overlayRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  // Logo
  logoSmall: {
    width: 24, height: 24, backgroundColor: C.accent, borderRadius: 5,
    alignItems: 'center', justifyContent: 'center',
  },
  logoSmallText: { color: '#fff', fontWeight: '800', fontSize: 12 },

  // Session chip
  sessionChip: {
    backgroundColor: 'rgba(59,130,246,0.12)',
    borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3,
  },
  sessionChipText: {
    color: C.accent, fontWeight: '600', fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 2,
  },

  // Viewer pill
  viewerPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3,
  },
  greenDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.green },
  viewerText: { color: C.text2, fontSize: 11 },

  // Control buttons
  controlBtn: {
    width: 48, height: 48, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center', justifyContent: 'center',
  },
  controlBtnText: { color: C.text, fontSize: 20, fontWeight: '600' },
  dangerBtn: { backgroundColor: 'rgba(239,68,68,0.15)' },
  dangerBtnText: { color: C.red, fontSize: 18, fontWeight: '600' },

  // Ended state
  endedContainer: {
    flex: 1, backgroundColor: C.bg,
    alignItems: 'center', justifyContent: 'center', padding: 32,
  },
  endedIcon: {
    width: 56, height: 56, backgroundColor: C.surface, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  endedIconText: { color: C.accent, fontWeight: '800', fontSize: 24 },
  endedTitle: { color: C.text, fontSize: 20, fontWeight: '600', marginTop: 8 },
  endedSubtitle: { color: C.text2, fontSize: 14, marginTop: 6 },
  primaryBtn: {
    backgroundColor: C.accent, borderRadius: 10,
    paddingHorizontal: 24, paddingVertical: 14, marginTop: 24,
  },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
