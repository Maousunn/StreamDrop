import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

/**
 * QualityBadge — Live quality indicator
 * Flat design, no gradients or emojis.
 */

const C = {
  green: '#22C55E',
  greenBg: 'rgba(34,197,94,0.12)',
  amber: '#F59E0B',
  amberBg: 'rgba(245,158,11,0.12)',
  red: '#EF4444',
  redBg: 'rgba(239,68,68,0.12)',
};

export default function QualityBadge({ quality }) {
  const { resolution = '1080p', fps = 60, layer = 2 } = quality || {};

  let bgColor, textColor;
  if (layer >= 2) {
    bgColor = C.greenBg;
    textColor = C.green;
  } else if (layer === 1) {
    bgColor = C.amberBg;
    textColor = C.amber;
  } else {
    bgColor = C.redBg;
    textColor = C.red;
  }

  return (
    <View style={[styles.badge, { backgroundColor: bgColor }]}>
      <View style={[styles.dot, { backgroundColor: textColor }]} />
      <Text style={[styles.text, { color: textColor }]}>
        {resolution} {fps}fps
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  text: {
    fontSize: 10,
    fontWeight: '600',
    fontFamily: 'monospace',
  },
});
