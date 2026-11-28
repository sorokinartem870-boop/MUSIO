# Luma messenger integration audit

Status: preparation branch only; no production files, Supabase schema, Auth settings, or deployments changed.

## Candidate

- Upstream: https://github.com/luma-trix/lumatrix
- License: MIT (retain the upstream license and copyright notices when redistributing modified source).
- Stack: React 19, TypeScript, Vite, Supabase Auth/Postgres/Realtime/Storage/Edge Functions, LiveKit, PWA.
- Main capabilities documented upstream: direct and group conversations, replies/edits/forwards, reactions, read/unread states, typing presence, media and voice messages, polls, status updates, WebRTC direct calls and LiveKit conferences.

## MUSIO requirements

Keep the existing MUSIO landing/invitation site, logo/brand, registration/login flow, Supabase Auth project, and the current published site unchanged until the replacement passes testing.

## Compatibility findings

1. MUSIO currently serves a static HTML/CSS/JavaScript application. Luma is a separate React/Vite application and needs a build/deployment integration.
2. Both projects use Supabase, but sharing the Supabase project does not make their database schemas compatible.
3. Luma's `supabase/schema.sql` creates/requires its own conversation model and enums (including `conversation_kind`, `member_role`, `message_kind`), while MUSIO already has its own `conversations`, `conversation_members`, and `messages` schema and working RPCs. Applying Luma's schema directly to MUSIO is unsafe and is explicitly not part of this branch.
4. Luma's AuthGate currently includes its own login/signup/reset UI. MUSIO must remain the only entry point: the Luma app must consume the already-authenticated Supabase session and must not create a second account or replace MUSIO's auth flow.
5. Luma's README documents a LiveKit token Edge Function and additional secrets for conference calls. Those secrets/services are not configured by this audit. Do not enable group calls until separately configured and tested.
6. Luma's account-deletion Edge Function must not be deployed as part of a messenger UI import without a separate review, because it can delete Auth users and stored data.

## Safe implementation sequence

1. Vendor the upstream source into an isolated folder/branch while retaining its MIT license and attribution.
2. Build the React app independently and verify the build.
3. Replace Luma's AuthGate with a MUSIO session bridge (same Supabase project, existing signed-in session); remove/disable Luma signup/login screens in the MUSIO entry path.
4. Adapt data access to the existing MUSIO schema, or design a separately prefixed schema with explicit RLS and profile mapping. Do not run Luma's stock schema against the existing MUSIO database.
5. Keep the existing landing/invitation site and route only the authenticated app area to the new messenger.
6. Test with two accounts, direct/group chats, uploads, realtime, sign-out, mobile layout, and permissions before any merge or deployment.

## Current branch

`feature/luma-messenger` was created from `feature/full-musio-messenger`. This preserves the current MUSIO work and isolates the experiment. No changes have been made to `main` or the live Supabase project.


## Integration work completed in this branch

- Added `supabase/migrations/20261128030000_luma_messenger_compatibility.sql`. It extends MUSIO's existing tables additively, adds the missing reactions, hidden/starred message, call-signalling and poll-vote tables, adds the profile relationship needed by PostgREST nested selects, and hardens profile visibility.
- The migration was executed inside an explicit `BEGIN ... ROLLBACK` test transaction against the connected MUSIO project. The SQL completed without errors and the rollback discarded all DDL changes. The live schema is therefore still unchanged.
- The Luma direct-chat and group-creation UI now call MUSIO's existing authenticated RPCs instead of inserting membership rows directly.
- Profile discovery is filtered to `profile_visibility='everyone'`; the database profile SELECT policy is also narrowed to the signed-in user or profiles marked visible.
- Message deletion-for-everyone now uses MUSIO's soft-delete field. Per-user hidden messages are filtered when a conversation is loaded.
- Avatar upload uses MUSIO's existing public `avatars` bucket. Chat media uses the existing private `chat-media` bucket.
- Added a MUSIO session gate; the Luma app reuses the same Supabase project/session and has no separate signup form. The existing landing/registration page routes signed-in users to `/MUSIO/messenger/`.
- Added a MUSIO PWA icon/manifest theme and a GitHub Pages workflow that stages the existing landing site alongside the built messenger.

