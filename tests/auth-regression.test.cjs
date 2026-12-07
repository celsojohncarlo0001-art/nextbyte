const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extract(start, end) {
  const first = html.indexOf(start);
  const last = html.indexOf(end, first + start.length);
  assert.notEqual(first, -1, `Missing current source boundary: ${start}`);
  assert.notEqual(last, -1, `Missing current source boundary: ${end}`);
  return html.slice(first, last);
}

const authActions = extract('function authErrorMessage(error,flow){', '\nfunction vWelcome(){');
const recoveryActions = extract('async function resetPassword(){', '\n/* FIX 5: honest label');
const workspaceActions = extract('async function loadWorkspace(user,loadEpoch){', '\nfunction getAuthRedirectUrl(){');
const workspaceInvalidation = extract('function invalidateAuthWorkspaceLoads(){', '\nfunction supabaseAuthStorageKey(){');
const callbackActions = extract('function getAuthRedirectUrl(){', '\n/* ============================================================\n   NEXTBYTE MUSIC');
const renderAction = extract('function render(){', '\nfunction afterRender(');
const authViewActions = extract('function toggleAuthPassword(id,button){', '\nfunction subjectById(');

function makeBase(overrides = {}) {
  const route = { hash: '#/login' };
  const inputs = Object.create(null);
  const timerQueue = [];
  const toasts = [];
  const renderedRoutes = [];
  let renderCount = 0;
  const history = { lastUrl: undefined, replaceState(_state, _title, url) { this.lastUrl = url; } };
  const ctx = {
    URL,
    URLSearchParams,
    console: { error() {}, warn() {} },
    document: {
      getElementById(id) { return inputs[id] || null; },
      title: 'NEXTBYTE',
      querySelector() { return null; },
      get documentElement() { return { classList: { toggle() {} }, dataset: {}, style: {} }; }
    },
    window: {
      location: { protocol: 'https:', href: 'https://nextbyte.example/index.html' },
      history,
      sessionStorage: { removeItem() {} }
    },
    location: route,
    navigator: { onLine: true },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    AUTH_VIEWS: ['welcome', 'login', 'register', 'reset-password'],
    AUTH_STATE_SUBSCRIPTION: null,
    AUTH_WORKSPACE_LOADS: Object.create(null),
    AUTH_WORKSPACE_EPOCH: 0,
    LAST_AUTH_USER_KEY: 'nextbyte_last_authenticated_user',
    UI: {
      loginErr: {}, regErr: {}, resetErr: {}, loginNotice: '',
      loginEmail: '', regName: '', regEmail: '',
      loginBusy: false, registerBusy: false, oauthBusy: false, resetBusy: false,
      passwordRecovery: false
    },
    S: {
      auth: { isAuthenticated: false, user: null },
      sessions: [], subjects: [], tasks: [], notes: [], rooms: [],
      activities: [], weekly: [], offlineMusic: [],
      notifications: {}, settings: {}, focus: {}, music: { favorites: [], playlists: [] }
    },
    SAVE_TIMER: null,
    saveTimer: null,
    NOTE_DIRTY: false,
    timerQueue,
    toasts,
    renderedRoutes,
    get renderCount() { return renderCount; },
    inputs,
    ic() { return '<svg></svg>'; },
    esc(value) { return String(value == null ? '' : value); },
    logo() { return '<div></div>'; },
    themeToggleBtn() { return '<button></button>'; },
    setTimeout(fn) { timerQueue.push(fn); return timerQueue.length; },
    clearTimeout() {},
    render() { renderCount++; renderedRoutes.push(route.hash); },
    toast(message) { toasts.push(message); },
    go(pathname) { route.hash = `#${pathname}`; },
    resolve() { return { view: route.hash.slice(2).split('/')[0] || 'welcome' }; },
    profileFromUser(user) { return { id: user.id, email: user.email || '' }; },
    defaultState() {
      return {
        auth: { isAuthenticated: false, user: null },
        sessions: [], subjects: [], tasks: [], notes: [], rooms: [],
        activities: [], weekly: [], offlineMusic: [],
        notifications: {}, settings: {}, focus: {},
        music: { favorites: [], playlists: [], active: 'none', repeat: 'off', volume: 80 }
      };
    },
    normalizeYoutubeMusicState() {},
    cacheWorkspaceSnapshot() {},
    restoreWorkspaceSnapshot() { return false; },
    syncOfflineMusicTracks: async () => {},
    syncPendingProfileAvatar: async () => {},
    applyTheme() {},
    restoreIframes() {},
    ...overrides
  };
  vm.createContext(ctx);
  return ctx;
}

