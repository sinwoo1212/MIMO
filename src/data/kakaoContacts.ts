import type { FriendProfile } from '../friends/types.ts';
import type { SavedLink } from './model.ts';

export type KakaoFriend = Pick<FriendProfile, 'id' | 'name' | 'avatarUrl'> & { uuid: string };
export type KakaoContact = Pick<KakaoFriend, 'id' | 'name' | 'avatarUrl'> & {
  connectedAt: string;
  sent: SavedLink[];
};

export function connectKakaoFriend(contacts: KakaoContact[], friend: KakaoFriend, now: string): KakaoContact[] {
  const existing = contacts.find(contact => contact.id === friend.id);
  const profile = { id: friend.id, name: friend.name, avatarUrl: friend.avatarUrl };
  if (existing) return contacts.map(contact => contact === existing ? { ...existing, ...profile } : contact);
  return [...contacts, { ...profile, connectedAt: now, sent: [] }];
}

export function searchKakaoContacts(contacts: KakaoContact[], query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return contacts.filter(contact => {
    const matches = (fields: (string | undefined)[]) => {
      const text = fields.join(' ').toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    };
    return matches([contact.name, '카카오톡']) || contact.sent.some(item =>
      matches([contact.name, '카카오톡', item.title, item.note, item.url, item.source]));
  });
}
