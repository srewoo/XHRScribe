# XHRScribe

Record the API calls a page makes and turn them into tests you can run.

## What it does

1. **Record.** XHRScribe captures XHR, fetch, GraphQL and WebSocket traffic from a tab through Chrome's debugger. You can also import a HAR file, a Postman collection, an OpenAPI or Swagger spec (JSON), or an Insomnia export.
2. **Plan.** The traffic is grouped into endpoints, and response structures, sign-in, and the ids that link one call to the next are worked out from it. No AI is involved in this step.
3. **Generate.** The plan is written as a test file for one of 16 frameworks. With an API key or a local model, an AI also suggests extra cases.
4. **Run.** Download the file, or a project zip with dependencies, an `.env.example`, a README and a GitHub Actions workflow.

### What the tests check

| Tests | On by default | Asserts |
| --- | --- | --- |
| Recorded | Yes | The status, structure, error codes and echoed values the recording showed |
| Flows | Yes | Create, read, update and delete on records the test makes and removes itself |
| Exploratory | `RUN_EXPLORATORY=1` | Behaviour the recording didn't show, from fixed rules and AI suggestions |
| Destructive | `RUN_DESTRUCTIVE=1` | Changes to records the suite did not create |

Tests never state a guess as a fact, so anything unrecorded is off until you turn it on. Imported files differ in what they prove:

- **HAR** holds real responses, so its tests are as strict as a recording's.
- **OpenAPI** gives the documented status and structure. Example values are not asserted.
- **Postman and Insomnia** requests only check for a success status, unless a Postman request has saved responses.

### Frameworks

Jest, Vitest, Mocha, Mocha with Chai, Supertest, Pactum, Playwright, Puppeteer, Cypress, pytest, HTTPX, REST Assured, Karate, Postman, k6 and Artillery.

Artillery has no structure check, so its tests cover statuses and recorded values only.

### Other files

OpenAPI 3.1 spec, Pact V4 contract, GraphQL schema, `.env` file and security tests, all built from the recording.

## Install

You need Node.js 18 or later and Chrome.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `dist`.

## AI models

A key is optional. Without one you get the full suite from the recording and the rule-based exploratory tests. Add a key for OpenAI, Anthropic or Google in Settings to get suggested cases as well. If your chosen provider fails, others you have added a key for are tried.

The model list comes from the provider, so it shows what your key can use. It is kept for an hour or until the browser closes; **Reload model list** in Settings reads it again. Models that can't answer with text, such as embedding and image models, are left out. You can also type a model name.

**Custom provider** in Settings takes any service with an OpenAI-compatible API: OpenRouter, Groq, LM Studio, vLLM, a company gateway. Enter its base URL (the part before `/chat/completions`), a key if it needs one, and choose **Check connection**. Plain `http://` is accepted only for servers on your own machine or network. A custom provider has no fallback: if it fails, no other provider is asked.

To keep everything on your machine, use [Ollama](https://ollama.com). It rejects requests from extensions unless you allow them:

```bash
ollama pull qwen2.5-coder
OLLAMA_ORIGINS='chrome-extension://*' ollama serve
```

## Accuracy

`npm run benchmark` records two test APIs in the built extension, generates a project for every framework, installs it, and runs it against the healthy API and against copies with one fault each. A suite has to pass on the healthy API and fail on every fault.

`npm run test:ui` imports a HAR, an OpenAPI spec and a Postman collection through the panel, downloads the projects and runs those.

Both need a build and, once, `npx playwright install chromium`. Some frameworks also need their own tools: Python 3, a JDK with Maven, and k6. To run a few only:

```bash
npm run benchmark -- --only jest,pytest --api shop
npm run benchmark -- --only jest --model   # with suggestions from Ollama
npm run test:providers                     # sets up and uses a custom provider in the built extension
```

## Privacy

- Sensitive values in URLs, headers and bodies are masked when recording stops or a file is imported, before the session is saved.
- Sessions and API keys are encrypted in Chrome's local storage. The key is stored in the same browser profile, so this does not protect against someone with access to that profile.
- With a cloud model, masked request and response data goes to the provider. You are asked first if anything still looks sensitive, or if the estimate is over your cost limit.

See `privacy-policy.html`.

## Development

| Command | Does |
| --- | --- |
| `npm run dev` | Rebuilds on change |
| `npm run type-check` | Checks types |
| `npm run lint` | Runs ESLint |
| `npm test` | Runs unit tests |
| `npm run benchmark` | Measures generated tests in all frameworks |
| `npm run test:ui` | Drives the panel in Chromium |

```
src/background/       Capture, storage, exports
src/popup/            The panel, including importers
src/options/          Settings
src/services/spec/    The planner and one renderer per framework
src/services/llm/     Model calls
src/services/project/ The downloadable project
e2e/                  Test APIs, benchmark and panel check
```

`DESIGN.md` holds the interface rules.

## Known limits

- WebSocket and gRPC traffic is captured but not turned into tests.
- YAML specs have to be converted to JSON first.
- Server errors, redirects and rate-limited responses are left out of the tests and listed in the file's notes.
- Repeated keys in a form have not been tested with Artillery.

## Support

Open an issue on GitHub or email srewoo@gmail.com.

## License

MIT. See `LICENSE`.
