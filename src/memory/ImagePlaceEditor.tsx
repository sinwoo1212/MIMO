import { TextInput, View } from 'react-native';
import { AppText, Button } from '../components/ui';
import { emptyPlace, placeLimits, type PlaceFields, type PlaceCandidate } from '../data/imagePlace';

const labels = { name: '장소명', type: '장소 유형', region: '지역', address: '주소' };
type Props = {
  candidates: PlaceCandidate[]; place?: PlaceFields; disabled: boolean; analyzed: boolean;
  onChange(place?: PlaceFields): void; onSelect(candidate: PlaceCandidate): void; onExclude(candidate: PlaceCandidate): void;
};

export function ImagePlaceEditor({ candidates, place, disabled, analyzed, onChange, onSelect, onExclude }: Props) {
  return <View style={{ gap: 12 }}>
    <AppText weight="bold">AI가 찾은 장소</AppText>
    {analyzed && !candidates.length && <AppText>표시할 장소 후보가 없어요. 장소 없이 저장하거나 직접 입력할 수 있어요.</AppText>}
    {candidates.map((p, i) => <View key={JSON.stringify([p.name, p.region, p.address])} style={{ backgroundColor: 'white', padding: 14, gap: 8 }}>
      <AppText weight="semibold">{p.name || p.region || p.address}</AppText>
      {!!p.type && <AppText>추천 유형 · {p.type}</AppText>}
      {!!(p.region || p.address) && <AppText>{[p.region, p.address].filter(Boolean).join(' · ')}</AppText>}
      <AppText>이미지 문구 · “{p.evidence}”</AppText>
      <AppText>{p.confidence === 'clear' ? '문구가 선명해요. 장소를 확인해 주세요.' : '여러 뜻으로 읽힐 수 있어요. 원본을 확인해 주세요.'}</AppText>
      <Button secondary disabled={disabled} title={`${i + 1}번 장소 선택`} onPress={() => onSelect(p)} />
      <Button secondary disabled={disabled} title="후보 제외" onPress={() => onExclude(p)} />
    </View>)}
    {place ? <>
      <AppText weight="semibold">기억에 저장할 장소</AppText>
      {(Object.keys(labels) as (keyof PlaceFields)[]).map(key => <TextInput key={key} accessibilityLabel={labels[key]}
        placeholder={labels[key]} value={place[key]} editable={!disabled} maxLength={placeLimits[key]}
        style={{ backgroundColor: 'white', padding: 14 }} onChangeText={v => onChange({ ...place, [key]: v })} />)}
      <Button secondary disabled={disabled} title="장소 선택 해제" onPress={() => onChange(undefined)} />
    </> : <Button secondary disabled={disabled} title="장소 직접 입력" onPress={() => onChange({ ...emptyPlace })} />}
  </View>;
}
