import React from 'react';
import { View, StyleSheet } from 'react-native';
import { RTCView } from 'react-native-webrtc';

/**
 * VideoPlayer — RTCView wrapper component
 * Provides consistent styling and behavior for WebRTC video display.
 */
export default function VideoPlayer({ streamUrl, style, objectFit = 'contain' }) {
  if (!streamUrl) {
    return <View style={[styles.placeholder, style]} />;
  }

  return (
    <RTCView
      streamURL={streamUrl}
      style={[styles.video, style]}
      objectFit={objectFit}
      mirror={false}
      zOrder={0}
    />
  );
}

const styles = StyleSheet.create({
  video: {
    flex: 1,
    backgroundColor: '#000',
  },
  placeholder: {
    flex: 1,
    backgroundColor: '#000',
  },
});