function evaluate(ctx, source) {
  vm.runInContext(source, ctx, { filename: 'index.html(auth extraction)' });
}

function createWorkspaceDb(ctx, queryForUser = async () => ({ data: null, error: null })) {
  ctx.dbClient = {
    from(table) {
      assert.equal(table, 'user_workspaces');
      return {
        select() { return this; },
        eq(column, userId) {
          assert.equal(column, 'user_id');
          this.userId = userId;
          return this;
        },
        maybeSingle() { return queryForUser(this.userId); }
      };
    },
    auth: {}
  };
}

function createAuthBootstrapDb(ctx, session = null, queryForUser = async () => ({ data: null, error: null })) {
  const listeners = [];
  let workspaceQueryCount = 0;
  ctx.dbClient = {
    from(table) {
      assert.equal(table, 'user_workspaces');
      return {
        select() { return this; },
        eq(column, userId) {
          assert.equal(column, 'user_id');
          this.userId = userId;
          return this;
        },
        maybeSingle() { workspaceQueryCount++; return queryForUser(this.userId); }
      };
    },
    auth: {
      onAuthStateChange(callback) {
        listeners.push(callback);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() { return { data: { session }, error: null }; }
    }
  };
  Object.defineProperty(listeners, 'workspaceQueryCount', { get() { return workspaceQueryCount; } });
  return listeners;
}

async function loginSignupGroup() {
  const ctx = makeBase();
  let receivedCredentials = null;
  let loginRequestCount = 0;
  let resolveLogin;
  let signupRequest = null;
  let signupRequestCount = 0;
  let resolveSignup;
  let workspaceLoads = 0;
  ctx.inputs.lgEmail = { value: 'sample@example.test' };
  ctx.inputs.lgPw = { value: 'synthetic-password' };
  ctx.inputs.rgName = { value: 'Test Student' };
  ctx.inputs.rgEmail = { value: 'new.student@example.test' };
  ctx.inputs.rgPw = { value: 'synthetic-password' };
  ctx.inputs.rgCf = { value: 'synthetic-password' };
  ctx.loadAuthenticatedWorkspace = async () => { workspaceLoads++; return true; };
  ctx.getAuthRedirectUrl = () => 'https://nextbyte.example/index.html';
  ctx.dbClient = {
    auth: {
      signInWithPassword: async ({ email, password }) => {
        loginRequestCount++;
        receivedCredentials = { email, password };
        return new Promise((resolve) => {
          resolveLogin = () => resolve({ data: { user: { id: 'login-user', email } }, error: null });
        });
      },
      signUp: async ({ email, password, options }) => {
        signupRequestCount++;
        signupRequest = { email, password, options };
        return new Promise((resolve) => {
          resolveSignup = () => resolve({
            data: { user: { id: 'signup-user', email, identities: [{ id: 'synthetic' }] }, session: null },
            error: null
          });
        });
      }
    }
  };
  evaluate(ctx, authActions);

  ctx.inputs.lgEmail.value = 'not-an-email';
  await ctx.doLogin();
  assert.equal(receivedCredentials, null, 'invalid Markdown email must be rejected before the Supabase mock');
  assert.match(ctx.UI.loginErr.email, /valid email/);

  ctx.inputs.lgEmail.value = 'sample@example.test';
  const firstLogin = ctx.doLogin();
  await Promise.resolve();
  await ctx.doLogin();
  assert.equal(loginRequestCount, 1, 'repeated login submissions only send one request');
  resolveLogin();
  await firstLogin;
  if (!receivedCredentials
      || receivedCredentials.email !== 'sample@example.test'
      || receivedCredentials.password !== 'synthetic-password') {
    throw new Error('Supabase login mock did not receive the expected email and password.');
  }
  assert.equal(ctx.location.hash, '#/dashboard');
  assert.equal(workspaceLoads, 1);
  ctx.dbClient.auth.signInWithPassword = async () => ({
    error: { code: 'email_not_confirmed', message: 'email_not_confirmed internal details must not be surfaced' }
  });
  await ctx.doLogin();
  assert.match(ctx.UI.loginErr.server, /confirm your email/i);
  assert.doesNotMatch(ctx.UI.loginErr.server, /internal details/i);
  ctx.dbClient.auth.signInWithPassword = async () => ({
    error: { code: 'invalid_credentials', message: 'invalid login credentials internal response' }
  });
  await ctx.doLogin();
  assert.equal(ctx.UI.loginErr.server, 'Email or password is incorrect.');

  ctx.location.hash = '#/register';
  ctx.inputs.rgPw.value = 'short';
  ctx.inputs.rgCf.value = 'short';
  await ctx.doRegister();
  assert.equal(signupRequestCount, 0, 'short passwords are rejected before signup');
  assert.match(ctx.UI.regErr.password, /at least 8 characters/i);
  ctx.inputs.rgPw.value = 'synthetic-password';
  ctx.inputs.rgCf.value = 'different-password';
  await ctx.doRegister();
  assert.equal(signupRequestCount, 0, 'mismatched confirmation is rejected before signup');
  assert.match(ctx.UI.regErr.confirm, /do not match/i);
  ctx.inputs.rgEmail.value = 'invalid-email';
  await ctx.doRegister();
  assert.equal(signupRequestCount, 0, 'invalid email is rejected before signup');
  assert.match(ctx.UI.regErr.email, /valid email/);
  ctx.inputs.rgEmail.value = 'new.student@example.test';
  ctx.inputs.rgCf.value = 'synthetic-password';
  const firstSignup = ctx.doRegister();
  await Promise.resolve();
  await ctx.doRegister();
  assert.equal(signupRequestCount, 1, 'repeated registration submissions only send one request');
  resolveSignup();
  await firstSignup;
  assert.equal(signupRequest.email, 'new.student@example.test');
  if (signupRequest.password !== 'synthetic-password') {
    throw new Error('Supabase signup mock did not receive the entered password.');
  }
  assert.equal(signupRequest.options.emailRedirectTo, 'https://nextbyte.example/index.html');
  assert.match(ctx.UI.loginNotice, /check your email/i);
  assert.equal(ctx.location.hash, '#/login');
  ctx.location.hash = '#/register';
  ctx.dbClient.auth.signUp = async () => ({
    error: { code: 'user_already_exists', message: 'User already registered internal database detail' }
  });
  await ctx.doRegister();
  assert.match(ctx.UI.regErr.server, /account may already exist/i);
  assert.doesNotMatch(ctx.UI.regErr.server, /internal database detail/i);
  ctx.dbClient.auth.signUp = async () => ({ data: {}, error: null });
  await ctx.doRegister();
  assert.match(ctx.UI.regErr.server, /could not create your account/i);
}

async function oauthRecoveryGroup() {
  const ctx = makeBase();
  const requests = [];
  let workspaceLoads = 0;
  ctx.inputs.lgEmail = { value: 'recover@example.test' };
  ctx.inputs.resetPw = { value: 'new-synthetic-password' };
  ctx.inputs.resetPwConfirm = { value: 'new-synthetic-password' };
  ctx.getAuthRedirectUrl = () => 'https://nextbyte.example/index.html';
  ctx.loadAuthenticatedWorkspace = async () => { workspaceLoads++; return true; };
  ctx.dbClient = {
    auth: {
      signInWithOAuth: async (request) => { requests.push(request); return { data: {}, error: null }; },
      resetPasswordForEmail: async (email, options) => { requests.push({ email, options }); return { error: null }; },
      updateUser: async ({ password }) => { requests.push({ password }); return { data: { user: { id: 'recovery-user' } }, error: null }; }
    }
  };
  evaluate(ctx, authActions);
  evaluate(ctx, recoveryActions);

  await ctx.doGoogleLogin();
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0])), {
    provider: 'google',
    options: {
      redirectTo: 'https://nextbyte.example/index.html',
      queryParams: { prompt: 'select_account' }
    }
  });

  await ctx.resetPassword();
  assert.equal(requests[1].email, 'recover@example.test');
  assert.equal(requests[1].options.redirectTo, 'https://nextbyte.example/index.html');

  ctx.UI.passwordRecovery = true;
  ctx.location.hash = '#/reset-password';
  await ctx.updateRecoveredPassword();
  if (!requests[2] || requests[2].password !== 'new-synthetic-password') {
    throw new Error('Supabase password-update mock did not receive the entered password.');
  }
  assert.equal(workspaceLoads, 1);
  assert.equal(ctx.location.hash, '#/dashboard');

  ctx.dbClient.auth.signInWithOAuth = async () => ({ error: { message: 'synthetic provider failure' } });
  ctx.location.hash = '#/login';
  await ctx.doGoogleLogin();
  assert.match(ctx.UI.loginErr.server, /Google sign-in could not be started/i);
  assert.doesNotMatch(ctx.UI.loginErr.server, /synthetic provider failure/);
  assert.equal(ctx.UI.oauthBusy, false);
}