## Not enabled yet

- LiveKit group conferences remain disabled until a separately reviewed LiveKit deployment and token configuration exist.
- Moments/status and billing/paywall are not part of this first compatibility pass. The Moments navigation entry is hidden and paywall remains disabled.
- Typing presence now uses a private Realtime channel with membership-scoped policies on `realtime.messages` (the Realtime schema itself is not modified).\n- The compatibility migration has **not** been applied permanently to the live Supabase project.
- The new Pages workflow extracts the existing public `anon` key and project URL from MUSIO's current `app.js`, verifies the JWT role is `anon`, and reuses them for the browser build; GitHub Pages must use the GitHub Actions deployment source before it can publish.
- A local production build and browser/two-account tests have not yet been run. The local environment could not resolve GitHub for a clone, so the checked-in workflow is the next build verification step.

## Release preparation — 2026-11-28

- The feature module was restored to a single copy after removing duplicated source content; all eight expected exports are present once.
- The GitHub Actions build is the next release gate. The messenger is not ready to publish until TypeScript/Vite build succeeds and the deployment configuration plus Supabase compatibility migration are reviewed.
- Production publication remains gated: this branch build must not deploy Pages; the workflow deploy job is restricted to `main`.
- The Supabase compatibility migration remains unapplied to production. Apply only after a separate reviewed approval and backup/rollback plan.
- Browser checks still required: existing MUSIO login/session handoff, direct and group messaging across two accounts, media upload/download, notifications, and mobile layout.

## Additional release security and Realtime review — 2026-11-28

A read-only review of the current production Supabase project found that only `conversation_members` and `messages` are presently in the `supabase_realtime` publication. The Luma client subscribes to `call_sessions`, `call_signals`, `message_reactions`, and `poll_votes`; those subscriptions would not emit Postgres Changes until the tables are added to the publication.

The compatibility migration was updated to:
- Add those four event tables to `supabase_realtime` idempotently.
- Add a trigger that makes call identity fields immutable and restricts call-state transitions, while retaining the existing client call flow.
- Revoke anonymous/public execution of `is_conversation_member` and revoke direct execution of the auth user trigger function.

The complete migration was executed inside an explicit transaction and rolled back successfully. A follow-up read-only query confirmed no columns/tables/publication entries or function ACL changes persisted in production.

Current production advisor findings still include pre-existing executable SECURITY DEFINER functions and disabled leaked-password protection. The migration addresses the two anonymous function ACL findings above, but these findings remain on production until an approved migration is applied and advisors are rerun.

Release remains blocked on a separate approved production migration, two-account browser testing, and confirming GitHub Pages is configured to deploy from GitHub Actions. No production schema or Pages deployment was changed during this review.

- Direct-call RLS is restricted to one-to-one conversations; a trigger prevents changing call identity fields and enforces valid state transitions.
- Tightened poll-vote insert RLS: authenticated chat members can only vote for an existing option index, and cannot add votes after the poll is marked closed. This is a migration-only change and has not been applied to production.
- Existing `chat-media` bucket policies were reviewed read-only: uploads and reads are limited to authenticated conversation members, and the bucket limit matches the client-side 50 MB limit.
- The migration, including these call restrictions and the Realtime publication changes, was re-tested inside `BEGIN ... ROLLBACK` and completed successfully.

## Main-branch compatibility review — 2026-11-28

- Compared the current `main` landing app with the integration branch: all 72 named root JavaScript functions found on `main` are present on the integration branch, all 53 landing-page element IDs are present, and all 289 CSS ID selectors from `main` are present. The integration branch adds group-management code and markup rather than dropping those checked entry points. This is a static compatibility check, not a browser regression test.

## PWA and CI follow-up — 2026-11-28

