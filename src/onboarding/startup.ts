export function startupPhase({ prepared, appReady, authReady, animationDone, error }: {
  prepared: boolean; appReady: boolean; authReady: boolean; animationDone: boolean; error?: string;
}): 'splash' | 'error' | 'app' {
  if (error) return 'error';
  return prepared && appReady && authReady && animationDone ? 'app' : 'splash';
}
