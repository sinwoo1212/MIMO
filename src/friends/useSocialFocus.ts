import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { useFriends } from './FriendProvider';

export function useSocialFocus() {
  const { refresh } = useFriends();
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
}
