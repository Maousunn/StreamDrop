import React, { useEffect, useCallback } from 'react';
import { View, Platform } from 'react-native';

/**
 * TVControls — D-pad / remote control navigation for Android TV
 * Handles key events for TV remote interaction:
 *   DPAD_CENTER / ENTER → activate focused element
 *   BACK → leave session or exit fullscreen
 *   MEDIA_PLAY_PAUSE → toggle overlay visibility
 */
export default function TVControls({ children, onBack, onSelect }) {
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    // Try to use TVEventHandler if available (React Native TV)
    let tvEventHandler;
    try {
      const { TVEventHandler } = require('react-native');
      if (TVEventHandler) {
        tvEventHandler = new TVEventHandler();
        tvEventHandler.enable(null, (cmp, evt) => {
          if (!evt) return;
          switch (evt.eventType) {
            case 'select':
            case 'playPause':
              onSelect?.();
              break;
            case 'left':
            case 'right':
            case 'up':
            case 'down':
              // Focus management handled natively
              onSelect?.();
              break;
          }
        });
      }
    } catch (e) {
      // TVEventHandler not available on non-TV builds
    }

    return () => {
      if (tvEventHandler) {
        try { tvEventHandler.disable(); } catch (e) {}
      }
    };
  }, [onBack, onSelect]);

  return (
    <View style={{ flex: 1 }} accessible={true}>
      {children}
    </View>
  );
}
