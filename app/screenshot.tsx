import { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ScreenshotDraft } from '../src/memory/ScreenshotDraft';
import { incomingPhoto, forgetIncomingPhoto } from '../src/data/sharePhoto';

export default function ScreenshotScreen() {
  const { photoRequest } = useLocalSearchParams<{ photoRequest?: string }>();
  const id = typeof photoRequest === 'string' ? photoRequest : undefined;
  const photo = id ? incomingPhoto(id) : undefined;
  useEffect(() => () => { if (id) forgetIncomingPhoto(id); }, [id]);
  return <ScreenshotDraft key={id ?? 'gallery'} incomingUri={photo?.uri} />;
}
