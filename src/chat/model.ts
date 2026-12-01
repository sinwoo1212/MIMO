import type { Chat, Message } from './types.ts';

export function directChat(chats: Chat[], peerId?: string) {
  return chats.find(chat => chat.kind !== 'group' && chat.peer.id === peerId);
}

export function chatParticipant(chat: Chat | undefined, userId: string) {
  return chat?.kind === 'group' ? chat.participants.find(person => person.id === userId) : chat?.peer;
}

export function chatTitle(chat: Chat): string {
  return chat.kind === 'group'
    ? chat.participants.map(profile => profile.name).join(', ') || '그룹 채팅'
    : chat.peer.name;
}

export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const rows = new Map(current.map(message => [message.seq, message]));
  for (const message of incoming) rows.set(message.seq, message);
  return [...rows.values()].sort((a, b) => b.seq - a.seq);
}
export function messageTime(value: string): string {
  return new Date(value).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
}
export function messageDay(value: string): string {
  return new Date(value).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
}
export function newClientId(): string {
  // Identity only, never an authorization token. Retained unchanged on retry.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
