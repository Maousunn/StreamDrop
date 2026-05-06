import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  StyleSheet,
  StatusBar,
  BackHandler,
  Platform,
  ActivityIndicator,
  Modal,
  Pressable,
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
  surface2: '#141418',
  border: '#2E2E33',
  accent: '#3B82F6',
  accentSoft: 'rgba(59,130,246,0.14)',
  text: '#FAFAFA',
  text2: '#A1A1AA',
  text3: '#52525B',
  red: '#EF4444',
  redSoft: 'rgba(239,68,68,0.16)',
  green: '#22C55E',
};

const QUALITY_OPTIONS = [
  { label: '360p', value: 0 },
  { label: '720p', value: 1 },
  { label: '1080p', value: 2 },
  { label: 'Auto', value: -1 },
];

const VOLUME_STEPS = [0, 25, 50, 75, 100];

// ─── Minimal icon components via Text ────────────────────────────
const IconVolume = ({ muted, size = 18, color = '#fff' }) => (
  <Text style={{ fontSize: size, color, lineHeight: size + 4 }}>
    {muted ? '🔇' : '🔊'}
  </Text>
);

const IconRotate = ({ landscape, size = 18, color = '#fff' }) => (
  <Text style={{ fontSize: size, color, lineHeight: size + 4 }}>
    {landscape ? '⊡' : '⟳'}
  </Text>
);

const IconLeave = ({ size = 16, color }) => (
  <Text style={{ fontSize: size, color, fontWeight: '700', lineHeight: size + 4 }}>
    ✕
  </Text>
);

const IconChevronDown = ({ size = 12, color = '#fff' }) => (
  <Text style={{ fontSize: size, color, lineHeight: size + 2 }}>▾</Text>
);

