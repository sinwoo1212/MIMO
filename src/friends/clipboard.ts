import { Clipboard } from 'react-native';

// Use the clipboard bridge already included in this app's React Native build.
export async function copyText(value: string): Promise<void> {
  Clipboard.setString(value);
}
