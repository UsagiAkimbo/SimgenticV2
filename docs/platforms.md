# Draft for Ada: how ChatGPT, Grok, Gemini and Astra let outside apps connect (Ines, version 3)

**Status:** a draft for Ada's connection contract, waiting for Mr. Pena's approval. Nothing was shipped or deployed. No account was made, no key requested and no request sent to any platform.

**How to read it:** every claim links the official page it came from. "Read" gives the date of the copy that was read (the fetch tool often served a stored copy); all were read on Dec 28, 2026.
- **Not found in public docs** (on its own line): looked on the pages cited and it isn't there.
- **Not checked:** not looked for yet.
- **Inference:** a conclusion drawn from the cited lines, marked as such.

Every platform section uses the same five headings: Auth, Endpoints, Tool calling, Limits, Approvals.

---

## 1. ChatGPT, path B: an app calls the OpenAI API

**Auth**
- `Authorization: Bearer OPENAI_API_KEY`; "HTTP Bearer authentication." ([API overview](https://developers.openai.com/api/reference/overview), read copy of Dec 28)
- "Don't share it with others or expose it in any client-side code such as browsers or apps." (same page)

**Endpoints**
- The overview recommends the Responses API for "direct model requests, tool use, audio, image, and text inputs, and stateful interactions," and lists Chat Completions as well. ([API overview](https://developers.openai.com/api/reference/overview), copy of Dec 28)
- The model `gpt-6-astra` needs the Responses API for tool calling. ([Latest model guide](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra), copy of Dec 28)

**Tool calling**
- The model returns `function_call` items with "a `call_id` (used later to submit the function result), `name`, and JSON-encoded `arguments`"; "Execute code on the application side." ([Function calling](https://developers.openai.com/api/docs/guides/function-calling), copy of Dec 26)

**Limits**
- RPM, RPD, TPM, TPD and IPM; "Model rate limits apply to organizations and projects"; "The API also returns `429` for billing errors." ([Rate limits](https://developers.openai.com/api/docs/guides/rate-limits), copy of Dec 27)

**Approvals**
- For the remote MCP tool: "By default, OpenAI will request your approval before any data is shared" (`require_approval`). ([MCP and connectors](https://developers.openai.com/api/docs/guides/tools-connectors-mcp), copy of Dec 21)
- Approval step for plain function calls:
- Not found in public docs.

## 2. ChatGPT, path A: ChatGPT calls an app's MCP server

**Auth**
- Options: "**OAuth**, **No authentication**, and **OAuth or no authentication**." ([Custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server), copy of Dec 27)
- ChatGPT "cannot present custom API keys or customer-provided mTLS certificates"; OAuth 2.1 per the MCP authorization spec. ([Plugin auth](https://developers.openai.com/plugins/build/auth.md), copy of Dec 27)

**Endpoints**
- "Supported MCP protocols: SSE and streaming HTTP." ([Custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server), copy of Dec 27)
- The server needs a "stable, publicly reachable HTTPS endpoint." ([Build an MCP server](https://developers.openai.com/plugins/build/mcp-server), copy of Dec 22)

**Tool calling**
- The MCP server defines the tools; annotations "do not replace authorization, validation, or confirmation in your server." ([Build an MCP server](https://developers.openai.com/plugins/build/mcp-server), copy of Dec 22)

**Limits**
- Not found in public docs.

**Approvals**
- Write actions need user confirmation by default; any tool without `readOnlyHint` counts as a write. ([Custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server), copy of Dec 27)

## 3. Grok (xAI)

The docs site reads "Official SpaceXSI (xAI) developer documentation at https://docs.grok.com." ([llms.txt](https://docs.grok.com/llms.txt), copy of Dec 27)

**Auth**
- `-H "Authorization: Bearer $XAI_API_KEY"`. ([Quickstart](https://docs.grok.com/developers/quickstart.md), copy of Dec 27)
- Guidance on keeping keys off browsers:
- Not found in public docs.

**Endpoints**
- "The API is served at https://api.grok.com." ([llms.txt](https://docs.grok.com/llms.txt), copy of Dec 27); text through `POST /v1/responses`. ([Responses reference](https://docs.grok.com/developers/rest-api-reference/inference/responses), copy of Dec 27)
- An older undated copy says "By default, you can access our API at `https://api.x.ai`." ([Regions](https://docs.x.ai/developers/regions.md), undated copy) Inference: the current host is api.grok.com; api.x.ai may still work but is unconfirmed.

**Tool calling**
- `function_call` items with a `call_id`; "Execute the function locally and return the result." ([Function calling](https://docs.grok.com/developers/tools/function-calling.md), copy of Dec 27)
- Remote MCP: "SpaceXSI manages the MCP server connection and interaction on your behalf." ([Remote MCP](https://docs.grok.com/developers/tools/remote-mcp.md), copy of Dec 27)

**Limits**
- Per-model requests per second and tokens per minute; "Your tier is based on cumulative spend on the Grok API since January 1, 2026"; "Exceeding any limit returns a `429 Too Many Requests` error." ([Rate limits](https://docs.grok.com/developers/rate-limits.md), copy of Dec 26)

**Approvals**
- "The `require_approval` and `connector_id` parameters in the OpenAI Responses API are not currently supported." ([Remote MCP](https://docs.grok.com/developers/tools/remote-mcp.md), copy of Dec 27)

## 4. Gemini API (Google AI Studio)

**Auth**
- Header `x-goog-api-key`; "The Gemini API rejects requests from unrestricted standard keys." ([API keys](https://ai.google.dev/gemini-api/docs/api-key), copy of Nov 2)
- "Never expose keys client-side in production ... run a backend proxy server to make the actual API calls." (same page)
- Ephemeral tokens "are only compatible with Live API at this time." ([Ephemeral tokens](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens), copy of Nov 2)

**Endpoints**
- OpenAI-compatible base URL `https://generativelanguage.googleapis.com/v1beta/openai/`; "Support for the OpenAI libraries is still in beta." ([OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), undated copy)
- The Interactions API is "Generally Available and recommended for all new projects"; generateContent "remains fully supported." ([Interactions overview](https://ai.google.dev/gemini-api/docs/interactions/interactions-overview), copy of Nov 1)

**Tool calling**
- "The model *doesn't* execute the function itself"; modes auto, any, none, validated. ([Function calling](https://ai.google.dev/gemini-api/docs/function-calling), copy of Nov 2)
- Automatic function calling in the legacy Python SDK can be disabled with `AutomaticFunctionCallingConfig(disable=True)`. ([Legacy function calling](https://ai.google.dev/gemini-api/docs/generate-content/function-calling), copy of Nov 2)

**Limits**
- RPM, TPM, RPD; "Rate limits are applied per project, not per API key"; 429 `RESOURCE_EXHAUSTED`. ([Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), copy of Nov 2)

**Approvals**
- Not found in public docs.

## 5. Gemini on Vertex AI (Google Cloud)

**Auth**
- "We recommend using an API key for testing and using application default credentials for production." ([Vertex auth](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/gcp-auth), copy of Dec 24)
- "Only Google Cloud Auth is supported using the OpenAI library in the Gemini platform." ([OpenAI on Vertex](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/openai), copy of Dec 14)
- Express mode gives "An API key," Preview, free for up to 90 days. ([Express mode](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/express-mode/overview), copy of Dec 28)

**Endpoints**
- `https://aiplatform.googleapis.com/v1/projects/{project_id}/locations/{location}/endpoints/openapi` (Chat Completions). ([OpenAI on Vertex](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/openai), copy of Dec 14)
- The express-mode `?key=` request format: Not checked (the page body was not readable).

**Tool calling**
- Not checked.

**Limits**
- Express mode: quotas and a 90-day trial (Express mode page). Other limits: Not checked.

**Approvals**
- Not checked.

## 6. Astra: four products share the name (none picked)

Mr. Pena said Astra's docs are "under ChatGPT and Astra." That fits more than one product, so the question is on the board for him.

### 6a. OpenAI GPT-6 Astra (a model)
- **Endpoints and tool calling:** the model ID is `gpt-6-astra`, and tool calling needs the Responses API. ([Latest model guide](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra), copy of Dec 28)
- **Auth, limits, approvals:** the model guide doesn't cover them. Inference: as an OpenAI API model, it would use path B's auth (section 1); its own limits and approvals:
- Not found in public docs (the model guide).
- Availability: "rolling out today to a limited set of organizations." ([OpenAI announcement](https://openai.com/index/gpt-6-astra/), copy of Dec 25; an announcement, not a docs page)

### 6b. A custom GPT or ChatGPT agent named Astra
- **Auth:** workspace agent access tokens, "scoped to Workspace Agents API operations only." ([Workspace agents auth](https://developers.openai.com/workspace-agents/authentication), copy of Dec 17)
- **Endpoints:** `POST https://api.chatgpt.com/v1/workspace_agents/{id}/trigger`; "The agent's response cannot currently be retrieved through the API." ([Trigger runs](https://developers.openai.com/workspace-agents/trigger-runs), copy of Dec 21)
- Custom GPTs: "They are not a way to embed ChatGPT in an external website or application." ([GPTs in ChatGPT, OpenAI Help Center](https://help-lb.openai.com/en/articles/8554407-gpts-in-chatgpt), undated copy)
- **Tool calling / Limits / Approvals:** Not checked.

### 6c. Wati's Astra Developer Platform
- **Auth:** `"Authorization: Bearer $ASTRA_API_KEY"`; "Keep your key on the server." ([REST quickstart](https://docs.wati.io/docs/astra-rest-api-quickstart), modified Dec 22)
- **Endpoints:** `https://astra-gateway.wati.io/v1/chat` with `agent_id`, `user_id`, `user_query` (and `conversation_id` after the first turn). Replies arrive as server-sent events: "For `AGENT_MESSAGE`, append each `content_delta` to the reply"; "Skip filler events marked `filler: true`"; "At `SESSION_END`, use `session.final_content` when present." "Some chat outcomes return JSON, including HTTP 202." (same page) MCP at `https://astra-mcp.wati.io` ([Astra MCP](https://astra-docs.wati.io/docs/mcp)), though the same page's example uses `https://mcp.wati.io/mcp`.
- **Tool calling:** Not checked.
- **Limits:**
- Not found in public docs (the pages above).
- **Approvals:**
- Not found in public docs (the pages above).

### 6d. Google DeepMind Project Astra
- A "research prototype" offered to trusted testers and through Gemini Live. ([Google blog](https://blog.google/technology/google-deepmind/gemini-universal-ai-assistant/); a blog post, not a docs page)
- **Auth / Endpoints / Tool calling / Limits / Approvals:**
- Not found in public docs (no public developer API found).

---

## Where the platforms differ, for the contract

1. **Direction:** ChatGPT path A calls the app; every other path is the app calling the platform.
2. **Credentials:** bearer API keys (OpenAI, xAI, Gemini's OpenAI-compatible endpoint, Wati); on Vertex, an OAuth access token for the OpenAI-compatible endpoint, with API keys only for testing and express mode; OAuth only (ChatGPT path A). OpenAI, Google and Wati say to keep keys off the browser. Inference: keys belong in a server the person controls, not in the page.
3. **Moving addresses:** xAI's host moved to api.grok.com; Gemini has a current and a legacy API. Base URLs should be settings.
4. **Tool-call shapes:** `function_call` items (OpenAI, xAI Responses) vs `tool_calls` (Chat Completions).
5. **Platform-side approvals:** OpenAI's MCP tool has one; xAI's does not; the Gemini API's and Wati's: not found in public docs; Vertex's: not checked.

## The firm limit still applies

As decided in the meeting, an agent on any connected platform may only **draft** sending, paying, deleting or deploying (and publishing), and must wait for Mr. Pena's approval before any of them happens. No platform's own approval feature replaces that: the gate has to sit in Simgentic, for every platform.

## Not measured
Real behavior, speed and cost of every platform: not measured until Mr. Pena runs a relay with his own keys.

## Corrections to version 2
- ChatGPT plugin auth has no "api_key" type; ChatGPT "cannot present custom API keys."
- ChatGPT supports SSE as well as streaming HTTP.
- xAI's current host is api.grok.com; xAI has remote MCP but no require_approval.
- Gemini's current function calling is the Interactions API; unrestricted keys are rejected.
- Vertex's OpenAI-compatible endpoint takes a Google Cloud token, not an API key.
- Wati's Astra uses `Authorization: Bearer`, not `X-API-Key`, and replies come as content_delta events.
- Added OpenAI's GPT-6 Astra and ChatGPT workspace agents to the Astra candidates.
