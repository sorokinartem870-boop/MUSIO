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
