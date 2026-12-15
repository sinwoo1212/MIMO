import { StyleSheet, View } from 'react-native';
import { Avatar } from '../friends/components';
import type { Chat } from './types';

export function ChatAvatar({ chat }: { chat: Chat }) {
  if (chat.kind !== 'group') return <View style={s.stack}><Avatar profile={chat.peer} size={44} /></View>;
  return <View style={s.stack} accessible={false}>
    {chat.participants.slice(0, 2).map((profile, index) => <View key={profile.id} style={index === 1 ? s.front : s.back}>
      <Avatar profile={profile} size={28} />
    </View>)}
  </View>;
}

const s = StyleSheet.create({
  stack: { width: 49, height: 44, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: 2, top: 0 },
  front: { position: 'absolute', right: 0, bottom: 0, borderRadius: 16, borderColor: '#fff', borderWidth: 1 },
});