async function authCallbackGroup() {
  const ctx = makeBase();
  evaluate(ctx, callbackActions);

  ctx.window.location.href = 'https://nextbyte.example/index.html?error=access_denied&error_description=User%20cancelled';
  ctx.window.location.search = '?error=access_denied&error_description=User%20cancelled';
  assert.equal(ctx.consumeAuthRedirectError(), true);
  assert.match(ctx.UI.loginErr.server, /cancelled/i);
  assert.equal(ctx.window.history.lastUrl, '/index.html#/login');

  ctx.window.location.href = 'https://nextbyte.example/index.html?error=access_denied&type=recovery';
  ctx.window.location.search = '?error=access_denied&type=recovery';
  assert.equal(ctx.consumeAuthRedirectError(), true);
  assert.match(ctx.UI.loginErr.server, /invalid or expired/i);
  assert.equal(ctx.UI.passwordRecovery, false);

  ctx.window.location.href = 'http://remote.example/index.html';
  assert.throws(() => ctx.getAuthRedirectUrl(), /requires HTTPS/);
}

async function sessionRestorationGroup() {
  const user = { id: 'session-user', email: 'session@example.test' };
  const ctx = makeBase();
  const state = { subjects: [{ id: 'restored-subject' }], sessions: [] };
  const listeners = createAuthBootstrapDb(ctx, { user }, async (userId) => ({
    data: userId === user.id ? { state } : null,
    error: null
  }));
  evaluate(ctx, workspaceActions);
  evaluate(ctx, workspaceInvalidation);
  evaluate(ctx, callbackActions);
  await ctx.bootstrapAuth();
  assert.equal(listeners.length, 1);
  assert.equal(ctx.S.auth.user.id, user.id);
  assert.equal(ctx.S.subjects[0].id, 'restored-subject');
  assert.equal(ctx.location.hash, '#/dashboard');

  evaluate(ctx, authActions);
  listeners[0]('SIGNED_IN', { user });
  listeners[0]('SIGNED_IN', { user });
  assert.equal(ctx.timerQueue.length, 2, 'both duplicate callbacks should be safely queued');
  const callbacks = ctx.timerQueue.splice(0);
  await callbacks[0]();
  await callbacks[1]();
  assert.equal(listeners.length, 1, 'repeated auth events must not register another subscription');
  assert.equal(listeners.workspaceQueryCount, 1, 'duplicate callbacks for the active user must not reload the workspace');

  let signOutCalls = 0;
  let stateAfterAuthEvent = null;
  let confirmAction;
  let logoutPromise;
  ctx.confirmSheet = (options) => { confirmAction = options.onConfirm; };
  ctx.stopMusic = () => {};
  ctx.dbClient.auth.signOut = async () => {
    signOutCalls++;
    listeners[0]('SIGNED_OUT', null);
    stateAfterAuthEvent = ctx.S.auth.isAuthenticated;
    return { error: null };
  };
  await ctx.doLogout();
  logoutPromise = confirmAction();
  await logoutPromise;
  assert.equal(signOutCalls, 1);
  assert.equal(stateAfterAuthEvent, false, 'SIGNED_OUT callback clears the active session immediately');
  assert.equal(ctx.S.auth.isAuthenticated, false, 'sign-out handler must clear the local authenticated state');
}

