import React, { useState, useCallback, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Platform, KeyboardAvoidingView, ScrollView,
} from 'react-native';
import { discoverServerForSession } from '../utils/serverDiscovery';

// Design tokens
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

export default function JoinScreen({ navigation, route }) {
  const prefilledId = route?.params?.s || '';
  const [sessionId, setSessionId] = useState(prefilledId);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const [discoveryStatus, setDiscoveryStatus] = useState('');
  const nameRef = useRef(null);

  // Focus states for TV navigation
  const [focusedInput, setFocusedInput] = useState(null);
  const [focusedButton, setFocusedButton] = useState(null);

  const validate = () => {
    const sid = sessionId.trim().toUpperCase();
    const name = displayName.trim();

    if (sid.length !== 6) {
      setError('Please enter a 6-character session code.');
      return false;
    }
    if (!name) {
      setNameError('Please enter your name.');
      nameRef.current?.focus();
      return false;
    }
    if (name.length < 2) {
      setNameError('Name must be at least 2 characters.');
      nameRef.current?.focus();
      return false;
    }
    setError('');
    setNameError('');
    return true;
  };

  const handleJoin = useCallback(async () => {
    if (!validate()) return;

    const sid = sessionId.trim().toUpperCase();
    const name = displayName.trim();

    setLoading(true);
    setError('');
    setDiscoveryStatus('Looking for OmniCast on this Wi-Fi...');

    try {
      const discovery = await discoverServerForSession(sid, {
        onProgress: ({ scanned, total }) => {
          if (total) setDiscoveryStatus(`Scanning local network (${scanned}/${total})...`);
        },
      });

      if (!discovery.exists || !discovery.serverUrl) {
        setError(discovery.reachableServerUrl
          ? 'OmniCast was found, but this session code is not active.'
          : 'Cannot find OmniCast on this Wi-Fi. Make sure both devices are on the same network.');
        setLoading(false);
        setDiscoveryStatus('');
        return;
      }

      navigation.navigate('Watch', {
        sessionId: sid,
        displayName: name,
        serverUrl: discovery.serverUrl,
      });
    } catch (err) {
      setError('Cannot find OmniCast on this Wi-Fi. Make sure both devices are on the same network.');
    } finally {
      setLoading(false);
      setDiscoveryStatus('');
    }
  }, [sessionId, displayName, navigation]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      {/* Logo */}
      <View style={styles.header}>
        <View style={styles.logoMark}>
          <Text style={styles.logoMarkText}>S</Text>
        </View>
        <Text style={styles.logoText}>OmniCast</Text>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>Join a Stream</Text>
        <Text style={styles.subtitle}>Enter the session code to start watching.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>SESSION CODE</Text>
          <TextInput
            style={[
              styles.input,
              styles.inputMono,
              focusedInput === 'session' && styles.focusedElement
            ]}
            value={sessionId}
            onChangeText={(t) => { setSessionId(t.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(''); }}
            placeholder="XK29QT"
            placeholderTextColor={C.text3}
            maxLength={6}
            autoCapitalize="characters"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={() => nameRef.current?.focus()}
            onFocus={() => setFocusedInput('session')}
            onBlur={() => setFocusedInput(null)}
          />

          <Text style={[styles.label, { marginTop: 16 }]}>YOUR NAME</Text>
          <TextInput
            ref={nameRef}
            style={[
              styles.input,
              focusedInput === 'name' && styles.focusedElement
            ]}
            value={displayName}
            onChangeText={(t) => { setDisplayName(t); if (t.trim().length >= 2) setNameError(''); }}
            placeholder="Enter your name"
            placeholderTextColor={C.text3}
            maxLength={30}
            returnKeyType="join"
            onSubmitEditing={handleJoin}
            onFocus={() => setFocusedInput('name')}
            onBlur={() => setFocusedInput(null)}
          />
          {nameError ? <Text style={styles.fieldError}>{nameError}</Text> : null}
          <Text style={styles.discoveryHint}>
            The app will find the OmniCast server automatically on this Wi-Fi.
          </Text>

          <TouchableOpacity
            style={[
              styles.button,
              loading && styles.buttonDisabled,
              focusedButton === 'join' && styles.focusedElement
            ]}
            onPress={handleJoin}
            disabled={loading}
            activeOpacity={0.7}
            onFocus={() => setFocusedButton('join')}
            onBlur={() => setFocusedButton(null)}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Join Session</Text>
            )}
          </TouchableOpacity>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          <TouchableOpacity
            style={[
              styles.qrButton,
              focusedButton === 'qr' && styles.focusedElement
            ]}
            onPress={() => navigation.navigate('QRScan')}
            activeOpacity={0.7}
            onFocus={() => setFocusedButton('qr')}
            onBlur={() => setFocusedButton(null)}
          >
            <Text style={styles.qrButtonText}>Scan QR Code</Text>
          </TouchableOpacity>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {discoveryStatus ? <Text style={styles.discoveryStatus}>{discoveryStatus}</Text> : null}
        </View>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  scrollContent: { flexGrow: 1, padding: 24 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingTop: Platform.OS === 'android' ? 16 : 48, marginBottom: 32,
  },
  logoMark: {
    width: 36, height: 36, backgroundColor: C.accent, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  logoMarkText: { color: '#fff', fontWeight: '800', fontSize: 18 },
  logoText: { fontSize: 20, fontWeight: '700', color: C.text },
  content: { flex: 1, justifyContent: 'center' },
  title: {
    fontSize: 28, fontWeight: '700', color: C.text, marginBottom: 8,
    textAlign: 'center', letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15, color: C.text2, textAlign: 'center', marginBottom: 20, lineHeight: 22,
  },
  discoveryHint: {
    color: C.text3, fontSize: 12, lineHeight: 18, marginTop: 14, textAlign: 'center',
  },
  discoveryStatus: {
    color: C.text2, fontSize: 12, marginTop: 8, textAlign: 'center',
  },
  card: {
    backgroundColor: C.surface, borderRadius: 14, borderWidth: 1,
    borderColor: C.border, padding: 24,
  },
  label: {
    fontSize: 11, fontWeight: '600', color: C.text3, marginBottom: 6, letterSpacing: 1,
  },
  input: {
    backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 10,
    padding: 14, fontSize: 16, color: C.text,
  },
  inputMono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 22, letterSpacing: 6, textAlign: 'center', textTransform: 'uppercase',
  },
  button: {
    backgroundColor: C.accent, borderRadius: 10, padding: 16,
    alignItems: 'center', marginTop: 20,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  error: { color: C.red, fontSize: 13, marginTop: 12, textAlign: 'center' },
  fieldError: { color: C.red, fontSize: 12, marginTop: 4 },
  divider: {
    flexDirection: 'row', alignItems: 'center', marginTop: 16, gap: 10,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.border },
  dividerText: { color: C.text3, fontSize: 12 },
  qrButton: {
    backgroundColor: C.surface, borderRadius: 10, padding: 14,
    alignItems: 'center', borderWidth: 1, borderColor: C.border,
  },
  qrButtonText: { color: C.text2, fontSize: 14, fontWeight: '500' },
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
