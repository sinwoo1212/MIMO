import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../src/auth/AuthProvider';
import { AppText, Loading, Screen, Touch } from '../src/components/ui';
import { defaultNearbyRadius, nearbyPageSize, nearbyRadii, type NearbyRadius } from '../src/data/nearby';
import { NearbyContent } from '../src/memory/NearbyPlaces';
import { useNearbyWishes } from '../src/memory/useNearbyWishes';
import { colors } from '../src/theme';

export default function NearbyScreen() {
  const { session } = useAuth();
  const params = useLocalSearchParams<{ radius?: string }>();
  const initialRadius = nearbyRadii.find(radius => String(radius) === params.radius) ?? defaultNearbyRadius;
  return session ? <AccountNearby key={`${session.userId}:${initialRadius}`} account={session.userId} initialRadius={initialRadius} /> : null;
}

function AccountNearby({ account, initialRadius }: { account: string; initialRadius: NearbyRadius }) {
  const [radius, setRadius] = useState<NearbyRadius>(initialRadius);
  const nearby = useNearbyWishes(account, radius, nearbyPageSize);
  const more = nearby.status === 'ready' && nearby.page && nearby.page.rows.length < nearby.page.total;
  return <Screen title="주변에서 발견한 것들" back detail>
    <View style={s.filters}>{nearbyRadii.map(value => <Touch key={value} accessibilityState={{ selected: value === radius }} onPress={() => setRadius(value)} style={[s.filter, value === radius && s.selected]}>
      <AppText weight="medium" style={{ color: value === radius ? colors.surface : colors.text }}>{value}km</AppText>
    </Touch>)}</View>
    <NearbyContent nearby={nearby} widen={radius < 10 ? () => setRadius(nearbyRadii[nearbyRadii.indexOf(radius) + 1] ?? 10) : undefined} />
    {more && <Touch disabled={nearby.moreLoading} onPress={() => void nearby.loadMore()}>{nearby.moreLoading ? <Loading /> : <AppText weight="semibold">{nearby.moreError ? '다시 시도' : '더 보기'}</AppText>}</Touch>}
  </Screen>;
}

const s = StyleSheet.create({
  filters: { flexDirection: 'row', gap: 8 },
  filter: { flex: 1, minHeight: 40, borderRadius: 14, backgroundColor: colors.surface },
  selected: { backgroundColor: colors.text },
});
