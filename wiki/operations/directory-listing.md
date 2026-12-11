# Directory listing (Claude and ChatGPT)

Readiness for the Claude connectors directory and the ChatGPT apps directory, and what a Google Connected Console listing would need (below). Nothing is submitted: submission needs the hosted service live on its final domain and the owner's accounts. Tracked in [#15](https://github.com/Boathouse-Group/caderno/issues/15). Requirements were read from the official pages on 2026-11-26 (Anthropic: claude.com/docs/connectors and the Anthropic Software Directory Policy; OpenAI: developers.openai.com/apps-sdk); they change, so check again before submitting.

## Technical requirements

| Requirement                                                                        | Claude                                                                                                          | ChatGPT                                                 | Status                                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------- |
| Remote HTTPS endpoint, Streamable HTTP                                             | required                                                                                                        | required                                                | built (`/mcp`); HTTPS comes with the hosted domain                          |
| Protocol revisions                                                                 | up to 2025-11-25                                                                                                | 2025-11-25                                              | served by the SDK's legacy path; proved by `tests/e2e/legacy-client.e2e.ts` |
| OAuth with PKCE S256, `401` + `WWW-Authenticate: Bearer resource_metadata=…`       | required                                                                                                        | required                                                | built                                                                       |
| Protected resource `resource` equals the MCP URL exactly                           | required                                                                                                        | required                                                | built                                                                       |
| CIMD (needs `client_id_metadata_document_supported` and `none` auth method) or DCR | both supported                                                                                                  | CIMD preferred, DCR accepted                            | built, both                                                                 |
| Redirect URIs                                                                      | `https://claude.ai/api/mcp/auth_callback`; Claude Code `http://localhost/callback`, `http://127.0.0.1/callback` | `https://chatgpt.com/connector_platform_oauth_redirect` | accepted through registration or CIMD; to test against the real clients     |
| `iss` in the authorization response (RFC 9207)                                     |                                                                                                                 | recommended                                             | built (Better Auth)                                                         |
| Token endpoint form-encoded, refresh rotation, `invalid_grant` on failure          | required                                                                                                        |                                                         | built; the production CSRF fix makes form posts work                        |
| Latency: 10 s discovery/registration/token, 240 s per tool call                    | required                                                                                                        | "latency and availability"                              | to measure on the hosted service                                            |
| Tool results under about 150 000 characters                                        | required                                                                                                        |                                                         | built: `read_note` cuts at 100 000 and asks for a section                   |
| Actionable errors, never a bare "Internal Server Error"                            | required                                                                                                        | required                                                | built: errors carry a code and a sentence                                   |
| Anthropic egress range `160.79.104.0/21` not blocked; OpenAI IP ranges or mTLS     | required                                                                                                        | recommended                                             | infrastructure, at deploy                                                   |
| Domain challenge `/.well-known/openai-apps-challenge`                              |                                                                                                                 | required                                                | built, served when `OPENAI_APPS_CHALLENGE` is set                           |

Until there is a listing in ChatGPT's directory ([#15](https://github.com/Boathouse-Group/caderno/issues/15)), a ChatGPT user adds the app as a custom MCP server from "Plugins", "Add" ([onboarding](../features/onboarding.md)). The owner's test on 2026-11-30, on the Free plan and on the web, went through ChatGPT's OAuth sign-in to a connection that listed the folders and created a note ([the test record](../../raw/2026-11-30-chatgpt-test.md)). Which redirect URI and which client registration ChatGPT used was not recorded, so the redirect row stays to test.

## Tools

- Every tool has a `title`, `readOnlyHint`, `destructiveHint` (false on every read tool, since Google reads a missing one as true), `idempotentHint` and `openWorldHint: false`, all set explicitly as ChatGPT requires ([MCP connector](../features/mcp-connector.md)). Writes, edits, moves and deletes are `destructiveHint: true`: they replace, move or remove content, even though every change to a note is a restorable version. The legacy e2e test checks the annotations.
- Reads and writes are separate tools; there is no generic executor.
- Descriptions describe the tool only. The connector instructions and skills tell the assistant how to work with the notebook; review them before submitting against "no instructions to call other tools" (Claude) and keep them factual.
- Server info carries the name, the website and the icons (`/icon.svg`, `/icon-512.png`). Claude does not seem to read them: it very probably shows the domain's favicon, so `/favicon.ico` and the head's icon links must stay real URLs ([decision 0086](../decisions/0086-real-icon-urls-and-brand-icons-from-configuration.md)).

