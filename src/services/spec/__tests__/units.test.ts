import { NetworkRequest } from '@/types';
import { request } from '../__fixtures__/sessions';
import { graphqlOperation } from '../graphql';
import { parseJsonBody } from '../httpBody';
import { inferSchema, mergeSchemas, schemaErrors } from '../jsonSchema';
import { bindingKey, camel, constant, pointsAt, resourceOf } from '../names';
import { PathTemplates, isIdLike } from '../pathTemplates';
import { parts, valueAt } from '../placeholders';
import { redact } from '../redact';

describe('path templates', () => {
  it.each(['42', '03339eb5-e880-451f-b080-def1fbc2061f', 'cus_9f3k2L', '507f1f77bcf86cd799439011'])('treats %s as an id', (value) => expect(isIdLike(value)).toBe(true));
  it.each(['users', 'v1', 'v2.1', 'me', 'top10', 'latest'])('does not treat %s as an id', (value) => expect(isIdLike(value)).toBe(false));

  it('learns slugs from the list that returned them', () => {
    const requests: NetworkRequest[] = [request('GET', '/users', 200, { json: [{ username: 'john-doe' }] }), request('GET', '/users/john-doe', 200, { json: {} })];
    const templates = new PathTemplates(requests);
    expect(templates.normalize('/users/john-doe')).toBe('/users/{id}');
    expect(templates.normalize('/users/settings')).toBe('/users/settings');
  });
});

describe('schemas', () => {
  const schema = mergeSchemas([inferSchema({ id: 1, note: null, tag: 'a' }), inferSchema({ id: 2, note: 'x' })]);

  it('requires only what every response had', () => expect(schema.required!.sort()).toEqual(['id', 'note']));
  it('accepts null where it was seen', () => expect(schemaErrors({ id: 3, note: null }, schema)).toEqual([]));
  it('reports a missing field', () => expect(schemaErrors({ id: 3 }, schema).join()).toContain('note'));
  it('reports a changed type', () => expect(schemaErrors({ id: '3', note: 'x' }, schema).join()).toContain('id'));
  it('allows fields it has not seen', () => expect(schemaErrors({ id: 3, note: 'x', extra: true }, schema)).toEqual([]));
});

describe('names', () => {
  it('writes identifiers every language accepts', () => {
    expect(camel('project id')).toBe('projectId');
    expect(camel('2fa code')).toBe('v2faCode');
    expect(constant('api baseUrl')).toBe('API_BASE_URL');
  });
  it('names the resource of a path', () => expect(resourceOf('/api/v1/categories/{id}')).toBe('category'));
  it('reads what an id field points at', () => {
    expect(['project_id', 'projectId', 'id'].map(pointsAt)).toEqual(['project', 'project', '']);
  });
  it('qualifies only small numbers', () => {
    expect(bindingKey('1', 'Task')).toBe('task#1');
    expect(bindingKey('cus_9f3k2L', 'task')).toBe('cus_9f3k2L');
  });
});

describe('bodies and placeholders', () => {
  it('parses JSON text and leaves other text alone', () => {
    expect(parseJsonBody('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonBody('id,title')).toBeUndefined();
  });
  it('splits templates', () => expect(parts('a {{name}} {{env:HOST}} {{unique}}')).toEqual([{ text: 'a ' }, { variable: 'name' }, { text: ' ' }, { env: 'HOST' }, { text: ' ' }, { unique: true }]));
  it('reads nested values', () => expect(valueAt({ data: { items: [{ id: 5 }] } }, 'data.items[0].id')).toBe(5));
  it('hides secrets but keeps the rest', () => {
    const hidden = JSON.stringify(redact({ password: 'hunter2', accessToken: 'abc', price: 4 }));
    expect(hidden).not.toMatch(/hunter2|abc/);
    expect(hidden).toContain('4');
  });
});

describe('GraphQL', () => {
  it('names the operation', () => expect(graphqlOperation({ query: 'mutation AddTag($t: String) { add(t: $t) { id } }' }, '/graphql')).toMatchObject({ name: 'AddTag' }));
  it('ignores ordinary bodies', () => expect(graphqlOperation({ query: 'shoes' }, '/search')).toBeUndefined());
});
