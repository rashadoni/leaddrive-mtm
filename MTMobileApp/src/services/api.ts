import AsyncStorage from "@react-native-async-storage/async-storage"
import { setAgentContext, clearAgentContext } from "./sentry"
import { retryAfterMsFromHeader, type RetryableSyncError } from "./sync-retry"
import { getFieldDeviceId } from "./field-device-id"
import { noteAnswered, noteUnanswered } from "./connection-health"
import type { MobileRouteCommandRequest } from "./route-command-journal"
import type { WorkplaceMoveBody } from "./workplace-place"
import type { PlanogramReport } from "./visit-planograms"
import type { MerchReport } from "./visit-merch"
import { toOrderClients, toOrderProducts, type OrderBody, type OrderClient } from "./agent-orders"
import { clientApkVersion, clientApplication } from "../runtime/client-release"
import { clearOfflineBootstrap, newOfflineSessionId, OFFLINE_SESSION_KEY } from "./bootstrap-offline-cache"

/**
 * Canonical reason string set when the backend returns a mid-session 401
 * (agent fired, org suspended, etc.). Referenced in api.ts (both 401
 * interception points) and LoginScreen ("access revoked" banner check).
 * Centralised here so all three sites can't drift independently.
 */
export const REVOKED_REASON = "REVOKED"

const STORAGE_KEY_TOKEN = "@mtm_token"
const STORAGE_KEY_AGENT = "@mtm_agent"
const STORAGE_KEY_SERVER = "@mtm_server"
const STORAGE_KEY_CREDENTIALS = "@mtm_saved_login"

// Server discovery includes a cold TLS handshake through the tenant proxy.
// Ten seconds is too aggressive on entry-level Android devices and on
// software-accelerated emulators, where an otherwise healthy tenant can be
// reported as unreachable before the handshake completes.
const SERVER_DISCOVERY_TIMEOUT_MS = 30_000

export type ServerDiscoveryResult =
  | { success: true; domain: string; name?: string }
  | { success: false; domain: string; reason: "not_found" | "unreachable"; error: string }

// The session check behind a 401 had no deadline of its own. The request that
// asked for it waits on it, so on a connection that never answers that request
// never ended either.
const SESSION_PROBE_TIMEOUT_MS = 12_000

/**
 * Symbol for "the server did not answer with JSON". Distinguishable from a
 * legitimate `null` body, and never confused with a parsed value.
 */
export const NOT_JSON = Symbol("NOT_JSON")

async function readJsonBody(res: Response): Promise<any> {
  // `text()` first: it is the only way to tell an empty body apart from a
  // JSON `null`, and it keeps an HTML error page out of the parser. Some
  // Response-like objects expose `json()` alone, so that path stays.
  if (typeof res.text === "function") {
    let text: string
    try {
      text = await res.text()
    } catch {
      return NOT_JSON
    }
    if (!text.trim()) return NOT_JSON
    try {
      return JSON.parse(text)
    } catch {
      return NOT_JSON
    }
  }
  try {
    return await res.json()
  } catch {
    return NOT_JSON
  }
}

class ApiClient {
  private attendanceContextWrites: Promise<unknown> = Promise.resolve()
  private mutateAttendanceContext<T>(write: () => Promise<T>): Promise<T> {
    const next = this.attendanceContextWrites.then(write)
    this.attendanceContextWrites = next.catch(() => {})
    return next
  }
  private token: string | null = null
  private agentId: string | null = null
  /** «account:language» the server last accepted from reportAppLanguage. */
  private reportedLanguage: string | null = null
  /**
   * A 401 from an optional feature endpoint is not proof that the whole
   * session was revoked. Keep one token-bound bootstrap probe in flight so a
   * burst of failing dashboard requests cannot fan out into several logout
   * decisions.
   */
  private sessionValidation: {
    token: string
    promise: Promise<"valid" | "revoked" | "unknown">
  } | null = null
  /**
   * Registered by App.tsx after api.init() to avoid a circular import
   * (api.ts must not import the store). The callback runs only after the
   * authoritative bootstrap endpoint confirms that the current token was
   * revoked, so an optional endpoint cannot falsely end the whole session.
   */
  private _onUnauthorized: ((reason?: string) => void) | null = null

  setUnauthorizedHandler(fn: (reason?: string) => void): void {
    this._onUnauthorized = fn
  }
  // F-28 follow-up: agent role drives client-side gating of geofence
  // override prompts. Server still authoritatively rejects unprivileged
  // overrides; this is UX so a regular AGENT doesn't see a button that
  // will 403 server-side.
  private _agentRole: string | null = null
  // M1-2: cached for photo watermark composition. agentName goes into
  // the visible watermark; agentCode falls back to the trailing 6 chars
  // of the agent id if the backend doesn't return a separate field.
  private _agentName: string | null = null
  private _agentCode: string | null = null
  private baseUrl: string = ""

  async init() {
    const server = await AsyncStorage.getItem(STORAGE_KEY_SERVER)
    if (server) {
      this.baseUrl = `${this.protocol(server)}://${server}/api/v1/mtm`
    }
    this.token = await AsyncStorage.getItem(STORAGE_KEY_TOKEN)
    const agentRaw = await AsyncStorage.getItem(STORAGE_KEY_AGENT)
    if (agentRaw) {
      try {
        const agent = JSON.parse(agentRaw)
        this.agentId = agent.id || null
        this._agentRole = agent.role || null
        this._agentName = agent.name || null
        this._agentCode = agent.code || null
      } catch (e) {
        console.warn("Failed to parse stored agent:", e)
      }
    }
    // Security migration: older builds stored { email, password } as plain
    // JSON in AsyncStorage. Keep only the convenience email and erase the
    // password even when the user is already signed in and never sees Login.
    await this.getSavedCredentials()
  }

  /** Role of the currently authenticated agent, or null if not signed in. */
  get agentRole(): string | null {
    return this._agentRole
  }

  /**
   * Current agent identity for client-side use (M1-2 photo watermark
   * composer needs id + name + code). Returns null when not signed in.
   * agentCode falls back to the last 6 chars of agentId if the backend
   * doesn't ship a separate `code` field — `#A042` style suffix works
   * either way in the watermark text.
   */
  get currentAgent(): { id: string; name: string; code: string; role: string | null } | null {
    if (!this.agentId) return null
    return {
      id: this.agentId,
      name: this._agentName ?? "Unknown",
      code: this._agentCode ?? this.agentId.slice(-6).toUpperCase(),
      role: this._agentRole,
    }
  }

  /** True if the current agent may bypass geofence (F-28 server contract). */
  get canForceCheckIn(): boolean {
    return this._agentRole === "ADMIN" || this._agentRole === "MANAGER" || this._agentRole === "SUPERVISOR"
  }

  // --- Server discovery ---

  /**
   * Resolve user input to full domain.
   * "app" → "app.leaddrivecrm.org"
   * "guven" → "guven.leaddrivecrm.org"
   * "fanum.tech" → "fanum.tech"
   */
  private resolveDomain(input: string): string {
    if (input.includes(".") || input.includes(":")) return input
    return `${input}.leaddrivecrm.org`
  }

  /** Use http:// for localhost/IP addresses, https:// for domains */
  private protocol(domain: string): string {
    if (domain.startsWith("localhost") || domain.startsWith("10.0.2.2") || domain.startsWith("127.") || domain.startsWith("192.168.")) return "http"
    return "https"
  }

