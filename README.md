# mcp-video-understand

A remote [MCP](https://modelcontextprotocol.io) server that lets an AI assistant ask a
video-capable model questions about a YouTube video: what happens in it, what is said or shown on
screen, which game or product it shows, where something happens (with timestamps), and so on.

It is the remote counterpart of
[omp-video-understand](https://github.com/johngrimes/omp-video-understand). Requests go through
[OpenRouter's video input API](https://openrouter.ai/docs/guides/overview/multimodal/videos) with
Gemini, pinned to Google AI Studio, the only Gemini provider that accepts YouTube URLs.

The server is an OAuth 2.0 protected resource, following the
[MCP authorization spec](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization):
clients such as Claude find the authorization server from the server's protected resource metadata
and sign the user in there. It issues no tokens itself. The reference deployment is
`https://video-understand.grimes.id.au/mcp`, secured by
[Signet](https://github.com/aehrc/signet) at `https://auth.grimes.id.au/t/gp/e/video-understand`.

## The tool

`video_understand` takes two parameters:

| Parameter | Description                                                                         |
| --------- | ----------------------------------------------------------------------------------- |
| `source`  | A YouTube link in any form: `watch`, `shorts`, `youtu.be`, `live`, `embed`.          |
| `prompt`  | The question or instruction about the video. Ask for timestamps or on-screen text.  |

Only YouTube links are accepted. Other sites (TikTok, X, Instagram) and video files are refused
with a tool error, without calling OpenRouter. The model is fixed by the server (`VIDEO_MODEL`).
Each call costs OpenRouter credit; the server logs one JSON line per call with the user's subject,
the client, the video, the model, the token counts and the cost.

## Connecting from Claude

Signet has dynamic client registration turned off, so each MCP client is registered in Signet first
and given a client ID and secret. Claude's is `claude-video-understand`, with the redirect URIs
`https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`. Signet
stores only a hash of the secret; the reference deployment keeps the secret itself in the
`signet-claude-client` Secret of the `video-understand` namespace (see gc-flux). If it is lost,
rotate it in the Signet console.

In Claude (claude.ai, Desktop or mobile), open Settings → Connectors → Add custom connector, enter
`https://video-understand.grimes.id.au/mcp`, and under Advanced settings enter the client ID and
secret. Claude sends you to Signet to sign in and allow access. Only Signet users who have been
given access to the `video-understand` endpoint can sign in.

## Authorization

- `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-protected-resource`
  ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)) name `<PUBLIC_URL>/mcp` as the resource,
  `OAUTH_ISSUER` as the only authorization server, `video` as the scope and the `Authorization`
  header as the only way to send a token.
- A request to `/mcp` without an `Authorization` header gets `401` with
  `WWW-Authenticate: Bearer scope="video", resource_metadata="<metadata URL>"`; one with an invalid
  token gets the same challenge plus `error="invalid_token"`. A valid token without the `video`
  scope gets `403` with `error="insufficient_scope"`.
- An access token must be a JWT signed with an asymmetric algorithm by a key published at
  `<OAUTH_ISSUER>/jwks`, with `iss` equal to `OAUTH_ISSUER`, `aud` containing `<PUBLIC_URL>/mcp`,
  a `sub`, and an unexpired `exp`.
- If the issuer's keys cannot be fetched, `/mcp` answers `500` rather than `401`, so clients keep
  their tokens through an authorization server outage.

The MCP endpoint is stateless Streamable HTTP: it serves the 2026-07-28 protocol revision and the
2025 revisions (a fresh server per request; `GET` and `DELETE` answer `405`).

## Configuration

| Variable             | Required | Description                                                                         |
| -------------------- | -------- | ----------------------------------------------------------------------------------- |
| `PUBLIC_URL`         | yes      | Public origin, e.g. `https://video-understand.grimes.id.au`. `/mcp` is appended.    |
| `OAUTH_ISSUER`       | yes      | Authorization server issuer, e.g. `https://auth.grimes.id.au/t/gp/e/video-understand`. |
| `OPENROUTER_API_KEY` | yes      | OpenRouter API key.                                                                 |
| `VIDEO_MODEL`        | no       | OpenRouter model. Defaults to `~google/gemini-flash-latest`.                        |
| `PORT`               | no       | Listening port. Defaults to `3000`.                                                 |

`PUBLIC_URL` and `OAUTH_ISSUER` must be `https` URLs, except `http://localhost` for local testing.

## Deployment

CI publishes the image `ghcr.io/johngrimes/mcp-video-understand:sha-<commit>` and the Helm chart
`oci://ghcr.io/johngrimes/charts/mcp-video-understand`, pinned to that image, on every push. Charts
from `main` are versioned `<chart version>-main.<run number>`; charts from other branches are
`0.0.0-branch.<run number>`, which sort below every `main` chart.

The reference deployment lives in [gc-flux](https://github.com/johngrimes/gc-flux), which follows
the newest chart: once `main` has published a chart, merging to `main` deploys. The chart reads the
OpenRouter key from an existing Secret (`openRouter.existingSecret`); see
[`helm/mcp-video-understand/values.yaml`](helm/mcp-video-understand/values.yaml) for the values.

The authorization server must have an endpoint whose audience is exactly `<PUBLIC_URL>/mcp`, a rule
granting the `video` scope for the authorization code grant, and a registered client for each MCP
client.

## Development

```sh
bun install
bun run check   # type check
bun test        # unit and integration tests
```

To run it locally against a real authorization server:

```sh
PUBLIC_URL=http://localhost:3000 OAUTH_ISSUER=https://auth.example.org OPENROUTER_API_KEY=... bun start
```

## License

[MIT](LICENSE)