- Fixed both PWA shortcut icon references: they pointed to a non-existent `icon-192.png`; shortcuts now use the bundled `icons/icon.svg`.
- Added the repository's existing `npm run lint` command to the release workflow before the build, scoped to `src` so third-party dependencies are excluded. The lint step, TypeScript/Vite build, site assembly, Pages configuration and artifact upload all passed on commit `7b6acd62c108c8dc2dd189b8b5070310c95e51b6`.
- Confirmed the PWA shortcut query parameters (`action=new-chat` and `section=calls`) are handled by the messenger's startup routing.
- Hardened the MUSIO auth gate against a session-restore race: the auth-state subscription is registered before `getSession()`, and a stale session snapshot cannot overwrite a newer sign-in/sign-out event. The gate also handles a rejected session-restore promise and exits its loading state instead of leaving the user on an endless spinner.
- Scoped GitHub Actions concurrency by branch so a feature-branch build cannot cancel a Pages deployment running from `main`. The auth and workflow changes passed lint, TypeScript/Vite build, site assembly and Pages artifact upload on commit `147620f0681874c3b2c6525c32352efadca09e92`.
- No browser session or two-account test has been performed. The Pages settings endpoint is not available through the connected GitHub integration, so the repository's Pages source still needs owner-side confirmation.

## Messenger call-path follow-up — 2026-11-28

- Fixed notification icon URLs to use the bundled `icons/icon.svg`; the messenger no longer requests the removed `icon-192.png` asset for system notifications.
- Hardened direct WebRTC call setup: the client now waits for the Supabase Realtime `call_signals` channel to reach `SUBSCRIBED` (with a bounded timeout) before querying initial signaling messages, instead of relying on a fixed 500 ms delay.
- Added a pending ICE-candidate queue. Candidates received before the remote offer/answer is installed are buffered and applied immediately after `setRemoteDescription`, avoiding the common early-candidate race that can prevent calls from connecting.
- These are source-level fixes only. A successful CI build and two-device call test are still required; no production database migration or Pages deployment was performed.

## Per-user history and media forwarding follow-up — 2026-11-28

- Fixed per-user chat clearing: conversation previews and message history now respect the membership row's `cleared_at` timestamp, so messages from before a user's clear action do not reappear after reopening or refreshing the chat. The clear action also updates the local conversation preview, and incoming message events are checked against the clear timestamp.
- Fixed forwarding of stored media between conversations. Attachments are now downloaded by the forwarding member and copied into the destination conversation's own storage path before the forwarded message is inserted; failed message insertion removes the copied object. The copied extension is constrained to a short alphanumeric suffix.
- These changes are source-reviewed and committed on the feature branch. They do not alter the production schema or publish the site; the new CI run and browser/two-account tests remain required.

## Message visibility and deletion follow-up — 2026-11-28

- Completed the per-user history-clear fix with a current in-memory clear-timestamp reference for Realtime callbacks, preventing a delayed pre-clear event from repopulating the chat after the clear action.
- Fixed media forwarding across conversations by copying the private Storage object into the destination conversation's folder and updating the forwarded message metadata; the copied object is cleaned up if the message insert fails.
- Fixed delete-for-everyone rendering: messages carrying `deleted_at` now render a deletion notice instead of continuing to display their original image, audio, video, or file attachment.
- CI and browser/two-account verification for these newest commits are pending. Production Supabase and Pages remain unchanged.

## Final compile verification for this pass — 2026-11-28

- The first CI build exposed a TypeScript inference issue in the new cross-conversation media-forwarding metadata assignment (`path` was not accepted on the inferred object type). The metadata variable now has an explicit `Record<string, unknown>` type.
- Re-ran the complete feature-branch workflow on commit `dcbda6e882420756df41b375bded6fc832092b54`: source lint, TypeScript/Vite build, site assembly, Pages configuration and artifact upload all passed. The deploy job was skipped because this is still the feature branch.
- Delete-for-everyone now clears the message metadata as well as replacing the body and setting `deleted_at`, so attachment paths and location data are no longer retained in the message row after deletion.
- The follow-up CI run on commit `347fe4eeb9cad2e3338fd03a410c11178ed34378` also passed lint, TypeScript/Vite build, site assembly, Pages configuration and artifact upload. The deploy job was skipped on the feature branch.
- The chat list now receives message UPDATE events so edits and delete-for-everyone update the preview; delete-for-me refreshes the preview after adding the user's hidden-message record.
- No production schema migration, merge, or Pages deployment was performed. Two-account and browser tests remain outstanding.