  /**
   * Resolve a server media path to an absolute URL the RN <Image> can load.
   * The backend stores referenceImageUrl / photo urls as ROOT-relative paths
   * ("/uploads/mtm-photos/x.jpg"); RN <Image source={{uri}}> needs an absolute
   * http(s) URL, so a relative path renders blank. We strip the "/api/v1/mtm"
   * suffix off baseUrl to get the server ORIGIN and prefix the path with it.
   * Already-absolute URLs pass through unchanged; null/empty → null.
   */
  resolveMediaUrl(path: string | null | undefined): string | null {
    if (!path) return null
    if (/^https?:\/\//i.test(path)) return path
    const origin = this.serverOrigin()
    if (!origin) return null
    return `${origin}${path.startsWith("/") ? "" : "/"}${path}`
  }

  /** The tenant server origin (no `/api/v1/mtm`), or null before a server is chosen. */
  serverOrigin(): string | null {
    if (!this.baseUrl) return null
    return this.baseUrl.replace(/\/api\/v1\/mtm\/?$/, "")
  }

  /**
   * Derive the tenant slug from the stored server domain. Server-side
   * mobile-auth uses this to scope the lookup to one (org, email) pair
   * — without it, an agent whose email collides with another tenant's
   * agent lands a token for a random org (F-35).
   *
   * Mapping rules:
   *   • app.leaddrivecrm.org  → "leaddrive"  (main tenant lives under "app")
   *   • <sub>.leaddrivecrm.org → "<sub>"
   *   • fanum.tech            → "fanum"      (apex domain, custom mapping)
   *   • localhost / IP        → undefined    (legacy fallback on dev)
   *
   * Returns `undefined` when no clean derivation is possible — server
   * will hit the F-35 legacy path with a deprecation log line.
   */
  private slugForDomain(domain: string): string | undefined {
    if (!domain) return undefined
    // Strip port
    const host = domain.replace(/:\d+$/, "").toLowerCase()
    if (host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith("10.0.2.2")) return undefined
    // *.leaddrivecrm.org pattern
    const ld = host.match(/^([a-z0-9-]+)\.leaddrivecrm\.org$/)
    if (ld) return ld[1] === "app" ? "leaddrive" : ld[1]
    // Custom-domain tenants (registry-driven). Hardcoded for now; the
    // mobile build doesn't ship the clients/registry.json, so the apex
    // → slug mapping is mirrored here. Add new tenants alongside.
    if (host === "fanum.tech") return "fanum"
    return undefined
  }

  /**
   * Ping a server to check if it exists and get company name.
   */
  async pingServer(input: string): Promise<ServerDiscoveryResult> {
    const domain = this.resolveDomain(input.trim().toLowerCase())
    const url = `${this.protocol(domain)}://${domain}/api/v1/mtm/mobile/ping`

    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), SERVER_DISCOVERY_TIMEOUT_MS)

