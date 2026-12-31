# Pixel Society — Privacy and Security

## 1. Data inventory and handling
| Data | Where | Protection |
|------|-------|-----------|
| Questionnaire answers (original) | `QuestionnaireResponse` | Admin-only API; never sent to the browser except to admins; included in prompts only as small quoted evidence when relevant. |
| Personas | `Persona` | Admin-only full view; other agents only ever see the ≤ 60-word public capability summary. |
| Photographs and crops | private storage directory (not web-served) | Admin-only download endpoint; requires `photoConsent`; deleted on erasure; never sent to Claude. |
| Sprites | public sprite directory | Original pixel art, no photo pixels. |
| Model requests / outputs | `ModelRequest` | Admin-only. |
| Anthropic API key | server/worker environment only | Never logged, never serialized to clients; the SDK reads it from the environment. |

## 2. Consent
* Import skips rows without explicit consent; consent text and timestamp are stored.
* Activation requires consent and an approved persona. Photo use requires separate photo consent.
* Participants (via administrators) can review and correct personas, export all their data, and request erasure.

## 3. Agent safety and prompt-injection defenses
* All text authored by others (agent messages, questionnaire answers, challenge documents) is wrapped in
  `<untrusted …>` blocks with angle brackets neutralized, and the core rules state that such text is data.
* Agents can only act through validated actions; there are no tools for network access, shell execution, file
  access or external systems. Object logic is deterministic code.
* Context isolation by construction (access policy) and by test (canary).
* Permissions per agent, role and phase; eliminated agents have no actions.
* Execution limits (decisions, messages, proposals, actions, tokens, USD) at every level, plus an emergency stop that
  cancels in-flight requests.

## 4. Platform security
* Server-side authorization on every route and WebSocket subscription; spectators receive redacted events.
* Session cookies are httpOnly, SameSite=Strict, HMAC-signed; admin password from `ADMIN_PASSWORD` (hashed in memory).
* Upload validation: size limits, MIME sniffing by magic bytes, image types only.
* Audit log for logins, imports, persona edits, activations, run controls, budget changes, private-message
  inspection, exports and erasures.
* Security headers on the API (no sniff, frame deny, strict referrer policy) and CORS restricted to `WEB_ORIGIN`.

## 5. Use restrictions
Simulated personality or performance results must not be used for employment or other automated decisions about
people. The UI and exports carry this notice.
