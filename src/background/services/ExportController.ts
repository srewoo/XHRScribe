import { RecordingSession, TestFramework } from '@/types';
import { GraphQLSchemaInference } from '@/services/GraphQLSchemaInference';
import { envFile } from '@/services/project/envFile';
import { openApiSpec } from '@/services/spec/export/openapi';
import { pactContract } from '@/services/spec/export/pact';
import { normalizeSession } from '@/services/spec/httpBody';
import { buildPlan } from '@/services/spec/planner';
import { SecurityTestGenerator } from '@/services/SecurityTestGenerator';

type ExportResponse = { success: boolean; error?: string; [k: string]: any };

/**
 * Artifact-export logic extracted out of BackgroundService (plan.md 3.6).
 * Each method takes an already-resolved session and returns the response
 * payload; BackgroundService keeps session resolution + message plumbing.
 */
export class ExportController {
  private static instance: ExportController;
  static getInstance(): ExportController {
    if (!ExportController.instance) ExportController.instance = new ExportController();
    return ExportController.instance;
  }

  openAPI(session: RecordingSession): ExportResponse {
    try {
      const spec = openApiSpec(session);
      return { success: true, content: JSON.stringify(spec, null, 2), spec };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'OpenAPI export failed' };
    }
  }

  pact(session: RecordingSession): ExportResponse {
    try {
      const pact = pactContract(session);
      if ((pact.interactions as unknown[]).length === 0) return { success: false, error: 'This session has no requests a contract can describe.' };
      return { success: true, content: JSON.stringify(pact, null, 2) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Pact export failed' };
    }
  }

  graphQL(session: RecordingSession): ExportResponse {
    try {
      const inferrer = GraphQLSchemaInference.getInstance();
      const schema = inferrer.inferSchema(normalizeSession(session));
      return { success: true, content: schema.sdl, schema };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'GraphQL schema export failed' };
    }
  }

  envFile(session: RecordingSession): ExportResponse {
    try {
      // The same variables the generated tests read.
      return { success: true, content: envFile(buildPlan(session).suite.env) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Environment extraction failed' };
    }
  }

  securityReport(session: RecordingSession, framework?: TestFramework): ExportResponse {
    try {
      const generator = SecurityTestGenerator.getInstance();
      const suites = generator.generateSecurityTests(normalizeSession(session));
      const testCodes = suites.map(suite => generator.generateSecurityTestCode(suite, framework || 'jest'));
      const overallRisk = suites.length > 0
        ? Math.round(suites.reduce((sum, s) => sum + s.riskScore, 0) / suites.length)
        : 0;
      return {
        success: true,
        suites,
        testCode: testCodes.join('\n\n'),
        overallRisk,
        totalTests: suites.reduce((sum, s) => sum + s.tests.length, 0),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Security report generation failed' };
    }
  }
}
