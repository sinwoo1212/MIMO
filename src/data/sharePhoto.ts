import { File, Paths, Directory } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo';
import { NativeModules, Platform } from 'react-native';

export const photoBucket = 'mimo-chat-photos';
export const photoLimit = 15 * 1024 * 1024;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'] as const;
export type PhotoMime = typeof imageTypes[number];
export type SharePhoto = { uri: string; mime: PhotoMime };
export type NativeShare = { id: string; texts?: string[]; title?: string; imageUri?: string; photoError?: boolean };

type Picker = { pick(): Promise<string | null> };
export const androidShare = Platform.OS === 'android' ? NativeModules.MimoShareFiles as (Picker & {
  peek(): Promise<NativeShare | null>;
  acknowledge(id: string): Promise<void>;
}) | undefined : undefined;

export async function pickPhoto(): Promise<SharePhoto | null> {
  if (Platform.OS === 'web') {
    const file = await new Promise<globalThis.File | null>(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.oncancel = () => resolve(null);
      input.click();
    });
    if (!file) return null;
    if (file.size > photoLimit) throw new Error('15MB 이하의 사진을 선택해 주세요.');
    const uri = URL.createObjectURL(file);
    try { return await inspectPhoto(uri); }
    catch (error) { URL.revokeObjectURL(uri); throw error; }
  }
  const picker = androidShare ?? requireOptionalNativeModule<Picker>('MimoPhotoPicker');
  if (!picker) throw new Error('사진을 선택하려면 앱을 최신 버전으로 설치해 주세요.');
  const uri = await picker.pick();
  if (!uri) return null;
  try { return await inspectPhoto(uri); }
  catch (error) { discardPhoto(uri); throw error; }
}

function photoMime(bytes: Uint8Array): PhotoMime | undefined {
  const at = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes[0] === 137 && at(1, 8) === 'PNG\r\n\x1a\n') return 'image/png';
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(at(0, 6))) return 'image/gif';
  if (at(4, 8) === 'ftyp') {
    if (['heic', 'heix', 'hevc', 'hevx'].includes(at(8, 12))) return 'image/heic';
    if (['mif1', 'msf1'].includes(at(8, 12))) return 'image/heif';
  }
}

export async function inspectPhoto(uri: string): Promise<SharePhoto> {
  let size: number;
  let head: Uint8Array;
  try {
    if (Platform.OS === 'web') {
      const file = await (await fetch(uri)).blob();
      size = file.size;
      head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    } else {
      const file = new File(uri);
      size = file.size;
      const handle = file.open();
      try { head = handle.readBytes(Math.min(size, 32)); } finally { handle.close(); }
    }
  } catch {
    throw new Error('사진을 읽지 못했어요. 앨범에서 다시 선택해 주세요.');
  }
  if (size > photoLimit) throw new Error('15MB 이하의 사진을 선택해 주세요.');
  const mime = photoMime(head);
  if (!mime || !size) throw new Error('지원하는 사진 형식으로 다시 선택해 주세요.');
  return { uri, mime };
}

export async function importSharedPhoto(uri: string, id: string) {
  const directory = new Directory(Paths.cache, 'mimo-share');
  directory.create({ idempotent: true, intermediates: true });
  const target = new File(directory, id);
  try {
    if (!target.exists) {
      const source = new File(uri);
      if (source.size > photoLimit) throw new Error('15MB 이하의 사진을 선택해 주세요.');
      source.copy(target);
    }
    return await inspectPhoto(target.uri);
  } catch (error) {
    if (target.exists) target.delete();
    throw error;
  }
}

export async function photoBytes(photo: SharePhoto) {
  const buffer = Platform.OS === 'web'
    ? await (await fetch(photo.uri)).arrayBuffer()
    : await new File(photo.uri).arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > photoLimit) throw new Error('사진 크기를 확인해 주세요.');
  return buffer;
}

export function discardPhoto(uri: string) {
  try {
    if (Platform.OS === 'web') URL.revokeObjectURL(uri);
    else {
      const file = new File(uri);
      if (file.exists) file.delete();
    }
  } catch { /* The OS may have evicted its cache. */ }
}

export function isPhotoMime(value: unknown): value is PhotoMime {
  return imageTypes.some(mime => mime === value);
}

const incomingPhotos = new Map<string, SharePhoto>();

export function stageIncomingPhoto(id: string, photo: SharePhoto) {
  incomingPhotos.set(id, photo);
}

export function incomingPhoto(id: string) {
  return incomingPhotos.get(id);
}

export function forgetIncomingPhoto(id: string) {
  incomingPhotos.delete(id);
}
