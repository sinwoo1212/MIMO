import { NativeModules, Platform } from 'react-native';
import type { LinkSuggestionMetadata } from './shareSuggestions';

type OverlayShare = {
  status(): Promise<{ enabled: boolean; granted: boolean }>;
  openSettings(): Promise<void>;
  setEnabled(value: boolean): Promise<void>;
  configure(value: string | null): Promise<void>;
  receipts(userId: string): Promise<string>;
  acknowledge(userId: string, id: string): Promise<void>;
  preview(): Promise<boolean>;
  naverLinkPreview?(url: string): Promise<LinkSuggestionMetadata | null>;
  linkPreview?(url: string): Promise<LinkSuggestionMetadata | null>;
};
export const overlayShare = Platform.OS === 'android' ? NativeModules.MimoOverlayShare as OverlayShare | undefined : undefined;
