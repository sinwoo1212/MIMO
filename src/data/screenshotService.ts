import { inspectPhoto, photoBytes } from './sharePhoto';
import { trace, failure } from './mediaDiagnostics';
import { supabase } from '../auth/supabaseClient';
import { screenshotBucket, screenshotPath, parseImageAnalysis } from './screenshot';
import { readPhotoShareSuggestion } from './shareSuggestions';

async function bounded<T>(work: Promise<T>, milliseconds = 60000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('연결 시간이 초과됐어요. 다시 시도해 주세요.')), milliseconds);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function uploadScreenshot(uri: string, owner: string, id: string) {
  if (!supabase) throw new Error('로그인이 필요해요.');
  trace('image.read');
  const photo = await inspectPhoto(uri);
  const path = screenshotPath(owner, id, photo.mime);
  const bytes = await photoBytes(photo);
  if (bytes.byteLength > 10485760) throw new Error('10MB 이하 이미지를 선택해 주세요.');
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== owner) throw new Error('로그인을 다시 확인해 주세요.');
  trace('screenshot.upload');
  const bucket = supabase.storage.from(screenshotBucket);
  const { error } = await bounded(bucket.upload(path, bytes, { contentType: photo.mime, upsert: false }));
  if (error) {
    const problem = failure('screenshot.upload', error);
    if ((await bucket.createSignedUrl(path, 60)).error) throw problem;
  }
  trace('screenshot.upload.ok');
  return path;
}
async function requestAnalysis(path: string, purpose?: 'photo-share') {
  if (!supabase) throw new Error('로그인이 필요해요.');
  trace('analysis.invoke');
  const { data, error } = await supabase.functions.invoke('analyze-screenshot', {
    body: { path, ...(purpose && { purpose }) }, timeout: 60000,
  });
  if (error) {
    const response = error.context;
    const body = await response?.json?.().catch(() => null);
    throw failure('analysis.invoke', {status: response?.status, message: body?.error ?? error.name, code: body?.code});
  }
  return data;
}
export async function analyzeScreenshot(path: string) {
  const result = parseImageAnalysis(await requestAnalysis(path));
  if (!result) throw failure('analysis.invoke', { code: 'invalid_analysis', message: 'AI 분석 응답 형식을 확인해 주세요.' });
  return result;
}
export async function analyzePhotoShare(path: string) {
  const data = await requestAnalysis(path, 'photo-share');
  const text = typeof data?.text === 'string' ? data.text.slice(0, 12000) : '';
  return readPhotoShareSuggestion(data?.share_suggestion, text, data);
}
export async function screenshotImageUrl(path: string) {
  if (!supabase) throw new Error('로그인이 필요해요.');
  const { data, error } = await supabase.storage.from(screenshotBucket).createSignedUrl(path, 300);
  if (error) throw new Error('이미지를 불러오지 못했어요.');
  return data.signedUrl;
}