## Chat-list privacy fallback — 2026-11-28

- Hardened conversation-list loading so failures in membership, conversation, participant, or latest-message queries do not replace the current list with incomplete data.
- If the per-user `message_hidden` lookup fails, all candidate previews in that refresh are suppressed rather than risking display of a message the user hid.
- This is a fail-closed UI fallback; it does not change RLS, database schema, Storage policies, or production data.
- CI for the follow-up commit is pending. Browser and two-account regression tests remain outstanding.

## Landing page and registration preservation check — 2026-11-28

- Compared the complete landing-page HTML block between `main` and `feature/luma-messenger`: byte-for-byte identical.
- Compared the existing auth dialog markup: byte-for-byte identical.
- Reviewed the registration handler: it still calls the existing username signup flow, authenticates with the existing login flow, stores the returned Supabase session, and only then redirects to `/MUSIO/messenger/`.
- Parsed root `app.js` successfully with the JavaScript parser; CSS brace counts are balanced on both branches.
- These are static source checks, not browser tests. No production files were deployed or changed.

## Failed media-send cleanup — 2026-11-28

- If a media message or uploaded custom sticker cannot be inserted into `messages` after its Storage upload succeeds, the client now removes the just-uploaded object from `chat-media`.
- This prevents orphaned private media objects from accumulating after a failed message insert. The existing user-facing error notice is preserved.
- Cleanup uses the same authenticated user's upload path, so no broader Storage policy is required.
- CI verification is running for commit `cfa54149b90532fc78dc9ba2cb7af2087926c157`; no production database or Pages changes were made.

## Call lifecycle and private search follow-up — 2026-11-28

- Direct WebRTC setup failures now stop any locally acquired media tracks, close the peer connection/channel, and mark the call session ended instead of leaving a stale ringing call behind.
- Direct-call signaling insert errors now produce a visible in-call status message. Call-session terminal updates are also observed by both participants so a remote hangup or failed setup tears down the other side's media session.
- Global message search now filters out messages deleted for everyone, messages hidden by the current user, and messages older than that user's per-conversation `cleared_at` timestamp. If the membership or hidden-message checks fail, search results are suppressed rather than exposing potentially hidden history.
- Feature-branch CI passed lint, TypeScript/Vite build, site assembly, Pages configuration and artifact upload on commit `d309504e1953d7803246b52de6001ff3a821c9e2`; the deploy job was skipped as expected for a feature branch.
- These are client-side/source changes only. They have not been verified in a two-account browser/device test; no production migration, merge, or Pages deployment was performed.


## Final code/build gate updates — 2026-11-28

- Message composer send/edit operations now capture the originating conversation and only update the visible composer when that conversation remains active, preventing delayed requests from leaking text into another chat.
- Draft persistence now writes on explicit composer input rather than a render effect, avoiding stale draft values being written into a newly selected conversation during a fast chat switch. Failed sends restore the draft for the originating conversation when it is still active.
- Reaction and chat-list actions surface backend errors rather than optimistically claiming success. Incoming-call alerts are cleared when the corresponding call session is ended, declined, or missed.
- GitHub Actions build for commit `6f04c0c30a3975b2759fc7b54f6ffaaaffafb96d` passed. The newest draft-persistence correction is commit `6344a6c50ae3a836c10bcb85d9fa0a109e2193a8`; its CI build is queued/in progress and must pass before closing this gate.
- This is source/build verification only. No browser, two-account, two-device, mobile-permission, or live-call test has been performed. No production Pages deployment or Supabase migration has been performed.
