import React, { useState, useCallback, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Platform, PermissionsAndroid,
  Modal, TextInput, ActivityIndicator
} from 'react-native';
import { Camera, CameraType } from 'react-native-camera-kit';
import { discoverServerForSession, verifySessionAtServer } from '../utils/serverDiscovery';

const C = {
  bg: '#09090B',
  surface: '#1E1E22',
  border: '#2E2E33',
  accent: '#3B82F6',
  text: '#FAFAFA',
  text2: '#A1A1AA',
  text3: '#52525B',
  red: '#EF4444',
};

export default function QRScanScreen({ navigation }) {
  const [hasPermission, setHasPermission] = useState(false);
  const [scannedSession, setScannedSession] = useState(null);
  const [scannedServerUrl, setScannedServerUrl] = useState(null);
  const [displayName, setDisplayName] = useState('');
  const [nameError, setNameError] = useState('');
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState('');
  const nameRef = useRef(null);

  const [focusedElement, setFocusedElement] = useState(null);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      if (Platform.OS === 'android') {
        try {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
            {
              title: 'Camera Permission',
              message: 'OmniCast needs access to your camera to scan QR codes.',
              buttonNeutral: 'Ask Me Later',
              buttonNegative: 'Cancel',
              buttonPositive: 'OK',
            }
          );
          if (granted === PermissionsAndroid.RESULTS.GRANTED && mounted) {
            setHasPermission(true);
          } else if (mounted) {
            navigation.goBack();
          }
        } catch (err) {
          console.warn(err);
          if (mounted) navigation.goBack();
        }
      } else {
        if (mounted) setHasPermission(true);
      }
    })();
    return () => { mounted = false; };
  }, [navigation]);

  const handleBarcode = useCallback((event) => {
    if (scannedSession) return;

    const value = event.nativeEvent?.codeStringValue || '';
    if (!value) return;

    let sessionCode = null;
    let serverUrlFromQr = null;

    // Extract base URL and session code from a receiver link.
    const urlMatch = value.match(/^(https?:\/\/[^\/]+)\/.*[?&]s=([A-Z0-9]{6})/i);
    
    if (urlMatch) {
      serverUrlFromQr = urlMatch[1];
      sessionCode = urlMatch[2].toUpperCase();
    } else {
      // Fallback extractions
      const paramMatch = value.match(/[?&]s=([A-Z0-9]{6})/i);
      if (paramMatch && paramMatch[1]) {
        sessionCode = paramMatch[1].toUpperCase();
      } else if (/^[A-Z0-9]{6}$/i.test(value.trim())) {
        sessionCode = value.trim().toUpperCase();
      }
    }

    if (sessionCode && sessionCode.length === 6) {
      if (serverUrlFromQr) {
        setScannedServerUrl(serverUrlFromQr);
      }
      setScannedSession(sessionCode);
    }
  }, [scannedSession]);

  const handleJoin = async () => {
    const name = displayName.trim();
    if (name.length < 2) {
      setNameError('Name must be at least 2 characters.');
      nameRef.current?.focus();
      return;
    }
    setNameError('');

    setLoading(true);
    setServerError('');

    try {
      const verifiedQrServer = scannedServerUrl
        ? await verifySessionAtServer(scannedServerUrl, scannedSession)
        : null;
      const discovery = verifiedQrServer?.exists
        ? verifiedQrServer
        : await discoverServerForSession(scannedSession);

      if (!discovery?.exists || !discovery.serverUrl) {
        setServerError('Session not found or has ended.');
        setLoading(false);
        return;
      }

      setLoading(false);
      // Close modal by clearing state, but immediately navigate to Watch
      const sid = scannedSession;
      setScannedSession(null); 
      navigation.replace('Watch', {
        sessionId: sid,
        displayName: name,
        serverUrl: discovery.serverUrl,
      });

    } catch (err) {
      setServerError('Cannot reach server. Make sure both devices are on the same Wi-Fi.');
      setLoading(false);
    }
  };

  if (!hasPermission) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: C.text }}>Requesting camera permission...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Camera
        style={styles.camera}
        cameraType={CameraType.Back}
        scanBarcode={true}
        onReadCode={handleBarcode}
        focusMode="on"
      />

      {/* Custom full-screen scan overlay */}
      <View style={styles.overlayContainer}>
        <View style={styles.overlayTop} />
        <View style={styles.overlayMiddle}>
          <View style={styles.overlaySide} />
          <View style={styles.scanFrame}>
            <View style={[styles.corner, styles.tl]} />
            <View style={[styles.corner, styles.tr]} />
            <View style={[styles.corner, styles.bl]} />
            <View style={[styles.corner, styles.br]} />
          </View>
          <View style={styles.overlaySide} />
        </View>
        <View style={styles.overlayBottom} />
      </View>

      {/* Header overlay */}
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.backBtn, focusedElement === 'back' && styles.focusedElement]}
          onPress={() => navigation.goBack()}
          onFocus={() => setFocusedElement('back')}
          onBlur={() => setFocusedElement(null)}
        >
          <Text style={styles.backBtnText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Scan QR Code</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Bottom instruction */}
      <View style={styles.footer}>
        <Text style={styles.instruction}>
          Point your camera at the QR code shown on the host's screen
        </Text>
      </View>

      {/* Name Dialog Modal */}
      <Modal
        visible={!!scannedSession}
        transparent={true}
        animationType="fade"
        onRequestClose={() => { if(!loading) setScannedSession(null); }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Join Session</Text>
              <TouchableOpacity
                onPress={() => setScannedSession(null)}
                disabled={loading}
                style={[focusedElement === 'close' && styles.focusedElement, {borderRadius: 4}]}
                onFocus={() => setFocusedElement('close')}
                onBlur={() => setFocusedElement(null)}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            
            <View style={styles.sessionChip}>
              <Text style={styles.sessionChipText}>CODE: {scannedSession}</Text>
            </View>

            <Text style={styles.label}>YOUR NAME</Text>
            <TextInput
              ref={nameRef}
              style={[styles.input, focusedElement === 'name' && styles.focusedElement]}
              value={displayName}
              onChangeText={(t) => { setDisplayName(t); if (t.trim().length >= 2) setNameError(''); }}
              placeholder="Enter your name"
              placeholderTextColor={C.text3}
              maxLength={30}
              autoFocus
              returnKeyType="join"
              onSubmitEditing={handleJoin}
              editable={!loading}
              onFocus={() => setFocusedElement('name')}
              onBlur={() => setFocusedElement(null)}
            />
            {nameError ? <Text style={styles.fieldError}>{nameError}</Text> : null}
            {serverError ? <Text style={styles.fieldError}>{serverError}</Text> : null}

            <TouchableOpacity
              style={[styles.joinBtn, loading && styles.joinBtnDisabled, focusedElement === 'join' && styles.focusedElement]}
              onPress={handleJoin}
              disabled={loading}
              activeOpacity={0.7}
              onFocus={() => setFocusedElement('join')}
              onBlur={() => setFocusedElement(null)}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.joinBtnText}>Join Session</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  camera: { flex: 1 },
  header: {
    position: 'absolute', top: 0, left: 0, right: 0,
    paddingTop: Platform.OS === 'android' ? 16 : 48,
    paddingHorizontal: 16, paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center', justifyContent: 'center',
  },
  backBtnText: { color: C.text, fontSize: 20, fontWeight: '600' },
  headerTitle: { color: C.text, fontSize: 16, fontWeight: '600' },
  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: 24, paddingVertical: 32,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
  },
  instruction: {
    color: C.text2, fontSize: 14, textAlign: 'center', lineHeight: 20,
  },
  
  // Custom Scan Overlay
  overlayContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  overlayTop: { flex: 1, width: '100%', backgroundColor: 'rgba(0,0,0,0.65)' },
  overlayMiddle: { flexDirection: 'row', width: '100%', height: 260 },
  overlaySide: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)' },
  scanFrame: { width: 260, height: 260, backgroundColor: 'transparent', position: 'relative' },
  overlayBottom: { flex: 1, width: '100%', backgroundColor: 'rgba(0,0,0,0.65)' },
  corner: { position: 'absolute', width: 30, height: 30, borderColor: C.accent },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 },

  // Modal styles
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center', padding: 24,
  },
  modalContent: {
    backgroundColor: C.surface, borderRadius: 16, padding: 24,
    borderWidth: 1, borderColor: C.border,
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  modalCloseText: { color: C.text2, fontSize: 20, fontWeight: '600', padding: 4 },
  sessionChip: {
    backgroundColor: 'rgba(59,130,246,0.1)', alignSelf: 'flex-start',
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, marginBottom: 20,
  },
  sessionChipText: { color: C.accent, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  label: { color: C.text3, fontSize: 11, fontWeight: '600', letterSpacing: 1, marginBottom: 8 },
  input: {
    backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 10,
    padding: 14, fontSize: 16, color: C.text,
  },
  fieldError: { color: C.red, fontSize: 12, marginTop: 8 },
  joinBtn: {
    backgroundColor: C.accent, borderRadius: 10, padding: 16,
    alignItems: 'center', marginTop: 24,
  },
  joinBtnDisabled: { opacity: 0.5 },
  joinBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  focusedElement: {
    borderColor: '#fff',
    borderWidth: 2,
    shadowColor: '#fff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 5,
  },
});
