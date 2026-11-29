import { NativeModules, Platform } from 'react-native';

type CopiedLinkModule = {
  isEnabled(): Promise<boolean>;
  openSettings(): Promise<void>;
  peekCopiedLink?(): Promise<{ id: string; url?: string; title?: string } | null>;
  acknowledgeCopiedLink?(id: string): Promise<boolean>;
};

export const copiedLink = Platform.OS === 'android'
  ? NativeModules.MimoCopiedLink as CopiedLinkModule | undefined
  : undefined;
