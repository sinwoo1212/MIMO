import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Screen, EmptyState, AppText, Touch } from "../src/components/ui";
import { useFriends } from "../src/friends/FriendProvider";
import { Avatar, SocialStatus } from "../src/friends/components";
import { useSocialFocus } from "../src/friends/useSocialFocus";
import type { FriendNotice } from "../src/friends/types";
import { colors } from "../src/theme";

function RequestCard({ notice }: { notice: FriendNotice }) {
  const { acceptRequest, refresh } = useFriends();
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function accept() {
    if (locked.current || notice.status !== "pending") return;
    locked.current = true;
    setAccepting(true);
    setError("");
    try {
      await acceptRequest(notice.id);
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "친구 요청을 수락하지 못했어요.",
        );
        void refresh();
      }
    } finally {
      locked.current = false;
      if (mounted.current) setAccepting(false);
    }
  }
  const date = new Date(notice.createdAt);
  const time = Number.isFinite(date.getTime())
    ? date.toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Avatar profile={notice.sender} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText weight="semibold" numberOfLines={1}>
            {notice.sender.name}
          </AppText>
          <AppText style={s.detail} numberOfLines={1}>
            {notice.sender.username}
          </AppText>
          <AppText style={s.time}>{time}</AppText>
        </View>
      </View>
      <AppText>
        {notice.status === "accepted"
          ? "친구 요청을 수락했어요. 이제 서로 친구예요."
          : "친구 요청이 왔어요."}
      </AppText>
      {notice.status === "accepted" ? (
        <View style={s.accepted}>
          <AppText weight="semibold" accessibilityLiveRegion="polite">
            수락 완료
          </AppText>
        </View>
      ) : (
        <Touch
          accessibilityLabel={`${notice.sender.name}의 친구 요청 수락`}
          accessibilityState={{ disabled: accepting }}
          disabled={accepting}
          style={s.accept}
          onPress={() => void accept()}
        >
          <AppText weight="semibold" style={{ color: colors.surface }}>
            {accepting ? "수락하는 중…" : error ? "다시 수락하기" : "수락"}
          </AppText>
        </Touch>
      )}
      {!!error && (
        <AppText accessibilityRole="alert" style={s.error}>
          {error}
        </AppText>
      )}
    </View>
  );
}

export default function NotificationsScreen() {
  const social = useFriends();
  useSocialFocus();
  return (
    <Screen title="알림" back detail>
      <SocialStatus
        ready={social.ready}
        refreshing={social.refreshing}
        error={social.error}
        retry={() => void social.refresh()}
      />
      {social.ready && !social.error && social.notices.length === 0 && (
        <EmptyState large title="아직 새로운 알림이 없어요." />
      )}
      {social.notices.map((notice) => (
        <RequestCard key={notice.id} notice={notice} />
      ))}
    </Screen>
  );
}
const s = StyleSheet.create({
  card: {
    padding: 20,
    gap: 14,
    borderRadius: 24,
    backgroundColor: colors.surface,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  detail: { fontSize: 12, lineHeight: 17, color: colors.muted },
  time: { fontSize: 11, lineHeight: 16, color: colors.muted },
  accept: { backgroundColor: colors.text, minHeight: 44, borderRadius: 14 },
  accepted: {
    backgroundColor: colors.background,
    minHeight: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  error: { fontSize: 12, color: colors.error },
});
