/**
 * tvNavigation — Focus management utilities for Android TV remote
 * Handles explicit focus ordering and D-pad directional navigation.
 */

import { findNodeHandle, UIManager, Platform } from 'react-native';

/**
 * Set explicit focus order between elements
 * @param {React.RefObject} currentRef - Current element ref
 * @param {object} neighbors - { up, down, left, right } refs
 */
export function setFocusNeighbors(currentRef, neighbors = {}) {
  if (Platform.OS !== 'android') return;

  const nodeHandle = findNodeHandle(currentRef.current);
  if (!nodeHandle) return;

  const directions = {};
  if (neighbors.up) directions.nextFocusUp = findNodeHandle(neighbors.up.current);
  if (neighbors.down) directions.nextFocusDown = findNodeHandle(neighbors.down.current);
  if (neighbors.left) directions.nextFocusLeft = findNodeHandle(neighbors.left.current);
  if (neighbors.right) directions.nextFocusRight = findNodeHandle(neighbors.right.current);

  try {
    UIManager.updateView(nodeHandle, 'RCTView', directions);
  } catch (e) {
    // Silently fail on non-TV platforms
  }
}

/**
 * Request focus on a specific element
 * @param {React.RefObject} ref
 */
export function requestFocus(ref) {
  if (Platform.OS !== 'android' || !ref?.current) return;
  const nodeHandle = findNodeHandle(ref.current);
  if (nodeHandle) {
    try {
      UIManager.dispatchViewManagerCommand(
        nodeHandle,
        UIManager.getViewManagerConfig('RCTView').Commands?.requestFocus || 0,
        []
      );
    } catch (e) {
      // Focus request not supported
    }
  }
}

/**
 * Check if running on Android TV
 * @returns {boolean}
 */
export function isAndroidTV() {
  if (Platform.OS !== 'android') return false;
  // Check for TV-specific features via user agent or Platform.isTV
  return Platform.isTV || false;
}

export default { setFocusNeighbors, requestFocus, isAndroidTV };
