# Running your Simgentic relay

The relay lets your own copy of Simgentic use ChatGPT (OpenAI API), Grok, Gemini or Gemini on Vertex AI. It keeps your API keys; the page never sees them. Why: docs/platforms.md (the platforms' own advice to keep keys off the browser). Pages on claude.ai can't reach other services, so the relay only works with a copy you serve yourself.

Running the relay, and paying each platform for its calls, are yours to do. Nothing is deployed for you.

1. Unzip Simgentic and serve it from your own site (for example your Vercel project).
2. On a computer or server you control, with Node 18 or newer (no packages needed):

```
export SIMGENTIC_ORIGIN=https://your-simgentic-site.example
export RELAY_TOKEN=<a long random string you make up>
export XAI_API_KEY=<your key>
export XAI_MODEL=<a model name from xAI's docs>
# any of: OPENAI_API_KEY + OPENAI_MODEL, GEMINI_API_KEY + GEMINI_MODEL,
#         VERTEX_ACCESS_TOKEN + VERTEX_PROJECT + VERTEX_LOCATION + VERTEX_MODEL
node relay/relay.mjs
```

3. Put it behind HTTPS (it listens on 127.0.0.1:8787 by default; HOST and PORT change that).
4. In Simgentic: Settings → Other platforms → relay address and token → Save and check relay. Ready platforms can then be picked under Hire.

Notes:
- A platform is ready only when you name its model: the relay never guesses one.
- Gemini rejects unrestricted keys: restrict yours in Google's console first.
- A Vertex access token (from `gcloud auth print-access-token`) expires; refresh it.
- Wati's Astra stays off until you set ASTRA_CONFIRMED=1, and only if that is your Astra.
- The relay sends no tools to any platform and never carries out anything a model proposes; proposals come back to the page as drafts for your approval.