async function workspaceConcurrencyGroup() {
  const ctx = makeBase();
  const pending = new Map();
  let queryCount = 0;
  createWorkspaceDb(ctx, (userId) => {
    queryCount++;
    return new Promise((resolve) => pending.set(userId, resolve));
  });
  evaluate(ctx, workspaceActions);
  evaluate(ctx, workspaceInvalidation);

  const sameUser = { id: 'same-user', email: 'same@example.test' };
  const sameFirst = ctx.loadAuthenticatedWorkspace(sameUser);
  const sameSecond = ctx.loadAuthenticatedWorkspace(sameUser);
  await Promise.resolve();
  assert.equal(queryCount, 1, 'same-user simultaneous loads must share one workspace request');
  pending.get(sameUser.id)({ data: { state: { subjects: [{ id: 'same-user-state' }] } }, error: null });
  assert.equal(await sameFirst, true);
  assert.equal(await sameSecond, true);

  const olderUser = { id: 'older-user', email: 'older@example.test' };
  const currentUser = { id: 'current-user', email: 'current@example.test' };
  const oldLoad = ctx.loadAuthenticatedWorkspace(olderUser);
  await Promise.resolve();
  const clearedTimers = [];
  let savedOldAccountSnapshot = null;
  ctx.S.notes = [{ id: 'dirty-note', title: 'Before switch', content: 'unsaved' }];
  ctx.NOTE_DIRTY = true;
  ctx._syncNoteFromDOM = () => { ctx.S.notes[0].content = 'latest local edit'; };
  ctx.cacheWorkspaceSnapshot = () => {
    if (ctx.S.notes[0]) {
      savedOldAccountSnapshot = {
        userId: ctx.S.auth.user.id,
        noteContent: ctx.S.notes[0].content
      };
    }
  };
  ctx.clearTimeout = (timerId) => clearedTimers.push(timerId);
  ctx.saveTimer = 111;
  ctx.SAVE_TIMER = 222;
  const currentLoad = ctx.loadAuthenticatedWorkspace(currentUser);
  assert.deepEqual(clearedTimers, [111, 222], 'account switch cancels both previous-account save timers');
  assert.deepEqual(savedOldAccountSnapshot, {
    userId: olderUser.id,
    noteContent: 'latest local edit'
  }, 'account switch snapshots the latest old-account note before clearing timers');
  assert.equal(ctx.NOTE_DIRTY, false, 'old account dirty-note marker does not leak into the new account');
  assert.equal(ctx.S.auth.user.id, currentUser.id, 'new account replaces old account state immediately');
  assert.equal(ctx.S.notes.length, 0, 'old account workspace is not left in memory during the new load');
  await Promise.resolve();
  pending.get(currentUser.id)({ data: { state: { subjects: [{ id: 'current-account-state' }] } }, error: null });
  assert.equal(await currentLoad, true);
  pending.get(olderUser.id)({ data: { state: { subjects: [{ id: 'stale-account-state' }] } }, error: null });
  assert.equal(await oldLoad, false);
  assert.equal(ctx.S.auth.user.id, currentUser.id);
  assert.equal(ctx.S.subjects[0].id, 'current-account-state');

  const logoutUser = { id: 'logout-user', email: 'logout@example.test' };
  let authListener;
  ctx.dbClient.auth = {
    onAuthStateChange(callback) {
      authListener = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    async getSession() { return { data: { session: null }, error: null }; }
  };
  evaluate(ctx, callbackActions);
  await ctx.bootstrapAuth();
  const logoutLoad = ctx.loadAuthenticatedWorkspace(logoutUser);
  await Promise.resolve();
  authListener('SIGNED_OUT', null);
  pending.get(logoutUser.id)({ data: { state: { subjects: [{ id: 'after-logout-stale' }] } }, error: null });
  assert.equal(await logoutLoad, false);
  assert.equal(ctx.S.auth.isAuthenticated, false);
}

async function rapidAccountSwitchGroup() {
  const ctx = makeBase();
  const requests = [];
  createWorkspaceDb(ctx, (userId) => new Promise((resolve) => requests.push({ userId, resolve })));
  evaluate(ctx, workspaceActions);

  const accountA = { id: 'returning-user', email: 'returning@example.test' };
  const accountB = { id: 'intermediate-user', email: 'intermediate@example.test' };
  const firstA = ctx.loadAuthenticatedWorkspace(accountA);
  await Promise.resolve();
  const loadB = ctx.loadAuthenticatedWorkspace(accountB);
  await Promise.resolve();
  const secondA = ctx.loadAuthenticatedWorkspace(accountA);
  await Promise.resolve();

  const accountARequests = requests.filter((request) => request.userId === accountA.id);
  assert.equal(accountARequests.length, 2, 'returning to an account must not reuse its now-stale in-flight request');
  accountARequests[1].resolve({ data: { state: { subjects: [{ id: 'latest-account-a' }] } }, error: null });
  assert.equal(await secondA, true);
  requests.find((request) => request.userId === accountB.id)
    .resolve({ data: { state: { subjects: [{ id: 'intermediate-account-b' }] } }, error: null });
  assert.equal(await loadB, false);
  accountARequests[0].resolve({ data: { state: { subjects: [{ id: 'stale-account-a' }] } }, error: null });
  assert.equal(await firstA, false);
  assert.equal(ctx.S.auth.user.id, accountA.id);
  assert.equal(ctx.S.subjects[0].id, 'latest-account-a');
}

async function protectedRouteGroup() {
  const ctx = makeBase();
  ctx.AUTH_VIEWS = ['welcome', 'login', 'register', 'reset-password'];
  evaluate(ctx, renderAction);

  ctx.location.hash = '#/dashboard';
  ctx.render();
  assert.equal(ctx.location.hash, '#/welcome', 'signed-out protected route should redirect to welcome');

  ctx.location.hash = '#/reset-password';
  ctx.UI.passwordRecovery = false;
  ctx.render();
  assert.equal(ctx.location.hash, '#/login', 'password reset route requires recovery state');

  ctx.S.auth = { isAuthenticated: true, user: { id: 'protected-user' } };
  ctx.location.hash = '#/login';
  ctx.render();
  assert.equal(ctx.location.hash, '#/dashboard', 'authenticated user should leave the login route');
}

async function passwordVisibilityGroup() {
  const ctx = makeBase();
  evaluate(ctx, authViewActions);
  const markup = [ctx.vLogin(), ctx.vRegister(), ctx.vResetPassword()].join('\n');
  const controls = [...markup.matchAll(/class="auth-password-toggle"/g)];
  assert.equal(controls.length, 5, 'all login, registration, and recovery password fields have a toggle');
  assert.equal((markup.match(/aria-pressed="false"/g) || []).length, 5);
  for (const id of ['lgPw', 'rgPw', 'rgCf', 'resetPw', 'resetPwConfirm']) {
    assert.match(markup, new RegExp(`aria-controls="${id}"`));
  }

  const input = { type: 'password' };
  const attributes = {};
  const button = {
    textContent: 'Show',
    setAttribute(name, value) { attributes[name] = value; }
  };
  ctx.inputs.testPassword = input;
  ctx.toggleAuthPassword('testPassword', button);
  assert.equal(input.type, 'text');
  assert.equal(attributes['aria-pressed'], 'true');
  assert.equal(attributes['aria-label'], 'Hide password');
  assert.equal(button.textContent, 'Hide');
  ctx.toggleAuthPassword('testPassword', button);
  assert.equal(input.type, 'password');
  assert.equal(attributes['aria-pressed'], 'false');
  assert.equal(attributes['aria-label'], 'Show password');
}

const groups = [
  ['login/signup', loginSignupGroup],
  ['OAuth and recovery', oauthRecoveryGroup],
  ['auth callback handling', authCallbackGroup],
  ['session restoration', sessionRestorationGroup],
  ['workspace concurrency', workspaceConcurrencyGroup],
  ['rapid account switching', rapidAccountSwitchGroup],
  ['protected-route handling', protectedRouteGroup],
  ['accessible password visibility', passwordVisibilityGroup]
];

(async () => {
  let failed = false;
  for (const [name, run] of groups) {
    console.log(`\n=== TEST GROUP: ${name} ===`);
    try {
      await run();
      console.log(`PASS: ${name}`);
      console.log(`GROUP EXIT CODE: 0 (${name})`);
    } catch (error) {
      failed = true;
      console.error(`FAIL: ${name}`);
      console.error(error && error.stack ? error.stack : String(error));
      console.error(`GROUP EXIT CODE: 1 (${name})`);
    }
  }
  console.log(`\nOVERALL EXIT CODE: ${failed ? 1 : 0}`);
  if (failed) process.exitCode = 1;
})();
