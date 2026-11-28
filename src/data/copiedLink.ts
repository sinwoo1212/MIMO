import { NativeModules, Platform } from 'react-native';

type CopiedLinkModule = {
  isEnabled(): Promise<boolean>;
  openSettings(): Promise<void>;
  takeCopiedText(): Promise<string | null>;
};

export const copiedLink = Platform.OS === 'android'
  ? NativeModules.MimoCopiedLink as CopiedLinkModule | undefined
  : undefined;
