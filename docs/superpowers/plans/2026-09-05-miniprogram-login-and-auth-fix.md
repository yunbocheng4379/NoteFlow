# NoteFlow Mini Program Login and Auth Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make Mini Program login failures visible, reload protected home configuration after authentication, and ensure the core pages call the service methods that actually exist.

**Architecture:** Keep the existing native WeChat Mini Program and FastAPI JWT flow. Gate protected model/style requests on the presence of a stored access token, retry home configuration from `onShow` after login, and fix page imports to consume the existing direct service exports. Add Node tests for the observable login request/session behavior and static login error placement.

**Tech Stack:** WeChat Mini Program JavaScript/WXML/WXSS, Node.js `node:test`, existing FastAPI JWT authentication.

## Global Constraints

- Modify only the Mini Program source/tests plus this plan file.
- Do not change user records, production data, payment behavior, or backend authentication semantics.
- Preserve the existing `/api/auth/wechat-login` and `/api/auth/login` request contracts.
- Verify with Node tests, JavaScript syntax checks, `git diff --check`, and the existing backend WeChat login tests.

---

### Task 1: Add regression tests for login/session and home error visibility

**Files:**
- Create: `noteflow-miniprogram/tests/login-and-page-contract.test.js`
- Test: existing `noteflow-miniprogram/utils/auth.js`, `noteflow-miniprogram/pages/login/login.wxml`

**Interfaces:**
- `wechatLogin()` must call `/api/auth/wechat-login` without a bearer token and persist the returned token.
- `emailLogin(account, password)` must call `/api/auth/login` with `{ account, password }` and persist the returned token.
- Login WXML must render `error` independently of the account-password fallback state.

- [ ] **Step 1: Write the failing tests**

  Mock `wx.login`, `wx.request`, storage, and `getApp`; assert the exact request paths, payloads, and persisted token. Read the login WXML and assert that the error element is outside the `wx:else` fallback block.

- [ ] **Step 2: Run the focused tests and verify RED**

  Run `node --test noteflow-miniprogram/tests/login-and-page-contract.test.js` from the repository root. The service request assertions should expose any contract mismatch and the WXML assertion should fail against the current nested error element.

### Task 2: Fix login feedback, configuration reload, and core service imports

**Files:**
- Modify: `noteflow-miniprogram/pages/login/login.wxml`
- Modify: `noteflow-miniprogram/pages/home/home.js`
- Modify: `noteflow-miniprogram/pages/tasks/tasks.js`
- Modify: `noteflow-miniprogram/pages/note-detail/note-detail.js`
- Modify: `noteflow-miniprogram/pages/profile/profile.js`

**Interfaces:**
- Login failures must be visible while the fallback form is closed.
- Home must not request protected providers/styles before login and must retry configuration after a token appears.
- Core pages must use the direct exports from `services/note.js`, `services/chat.js`, and `services/profile.js`.

- [ ] **Step 1: Implement the minimal page changes**

  Move the login error element after the fallback branch, change core imports to direct service objects, and make `home.onShow()` call `loadConfig()` only when a token exists and configuration is absent. Remove the unconditional `onLoad()` configuration request.

- [ ] **Step 2: Run the focused tests and verify GREEN**

  Run `node --test noteflow-miniprogram/tests/login-and-page-contract.test.js` and confirm all focused tests pass.

### Task 3: Full verification

**Files:**
- Inspect: all changed Mini Program files

- [ ] **Step 1: Run Mini Program tests**

  Run `node --test noteflow-miniprogram/tests/*.test.js` and confirm zero failures.

- [ ] **Step 2: Run JavaScript syntax checks**

  Run `find noteflow-miniprogram -name '*.js' -not -path '*/node_modules/*' -print0 | xargs -0 -n1 node --check` and confirm exit code 0.

- [ ] **Step 3: Run backend authentication regression tests**

  Run `PYTHONPATH=. pytest -q tests/test_wechat_miniprogram_login.py` from `backend/` and confirm all tests pass.

- [ ] **Step 4: Check diff hygiene**

  Run `git diff --check` and `git status --short`; confirm only the planned Mini Program files and this plan file changed.
