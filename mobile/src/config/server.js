export const SERVER_URL = 'http://YOUR_SERVER_IP:3000';

export function isServerConfigured() {
  return !SERVER_URL.includes('YOUR_SERVER_IP');
}
