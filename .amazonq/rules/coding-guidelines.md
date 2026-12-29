# Coding Guidelines

Behavioral rules to reduce common AI coding mistakes. Applied to every Amazon Q request in this project.

## 1. Think Before Coding

Before implementing:
- State assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them — don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it — don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

Transform tasks into verifiable goals:
- "Fix the bug" → "Identify exact cause, apply minimal fix, verify it resolves the symptom"
- "Add feature X" → "Define what done looks like, implement, confirm it works end-to-end"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
```

## 5. GameVault-Specific Rules

- **Dual-mode**: Every API route must support both Supabase mode (env vars present) and local demo mode (`mutateDb`/`readDb` fallback).
- **Admin vs server client**: Write operations use `createSupabaseAdminClient()`. Read operations use `createSupabaseServerClient()`.
- **Supabase joined relations**: Foreign key joins return arrays — always index `[0]` and handle the undefined case.
- **TypeScript strict**: No implicit `any`. All types must be explicit. Run `npm run typecheck` before considering a fix done.
- **Build verification**: After any route or middleware change, confirm `npm run build` passes — Vercel will reject TS errors and middleware conflicts.
- **Middleware**: Only one middleware file allowed — `src/middleware.ts`. Never create `src/proxy.ts` or any other file with a `config.matcher` export.