export default function WatchScreen({ navigation, route }) {
  const { sessionId, displayName, serverUrl } = route.params;
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  const [focusedElement, setFocusedElement] = useState(null);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const overlayTimer = useRef(null);
  const isTV = Platform.isTV || false;

  const {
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
  } = useSignaling(serverUrl, sessionId, displayName);

  const {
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
  } = useWebRTC(socket, sessionId, routerRtpCapabilities, hasVideo);

  // RTCView renders as soon as the native stream URL is available.
  const streamReady = Boolean(streamUrl);
  const audioAvailable = hasAudio || hasAudioTrack;
  const currentQualityLabel =
    QUALITY_OPTIONS.find((o) => o.value === qualityMode)?.label ?? 'Auto';

  const handleLeave = useCallback(() => {
    if (socket) {
      socket.emit('viewer:leave-session', { sessionId });
      socket.disconnect();
    }
    if (!Platform.isTV) {
      try { Orientation.lockToPortrait(); } catch (e) {}
    }
    navigation.goBack();
  }, [socket, sessionId, navigation]);

  const toggleOrientation = useCallback(() => {
    if (isLandscape) {
      if (!Platform.isTV) {
        try { Orientation.lockToPortrait(); } catch (e) {}
      }
      setIsLandscape(false);
    } else {
      try { Orientation.lockToLandscape(); } catch (e) {}
      setIsLandscape(true);
    }
  }, [isLandscape]);

  const showOverlay = useCallback(() => {
    setOverlayVisible(true);
    clearTimeout(overlayTimer.current);
    if (!streamReady) return;
    overlayTimer.current = setTimeout(() => setOverlayVisible(false), 4000);
  }, [streamReady]);

  useEffect(() => {
    StatusBar.setHidden(true);
    return () => {
      StatusBar.setHidden(false);
      clearTimeout(overlayTimer.current);
      if (!Platform.isTV) {
        try { Orientation.lockToPortrait(); } catch (e) {}
      }
    };
  }, []);

  useEffect(() => {
    if (!streamReady) {
      clearTimeout(overlayTimer.current);
      setOverlayVisible(true);
      return;
    }
    showOverlay();
  }, [streamReady, showOverlay]);

  useEffect(() => {
    if (hostStopped) {
      setSessionEnded(true);
      if (!Platform.isTV) {
        try { Orientation.lockToPortrait(); } catch (e) {}
      }
    }
  }, [hostStopped]);

  useEffect(() => {
    if (isTV && streamReady) {
      try { Orientation.lockToLandscape(); } catch (e) {}
      setIsLandscape(true);
    }
  }, [isTV, streamReady]);

  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showQualityMenu) { setShowQualityMenu(false); return true; }
      if (isLandscape) { toggleOrientation(); return true; }
      handleLeave();
      return true;
    });
    return () => handler.remove();
  }, [isLandscape, toggleOrientation, handleLeave, showQualityMenu]);

  const handleAudioToggle = useCallback(() => {
    if (!audioAvailable) return;
    if (audioMuted && audioVolume === 0) { setAudioVolume(100); return; }
    setAudioMuted(!audioMuted);
  }, [audioAvailable, audioMuted, audioVolume, setAudioMuted, setAudioVolume]);

  const getStatusCopy = () => {
    if (joinError) {
      return {
        tone: 'error',
        title: joinError === 'Session not found' ? 'Session not found' : 'Could not join session',
        subtitle: joinError === 'Session not found'
          ? 'The host session is no longer active.'
          : joinError,
      };
    }
    if (!joined) return { tone: 'neutral', title: 'Connecting to session...', subtitle: 'Reaching the host on this Wi-Fi network.' };
    if (status === 'error') return { tone: 'error', title: 'Stream unavailable', subtitle: 'The session is open, but the media stream is not ready yet.' };
    if (!hasVideo || status === 'waiting') return { tone: 'neutral', title: 'Waiting for host to share...', subtitle: `Hosted by ${hostName || 'Host'}` };
    return { tone: 'neutral', title: 'Connecting to stream...', subtitle: 'Preparing video and audio.' };
  };

  const statusCopy = getStatusCopy();

  if (sessionEnded) {
    return (
      <View style={styles.endedContainer}>
        <View style={styles.endedIcon}>
          <Text style={styles.endedIconText}>S</Text>
        </View>
        <Text style={styles.endedTitle}>Host ended the session</Text>
        <Text style={styles.endedSubtitle}>The stream has been stopped.</Text>
        <TouchableOpacity
          style={[styles.primaryBtn, focusedElement === 'back' && styles.focusedElement]}
          onPress={() => navigation.goBack()}
          onFocus={() => setFocusedElement('back')}
          onBlur={() => setFocusedElement(null)}
        >
          <Text style={styles.primaryBtnText}>Back to Join</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TVControls onBack={handleLeave} onSelect={showOverlay}>
      <TouchableWithoutFeedback onPress={showOverlay}>
        <View style={styles.container}>

          {/* ── Video / Waiting ── */}
          {streamReady ? (
            <RTCView
              streamURL={streamUrl}
              style={styles.video}
              objectFit="contain"
              mirror={false}
            />
          ) : (
            <View style={styles.waitingBackdrop}>
              <View style={[styles.waitingPanel, statusCopy.tone === 'error' && styles.waitingPanelError]}>
                <View style={[styles.waitingBadge, statusCopy.tone === 'error' ? styles.waitingBadgeError : styles.waitingBadgeNeutral]}>
                  <Text style={styles.waitingBadgeText}>{statusCopy.tone === 'error' ? 'ERR' : 'LIVE'}</Text>
                </View>
                <Text style={styles.waitingTitle}>{statusCopy.title}</Text>
                <Text style={styles.waitingSubtitle}>{statusCopy.subtitle}</Text>
                <View style={styles.waitingMeta}>
                  <View style={styles.metaChip}>
                    <Text style={styles.metaChipLabel}>{sessionId}</Text>
                  </View>
                  <View style={styles.metaChip}>
                    <View style={styles.greenDot} />
                    <Text style={styles.metaChipText}>{viewerCount}</Text>
                  </View>
                </View>
                {statusCopy.tone === 'error' ? (
                  <TouchableOpacity 
                    style={[styles.secondaryBtn, focusedElement === 'error-back' && styles.focusedElement]} 
                    onPress={handleLeave}
                    onFocus={() => setFocusedElement('error-back')}
                    onBlur={() => setFocusedElement(null)}
                  >
                    <Text style={styles.secondaryBtnText}>Back</Text>
                  </TouchableOpacity>
                ) : (
                  <ActivityIndicator color={C.accent} style={styles.waitingSpinner} />
                )}
              </View>
            </View>
          )}

          {/* ── Top Overlay ── */}
          {(overlayVisible || !streamReady) && (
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
                {streamReady ? (
                  <QualityBadge quality={quality} />
                ) : (
                  <View style={styles.pendingBadge}>
                    <Text style={styles.pendingBadgeText}>{joined ? 'Waiting' : 'Joining'}</Text>
                  </View>
                )}
              </View>
            </View>
          )}

          {/* ── Bottom Overlay (only when stream is ready) ── */}
          {overlayVisible && streamReady && (
            <View style={styles.overlayBottom}>

              {/* Quality Dropdown Trigger */}
              <View style={styles.qualityRow}>
                <TouchableOpacity
                  style={[styles.qualityDropdownBtn, focusedElement === 'quality-btn' && styles.focusedElement]}
                  onPress={() => setShowQualityMenu(true)}
                  onFocus={() => setFocusedElement('quality-btn')}
                  onBlur={() => setFocusedElement(null)}
                  accessibilityLabel="Select quality"
                >
                  <Text style={styles.qualityDropdownLabel}>Quality</Text>
                  <Text style={styles.qualityDropdownValue}>{currentQualityLabel}</Text>
                  <IconChevronDown size={11} color={C.text2} />
                </TouchableOpacity>
              </View>

              {/* Control Row */}
              <View style={styles.controlRow}>

                {/* Mute / Audio Icon Button */}
                <TouchableOpacity
                  style={[styles.iconBtn, !audioAvailable && styles.controlBtnDisabled, focusedElement === 'audio' && styles.focusedElement]}
                  onPress={handleAudioToggle}
                  disabled={!audioAvailable}
                  accessibilityLabel={audioMuted ? 'Unmute audio' : 'Mute audio'}
                  onFocus={() => setFocusedElement('audio')}
                  onBlur={() => setFocusedElement(null)}
                >
                  <IconVolume muted={audioMuted || audioVolume === 0} size={20} />
                </TouchableOpacity>

                {/* Volume Steps */}
                <View style={[styles.volumePanel, !audioAvailable && styles.volumePanelDisabled]}>
                  <Text style={styles.volumeLabel}>VOL {audioMuted ? 0 : audioVolume}</Text>
                  <View style={styles.volumeSteps}>
                    {VOLUME_STEPS.map((step) => {
                      const active = !audioMuted && step > 0 && step <= audioVolume;
                      const focusKey = `vol-${step}`;
                      return (
                        <TouchableOpacity
                          key={step}
                          style={[
                            styles.volumeStep,
                            step === 0 && styles.volumeStepMute,
                            active && styles.volumeStepActive,
                            audioMuted && step === 0 && styles.volumeStepActive,
                            focusedElement === focusKey && styles.focusedElement,
                          ]}
                          onPress={() => setAudioVolume(step)}
                          disabled={!audioAvailable}
                          onFocus={() => setFocusedElement(focusKey)}
                          onBlur={() => setFocusedElement(null)}
                        />
                      );
                    })}
                  </View>
                </View>

                {/* Rotate / Orientation Icon Button */}
                <TouchableOpacity
                  style={[styles.iconBtn, focusedElement === 'orientation' && styles.focusedElement]}
                  onPress={toggleOrientation}
                  accessibilityLabel={isLandscape ? 'Switch to portrait' : 'Switch to landscape'}
                  hasTVPreferredFocus={isTV}
                  onFocus={() => setFocusedElement('orientation')}
                  onBlur={() => setFocusedElement(null)}
                >
                  <IconRotate landscape={isLandscape} size={20} />
                </TouchableOpacity>

                {/* Leave Icon Button */}
                <TouchableOpacity
                  style={[styles.iconBtn, styles.dangerBtn, focusedElement === 'leave' && styles.focusedElement]}
                  onPress={handleLeave}
                  accessibilityLabel="Leave session"
                  onFocus={() => setFocusedElement('leave')}
                  onBlur={() => setFocusedElement(null)}
                >
                  <IconLeave size={16} color={C.red} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </TouchableWithoutFeedback>

      {/* ── Quality Dropdown Modal ── */}
      <Modal
        visible={showQualityMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQualityMenu(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowQualityMenu(false)}>
          <View style={styles.qualityMenuCard}>
            <Text style={styles.qualityMenuTitle}>Select Quality</Text>
            {QUALITY_OPTIONS.map((option) => {
              const isActive = qualityMode === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.qualityMenuItem, 
                    isActive && styles.qualityMenuItemActive,
                    focusedElement === `quality-${option.value}` && styles.focusedElement
                  ]}
                  onPress={() => {
                    setPreferredQuality(option.value);
                    setShowQualityMenu(false);
                  }}
                  onFocus={() => setFocusedElement(`quality-${option.value}`)}
                  onBlur={() => setFocusedElement(null)}
                >
                  <Text style={[styles.qualityMenuItemText, isActive && styles.qualityMenuItemTextActive]}>
                    {option.label}
                  </Text>
                  {isActive && <Text style={styles.qualityMenuCheck}>✓</Text>}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </TVControls>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1, backgroundColor: '#000' },

  // ── Waiting State ──
  waitingBackdrop: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 24 },
  waitingPanel: { width: '100%', maxWidth: 420, backgroundColor: C.surface2, borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingHorizontal: 22, paddingVertical: 24, alignItems: 'center' },
  waitingPanelError: { borderColor: 'rgba(239,68,68,0.35)', backgroundColor: '#120C0C' },
  waitingBadge: { minWidth: 64, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  waitingBadgeNeutral: { backgroundColor: C.accentSoft },
  waitingBadgeError: { backgroundColor: 'rgba(239,68,68,0.16)' },
  waitingBadgeText: { color: C.text, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  waitingTitle: { color: C.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  waitingSubtitle: { color: C.text2, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  waitingMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  metaChipLabel: { color: C.accent, fontSize: 12, fontWeight: '700', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 1 },
  metaChipText: { color: C.text2, fontSize: 12, fontWeight: '600' },
  waitingSpinner: { marginTop: 18 },

  // ── Top Overlay ──
  overlayTop: { position: 'absolute', top: 0, left: 0, right: 0, paddingTop: Platform.OS === 'android' ? 12 : 48, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: 'rgba(0,0,0,0.55)', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  overlayLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  overlayRight: { flexDirection: 'row', alignItems: 'center' },
  logoSmall: { width: 24, height: 24, backgroundColor: C.accent, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  logoSmallText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  sessionChip: { backgroundColor: 'rgba(59,130,246,0.12)', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3 },
  sessionChipText: { color: C.accent, fontWeight: '600', fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 2 },
  viewerPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3 },
  greenDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.green },
  viewerText: { color: C.text2, fontSize: 11 },
  pendingBadge: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  pendingBadgeText: { color: C.text2, fontSize: 11, fontWeight: '600' },

  // ── Bottom Overlay ──
  overlayBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: 14, paddingBottom: Platform.OS === 'android' ? 18 : 32, backgroundColor: 'rgba(0,0,0,0.62)', gap: 10 },

  // Quality dropdown trigger
  qualityRow: { flexDirection: 'row', alignItems: 'center' },
  qualityDropdownBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 8, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12, paddingVertical: 8 },
  qualityDropdownLabel: { color: C.text3, fontSize: 11, fontWeight: '600', letterSpacing: 0.5 },
  qualityDropdownValue: { color: C.text, fontSize: 13, fontWeight: '700' },

  // Control row
  controlRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  controlBtnDisabled: { opacity: 0.4 },
  dangerBtn: { backgroundColor: 'rgba(239,68,68,0.14)', borderColor: 'rgba(239,68,68,0.25)' },

  // Volume
  volumePanel: { flex: 1, minHeight: 44, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
  volumePanelDisabled: { opacity: 0.4 },
  volumeLabel: { color: C.text2, fontSize: 10, fontWeight: '700', marginBottom: 5, letterSpacing: 0.5 },
  volumeSteps: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  volumeStep: { flex: 1, height: 10, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  volumeStepMute: { maxWidth: 22 },
  volumeStepActive: { backgroundColor: C.accent },

  // Ended state
  endedContainer: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 32 },
  endedIcon: { width: 56, height: 56, backgroundColor: C.surface, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  endedIconText: { color: C.accent, fontWeight: '800', fontSize: 24 },
  endedTitle: { color: C.text, fontSize: 20, fontWeight: '600', marginTop: 8 },
  endedSubtitle: { color: C.text2, fontSize: 14, marginTop: 6 },
  primaryBtn: { backgroundColor: C.accent, borderRadius: 10, paddingHorizontal: 24, paddingVertical: 14, marginTop: 24 },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondaryBtn: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, paddingHorizontal: 24, paddingVertical: 12, marginTop: 18, borderWidth: 1, borderColor: C.border },
  secondaryBtnText: { color: C.text, fontWeight: '600', fontSize: 14 },

  // Focus (TV D-pad)
  focusedElement: { borderColor: '#fff', borderWidth: 2, shadowColor: '#fff', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 10, elevation: 5 },

  // Quality Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  qualityMenuCard: { backgroundColor: C.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, borderColor: C.border, paddingTop: 8, paddingBottom: Platform.OS === 'android' ? 24 : 40 },
  qualityMenuTitle: { color: C.text3, fontSize: 11, fontWeight: '700', letterSpacing: 1, textAlign: 'center', paddingVertical: 12 },
  qualityMenuItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 16, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
  qualityMenuItemActive: { backgroundColor: C.accentSoft },
  qualityMenuItemText: { color: C.text2, fontSize: 15, fontWeight: '500' },
  qualityMenuItemTextActive: { color: C.text, fontWeight: '700' },
  qualityMenuCheck: { color: C.accent, fontSize: 16, fontWeight: '700' },
});
