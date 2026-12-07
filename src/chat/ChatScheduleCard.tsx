import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import { Avatar } from '../friends/components';
import type { FriendProfile } from '../friends/types';
import { groupScheduleStatus, koreanProposalLabel, proposalLabel, proposalStarts, schedulePhase, shortDateLabel } from '../memory/scheduleModel';
import type { Schedule } from '../memory/scheduleService';
import { colors } from '../theme';

export function ChatScheduleCard({ id, fallback, schedule, userId, mine, peer, time, read, messageVersion, messageStart }: {
  id: string; fallback: string; schedule?: Schedule; userId: string; mine: boolean;
  peer?: FriendProfile; time: string; read: boolean;
  messageVersion?: number | null; messageStart?: number | null;
}) {
  const group = schedule && groupScheduleStatus(schedule, userId);
  const phase = group?.phase ?? (schedule && schedulePhase(schedule, userId));
  const proposed = schedule?.proposed_start;
  const recommended = phase === 'recommend' && schedule
    ? (group?.starts ?? proposalStarts(schedule.organizer_hours, schedule.guest_hours ?? []))[0] : undefined;
  const suggestedTime = recommended != null ? proposalLabel(recommended) : undefined;
  const suggestedOrProposed = proposed != null ? proposalLabel(proposed) : suggestedTime;
  const labels = {
    respond: ['응답 필요', '가능 시간 고르기', '가능한 시간을 골라주세요'],
    waiting: ['응답 대기', '공유한 시간 보기', group?.progress ?? (peer?.name ?? '친구') + '의 가능 시간을 기다리는 중'],
    recommend: ['시간 추천', '공통 시간 확인', '추천 시간 ' + suggestedTime],
    noOverlap: ['공통 시간 없음', '공유한 시간 보기', '공통 가능 시간 없음'],
    accept: ['수락 필요', '제안 확인', suggestedOrProposed],
    proposed: ['수락 대기', '제안한 시간 보기', suggestedOrProposed],
    confirmed: ['일정 확정', '확정 일정 보기', proposed != null ? koreanProposalLabel(proposed) : undefined],
    cancelled: ['일정 취소', '일정 보기', undefined],
  } as const;
  const outdated = messageVersion != null && schedule != null && messageVersion !== schedule.proposal_version;
  const [badge, action, detail] = outdated ? ['이전 제안', '최신 일정 보기', group
    ? (phase === 'cancelled' ? '일정 취소' : suggestedOrProposed ?? group.progress)
    : messageStart != null ? proposalLabel(messageStart) : undefined]
    : phase ? labels[phase] : [undefined, '일정 열기', undefined];
  const primary = !outdated && (phase === 'respond' || phase === 'recommend' || phase === 'accept');
  const confirmed = !outdated && phase === 'confirmed';
  const showHours = !outdated && phase === 'respond';
  return <View style={[s.row, mine && s.sent]}>
    {!mine && peer && <Avatar profile={peer} size={32} />}
    <View style={[s.stack, mine && s.sentStack]}>
      {!mine && peer && <AppText style={s.sender}>{peer.name}</AppText>}
      <View style={s.card}>
        <View style={s.header}>
          <View style={[s.iconTile, confirmed && s.highlight]}>
            <Image source={require('../../assets/figma/schedule-calendar.svg')} style={s.icon} accessible={false} />
          </View>
          <AppText weight="semibold" style={s.kind}>일정 공유</AppText>
          {badge && <View style={[s.badge, (primary || confirmed) && s.highlight]}>
            {confirmed && <View style={s.check}>
              <Image source={require('../../assets/figma/schedule-check.svg')} style={s.checkIcon} accessible={false} />
            </View>}
            <AppText weight="semibold" style={[s.badgeText, !(primary || confirmed) && s.muted]}>{badge}</AppText>
          </View>}
        </View>
        <View style={s.details}>
          <AppText weight="bold" numberOfLines={2} style={s.title}>{schedule?.memory.title || fallback}</AppText>
          {group && <AppText style={s.sender} numberOfLines={1}>{group.name} · {group.participants.length}명</AppText>}
          {schedule && <View style={s.metadata}>
            <AppText weight="semibold" style={s.date}>{shortDateLabel(schedule.visit_date)}</AppText>
            {detail && <AppText style={s.metaText}>·</AppText>}
            {detail && <AppText style={s.metaText}>{detail}</AppText>}
          </View>}
          {group && !outdated && (phase === 'accept' || phase === 'proposed') &&
            <AppText style={s.metaText}>{group.progress}</AppText>}
          {schedule && schedule.time_zone !== Intl.DateTimeFormat().resolvedOptions().timeZone &&
            <AppText style={s.sender}>{schedule.time_zone} 기준</AppText>}
        </View>
        <Touch onPress={() => showHours
          ? router.push({ pathname: '/schedule/hours', params: { proposal: id } })
          : router.push({ pathname: '/schedule/[id]', params: { id } })}
          style={[s.action, primary && s.primary]}>
          <AppText weight="semibold" style={[s.actionText, primary && s.onPrimary]}>{action}</AppText>
        </Touch>
      </View>
      <AppText style={s.time}>{read ? '읽음 · ' : ''}{time}</AppText>
    </View>
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  sent: { justifyContent: 'flex-end' },
  stack: { width: 296, maxWidth: '100%', flexShrink: 1, gap: 4 },
  sentStack: { alignItems: 'flex-end' },
  card: { alignSelf: 'stretch', gap: 9, padding: 12, borderRadius: 20, borderWidth: 1,
    borderColor: '#E8E9ED', backgroundColor: colors.surface },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconTile: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  icon: { width: 20, height: 20 },
  kind: { flex: 1, fontSize: 13, lineHeight: 18 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 20, paddingVertical: 3, paddingHorizontal: 8, backgroundColor: colors.background },
  check: { width: 14, height: 14, alignItems: 'center', justifyContent: 'center' },
  checkIcon: { width: 20, height: 20, transform: [{ scale: 0.7 }] },
  highlight: { backgroundColor: '#EDF8D9' },
  badgeText: { fontSize: 11, lineHeight: 15 },
  muted: { color: '#606573' },
  details: { gap: 4 },
  title: { fontSize: 15, lineHeight: 21 },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 5 },
  date: { fontSize: 12, lineHeight: 16 },
  metaText: { fontSize: 12, lineHeight: 16, color: '#606573' },
  sender: { color: '#606573', fontSize: 11, lineHeight: 15 },
  time: { color: '#606573', fontSize: 10, lineHeight: 14 },
  action: { minHeight: 40, borderRadius: 12, paddingHorizontal: 8, backgroundColor: colors.background },
  primary: { backgroundColor: colors.text },
  actionText: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  onPrimary: { color: colors.surface },
});
