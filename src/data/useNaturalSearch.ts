import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../auth/supabaseClient';
import type { NaturalSearchState } from '../memory/NaturalSearchResults';
import { dayInZone } from './calendarDay';
import { evidenceDayContext, searchTimeZone, validateSearchPlan, type NaturalSearchResponse, type SearchContext, type SearchSelection } from './naturalSearch';

async function searchErrorMessage(error: unknown) {
  if (error instanceof FunctionsHttpError) {
    const response: Response = error.context;
    const detail = await response.json().catch(() => null) as { code?: string } | null;
    if (detail?.code === 'gemini_missing_key') return '검색 서버에 GEMINI_API_KEY가 설정되어 있지 않아요.';
    if (detail?.code === 'gemini_missing_model') return '검색 서버에 GEMINI_SEARCH_MODEL이 설정되어 있지 않아요.';
    if (detail?.code === 'gemini_invalid_model') return '검색 서버의 Gemini 모델 ID 형식이 올바르지 않아요.';
    if (detail?.code === 'gemini_model_unavailable') return '현재 Gemini API에서 설정된 모델을 찾을 수 없어요.';
    if (detail?.code === 'gemini_key_rejected') return 'Google이 Gemini API 키를 거절했어요. 키가 유효한지 확인해 주세요.';
    if (detail?.code === 'gemini_access_denied') return 'Google이 Gemini API 접근을 거절했어요. 키 제한과 프로젝트 권한을 확인해 주세요.';
    if (detail?.code === 'gemini_quota' || response.status === 429) return 'AI 검색 요청 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.';
    if (detail?.code === 'gemini_config' || detail?.code === 'config') return 'AI 검색 서버의 모델 또는 API 키 설정을 확인해야 해요.';
    if (detail?.code === 'records') return '질문은 분석했지만 검색 서버에서 기록을 불러오지 못했어요.';
    if (detail?.code === 'interpretation') return 'AI가 질문 분석을 완료하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    if (response.status === 404) return 'AI 검색 함수가 서버에 배포되지 않았어요.';
    if (response.status === 401 || response.status === 403) return '로그인 상태를 확인한 뒤 다시 검색해 주세요.';
  }
  return 'AI 검색 서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
}

export function useNaturalSearch() {
  const request = useRef<AbortController>(undefined);
  const previous = useRef<SearchContext>(undefined);
  const sentContext = useRef<SearchContext>(undefined);
  const offset = useRef(0);
  const [state, setState] = useState<NaturalSearchState>();
  const reset = useCallback((clearHistory = false) => {
    request.current?.abort(); request.current = undefined; offset.current = 0;
    if (clearHistory) previous.current = undefined;
    setState(undefined);
  }, []);
  useFocusEffect(useCallback(() => () => {
    if (request.current) reset();
  }, [reset]));

  async function run(question: string, friendId?: string, selection?: SearchSelection, selected?: SearchContext, more = false) {
    const text = question.trim();
    if (!text || text.length > 500 || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const zone = searchTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const current = more && state?.kind === 'results' ? state : undefined;
    const pageOffset = current ? offset.current + 24 : 0;
    const dateContext = current ? sentContext.current : selected ?? previous.current;
    setState({ kind: 'loading' });
    try {
      if (!supabase) throw new Error('Search unavailable');
      const { data, error } = await supabase.functions.invoke<NaturalSearchResponse>('search-memories', {
        body: { question: text, zone, friendId, selection, dateContext, pageOffset }, signal: controller.signal,
      });
      if (error || !data) throw error ?? new Error('Empty search response');
      if (controller.signal.aborted) return;
      if (data.kind === 'results') {
        if (!validateSearchPlan(data.plan)) {
          setState({ kind: 'error', message: 'AI 검색 서버를 새 버전으로 업데이트해야 해요.' });
          return;
        }
        offset.current = pageOffset;
        sentContext.current = dateContext;
        const { from, until } = data.range;
        if (from && until) previous.current = { from, until, source: 'previous' };
        else {
          const days = new Set(data.evidence.map(row => row.visit_date ?? dayInZone(zone, new Date(row.created_at))));
          const [day] = days;
          if (day && days.size === 1) previous.current = evidenceDayContext(day, 'previous');
          else if (!more) previous.current = undefined;
        }
        if (current && data.plan.intent === current.plan.intent && from === current.range.from && until === current.range.until) {
          const key = (row: (typeof data.evidence)[number]) => JSON.stringify([row.kind, row.id, row.source_url]);
          const seen = new Set(current.evidence.map(key));
          data.evidence = [...current.evidence, ...data.evidence.filter(row => !seen.has(key(row)))];
        }
      }
      setState(data);
    } catch (error) {
      const message = await searchErrorMessage(error);
      if (!controller.signal.aborted) setState({ kind: 'error', message });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }
  return { state, run, reset };
}
