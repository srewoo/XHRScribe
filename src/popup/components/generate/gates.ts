import { AskConfirm } from '@/components/ui/useConfirm';
import { connectionFor, labelOf } from '@/services/llm/providers';
import { AIProvider, RecordingSession, Settings } from '@/types';
import { plural } from '@/utils/format';
import { DEFAULT_COST_CAP_USD, estimateCost } from './costEstimate';
import { GenerateForm } from './form';
import { scanForSensitiveData } from './sensitiveData';

interface GateInput {
  session: RecordingSession;
  form: GenerateForm;
  excluded: Set<string>;
  settings?: Settings;
  askConfirm: AskConfirm;
}

/**
 * Who may receive the data: the chosen provider, or the others with a key that
 * the run falls back to. A custom provider has no fallback. Empty when nothing
 * is set up, so nothing is sent.
 */
export function recipients(provider: AIProvider, settings?: Settings): AIProvider[] {
  if (provider === 'custom') return connectionFor(provider, settings) ? [provider] : [];
  const withKey = (['openai', 'anthropic', 'gemini'] as const).filter((name) => connectionFor(name, settings));
  return [...withKey].sort((a, b) => Number(b === provider) - Number(a === provider));
}

/**
 * Asks before anything sensitive or unexpectedly expensive leaves the browser.
 * Both output modes call the AI provider, so both go through here. A local
 * model keeps data on the machine and costs nothing, so it skips the gates.
 */
export async function confirmGates({ session, form, excluded, settings, askConfirm }: GateInput): Promise<boolean> {
  if (form.provider === 'local') return true;

  const receiving = recipients(form.provider, settings);
  if (receiving.length === 0) return true;
  const provider = receiving.map((name) => labelOf(name, settings)).join(' or ');
  const report = scanForSensitiveData(session.requests, excluded);
  if (report) {
    const confirmed = await askConfirm({
      title: 'Send possible sensitive data?',
      message: `After masking, ${plural(report.count, 'value')} still ${report.count === 1 ? 'looks' : 'look'} sensitive (${report.types.join(', ')}). `
        + `Continuing sends ${report.count === 1 ? 'it' : 'them'} to ${provider}. Cancel to review masking in Settings or untick endpoints.`,
      confirmLabel: 'Send anyway',
    });
    if (!confirmed) return false;
  }

  const cap = settings?.advanced?.maxGenerationCost ?? DEFAULT_COST_CAP_USD;
  const { cost, upperCost, estimatedTokens } = estimateCost(session, form.provider, form.model, form.checks, excluded);
  if (upperCost <= cap) return true;
  if (cost === undefined) {
    return askConfirm({
      title: 'Continue without a known price?',
      message: `XHRScribe has no price for ${form.model}. This run uses about ${estimatedTokens.toLocaleString('en-US')} tokens, which could go over your $${cap.toFixed(2)} limit.`,
      confirmLabel: 'Generate anyway',
    });
  }
  return askConfirm({
    title: `Spend about $${cost.toFixed(2)}?`,
    message: `This is over your $${cap.toFixed(2)} limit per run. The real cost depends on how much ${provider} returns.`,
    confirmLabel: 'Generate anyway',
  });
}
