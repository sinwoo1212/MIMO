import { NativeModules, Platform } from 'react-native';
import type { LinkMetadata } from './linkMetadata';

type OverlayShare = {
  status(): Promise<{ enabled: boolean; granted: boolean }>;
  openSettings(): Promise<void>;
  setEnabled(value: boolean): Promise<void>;
  configure(value: string | null): Promise<void>;
  receipts(userId: string): Promise<string>;
  acknowledge(userId: string, id: string): Promise<void>;
  preview(): Promise<boolean>;
  naverLinkPreview?(url: string): Promise<LinkMetadata | null>;
  linkPreview?(url: string): Promise<LinkMetadata | null>;
};
export const overlayShare = Platform.OS === 'android' ? NativeModules.MimoOverlayShare as OverlayShare | undefined : undefined;
