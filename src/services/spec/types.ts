/**
 * The framework-neutral test plan. The planner builds it from recorded traffic,
 * the model may add to it, and renderers turn it into code.
 *
 * Strings in paths, queries, headers and bodies may hold placeholders:
 *   {{name}}      a value saved by an earlier step
 *   {{env:NAME}}  an environment variable
 *   {{unique}}    a value that differs on every run
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type SchemaType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

export interface JsonSchema {
  /** Missing when nothing is known about the value. */
  type?: SchemaType | SchemaType[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: JsonSchema;
  format?: 'uuid' | 'date-time' | 'email';
  minimum?: number;
  minLength?: number;
}

/** An exact status, or a whole class. */
export type StatusRule = number | '2xx' | '3xx' | '4xx';

/** `notEmpty` is for arrays and text, `maxItems` for arrays. */
export type AssertionOp = 'equals' | 'absent' | 'notEmpty' | 'maxItems';

export interface Assertion {
  /** `data.items[0].id`; empty means the whole body. */
  path: string;
  op: AssertionOp;
  value?: Json;
}

export type BodyKind = 'json' | 'form' | 'text';

export interface RequestBody {
  kind: BodyKind;
  value: Json;
}

/** `session` signs in, `none` sends no credentials, `invalid` sends a bad token. */
export type AuthMode = 'session' | 'none' | 'invalid';

export interface Step {
  title: string;
  /** Name of the variable that holds the host, such as API_BASE_URL. */
  base: string;
  method: string;
  path: string;
  /** A list repeats the key: `tag=a&tag=b`. */
  query: Record<string, string | string[]>;
  headers: Record<string, string>;
  body?: RequestBody;
  auth: AuthMode;
  expect: { status: StatusRule[]; schema?: string; assertions: Assertion[]; maxMs?: number };
  /** Variable name to response path. */
  save: Record<string, string>;
  /** Saved variables that hold numbers, for languages that build JSON as text. */
  numeric?: string[];
  /** Removes what this step created. Best effort: runs after the test, asserts nothing. */
  undo?: Step;
}

export type CaseKind = 'recorded' | 'flow' | 'exploratory';
export type CaseCategory = 'contract' | 'validation' | 'auth' | 'edge' | 'security';

export interface SpecCase {
  id: string;
  title: string;
  /** `GET /users/{id}`, used to group cases. */
  endpoint: string;
  kind: CaseKind;
  category: CaseCategory;
  steps: Step[];
  source: 'recording' | 'rule' | 'model';
  /** Changes data the test didn't create, so it is off unless asked for. */
  destructive?: boolean;
  /** Skipped when any of these variables is unset. */
  requires?: string[];
}

export interface LoginPlan {
  base: string;
  method: string;
  path: string;
  body: RequestBody;
  /** Where the token is in the response. Absent for cookie sessions. */
  tokenPath?: string;
}

export interface AuthPlan {
  kind: 'none' | 'header' | 'cookie';
  headerName: string;
  /** `Bearer ` with the trailing space, or empty. */
  prefix: string;
  /** Set this variable to skip signing in. */
  env: string;
  login?: LoginPlan;
}

export interface EnvVar {
  name: string;
  description: string;
  defaultValue?: string;
  secret?: boolean;
}

export interface SpecSuite {
  title: string;
  bases: Record<string, string>;
  auth: AuthPlan;
  schemas: Record<string, JsonSchema>;
  cases: SpecCase[];
  env: EnvVar[];
  /** What the recording held that this suite does not cover, and why. */
  notes: string[];
}

/**
 * Where an imported response came from when nobody recorded it: `documented` by
 * an API description, or `assumed` because the file only held the request.
 */
export type Basis = 'documented' | 'assumed';

export interface Sample {
  index: number;
  /** Missing for recorded traffic. */
  basis?: Basis;
  /** The documented response, which says more than one example can. */
  schema?: JsonSchema;
  status: number;
  url: URL;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody?: RequestBody;
  responseBody?: Json;
  responseIsJson: boolean;
  duration: number;
  hasAuth: boolean;
}

export interface EndpointContract {
  /** Same signature the endpoint picker uses. */
  signature: string;
  method: string;
  path: string;
  base: string;
  /** `GET /users/{id}`, or `query GetUser` for GraphQL. */
  label: string;
  /** Positions of `{id}` in the split path. */
  params: number[];
  graphql?: string;
  samples: Sample[];
}

export interface PlanOptions {
  coverage: 'minimal' | 'standard' | 'exhaustive';
  auth: boolean;
  errors: boolean;
  edge: boolean;
  security: boolean;
  performance: boolean;
  uniqueData: boolean;
}
