import { createContext, useContext, useRef, useState, type PropsWithChildren } from 'react';
import { newClientId } from '../chat/model';
import type { MemoryCardGroup } from '../data/memoryCards';
import type { Memory } from '../data/memorySearch';
import type { FriendProfile } from '../friends/types';
import { toggleHour } from './scheduleModel';

export type MemorySelection = { memory: Memory; peer?: FriendProfile; roomId?: string; previousScheduleId?: string; scheduleTimeZone?: string };
type Draft = { selection: MemorySelection; date?: string; hoursByDay: Record<string, number[]> };
type OpenCard = { userId: string; group: MemoryCardGroup };
type Flow = {
  selection?: MemorySelection;
  select(selection: MemorySelection): void;
  openedCard?: OpenCard;
  setOpenedCard(card: OpenCard): void;
  draft?: Draft;
  begin(selection: MemorySelection, date?: string): void;
  selectDate(date: string): void;
  selectHour(date: string, hour: number): void;
  proposalIdFor(roomId: string, date: string): string;
};
const Context = createContext<Flow | null>(null);

export function MemoryFlowProvider({ children }: PropsWithChildren) {
  const [selection, select] = useState<MemorySelection>();
  const [openedCard, setOpenedCard] = useState<OpenCard>();
  const [draft, setDraft] = useState<Draft>();
  const proposalIds = useRef(new Map<string, string>());
  return <Context.Provider value={{
    selection, select, openedCard, setOpenedCard, draft,
    begin: (target, date) => {
      proposalIds.current.clear();
      setDraft({ selection: target, date, hoursByDay: {} });
    },
    selectDate: date => setDraft(current => current && { ...current, date }),
    selectHour: (date, hour) => setDraft(current => current && ({
      ...current, hoursByDay: { ...current.hoursByDay, [date]: toggleHour(current.hoursByDay[date] ?? [], hour) },
    })),
    proposalIdFor: (roomId, date) => {
      const key = roomId + ':' + date;
      const existing = proposalIds.current.get(key);
      if (existing) return existing;
      const id = newClientId();
      proposalIds.current.set(key, id);
      return id;
    },
  }}>{children}</Context.Provider>;
}

export function useMemoryFlow() {
  const flow = useContext(Context);
  if (!flow) throw new Error('MemoryFlowProvider is required');
  return flow;
}
