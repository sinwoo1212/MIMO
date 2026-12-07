import { View } from 'react-native';
import { memoryCardPreview, type MemoryCardGroup } from '../data/memoryCards';
import { MemoryResultCard, memoryCardGrid } from './MemoryResultCard';

const cardDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });

export function MemoryCards({ groups, onOpen }: { groups: MemoryCardGroup[]; onOpen(group: MemoryCardGroup): void }) {
  if (!groups.length) return null;
  return <View style={memoryCardGrid}>{groups.map(group => {
    const { memory } = group.primary;
    return <MemoryResultCard key={group.key} title={memory.title} {...memoryCardPreview(group)}
      caption={cardDate.format(new Date(memory.createdAt))} onPress={() => onOpen(group)} />;
  })}</View>;
}
