import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { chatService, useChats } from './ChatProvider';
import type { RecentSharedMemory } from './types';

export function useRecentMemories() {
  const { chats } = useChats();
  const [rows, setRows] = useState<RecentSharedMemory[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // ChatProvider replaces the list on realtime, polling and foreground refreshes.
  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    void chatService.recentSharedMemories(request.signal)
      .then(items => {
        if (request.signal.aborted) return;
        setRows(items);
        setError('');
      })
      .catch(() => {
        if (!request.signal.aborted) setError('최근에 오간 링크를 불러오지 못했어요.');
      });
    return () => request.abort();
  }, [chats, attempt]));

  return { rows, error, retry: () => setAttempt(value => value + 1) };
}
