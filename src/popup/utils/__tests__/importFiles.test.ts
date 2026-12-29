import { detectFormat, parseImportText } from '../importFiles';
import * as samples from '../importSamples';

const parse = (name: string, value: unknown) => parseImportText(name, 1, JSON.stringify(value));

describe('importFiles', () => {
  it.each([
    [{ log: { entries: [] } }, 'har'],
    [{ item: [] }, 'postman'],
    [{ openapi: '3.0.0', paths: {} }, 'openapi'],
    [{ resources: [] }, 'insomnia'],
    [{ session: { requests: [] } }, 'xhrscribe'],
  ])('detects the format from the content of a plain .json file', (json, format) => {
    expect(detectFormat('export.json', json)).toBe(format);
  });

  it('rejects JSON it does not recognise', () => {
    expect(() => detectFormat('data.json', { hello: 'world' })).toThrow(/isn't a HAR/);
  });

  it('imports its own sample files', async () => {
    expect((await parse('sample.har', samples.sampleHAR)).data.requests).toHaveLength(1);
    const postman = await parse('sample.json', samples.samplePostman);
    expect(postman.format).toBe('postman');
    expect(postman.data.requests).toHaveLength(2);
  });

  it('explains what to do with YAML, broken JSON and empty files', async () => {
    await expect(parseImportText('api.yaml', 1, 'openapi: 3.0.0')).rejects.toThrow(/Convert the spec to JSON/);
    await expect(parseImportText('a.json', 1, '{')).rejects.toThrow(/valid JSON/);
    await expect(parse('a.har', { log: { entries: [] } })).rejects.toThrow(/no (network )?requests/);
  });
});
