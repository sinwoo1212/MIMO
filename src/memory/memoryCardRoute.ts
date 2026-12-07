import type { MemoryTarget } from '../data/memoryCards';

export function memoryCardRoute(target: MemoryTarget) {
  const pathname = '/memory' as const;
  if (target.kind === 'attachment') return { pathname, params: { chatRoomId: target.roomId, messageSeq: String(target.seq) } };
  if (target.kind === 'shared') return { pathname, params: { sharedMemoryId: target.id } };
  if (target.kind === 'saved') return { pathname, params: { savedMemoryId: target.id } };
  return { pathname, params: { localMemoryId: target.id } };
}
