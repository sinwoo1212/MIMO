import { Platform } from 'react-native';
import { isSharingPath } from '../src/data/sharedLink';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  // The app handles this signal after authentication and navigation are ready.
  return Platform.OS === 'android' && isSharingPath(path) ? null : path;
}
