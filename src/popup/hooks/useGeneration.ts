import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AskConfirm } from '@/components/ui/useConfirm';
import { Logger } from '@/services/logging/Logger';
import { ParallelGenerationOrchestrator, ParallelGenerationResult } from '@/services/ParallelGenerationOrchestrator';
import { useStore } from '@/store/useStore';
import { GeneratedTest, RecordingSession, TestFramework } from '@/types';
import { GenerateForm } from '../components/generate/form';
import { confirmGates } from '../components/generate/gates';

const SOURCE = 'useGeneration';

export interface GenerationStatus {
  percent: number;
  stage: string;
  /** Endpoint counts, when the background reports them. */
  current?: number;
  total?: number;
}

export interface GenerationResult {
  code: string;
  framework: TestFramework;
  test?: GeneratedTest;
  bundle?: ParallelGenerationResult;
}

interface PersistedState {
  status: 'generating' | 'complete' | 'cancelled' | 'error';
  sessionId?: string;
  progress?: number;
  stage?: string;
  error?: string;
  result?: GeneratedTest;
}

interface GenerationInput {
  session?: RecordingSession;
  form: GenerateForm;
  excluded: Set<string>;
  askConfirm: AskConfirm;
}

function clearPersisted(): void {
  chrome.runtime.sendMessage({ type: 'CLEAR_GENERATION_STATE' })
    .catch((error: unknown) => Logger.getInstance().warn('Failed to clear generation state', { error }, SOURCE));
}

async function runBundle(session: RecordingSession, form: GenerateForm, excluded: Set<string>, onStatus: (s: GenerationStatus) => void): Promise<GenerationResult> {
  const orchestrator = ParallelGenerationOrchestrator.getInstance();
  const bundle = await orchestrator.generateAll(session, {
    ...form.extras,
    ...form.checks,
    enableAITests: true,
    framework: form.framework,
    maxConcurrency: form.maxConcurrency,
    aiProvider: form.provider,
    aiModel: form.model,
    excludedEndpoints: [...excluded],
  }, (progress) => {
    const done = progress.completedTasks.length;
    const total = done + progress.runningTasks.length + progress.pendingTasks.length;
    onStatus({ percent: progress.overall, stage: `${done} of ${total} outputs ready` });
  });
  return { code: orchestrator.testCodeOf(bundle), framework: form.framework, bundle, test: bundle.tests?.[0] };
}

/** Picks up a run that outlived the panel, and follows it while it finishes. */
function usePersistedRun(localRun: React.MutableRefObject<boolean>, onState: (state: PersistedState) => void): void {
  useEffect(() => {
    const apply = (state?: PersistedState) => { if (state && !localRun.current) onState(state); };
    chrome.storage.session.get('generationState')
      .then((data) => apply(data?.generationState as PersistedState | undefined))
      .catch((error: unknown) => Logger.getInstance().warn('Failed to restore generation state', { error }, SOURCE));
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session') apply(changes.generationState?.newValue as PersistedState | undefined);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [localRun, onState]);
}

function useProgressMessages(setStatus: React.Dispatch<React.SetStateAction<GenerationStatus | null>>): void {
  useEffect(() => {
    const listener = (message: { type?: string; payload?: { current: number; total: number; stage?: string; endpoint?: string } }) => {
      if (message.type !== 'GENERATION_PROGRESS' || !message.payload) return;
      const { current, total, stage, endpoint } = message.payload;
      const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
      setStatus((prev) => prev && { percent, stage: endpoint || stage || prev.stage, current, total });
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [setStatus]);
}

export function useGeneration({ session, form, excluded, askConfirm }: GenerationInput) {
  const { settings, generateTests, cancelGeneration, clearError } = useStore();
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, GenerationResult>>({});
  const localRun = useRef(false);
  const cancelled = useRef(false);

  const saveResult = useCallback((sessionId: string, result: GenerationResult) => {
    setResults((prev) => ({ ...prev, [sessionId]: result }));
  }, []);

  const applyPersisted = useCallback((state: PersistedState) => {
    if (state.status === 'generating') {
      setStatus((prev) => prev ?? { percent: Math.min(100, state.progress ?? 0), stage: state.stage ?? 'Generating' });
      return;
    }
    setStatus(null);
    if (state.status === 'complete' && state.sessionId && state.result?.code) {
      saveResult(state.sessionId, { code: state.result.code, framework: state.result.framework, test: state.result });
      return;
    }
    if (state.status === 'error') setError(state.error ?? 'Generation failed.');
    clearPersisted();
  }, [saveResult]);

  usePersistedRun(localRun, applyPersisted);
  useProgressMessages(setStatus);

  const runTests = async (target: RecordingSession): Promise<GenerationResult> => {
    const { framework, provider, model, checks } = form;
    const test = await generateTests(target.id, {
      framework, provider, model, ...checks, complexity: 'intermediate', excludedEndpoints: [...excluded],
    });
    if (!test?.code) throw new Error('No code came back. Try again.');
    return { code: test.code, framework, test };
  };

  const generate = async () => {
    if (!session || status) return;
    if (!(await confirmGates({ session, form, excluded, settings, askConfirm }))) return;
    localRun.current = true;
    cancelled.current = false;
    setError(null);
    setStatus({ percent: 0, stage: 'Preparing requests' });
    try {
      const result = form.mode === 'bundle' ? await runBundle(session, form, excluded, setStatus) : await runTests(session);
      if (!cancelled.current) saveResult(session.id, result);
    } catch (e) {
      // This panel shows the message next to the button; drop the store's copy.
      clearError();
      if (!cancelled.current) setError(e instanceof Error ? e.message : 'Generation failed.');
    } finally {
      localRun.current = false;
      setStatus(null);
      if (form.mode === 'bundle' || cancelled.current) clearPersisted();
    }
  };

  const cancel = async () => {
    cancelled.current = true;
    setStatus(null);
    ParallelGenerationOrchestrator.getInstance().abort();
    await cancelGeneration();
  };

  return { status, error, dismissError: () => setError(null), result: session && results[session.id], generate, cancel };
}
