import { DataDrivenGenerator } from '../DataDrivenGenerator';
import { NetworkRequest } from '@/types';

describe('DataDrivenGenerator', () => {
  let generator: DataDrivenGenerator;

  beforeEach(() => {
    generator = DataDrivenGenerator.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/users',
    method: 'POST',
    type: 'Fetch',
    timestamp: Date.now(),
    status: 200,
    ...overrides,
  });

  const defaultConfig = {
    generateBoundaryTests: true,
    generateNegativeTests: true,
    generateEdgeCases: true,
    maxVariationsPerField: 5,
  };

  describe('generateDataSets', () => {
    it('should always include original request as first data set', () => {
      const request = createRequest({
        requestBody: { name: 'John', age: 25 },
      });

      const result = generator.generateDataSets(request, defaultConfig);

      expect(result.dataSets[0].name).toBe('Original Request');
      expect(result.dataSets[0].type).toBe('valid');
      expect(result.dataSets[0].expectedOutcome).toBe('success');
    });

    it('should detect email fields and generate email variations', () => {
      const request = createRequest({
        requestBody: { email: 'user@example.com' },
      });

      const result = generator.generateDataSets(request, defaultConfig);

      const emailVariations = result.dataSets.filter(ds => ds.name.includes('email'));
      expect(emailVariations.length).toBeGreaterThan(1);
    });

    it('should generate boundary tests for string fields', () => {
      const request = createRequest({
        requestBody: { username: 'john_doe' },
      });

      const result = generator.generateDataSets(request, {
        ...defaultConfig,
        generateNegativeTests: false,
        generateEdgeCases: false,
      });

      const boundaryTests = result.dataSets.filter(ds => ds.type === 'boundary');
      expect(boundaryTests.length).toBeGreaterThan(0);
      expect(boundaryTests.some(ds => ds.name.includes('Empty'))).toBe(true);
      expect(boundaryTests.some(ds => ds.name.includes('Max Length'))).toBe(true);
    });

    it('should generate negative tests with null and wrong types', () => {
      const request = createRequest({
        requestBody: { name: 'John', count: 5 },
      });

      const result = generator.generateDataSets(request, {
        ...defaultConfig,
        generateBoundaryTests: false,
        generateEdgeCases: false,
      });

      const negativeTests = result.dataSets.filter(ds => ds.type === 'negative');
      expect(negativeTests.some(ds => ds.name.includes('Null'))).toBe(true);
    });

    it('should generate edge cases with unicode and SQL injection', () => {
      const request = createRequest({
        requestBody: { name: 'John' },
      });

      const result = generator.generateDataSets(request, {
        ...defaultConfig,
        generateBoundaryTests: false,
        generateNegativeTests: false,
      });

      const edgeCases = result.dataSets.filter(ds => ds.type === 'edge');
      expect(edgeCases.some(ds => ds.name.includes('Unicode'))).toBe(true);
      expect(edgeCases.some(ds => ds.name.includes('SQL injection'))).toBe(true);
    });

    it('should detect password fields', () => {
      const request = createRequest({
        requestBody: { password: 'secret123' },
      });

      const result = generator.generateDataSets(request, defaultConfig);

      expect(result.parameterDescriptions).toHaveProperty('password');
    });

    it('should detect number fields and generate numeric variations', () => {
      const request = createRequest({
        requestBody: { quantity: 10 },
      });

      const result = generator.generateDataSets(request, {
        ...defaultConfig,
        generateNegativeTests: false,
        generateEdgeCases: false,
      });

      const boundaryTests = result.dataSets.filter(ds => ds.type === 'boundary');
      expect(boundaryTests.some(ds => ds.name.includes('Min Value'))).toBe(true);
    });

    it('should detect boolean fields', () => {
      const request = createRequest({
        requestBody: { active: true },
      });

      const result = generator.generateDataSets(request, {
        ...defaultConfig,
        generateBoundaryTests: false,
        generateNegativeTests: false,
        generateEdgeCases: false,
      });

      const toggledVariation = result.dataSets.find(ds => ds.name.includes('Toggled'));
      expect(toggledVariation).toBeDefined();
      expect(toggledVariation?.data.active).toBe(false);
    });

    it('should handle empty request body', () => {
      const request = createRequest({ requestBody: undefined });

      const result = generator.generateDataSets(request, defaultConfig);

      // Should still have the original request
      expect(result.dataSets.length).toBe(1);
      expect(result.dataSets[0].name).toBe('Original Request');
    });

    it('should handle nested objects', () => {
      const request = createRequest({
        requestBody: { user: { name: 'John', email: 'john@test.com' } },
      });

      const result = generator.generateDataSets(request, defaultConfig);

      // Should analyze nested fields - keys use dot notation as flat strings
      expect(result.parameterDescriptions['user.name']).toBeDefined();
      expect(result.parameterDescriptions['user.email']).toBeDefined();
    });

    it('should limit total variations based on config', () => {
      const request = createRequest({
        requestBody: {
          field1: 'a', field2: 'b', field3: 'c', field4: 'd', field5: 'e',
          field6: 'f', field7: 'g', field8: 'h', field9: 'i', field10: 'j',
        },
      });

      const result = generator.generateDataSets(request, { ...defaultConfig, maxVariationsPerField: 2 });

      // Should be capped at maxVariationsPerField * 10
      expect(result.dataSets.length).toBeLessThanOrEqual(20);
    });

    it('should set correct endpoint and method on result', () => {
      const request = createRequest({
        url: 'https://api.example.com/orders',
        method: 'PUT',
        requestBody: { status: 'shipped' },
      });

      const result = generator.generateDataSets(request, defaultConfig);

      expect(result.endpoint).toBe('https://api.example.com/orders');
      expect(result.method).toBe('PUT');
    });
  });

  describe('generateParameterizedTestCode', () => {
    it('should generate jest test code with test.each', () => {
      const request = createRequest({ requestBody: { name: 'test' } });
      const result = generator.generateDataSets(request, defaultConfig);

      const code = generator.generateParameterizedTestCode(result, 'jest');

      expect(code).toContain('Data-Driven Tests');
      expect(code).toContain('test.each');
      expect(code).toContain("describe('");
    });

    it('should generate playwright test code', () => {
      const request = createRequest({ requestBody: { name: 'test' } });
      const result = generator.generateDataSets(request, defaultConfig);

      const code = generator.generateParameterizedTestCode(result, 'playwright');

      expect(code).toContain('test.describe');
      expect(code).toContain('request');
    });

    it('should generate cypress test code', () => {
      const request = createRequest({ requestBody: { name: 'test' } });
      const result = generator.generateDataSets(request, defaultConfig);

      const code = generator.generateParameterizedTestCode(result, 'cypress');

      expect(code).toContain('cy.request');
      expect(code).toContain('failOnStatusCode: false');
    });
  });

  describe('exportAsCSV', () => {
    it('should generate CSV with headers and data rows', () => {
      const request = createRequest({ requestBody: { name: 'test' } });
      const result = generator.generateDataSets(request, { ...defaultConfig, generateBoundaryTests: false, generateNegativeTests: false, generateEdgeCases: false });

      const csv = generator.exportAsCSV(result);
      const lines = csv.split('\n');

      expect(lines[0]).toContain('name');
      expect(lines[0]).toContain('type');
      expect(lines.length).toBeGreaterThan(1);
    });
  });

  describe('exportAsJSON', () => {
    it('should generate valid JSON', () => {
      const request = createRequest({ requestBody: { name: 'test' } });
      const result = generator.generateDataSets(request, defaultConfig);

      const json = generator.exportAsJSON(result);
      const parsed = JSON.parse(json);

      expect(parsed).toHaveProperty('endpoint');
      expect(parsed).toHaveProperty('dataSets');
    });
  });
});
