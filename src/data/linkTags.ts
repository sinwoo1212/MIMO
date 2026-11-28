export const shareTags = ['사고 싶어', '가고 싶어', '재미있어'] as const;
export type ShareTag = typeof shareTags[number];
export function isShareTag(value: unknown): value is ShareTag {
  return typeof value === 'string' && (shareTags as readonly string[]).includes(value);
}