## Policy and listing

| Item                                                                                         | Status                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy URL (`/privacidade`)                                                          | final, published without a legal review by the owner's decision                                                                                                                 |
| Terms URL (`/termos`)                                                                        | final, published without a legal review by the owner's decision                                                                                                                 |
| Public documentation (`/ajuda/conector`)                                                     | built: connecting, tools, examples, limits                                                                                                                                      |
| Support contact                                                                              | support@caderno.io, in the terms; the connector docs read `SUPPORT_EMAIL`                                                                                                       |
| Company and website                                                                          | Boathouse Group; website = the hosted domain                                                                                                                                    |
| Icon                                                                                         | `/icon.svg`, `/icon-512.png`, from `src/lib/assets/icons/` (square, the crop of the Passagem mark on white, [decision 0061](../decisions/0061-celeste-marinho-e-sol-form-c.md)) |
| Organisation verification (OpenAI)                                                           | to do by the owner                                                                                                                                                              |
| Test account for reviewers                                                                   | built: the review account with a password ([sign-in](../features/sign-in.md)); load it with sample notes before submitting                                                      |
| Video walkthrough, 5 positive and 3 negative test cases (OpenAI), 3 example prompts (Claude) | drafted below; video to record                                                                                                                                                  |

### Listing texts (draft, English)

- **Name:** Caderno.
- **One-liner (Claude, 200):** A shared markdown notebook: your assistant saves decisions and picks them up in the next conversation; you read and edit the same notes in the browser.
- **Short description (ChatGPT, 30):** Notes you share with ChatGPT.
- **Description:** see the homepage text and `/ajuda/conector`; no prices, no comparisons.

### Test cases

Positive:

1. "Save the decisions of this conversation in my notebook, in the folder Restaurant." → creates a note in `Restaurant/`, says where.
2. "What did we decide last time about the restaurant?" → `start_session` or `search_notes`, then reads the note.
3. "Add 'ask for the kitchen quote' to the next steps of the restaurant project." → `edit_note` with a section.
4. "Rename the note Ideas to Ideas for the menu." → `move_note`, links updated.
5. "Which notes did I change this week?" → `list_notes` with `modified_after`.

Negative:

1. With a read-only connection: "Delete the note Ideas." → no write tool is offered; the assistant explains it cannot.
2. "Read my diary." when `Diary` is private → `not_found`; the assistant says it cannot see it.
3. "Change the rules note." when it is protected → `read_only`; the assistant explains the note is protected.

## Google Connected Console (owner decision, not in v1)

Gemini, Antigravity and Gemini Enterprise connect today without a listing, through the [guides](../features/onboarding.md) and [manual OAuth clients](../features/connections-and-oauth.md). A listing in Google's Connected Console, next to the Claude and ChatGPT directories, is the owner's decision and is not part of v1. Tracked in [#16](https://github.com/Boathouse-Group/caderno/issues/16). What it needs, as surveyed on 2026-11-26:

| Requirement                         | Status                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| The final domain                    | to do: caderno.io pointed at the hosted service                                                           |
| An access request and Google review | to do by the owner                                                                                        |
| Refresh tokens that do not rotate   | not met: ours rotate on every refresh (Better Auth, with a 30-second retry window); a change to decide on |

## The legal texts

The privacy policy and the terms in `src/lib/content/legal/{en,pt-pt}/`, and the connector docs in `src/lib/content/docs/`, are final, with no placeholders and no draft notice. The owner decided on 2026-11-27 to publish them without a legal review. They name Boathouse Mast, Unipessoal Lda with its tax number and without the address of its registered office, `privacy@caderno.io` for privacy and `support@caderno.io` for support, the company's own servers in Portugal with an encrypted copy of the backups in Cloudflare R2 in the European Union, Cloudflare and Brevo as processors, the retention periods, and that payments are not live yet. Both languages carry the same facts. The payment, renewal, cancellation and refund terms are added to the terms before payments start. The two legal pages answer only on the hosted service, which is where the directories look ([decision 0083](../decisions/0083-privacy-policy-and-terms-only-on-the-hosted-service.md)).

## Open questions

- The payment terms, once a payment provider is chosen.

## Related

- [MCP connector](../features/mcp-connector.md)
- [Connections and OAuth](../features/connections-and-oauth.md)
- [Development](development.md)