      try {
        const res = await fetch(url, { signal: controller.signal })
        const data = await readJsonBody(res)
        if (res.ok && data?.success === true) {
          return { success: true, domain, name: typeof data.data?.name === "string" ? data.data.name : undefined }
        }
        // Only the discovery endpoint can establish that a company is absent.
        // An offline phone, proxy error or malformed body says nothing about it.
        if (res.status === 404 && data?.success === false && data.code === "MTM_COMPANY_NOT_FOUND") {
          return { success: false, domain, reason: "not_found", error: "Company not found" }
        }
        return { success: false, domain, reason: "unreachable", error: "Invalid server response" }
      } finally {
        clearTimeout(timeout)
      }
    } catch (e: any) {
      if (e?.name === "AbortError") {
        return { success: false, domain, reason: "unreachable", error: "Connection timeout" }
      }
      return { success: false, domain, reason: "unreachable", error: "Connection unavailable" }
    }
  }

  /**
   * Save selected server domain.
   */
  async setServer(domain: string) {
    this.baseUrl = `${this.protocol(domain)}://${domain}/api/v1/mtm`
    await AsyncStorage.setItem(STORAGE_KEY_SERVER, domain)
  }

  /**
   * Get stored server domain (null if not set).
   */
  async getStoredServer(): Promise<string | null> {
    return AsyncStorage.getItem(STORAGE_KEY_SERVER)
  }

  /**
   * Clear server selection (switch company).
   */
  async clearServer() {
    this.baseUrl = ""
    await AsyncStorage.removeItem(STORAGE_KEY_SERVER)
  }

  // --- Saved credentials ---

  async saveCredentials(email: string) {
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
      await this.clearCredentials()
      return
    }
    await AsyncStorage.setItem(STORAGE_KEY_CREDENTIALS, JSON.stringify({ email: normalizedEmail }))
  }

  async getSavedCredentials(): Promise<{ email: string } | null> {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_CREDENTIALS)
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as { email?: unknown; password?: unknown }
      const email = typeof parsed?.email === "string" ? parsed.email.trim().toLowerCase() : ""
      if (!email) {
        await AsyncStorage.removeItem(STORAGE_KEY_CREDENTIALS)
        return null
      }
      const safe = JSON.stringify({ email })
      if (raw !== safe) await AsyncStorage.setItem(STORAGE_KEY_CREDENTIALS, safe)
      return { email }
    } catch {
      await AsyncStorage.removeItem(STORAGE_KEY_CREDENTIALS)
      return null
    }
  }

  async clearCredentials() {
    await AsyncStorage.removeItem(STORAGE_KEY_CREDENTIALS)
  }

  // --- Request ---

  private baseForApiVersion(version: 1 | 2): string {
    if (version === 1) return this.baseUrl
    const base = this.baseUrl.replace(/\/api\/v1\/mtm\/?$/, "/api/v2/mtm")
    if (base === this.baseUrl) throw new Error("MOBILE_SYNC_V2_BASE_UNAVAILABLE")
    return base
  }

  /**
   * Check the server's authoritative mobile admission endpoint without going
   * through request() again (which would recurse on another 401). Only an
   * explicit bootstrap 401 proves that the current token was revoked. A
   * network/5xx failure leaves the local session intact and lets the original
   * endpoint fail in isolation.
   */
  private async probeSession(token: string): Promise<"valid" | "revoked" | "unknown"> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "x-field-apk-version": clientApkVersion(),
    }
    try {
      headers["x-field-device-id"] = await getFieldDeviceId()
    } catch {}

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SESSION_PROBE_TIMEOUT_MS)
    try {
      const res = await fetch(`${this.baseUrl}/mobile/bootstrap`, { headers, signal: controller.signal })
      if (res.status === 401) return "revoked"
      if (res.ok) return "valid"
      return "unknown"
    } catch {
      return "unknown"
    } finally {
      clearTimeout(timer)
    }
  }

  private async validateSession(token: string): Promise<"valid" | "revoked" | "unknown"> {
    if (this.sessionValidation?.token === token) return this.sessionValidation.promise

    const promise = this.probeSession(token)
    this.sessionValidation = { token, promise }
    try {
      return await promise
    } finally {
      if (this.sessionValidation?.promise === promise) this.sessionValidation = null
    }
  }

  /**
   * Revoke only when the rejected request belongs to the current token and
   * bootstrap itself confirms that token is no longer admitted. Bootstrap is
   * already authoritative, so its own 401 does not need a second probe.
   */
  private async handleUnauthorized(path: string, requestToken: string | null, apiVersion: 1 | 2): Promise<void> {
    if (!requestToken || this.token !== requestToken || path.startsWith("/mobile/auth")) return

    const normalizedPath = path.split("?", 1)[0]
    const result = apiVersion === 1 && normalizedPath === "/mobile/bootstrap"
      ? "revoked"
      : await this.validateSession(requestToken)

    // A new login may have replaced the token while the validation request was
    // in flight. Never let the old response erase the new session.
    if (result !== "revoked" || this.token !== requestToken) return
    await this.logout()
    this._onUnauthorized?.(REVOKED_REASON)
  }

  private async request(path: string, options: RequestInit = {}, timeoutMs = 20_000, apiVersion: 1 | 2 = 1, guard?: () => void) {
    if (!this.baseUrl) throw new Error("Server not configured")

    const url = `${this.baseForApiVersion(apiVersion)}${path}`
    // Bind the response to the session that actually issued this request.
    // Reading `this.token` only after fetch resolves lets a late 401 from an
    // older request erase a newer login that completed in the meantime.
    const requestToken = this.token
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options.headers as Record<string, string>),
    }

    if (typeof FormData !== "undefined" && options.body instanceof FormData) delete headers["Content-Type"]

    if (requestToken) {
      headers.Authorization = `Bearer ${requestToken}`
      // Device identity is deliberately opaque and installation-scoped; it is
      // never derived from the logged-in agent. If AsyncStorage is temporarily
      // unavailable, keep v1 compatible by omitting only the cohort header.
      headers["x-field-apk-version"] = clientApkVersion()
      try {
        headers["x-field-device-id"] = await getFieldDeviceId()
      } catch {}
    }

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)

    if (options.signal) {
      const callerSignal = options.signal as AbortSignal
      if (callerSignal.aborted) {
        clearTimeout(timer)
        controller.abort()
      } else {
        callerSignal.addEventListener("abort", () => controller.abort(), { once: true })
      }
    }

    try {
      guard?.()
      const res = await fetch(url, { ...options, headers, signal: controller.signal })
      guard?.()
      // Any answer, a refusal included, proves the connection carries traffic.
      noteAnswered()
      if (res.status === 401) {
        await this.handleUnauthorized(path, requestToken, apiVersion)
        throw new Error("SESSION_EXPIRED")
      }
      // A server fault does not always arrive as JSON: Next answers an
      // unhandled route error with 500 and an empty body, and a wrong path
      // with an HTML page. Parsing those as JSON showed the agent
      // "JSON Parse error: Unexpected end of input" instead of a failure they
      // could act on — that is how an RLS-blocked new-doctor request looked
      // in the field.
      const data = await readJsonBody(res)
      if (data === NOT_JSON) {
        const err = new Error(`SERVER_INVALID_RESPONSE_${res.status}`) as RetryableSyncError
        err.code = "SERVER_INVALID_RESPONSE"
        err.status = res.status
        throw err
      }

      if (!res.ok) {
        // Surface the server's machine-readable error code (e.g. the 422
        // codes PHOTO_REQUIRED / MAX_PHOTOS_REACHED) so screens can react
        // specifically instead of showing a generic failure toast.
        const err = new Error(data.error || `Request failed: ${res.status}`) as RetryableSyncError
        err.code = data.code
        err.status = res.status
        // Only this explicit rejected installation request may release its
        // durable local UUID. Do not forward arbitrary server error payloads.
        if (apiVersion === 2 && path === '/mobile/route-field/attendance/installation' && options.method === 'POST' && res.status === 409
          && data.code === 'MTM_ATTENDANCE_INSTALLATION_ALREADY_REQUESTED' && data.data?.committed === false) {
          (err as RetryableSyncError & {committed?: false}).committed = false
        }
        // The questions about the own file name the field and the reason (`address.registered:REQUIRED`), never the answer.
        if (path.startsWith("/mobile/route-field/attendance/file-request") && typeof data.problem === "string" && /^[A-Za-z0-9_.:]{1,80}$/.test(data.problem)) err.problem = data.problem
        err.retryAfterMs = retryAfterMsFromHeader(res.headers?.get?.("Retry-After"))
        if (typeof data.recommendedPageSize === "number" && Number.isFinite(data.recommendedPageSize)) {
          err.recommendedPageSize = Math.max(1, Math.min(500, Math.floor(data.recommendedPageSize)))
        }
        // A refused route change names the stops it is about, so the planner
        // can mark them instead of saying "something is wrong".
        if (Array.isArray(data.pointIds)) {
          err.pointIds = data.pointIds.filter((id: unknown): id is string => typeof id === "string")
        }
        if (typeof data.currentVersion === "number" && Number.isInteger(data.currentVersion)) {
          err.currentVersion = data.currentVersion
        }
        throw err
      }

      guard?.()
      return data
    } catch (e: any) {
      if (e.name === "AbortError") {
        // The whole deadline passed in silence: the connection this request
        // waited on must not be handed to the next one.
        if (timedOut) noteUnanswered(`no answer in ${Math.round(timeoutMs / 1_000)} s`)
        throw new Error(timedOut ? "REQUEST_TIMEOUT" : "ABORTED")
      }
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Legacy-surface transport bridge. Manager and commercial screens import
   * their own facades. New Route Field code must use a dedicated core method
   * above instead of constructing a path through this bridge.
   */
  async requestLegacy(path: string, options: RequestInit = {}, timeoutMs = 20_000) {
    return this.request(path, options, timeoutMs)
  }

  // --- Auth ---

  /** The company of the stored server, as the server's sign-in knows it. */
  private async companySlug(): Promise<string | undefined> {
    const storedServer = await AsyncStorage.getItem(STORAGE_KEY_SERVER)
    return storedServer ? this.slugForDomain(storedServer) : undefined
  }

  async login(identifier: string, password: string) {
    // F-35: tenant-scope the lookup so an agent with a colliding email in
    // another org can't accidentally log into the wrong tenant. The slug
    // is derived from the stored server domain ("app" → "leaddrive",
    // "acme" → "acme", "fanum.tech" → "fanum"); when no clean
    // derivation is possible we omit the field and the server falls
    // through to the legacy path with a deprecation warning.
    const organizationSlug = await this.companySlug()
    // An employee whom HR added with a WhatsApp number and no email signs in
    // with the number (owner, 2026-10-15); everyone else keeps the email.
    const credential = identifier.includes("@") ? { email: identifier } : { phone: identifier }
    const data = await this.request("/mobile/auth", {
      method: "POST",
      body: JSON.stringify({ ...credential, password, application: clientApplication(), ...(organizationSlug ? { organizationSlug } : {}) }),
    })
    if (data.success && data.data.token) await this.acceptSession(data)
    return data
  }

  // --- Sign-in by a code from WhatsApp (owner, 2026-10-15: «через WhatsApp
  // приходил OTP-пароль, чтоб сами назначали, а кадровик не занимался этой
  // рутиной»). The code proves the number; the person then sets their own
  // password and is signed in exactly as the password form signs them in.

  private async companySlugForCode(): Promise<string> {
    const organizationSlug = await this.companySlug()
    if (organizationSlug) return organizationSlug
    // A number is matched inside one company only.
    const err = new Error("Company not known") as RetryableSyncError
    err.code = "MTM_LOGIN_CODE_NO_COMPANY"
    throw err
  }

  async requestLoginCode(phone: string, language: string): Promise<{ resendAfterSeconds: number; expiresInSeconds: number; challengeId?: string }> {
    const data = await this.request("/mobile/auth/code", {
      method: "POST",
      body: JSON.stringify({ organizationSlug: await this.companySlugForCode(), application: clientApplication(), phone, language, reportUnknownPhone: true }),
    })
    return { resendAfterSeconds: Number(data.data?.resendAfterSeconds) || 60, expiresInSeconds: Number(data.data?.expiresInSeconds) || 600,
      ...(typeof data.data?.challengeId === "string" ? { challengeId: data.data.challengeId } : {}) }
  }

  async verifyLoginCode(phone: string, code: string, challengeId?: string): Promise<{ setupToken: string; name: string; organizationName: string }> {
    const data = await this.request("/mobile/auth/code/verify", {
      method: "POST",
      body: JSON.stringify({ organizationSlug: await this.companySlugForCode(), application: clientApplication(), phone, code, ...(challengeId ? { challengeId } : {}) }),
    })
    return { setupToken: String(data.data?.setupToken ?? ""), name: String(data.data?.agent?.name ?? ""), organizationName: String(data.data?.organizationName ?? "") }
  }

  async setPasswordWithCode(setupToken: string, password: string) {
    const data = await this.request("/mobile/auth/password", {
      method: "POST",
      body: JSON.stringify({ setupToken, password, organizationSlug: await this.companySlugForCode(), application: clientApplication() }),
    })
    if (data.success && data.data.token) await this.acceptSession(data)
    return data
  }

  /** A sign-in the server accepted, by password or by a code: the session this phone keeps. */
  private async acceptSession(data: any) {
    await clearOfflineBootstrap()
    await AsyncStorage.setItem(OFFLINE_SESSION_KEY, newOfflineSessionId())
    this.token = data.data.token
    this.agentId = data.data.agent?.id || null
    this._agentRole = data.data.agent?.role || null
    this._agentName = data.data.agent?.name || null
    this._agentCode = data.data.agent?.code || null
    await AsyncStorage.setItem(STORAGE_KEY_TOKEN, data.data.token)
    await AsyncStorage.setItem(STORAGE_KEY_AGENT, JSON.stringify(data.data.agent))
    // A restored login retains this nonce; every new login gets a new one.
    // It is an identity binding, never a credential or offline entitlement.
    const loginToken = data.data.token
    await this.mutateAttendanceContext(async () => {
      if (this.token === loginToken) await AsyncStorage.setItem('@mtm_attendance_login_v1', `${Date.now()}-${Math.random().toString(36).slice(2)}`)
    })
    // M1-3: surface agent identity to Sentry so field crashes can be
    // filtered per-rep and per-org. Org id isn't returned by login
    // (it's bound on the server side via subdomain), so we attach
    // only agentId here.
    setAgentContext(this.agentId, data.data.agent?.organizationId ?? null)
  }

  async logout() {
    this.token = null
    this.agentId = null
    this._agentRole = null
    this._agentName = null
    this._agentCode = null
    await clearOfflineBootstrap()
    await AsyncStorage.multiRemove([STORAGE_KEY_TOKEN, STORAGE_KEY_AGENT, OFFLINE_SESSION_KEY])
    await this.mutateAttendanceContext(async () => {
      if (!this.token) await AsyncStorage.removeItem('@mtm_attendance_login_v1')
    })
    // M1-3: wipe Sentry scope so anonymous post-logout traces aren't
    // misattributed to the previous user.
    clearAgentContext()
  }

  /**
   * Full logout — clear server, credentials, and auth.
   */
  async fullLogout() {
    await this.logout()
    await this.clearServer()
    await this.clearCredentials()
  }

  async isLoggedIn(): Promise<boolean> {
    if (!this.baseUrl) return false
    if (!this.token) {
      this.token = await AsyncStorage.getItem(STORAGE_KEY_TOKEN)
    }
    return !!this.token
  }

  async getStoredAgent() {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_AGENT)
    return raw ? JSON.parse(raw) : null
  }

  /** Private cache binding only; never expose the bearer token to the cache. */
  async getOfflineBootstrapBinding() {
    const token = this.token
    if (!token || !this.baseUrl) return null
    let sessionId = await AsyncStorage.getItem(OFFLINE_SESSION_KEY)
    if (!sessionId) {
      sessionId = newOfflineSessionId()
      await AsyncStorage.setItem(OFFLINE_SESSION_KEY, sessionId)
    }
    const deviceId = await getFieldDeviceId()
    return this.token === token ? { server: this.baseUrl, sessionId, deviceId } : null
  }

  // --- Bootstrap ---

  async getBootstrap(signal?: AbortSignal) {
    return this.request("/mobile/bootstrap", { signal })
  }

  async getAttendanceOfflineContext(create = false): Promise<{ server: string; session: string } | null> {
    const token = this.token
    if (!token) return null
    return this.mutateAttendanceContext(async () => {
      const server = await this.getStoredServer()
      let session = await AsyncStorage.getItem('@mtm_attendance_login_v1')
      if (!session && create && this.token === token) {
        session = `${Date.now()}-${Math.random().toString(36).slice(2)}`
        await AsyncStorage.setItem('@mtm_attendance_login_v1', session)
      }
      return server && session && this.token === token ? { server, session } : null
    })
  }

  // --- Profile ---

  async getProfile(guard?: () => void) {
    return this.request("/mobile/profile", {}, 20_000, 1, guard)
  }

  getOwnAttendanceNotifications(guard: () => void) {
    return this.request("/mobile/notifications", {}, 20_000, 1, guard)
  }
  markOwnAttendanceNotifications(ids: string[], guard: () => void) {
    return this.request("/mobile/notifications", { method: "PATCH", body: JSON.stringify({ ids, isRead: true }) }, 20_000, 1, guard)
  }

  /** The bell's server inbox: the caller's own rows, newest 100, with the unread count. */
  getMobileNotifications(signal?: AbortSignal) {
    return this.request("/mobile/notifications", { signal }, 20_000, 1)
  }
  /** The server takes at most 100 ids per call. */
  /**
   * Tell the server which language the app shows (owner, 2026-10-31: an agent
   * with the app in Russian got his task notices and the office's reminder in
   * Azerbaijani — the server knew only a CRM login's language). Texts it writes
   * for this agent then use it. Once per account and language; on a server
   * without the route, or offline, it is asked again on the next bootstrap.
   */
  async reportAppLanguage(language: string | undefined): Promise<void> {
    const code = (language ?? "").split("-")[0].toLowerCase()
    if (!this.token || !["az", "ru", "en"].includes(code)) return
    const key = `${this.agentId ?? ""}:${code}`
    if (this.reportedLanguage === key) return
    this.reportedLanguage = key
    try {
      await this.request("/mobile/language", { method: "PUT", body: JSON.stringify({ language: code }) }, 15_000, 1)
    } catch {
      if (this.reportedLanguage === key) this.reportedLanguage = null
    }
  }

  markMobileNotificationsRead(ids: string[]) {
    return this.request("/mobile/notifications", { method: "PATCH", body: JSON.stringify({ ids: ids.slice(0, 100), isRead: true }) }, 20_000, 1)
  }
  markAllMobileNotificationsRead() {
    return this.request("/mobile/notifications", { method: "PATCH", body: JSON.stringify({ all: true, isRead: true }) }, 20_000, 1)
  }

  // --- Legacy heartbeat ---
  // Presence is GPS/workday-led; this endpoint remains only for old app
  // versions and never represents an agent as live.

  async ping() {
    return this.request("/mobile/ping", { method: "POST" })
  }

  // --- Location ---

  async sendLocation(data: {
    latitude: number
    longitude: number
    accuracy?: number
    speed?: number
    heading?: number
    altitude?: number
    battery?: number
    /** Bind an offline/retried point to the exact active workday. */
    workdayId?: string
    /** Original device capture time, not delayed upload time. */
    recordedAt?: string
    /** Deterministic retry key so a retried point is not duplicated. */
    clientLocationId?: string
    /** Optional consent-bound attendance evidence; unknown values are omitted. */
    isMock?: boolean
    attendanceConsentId?: string
  }, guard?: () => void) {
    return this.request("/mobile/location", {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 1, guard)
  }

  async getLocationHistory(date?: string, signal?: AbortSignal) {
    const qs = date ? `?date=${encodeURIComponent(date)}` : ""
    return this.request(`/mobile/location${qs}`, { signal })
  }

  // Attendance uses the existing authenticated transport and its own narrow API.
  getOwnAttendanceMarks(workdayId: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/marks?workdayId=${encodeURIComponent(workdayId)}`, { method: 'GET' }, 10_000, 2, guard)
  }
  getAttendanceInstallation(guard: () => void) {
    return this.request('/mobile/route-field/attendance/installation', {method:'GET'}, 20_000, 2, guard)
  }
  requestAttendanceInstallation(input: {requestId: string}, guard: () => void) {
    return this.request('/mobile/route-field/attendance/installation', {method:'POST',body:JSON.stringify(input)}, 20_000, 2, guard)
  }
  getAttendanceLocationConsent(guard: () => void) {
    return this.request("/mobile/route-field/attendance/location-consent", {}, 5_000, 2, guard)
  }
  setAttendanceLocationConsent(input: import("./attendance-location-contract").AttendanceConsentInput, guard: () => void) {
    return this.request("/mobile/route-field/attendance/location-consent", { method: "POST", body: JSON.stringify(input) }, 10_000, 2, guard)
  }
  getAttendanceRequests(cursor: string | undefined, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/requests${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, {}, 20_000, 2, guard)
  }
  getAttendanceQuota(month: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/request-limits?month=${encodeURIComponent(month)}`, {}, 20_000, 2, guard)
  }
  getAttendanceLeave(range: { from: string; to: string } | null, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/leave${range ? `?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}` : ""}`, {}, 20_000, 2, guard)
  }
  submitAttendanceRequest(input: import("./attendance-contract").AttendanceInput, guard: () => void) {
    return this.request("/mobile/route-field/attendance/requests", { method: "POST", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  cancelAttendanceRequest(id: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/requests/${encodeURIComponent(id)}`, { method: "DELETE" }, 20_000, 2, guard)
  }
  /** Owner, 2026-11-04: the employee's own computer becomes their workplace (leaddrive-v2 attendance-desk-screen.ts). */
  pairAttendanceDesk(token: string, guard: () => void) {
    return this.request("/mobile/route-field/attendance/desk-pairing", { method: "POST", body: JSON.stringify({ token }) }, 20_000, 2, guard)
  }
  getAttendanceDesks(guard: () => void) {
    return this.request("/mobile/route-field/attendance/desks", {}, 20_000, 2, guard)
  }
  revokeAttendanceDesk(id: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/desks/${encodeURIComponent(id)}/revoke`, { method: "POST" }, 20_000, 2, guard)
  }
  /** Owner, 2026-10-16: HR asks the late and the absent to explain; the employee answers here. */
  getAttendanceExplanations(guard: () => void) {
    return this.request("/mobile/route-field/attendance/explanations", {}, 20_000, 2, guard)
  }
  answerAttendanceExplanation(input: import("./attendance-explanations").AttendanceExplanationAnswer, guard: () => void) {
    return this.request("/mobile/route-field/attendance/explanations", { method: "POST", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  /**
   * «Kabinetim» in Time (owner, 2026-12-21): the kabinet's own stores on the server (leaddrive-v2
   * src/lib/mtm/kabinet), read with the Time token — the phone and the computer show the same figures.
   */
  getKabinetPanel(guard: () => void) {
    return this.request("/mobile/route-field/attendance/panel", {}, 20_000, 2, guard)
  }
  getKabinetDocuments(guard: () => void) {
    return this.request("/mobile/route-field/attendance/documents", {}, 20_000, 2, guard)
  }
  openKabinetSigning(documentId: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/documents/${encodeURIComponent(documentId)}/sign`, { method: "POST" }, 20_000, 2, guard)
  }
  openKabinetCopy(documentId: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/documents/${encodeURIComponent(documentId)}/copy`, { method: "POST" }, 20_000, 2, guard)
  }
  getKabinetMyData(guard: () => void) {
    return this.request("/mobile/route-field/attendance/my-data", {}, 20_000, 2, guard)
  }
  getKabinetMonth(month: string | null, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/month${month ? `?month=${encodeURIComponent(month)}` : ""}`, {}, 20_000, 2, guard)
  }
  getKabinetColleagues(guard: () => void) {
    return this.request("/mobile/route-field/attendance/colleagues", {}, 20_000, 2, guard)
  }
  getKabinetTeamLeave(guard: () => void) {
    return this.request("/mobile/route-field/attendance/team-leave", {}, 20_000, 2, guard)
  }
  getKabinetTeamToday(guard: () => void) {
    return this.request("/mobile/route-field/attendance/team-today", {}, 20_000, 2, guard)
  }
  getKabinetApprovals(guard: () => void) {
    return this.request("/mobile/route-field/attendance/team-approvals", {}, 20_000, 2, guard)
  }
  decideKabinetApproval(id: string, input: import("./kabinet").KabinetDecision, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/team-approvals/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  /** «Elanlar və ad günləri» (step 6): HR's announcements and the coming birthdays; hiding one's own birthday. */
  getKabinetAnnouncements(guard: () => void) {
    return this.request("/mobile/route-field/attendance/announcements", {}, 20_000, 2, guard)
  }
  setKabinetBirthdayHidden(hidden: boolean, guard: () => void) {
    return this.request("/mobile/route-field/attendance/birthday", { method: "POST", body: JSON.stringify({ hidden }) }, 20_000, 2, guard)
  }
  /** «Maaşım»: the person's own approved payslips (leaddrive-v2 src/lib/mtm/payroll-store.ts). */
  getKabinetPay(guard: () => void) {
    return this.request("/mobile/route-field/attendance/pay", {}, 20_000, 2, guard)
  }
  /** «Arayışlar»: the certificates the person asked HR for (leaddrive-v2 src/lib/mtm/certificates-store.ts). */
  getKabinetCertificates(guard: () => void) {
    return this.request("/mobile/route-field/attendance/certificates", {}, 20_000, 2, guard)
  }
  askKabinetCertificate(input: import("./kabinet-papers").KabinetCertificateAsk, guard: () => void) {
    return this.request("/mobile/route-field/attendance/certificates", { method: "POST", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  withdrawKabinetCertificate(id: string, guard: () => void) {
    return this.request(`/mobile/route-field/attendance/certificates/${encodeURIComponent(id)}`, { method: "DELETE" }, 20_000, 2, guard)
  }
  /** «Şəxsi məlumatlarım»: what HR ask for the person's own file (leaddrive-v2 src/lib/mtm/file-requests-store.ts). */
  getKabinetFileRequest(guard: () => void) {
    return this.request("/mobile/route-field/attendance/file-request", {}, 20_000, 2, guard)
  }
  putKabinetFileAnswer(input: { question: string; value: Record<string, unknown> }, guard: () => void) {
    return this.request("/mobile/route-field/attendance/file-request", { method: "PUT", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  postKabinetFileRequest(input: { action: "send" | "withdraw" } | { action: "change"; topic: string }, guard: () => void) {
    return this.request("/mobile/route-field/attendance/file-request", { method: "POST", body: JSON.stringify(input) }, 20_000, 2, guard)
  }
  uploadKabinetFilePhoto(side: "front" | "back", path: string, guard: () => void) {
    const body = new FormData()
    body.append("side", side)
    body.append("file", { uri: `file://${path.replace(/^file:\/\//, "")}`, type: "image/jpeg", name: `${side}.jpg` } as unknown as Blob)
    return this.request("/mobile/route-field/attendance/file-request/photo", { method: "POST", body }, 60_000, 2, guard)
  }
  /** Where a payslip or a certificate is read as a PDF: the address and the headers of the signed-in person. */
  kabinetFileSource(file: import("./kabinet-files").KabinetFile): { uri: string; headers: Record<string, string> } | null {
    if (!this.baseUrl || !this.token) return null
    const path = file.kind === "pay" ? `pay/file?month=${encodeURIComponent(file.month)}` : `certificates/${encodeURIComponent(file.id)}/file`
    return { uri: `${this.baseForApiVersion(2)}/mobile/route-field/attendance/${path}`, headers: { Authorization: `Bearer ${this.token}`, "x-field-apk-version": clientApkVersion() } }
  }
  uploadAttendanceDocument(clientRequestId: string, clientAttachmentId: string, path: string, guard: () => void) {
    const body = new FormData()
    body.append("clientRequestId", clientRequestId)
    body.append("clientAttachmentId", clientAttachmentId)
    body.append("file", { uri: `file://${path.replace(/^file:\/\//, "")}`, type: "image/jpeg", name: "document.jpg" } as unknown as Blob)
    return this.request("/mobile/route-field/attendance/attachments", { method: "POST", body }, 60_000, 2, guard)
  }

  async syncPush(operations: Array<{
    operationId: string
    entity: string
    op: "create" | "update"
    data: Record<string, unknown>
    clientTimestamp: number
  }>, guard?: () => void) {
    guard?.()
    // `clientId` is observational only for legacy v1 push. Never use the
    // agent id here: an installation can legitimately change accounts. A
    // storage failure leaves the durable operation untouched and falls back to
    // the server's v1-compatible omitted field rather than inventing a new id.
    let clientId: string | null = null
    try {
      clientId = await getFieldDeviceId()
    } catch {}
    return this.request("/mobile/sync/push", {
      method: "POST",
      body: JSON.stringify({ ...(clientId ? { clientId } : {}), operations }),
    }, 20_000, 1, guard)
  }

  async syncPull(since?: string | null) {
    const query = new URLSearchParams({ entities: "routes,customers,visits,tasks,contacts", limit: "200" })
    if (since) query.set("since", since)
    return this.request(`/mobile/sync/pull?${query.toString()}`)
  }

  /**
   * Cohort-gated, read-only sync v2 routes pilot. Its opaque cursor is passed
   * through untouched; v1 remains the authoritative mutation path.
   */
  async syncV2Routes(cursor?: string | null, limit = 200) {
    const query = new URLSearchParams({ limit: String(Math.max(1, Math.min(500, Math.floor(limit)))) })
    if (cursor) query.set("cursor", cursor)
    return this.request(`/mobile/sync/routes?${query.toString()}`, {}, 20_000, 2)
  }

  /**
   * Server-first durable Route Field write contract. The caller persists the
   * envelope before invoking this method; there is intentionally no fallback
   * to a direct /routes mutation when the command endpoint is unavailable.
   */
  async executeRouteCommand(command: MobileRouteCommandRequest) {
    let deviceId: string
    try {
      deviceId = await getFieldDeviceId()
    } catch {
      throw Object.assign(new Error("MOBILE_ROUTE_COMMAND_DEVICE_ID_UNAVAILABLE"), {
        code: "MOBILE_ROUTE_COMMAND_DEVICE_ID_UNAVAILABLE",
      })
    }
    return this.request("/mobile/route-commands", {
      method: "POST",
      headers: { "x-field-device-id": deviceId },
      body: JSON.stringify(command),
    })
  }

  // --- Routes ---

  async getRoutes(date?: string, signal?: AbortSignal) {
    const query = new URLSearchParams()
    if (date) query.set("date", date)
    if (this.agentId) query.set("agentId", this.agentId)
    const qs = query.toString()
    return this.request(`/routes${qs ? `?${qs}` : ""}`, { signal })
  }

  async getRoute(id: string, coords?: { latitude: number; longitude: number }, signal?: AbortSignal) {
    const qs = coords
      ? `?latitude=${coords.latitude}&longitude=${coords.longitude}`
      : ""
    return this.request(`/routes/${id}${qs}`, { signal })
  }

  /** Manager planning read: fetch one scoped agent's full routes and points. */
  async getRoutesForAgent(date: string, agentId: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ date, agentId, limit: "200" })
    return this.request(`/routes?${query.toString()}`, { signal })
  }

  /** One agent's routes over a span of days, with what this reader may do (canPublish). */
  async getAgentRoutesBetween(agentId: string, start: string, endExclusive: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ agentId, start, endExclusive, limit: "200" })
    return this.request(`/routes?${query.toString()}`, { signal })
  }

  /** Create a real server-side route draft. Publishing is a separate action. */
  async createRouteDraft(data: {
    agentId: string
    date: string
    name?: string | null
    notes?: string | null
    points: Array<{ customerId: string; contactId?: string; plannedTime?: string | null }>
  }) {
    return this.request("/routes", {
      method: "POST",
      body: JSON.stringify({ ...data, status: "DRAFT" }),
    })
  }

  /** Update an existing draft without inventing a second route for that day. */
  async updateRouteDraft(id: string, data: {
    expectedVersion: number
    agentId?: string
    date?: string
    name?: string | null
    notes?: string | null
    points: Array<{ customerId: string; contactId?: string; plannedTime?: string | null }>
  }) {
    return this.request(`/routes/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    })
  }

  /** Publish a saved draft. The server remains authoritative for conflicts. */
  async publishRoute(id: string, expectedVersion: number, overrideReason?: string) {
    return this.request(`/routes/${id}/publish`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion, ...(overrideReason ? { overrideReason } : {}) }),
    })
  }

  // --- Visits ---

  async checkIn(data: {
    customerId: string
    latitude?: number
    longitude?: number
    notes?: string
    // F-28: SUPERVISOR/MANAGER/ADMIN can bypass geofence by sending
    // force=true. Server validates the actor's role and returns 403 if
    // a non-privileged agent attempts the override.
    force?: boolean
  }) {
    return this.request("/visits", {
      method: "POST",
      body: JSON.stringify({ ...data, agentId: this.agentId }),
    })
  }

  async checkOut(visitId: string, data: {
    latitude?: number
    longitude?: number
    notes?: string
  }) {
    return this.request(`/visits/${visitId}`, {
      method: "PUT",
      body: JSON.stringify({ status: "CHECKED_OUT", ...data }),
    })
  }

  async getVisits(params?: { date?: string; limit?: number }) {
    const query = new URLSearchParams()
    if (params?.date) query.set("date", params.date)
    if (params?.limit) query.set("limit", String(params.limit))
    if (this.agentId) query.set("agentId", this.agentId)
    const qs = query.toString()
    return this.request(`/visits${qs ? `?${qs}` : ""}`)
  }

  /**
   * Joint visit: the managers in the field with this agent right now. Short
   * timeout — it is asked at «Я приехал — начать визит», and without an
   * answer the app falls back to what it knew last.
   */
  async getJointVisitManagers(signal?: AbortSignal) {
    return this.request("/mobile/joint-visit", { signal }, 6_000)
  }

  // --- Tasks ---

  async getTasks(status?: string) {
    const query = new URLSearchParams()
    if (status) query.set("status", status)
    if (this.agentId) query.set("agentId", this.agentId)
    const qs = query.toString()
    return this.request(`/tasks${qs ? `?${qs}` : ""}`)
  }

  async updateTask(id: string, data: { status?: string; result?: string }) {
    return this.request(`/tasks/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    })
  }

  /**
   * List the files/evidence attached to a task (read side). Scoped server-side
   * to the assignee's own task or a TEAM_READ manager's team.
   */
  async getTaskDocuments(taskId: string, signal?: AbortSignal) {
    return this.request(`/mobile/tasks/${taskId}/documents`, { signal })
  }

  /**
   * Report execution progress (0..100) on the caller's own task. Scoped to the
   * assignee server-side (not TEAM_DECIDE); a non-owned task is a 404.
   */
  async updateTaskProgress(id: string, progress: number) {
    return this.request(`/mobile/tasks/${id}/progress`, {
      method: "PATCH",
      body: JSON.stringify({ progress }),
    })
  }

  // --- KPI ---

  /**
   * Personal KPI with server-owned formulas. `period` uses the server naming
   * (day|week|month) — services/kpi.ts translates the UI's "today" into "day".
   * The agent scope comes from the bearer token, so no agentId is passed.
   */
  async getKpi(period: "day" | "week" | "month", signal?: AbortSignal) {
    return this.request(`/mobile/kpi?period=${period}`, { signal })
  }

  // --- Photos ---

  async getPhotos() {
    const query = this.agentId ? `?agentId=${this.agentId}` : ""
    return this.request(`/photos${query}`)
  }

  // --- Customers ---

  async getCustomers() {
    return this.request("/customers")
  }

  /** One client by id — the sync centre names who a rejected visit was for. */
  async getCustomer(id: string) {
    return this.request(`/customers/${encodeURIComponent(id)}`)
  }

  /** Mobile-only v2 detail projection; the legacy v1 response stays untouched. */
  async getRouteOrganizationDetail(id: string, signal?: AbortSignal) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}`, { signal }, 20_000, 2)
  }

  /** Mobile-only v2 catalog; its opaque page token is server-issued. */
  async getRouteOrganizations(
    params?: { search?: string; page?: string; limit?: number; objectType?: string; organizationKind?: string },
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams()
    if (params?.search) query.set("search", params.search)
    if (params?.page) query.set("page", params.page)
    if (params?.limit) query.set("limit", String(params.limit))
    if (params?.objectType) query.set("objectType", params.objectType)
    if (params?.organizationKind) query.set("organizationKind", params.organizationKind)
    const qs = query.toString()
    return this.request(`/mobile/route-field/organizations${qs ? `?${qs}` : ""}`, { signal }, 20_000, 2)
  }

  /** Mobile-only v2 detail projection; the legacy v1 response stays untouched. */
  async getRouteContactDetail(id: string, signal?: AbortSignal) {
    return this.request(`/mobile/route-field/contacts/${encodeURIComponent(id)}`, { signal }, 20_000, 2)
  }

  /**
   * The agent asks a manager to change a client. Nothing on the client
   * changes until the manager approves. Mobile-only v2 door: it takes only
   * what the Route Field card shows.
   */
  async submitRouteContactChangeRequest(id: string, data: {
    idempotencyKey: string
    reason: string
    expectedContactUpdatedAt: string
    changes: { category?: string; specialtyName?: string; firstName?: string; lastName?: string }
  }) {
    return this.request(`/mobile/route-field/contacts/${encodeURIComponent(id)}/change-requests`, {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  /**
   * «İş yerini dəyiş» (owner 2026-12-02): the doctor moved — a clinic of the
   * base or a new place (a street, or the point where the agent stands), the
   * old workplace closed by the same decision. A request: nothing changes
   * until a manager approves. The v1 door takes the field app's token; its
   * schema is the website's own (`WORKPLACE_UPSERT`), built in
   * services/workplace-place.ts.
   */
  async submitContactWorkplaceRequest(contactId: string, data: WorkplaceMoveBody) {
    return this.request(`/contacts/${encodeURIComponent(contactId)}/change-requests`, {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000)
  }

  /**
   * The clinics of the base the agent may name as a doctor's workplace, by
   * name, street or district. The server scopes the rows to the agent; the
   * app keeps only the name, the district, the street and the point
   * (services/workplace-place.ts `toWorkplacePlaceCandidate`).
   */
  async searchWorkplacePlaces(search: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ search, limit: "20" })
    return this.request(`/organizations?${query.toString()}`, { signal }, 20_000)
  }

  /**
   * «Клиент здесь»: from the spot, the agent asks a manager to move an
   * organization's pin to where it really is. Nothing about the organization
   * changes until the manager accepts.
   */
  async submitOrganizationLocationRequest(id: string, data: {
    idempotencyKey: string
    /** From the spot (the default) or in advance, from «Предложить изменение» — then `agent` may be absent. */
    origin?: "ON_SITE" | "REMOTE"
    proposed: { latitude: number; longitude: number }
    agent?: { latitude: number; longitude: number; accuracyMeters: number; fixAgeSeconds: number; isMock?: boolean }
    /** The street address as the agent says it is. */
    address?: string
    comment?: string
  }) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}/location-request`, {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  /**
   * «Подтвердить: клиент здесь»: the agent who proposed a place in advance
   * stands at it. The server holds the phone's fix to the rules of «Клиент
   * здесь»; from then on visits count from the proposed place.
   */
  async confirmOrganizationLocationRequest(id: string, data: {
    agent: { latitude: number; longitude: number; accuracyMeters: number; fixAgeSeconds: number; isMock?: boolean }
  }) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}/location-request/confirm`, {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  /**
   * The employee returns to the workday they closed earlier today. Online
   * only, never through the outbox: whether it is still the same day is the
   * server's clock to say, and a return that arrives tomorrow is not one.
   */
  async returnToWorkday(data: { operationId: string; workdayId: string }, guard?: () => void) {
    return this.request("/mobile/route-field/workday-return", {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2, guard)
  }

  /**
   * «Часы не те?»: from the spot, the agent proposes the place's real «часы
   * приёма». Nothing about the place changes until a manager accepts.
   */
  async submitOrganizationHoursRequest(id: string, data: {
    idempotencyKey: string
    hours: Record<string, { open: string; close: string; breakFrom?: string; breakTo?: string } | null>
    comment?: string
  }) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}/hours-request`, {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  /** The agent takes his own waiting hours request about this place back. */
  async cancelOrganizationHoursRequest(id: string) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}/hours-request`, {
      method: "DELETE",
    }, 20_000, 2)
  }

  /** The agent takes his own waiting request about this organization back. */
  async cancelOrganizationLocationRequest(id: string) {
    return this.request(`/mobile/route-field/organizations/${encodeURIComponent(id)}/location-request`, {
      method: "DELETE",
    }, 20_000, 2)
  }

  /** Mobile-only v2 catalog; its opaque page token is server-issued. */
  async getRouteContacts(
    params?: { search?: string; page?: string; limit?: number; type?: "DOCTOR" | "PHARMACIST" | "OTHER" },
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams()
    if (params?.search) query.set("search", params.search)
    if (params?.page) query.set("page", params.page)
    if (params?.limit) query.set("limit", String(params.limit))
    if (params?.type) query.set("type", params.type)
    const qs = query.toString()
    return this.request(`/mobile/route-field/contacts${qs ? `?${qs}` : ""}`, { signal }, 20_000, 2)
  }

  /** The agent's own doctor requests, newest first. */
  /** Where a push can be delivered: one row per installation, server-side. */
  async registerDeviceToken(data: {
    token: string
    platform?: "android" | "ios"
    deviceId?: string | null
    appVersion?: string | null
  }) {
    return this.request("/mobile/route-field/device-tokens", {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  async unregisterDeviceToken(token: string) {
    return this.request("/mobile/route-field/device-tokens", {
      method: "DELETE",
      body: JSON.stringify({ token }),
    }, 20_000, 2)
  }

  /** «Sorğularım»: every request this agent sent and the manager's answer (CRM 2026-12-28). */
  async getMyRequests(signal?: AbortSignal) {
    return this.request("/mobile/my-requests", { signal }, 20_000, 1)
  }

  async getDoctorCreateRequests(limit = 20, signal?: AbortSignal) {
    return this.request(`/mobile/route-field/contact-create-requests?limit=${encodeURIComponent(String(limit))}`, { signal }, 20_000, 2)
  }

  /** «Bu həkim deyil?» (CRM 2026-12-29): the doctors of the base like the one about to be asked for. */
  async findSimilarDoctors(data: { displayName: string; specialtyName?: string | null; phone?: string | null }) {
    // v2, like the request itself: 3.18.0 passed 1 here and asked /api/v1, where the CRM answered 404 until it added that path too.
    return this.request("/mobile/route-field/contact-create-requests/similar", {
      method: "POST",
      body: JSON.stringify(data),
    }, 15_000, 2)
  }

  async submitDoctorCreateRequest(data: {
    idempotencyKey: string
    displayName: string
    specialtyName?: string | null
    phone?: string | null
    clinicName: string
    address?: string | null
    notes?: string | null
    /** Where the doctor works (3.12): a clinic of the base, or the point of a new place. */
    customerId?: string
    placeLatitude?: number
    placeLongitude?: number
    /** Where the agent's phone stood when he sent it — for the manager. */
    requesterLatitude?: number
    requesterLongitude?: number
    /** «Bu odur»: the doctor of the base the agent says this is. */
    existingContactId?: string
  }) {
    return this.request("/mobile/route-field/contact-create-requests", {
      method: "POST",
      body: JSON.stringify(data),
    }, 20_000, 2)
  }

  /**
   * Date-bound Route Field planner lookup. `page` is an opaque server cursor;
   * callers must never derive or increment it locally.
   */
  async getRoutePlanningTargets(
    params: {
      kind: "organization" | "contact"
      date: string
      targetId?: string
      search?: string
      page?: string
      limit?: number
      objectType?: string
      organizationKind?: string
      /** The doctors of this clinic only (kind "contact"). */
      customerId?: string
    },
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams({ kind: params.kind, date: params.date })
    if (params.customerId) query.set("customerId", params.customerId)
    if (params.targetId) query.set("targetId", params.targetId)
    if (params.search) query.set("search", params.search)
    if (params.page) query.set("page", params.page)
    if (params.limit) query.set("limit", String(params.limit))
    if (params.objectType) query.set("objectType", params.objectType)
    if (params.organizationKind) query.set("organizationKind", params.organizationKind)
    return this.request(`/mobile/route-field/planning-targets?${query.toString()}`, { signal }, 20_000, 2)
  }

  // --- Week / agenda ---

  async getWeek(start?: string, signal?: AbortSignal) {
    const qs = start ? `?start=${encodeURIComponent(start)}` : ""
    return this.request(`/mobile/week${qs}`, { signal })
  }

  // --- Visit workspace ---

  async getVisitWorkspace(id: string, signal?: AbortSignal) {
    return this.request(`/mobile/visits/${id}/workspace`, { signal })
  }

  /** Without planograms: a store's shelf has its own button in the visit. */
  async getProductPresentations(signal?: AbortSignal) {
    return this.request("/mobile/products?planograms=0", { signal })
  }

  /** The shelves of every store in this agent's app, with the stores each is for. */
  async getStorePlanograms(signal?: AbortSignal) {
    return this.request("/mobile/planograms", { signal })
  }

  /** What the agent marked on one shelf of his visit. */
  /** «Merçendayzinq»: products, stands and the last counts of all of the agent's pharmacies. */
  async getMerch(signal?: AbortSignal) {
    return this.request("/mobile/merch", { signal })
  }

  async sendMerchReport(report: MerchReport) {
    return this.request("/mobile/merch/reports", { method: "POST", body: JSON.stringify(report) })
  }

  async sendPlanogramReport(report: PlanogramReport) {
    return this.request("/mobile/planograms/reports", { method: "POST", body: JSON.stringify(report) })
  }

  /** The agent's own orders and what the phone keeps to write one without coverage. */
  async getAgentOrders() {
    return this.request("/mobile/orders")
  }

  async findOrderClients(query: string, signal?: AbortSignal): Promise<OrderClient[]> {
    return toOrderClients(await this.request(`/mobile/orders/clients?q=${encodeURIComponent(query)}`, { signal }))
  }

  async findOrderProducts(query: string, signal?: AbortSignal) {
    return toOrderProducts(await this.request(`/mobile/orders/products?q=${encodeURIComponent(query)}`, { signal }))
  }

  async sendAgentOrder(order: OrderBody) {
    return this.request("/mobile/orders", { method: "POST", body: JSON.stringify(order) })
  }

  /** Where his day of today went — clients, the way, the break (the «ring of the day»). */
  async getDayTime(signal?: AbortSignal) {
    return this.request("/mobile/day-time", { signal })
  }

  async getMobileMessages(signal?: AbortSignal) {
    return this.request("/mobile/messages?limit=50", { signal })
  }

  async getMobileMessageThread(threadId: string, signal?: AbortSignal) {
    return this.request(`/mobile/messages/${encodeURIComponent(threadId)}?limit=100`, { signal })
  }

  async startPresentationSession(data: {
    clientSessionId: string
    visitId: string
    productId: string
    openedAt: string
    location?: { latitude: number; longitude: number } | null
    pageCount?: number | null
  }) {
    return this.request("/mobile/presentation-sessions", {
      method: "POST",
      body: JSON.stringify(data),
    })
  }

  async savePresentationSession(id: string, data: {
    lastViewedAt: string
    activeDurationSeconds: number
    pageCount?: number | null
    lastPage?: number | null
    pagesViewed?: number[]
    pageEvents?: Array<{ page: number; viewedAt: string }>
    closedAt?: string | null
    closeLocation?: { latitude: number; longitude: number } | null
  }) {
    return this.request(`/mobile/presentation-sessions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    })
  }

  authorizedDocumentSource(path: string): { uri: string; headers: Record<string, string> } | null {
    const uri = this.resolveMediaUrl(path)
    if (!uri || !this.token) return null
    return { uri, headers: { Authorization: `Bearer ${this.token}` } }
  }

  // --- Orders ---

  // --- Alerts ---

  async getAlerts(params?: { resolved?: boolean }) {
    const query = new URLSearchParams()
    if (params?.resolved !== undefined) query.set("resolved", String(params.resolved))
    const qs = query.toString()
    return this.request(`/alerts${qs ? `?${qs}` : ""}`)
  }

  async resolveAlert(id: string) {
    return this.request(`/alerts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ isResolved: true }),
    })
  }

  // --- Photo Upload ---

  async uploadPhoto(data: {
    filePath: string
    fileName?: string
    visitId?: string
    category?: string
    latitude?: number
    longitude?: number
    /** The same shot sent twice is one photo; with `takenAt` it is taken in after the visit's end too. */
    clientPhotoId?: string
    takenAt?: string
    planogramId?: string
    planogramStage?: string
  }) {
    if (!this.baseUrl) throw new Error("Server not configured")
    const requestToken = this.token

    const formData = new FormData()
    formData.append("file", {
      uri: data.filePath.startsWith("file://") ? data.filePath : `file://${data.filePath}`,
      type: "image/jpeg",
      name: data.fileName || "photo.jpg",
    } as any)
    if (this.agentId) formData.append("agentId", this.agentId)
    if (data.visitId) formData.append("visitId", data.visitId)
    if (data.category) formData.append("category", data.category)
    if (data.latitude !== undefined) formData.append("latitude", String(data.latitude))
    if (data.longitude !== undefined) formData.append("longitude", String(data.longitude))
    for (const key of ["clientPhotoId", "takenAt", "planogramId", "planogramStage"] as const) {
      const value = data[key]
      if (value) formData.append(key, value)
    }

    const headers: Record<string, string> = {}
    if (requestToken) {
      headers.Authorization = `Bearer ${requestToken}`
      // Do NOT set Content-Type — fetch sets multipart boundary automatically
      headers["x-field-apk-version"] = clientApkVersion()
      try {
        headers["x-field-device-id"] = await getFieldDeviceId()
      } catch {}
    }

    const res = await fetch(`${this.baseUrl}/photos`, {
      method: "POST",
      headers,
      body: formData,
    })

    if (res.status === 401) {
      await this.handleUnauthorized("/photos", requestToken, 1)
      throw new Error("SESSION_EXPIRED")
    }

    const responseData = await res.json()
    if (!res.ok) {
      const err = new Error(responseData.error || "Upload failed") as RetryableSyncError
      err.code = responseData.code
      err.status = res.status
      err.retryAfterMs = retryAfterMsFromHeader(res.headers?.get?.("Retry-After"))
      throw err
    }
    return responseData
  }

  /** Generic GET — used by stores that don't have a dedicated method yet. */
  async get(path: string) {
    return this.request(path)
  }

  /** Generic POST — used by stores that don't have a dedicated method yet. */
  async post(path: string, body: unknown) {
    return this.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }
}

export const api = new ApiClient()
