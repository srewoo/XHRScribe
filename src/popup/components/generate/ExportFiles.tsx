import React, { useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { ParallelGenerationOrchestrator, ParallelGenerationResult } from '@/services/ParallelGenerationOrchestrator';
import { layout } from '@/designTokens';
import { envFile } from '@/services/project/envFile';
import { projectFiles } from '@/services/project/projectFiles';
import { GeneratedTest, RecordingSession, TestFramework } from '@/types';
import { downloadBytes, downloadText } from '@/utils/download';
import { zip } from '@/utils/zip';
import { frameworkInfo } from './frameworks';

interface ExportFilesProps {
  session: RecordingSession;
  framework: TestFramework;
  code: string;
  test?: GeneratedTest;
  bundle?: ParallelGenerationResult;
}

interface ExportFile {
  label: string;
  fileName: string;
  mime?: string;
  load: () => Promise<string>;
}

/** Built by the background worker from the captured session, without AI. */
function sessionFiles(session: RecordingSession, framework: TestFramework): ExportFile[] {
  const request = (type: string) => async () => {
    const response = await chrome.runtime.sendMessage({ type, payload: { sessionId: session.id, framework } });
    if (!response?.success) throw new Error(response?.error || 'The export failed. Try again.');
    return response.content ?? response.testCode ?? '';
  };
  const { ext, mime } = frameworkInfo(framework);
  return [
    { label: 'OpenAPI spec', fileName: `openapi-${session.id}.json`, mime: 'application/json', load: request('EXPORT_OPENAPI') },
    { label: 'Pact contract', fileName: `pact-${session.id}.json`, mime: 'application/json', load: request('EXPORT_PACT') },
    { label: 'GraphQL schema', fileName: `schema-${session.id}.graphql`, load: request('EXPORT_GRAPHQL_SCHEMA') },
    { label: 'Environment file', fileName: `env-${session.id}.env`, load: request('EXPORT_ENV_FILE') },
    { label: 'Security tests', fileName: `security-tests-${session.id}.${ext}`, mime, load: request('EXPORT_SECURITY_REPORT') },
  ];
}

function bundleFiles(bundle: ParallelGenerationResult, test: GeneratedTest | undefined): ExportFile[] {
  const orchestrator = ParallelGenerationOrchestrator.getInstance();
  const file = (label: string, fileName: string, read: () => string | null | undefined): ExportFile =>
    ({ label, fileName, load: async () => read() ?? '' });
  return [
    ...(bundle.openapi ? [file('OpenAPI spec', 'openapi.json', () => orchestrator.exportOpenAPISpec(bundle))] : []),
    ...(bundle.graphql?.sdl ? [file('GraphQL schema', 'schema.graphql', () => orchestrator.exportGraphQLSchema(bundle))] : []),
    ...(bundle.environment && test ? [file('Environment file', '.env.example', () => envFile(test.metadata?.env ?? []))] : []),
    ...(bundle.security ? [file('Security report', 'security-report.md', () => orchestrator.exportSecurityReport(bundle))] : []),
  ];
}

/** The tests with their dependencies, settings template, README and CI workflow. */
function downloadProject({ session, framework, code, test }: ExportFilesProps): void {
  const files = projectFiles({
    title: `${session.name || 'Recorded API'} tests`, framework, frameworkLabel: frameworkInfo(framework).label, code,
    env: test?.metadata?.env ?? [], notes: test?.metadata?.notes ?? [],
  });
  downloadBytes(zip(files), `api-tests-${framework}.zip`, 'application/zip');
}

export default function ExportFiles({ session, framework, code, test, bundle }: ExportFilesProps) {
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const files = bundle ? bundleFiles(bundle, test) : sessionFiles(session, framework);

  const handleExport = async ({ label, fileName, mime, load }: ExportFile) => {
    setExporting(label);
    setError(null);
    try {
      const content = await load();
      if (!content) throw new Error(`This session has nothing to put in the ${label}.`);
      downloadText(content, fileName, mime);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The export failed. Try again.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Button variant="outlined" onClick={() => downloadProject({ session, framework, code, test })}>Download as a project</Button>
      <Typography color="text.secondary" sx={{ mt: 1, mb: 3, maxWidth: layout.proseWidth }}>
        A zip with the tests, their dependencies, a settings template and a GitHub Actions workflow.
      </Typography>
      <Typography variant="subtitle2" component="h4">Other files from this session</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
        {files.map((file) => (
          <Button key={file.label} variant="outlined" disabled={exporting !== null} onClick={() => handleExport(file)}>
            {exporting === file.label ? 'Exporting…' : file.label}
          </Button>
        ))}
      </Box>
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mt: 1 }}>{error}</Alert>}
    </Box>
  );
}
