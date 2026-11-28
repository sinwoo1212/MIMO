import { Clipboard } from 'react-native';

export function readText(): Promise<string> {
  return Clipboard.getString();
}

// Use the clipboard bridge already included in this app's React Native build.
export async function copyText(value: string): Promise<void> {
  Clipboard.setString(value);
}
