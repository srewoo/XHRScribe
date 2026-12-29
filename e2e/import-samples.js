/** Descriptions of the shop API written by hand, as a team would have them. */
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const answer = (schema) => ({ description: 'Done', content: json(schema) });
const signedOut = { 401: { description: 'Not signed in' } };

const openapi = {
  openapi: '3.0.3', info: { title: 'Shop', version: '1' }, servers: [{ url: 'https://shop.example.com/api/v1' }], security: [{ bearer: [] }],
  paths: {
    '/health': { get: { security: [], responses: { 200: { description: 'Up', content: { 'text/plain': { schema: { type: 'string' } } } } } } },
    '/products': {
      get: { parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }], responses: { 200: answer({ type: 'object', required: ['data', 'meta'], properties: { data: { type: 'array', items: ref('Product') }, meta: { type: 'object' } } }), ...signedOut } },
      post: { requestBody: { required: true, content: json(ref('NewProduct')) }, responses: { 201: answer(ref('Product')), ...signedOut } },
    },
    '/products/{productId}': {
      parameters: [{ name: 'productId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { responses: { 200: answer(ref('Product')), 404: { description: 'Unknown' } } },
      patch: { requestBody: { content: json({ type: 'object', properties: { price: { type: 'number', example: 12 } } }) }, responses: { 200: answer(ref('Product')) } },
      delete: { responses: { 204: { description: 'Gone' } } },
    },
  },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: {
      NewProduct: { type: 'object', required: ['name', 'price'], properties: { name: { type: 'string', minLength: 1 }, price: { type: 'number', minimum: 0 }, tags: { type: 'array', items: { type: 'string' } } } },
      Product: { allOf: [ref('NewProduct'), { type: 'object', required: ['id', 'createdAt', 'discount'], properties: { id: { type: 'string', format: 'uuid', readOnly: true }, createdAt: { type: 'string', format: 'date-time', readOnly: true }, discount: { type: 'number', nullable: true, readOnly: true } } }] },
    },
  },
};

const collection = {
  info: { name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
  item: [
    { name: 'Health', request: { method: 'GET', url: '{{baseUrl}}/api/v1/health', auth: { type: 'noauth' } } },
    { name: 'Products', item: [
      { name: 'List', request: { method: 'GET', url: { raw: '{{baseUrl}}/api/v1/products?limit=5', host: ['{{baseUrl}}'], path: ['api', 'v1', 'products'], query: [{ key: 'limit', value: '5' }] } } },
      { name: 'Create', request: { method: 'POST', header: [{ key: 'Content-Type', value: 'application/json' }], url: '{{baseUrl}}/api/v1/products', body: { mode: 'raw', raw: '{"name":"Stool","price":12.5}' } } },
      { name: 'Read', request: { method: 'GET', url: { raw: '{{baseUrl}}/api/v1/products/:id', variable: [{ key: 'id', value: '' }] } } },
    ] },
  ],
};

module.exports = { collection, openapi };
