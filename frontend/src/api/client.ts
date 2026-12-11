import type {
  ApkFile,
  CloudPhone,
  DeviceGroup,
  HostInfo,
  ScheduleJob,
  ScriptItem,
  TaskRun,
  UiNode,
  User,
} from '../types'

const TOKEN_KEY = 'cloudandroid_jwt_token'

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function buildWsUrl(path: string, extraParams?: Record<string, string | number>): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const params = new URLSearchParams()
  const token = getStoredToken()
  if (token) params.set('token', token)
  if (extraParams) {
    Object.entries(extraParams).forEach(([k, v]) => params.set(k, String(v)))
  }
  const q = params.toString()
  return `${proto}//${window.location.host}${path}${q ? `?${q}` : ''}`
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(init.headers || {})
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(url, { ...init, headers })
  if (res.status === 401) {
    setStoredToken(null)
    window.dispatchEvent(new CustomEvent('auth:expired'))
    const err = await res.json().catch(() => ({ detail: '未登录或会话过期' }))
    throw new Error(err.detail || '未登录')
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }))
    throw new Error(err.detail || `请求失败 (${res.status})`)
  }
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) {
    return (await res.json()) as T
  }
  return (await res.text()) as unknown as T
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<User>('/api/auth/me'),
  changePassword: (old_password: string, new_password: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ old_password, new_password }),
    }),
  listUsers: () => request<User[]>('/api/auth/users'),
  createUser: (username: string, password: string, role: string) =>
    request<User>('/api/auth/users', {
      method: 'POST',
      body: JSON.stringify({ username, password, role }),
    }),
  deleteUser: (id: string) => request<{ ok: boolean }>(`/api/auth/users/${id}`, { method: 'DELETE' }),

  // Host
  hostInfo: () => request<HostInfo>('/api/host/info'),

  // Groups
  listGroups: () => request<DeviceGroup[]>('/api/groups'),
  createGroup: (data: { name: string; description: string; color: string }) =>
    request<DeviceGroup>('/api/groups', { method: 'POST', body: JSON.stringify(data) }),
  deleteGroup: (id: string) => request<{ ok: boolean }>(`/api/groups/${id}`, { method: 'DELETE' }),

  // Instances
  listInstances: (includeStats = true) =>
    request<CloudPhone[]>(`/api/instances?include_stats=${includeStats}`),
  createInstance: (payload: Record<string, any>) =>
    request<CloudPhone>('/api/instances', { method: 'POST', body: JSON.stringify(payload) }),
  batchCreateInstances: (payload: Record<string, any>) =>
    request<CloudPhone[]>('/api/instances/batch', { method: 'POST', body: JSON.stringify(payload) }),
  updateInstance: (id: string, payload: Record<string, any>) =>
    request<CloudPhone>(`/api/instances/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  startInstance: (id: string) => request<CloudPhone>(`/api/instances/${id}/start`, { method: 'POST' }),
  stopInstance: (id: string) => request<CloudPhone>(`/api/instances/${id}/stop`, { method: 'POST' }),
  restartInstance: (id: string) =>
    request<CloudPhone>(`/api/instances/${id}/restart`, { method: 'POST' }),
  deleteInstance: (id: string) =>
    request<{ ok: boolean }>(`/api/instances/${id}`, { method: 'DELETE' }),
  cloneInstance: (id: string, new_name: string, auto_start = false) =>
    request<CloudPhone>(`/api/instances/${id}/clone`, {
      method: 'POST',
      body: JSON.stringify({ new_name, auto_start }),
    }),
  resetInstance: (id: string) => request<CloudPhone>(`/api/instances/${id}/reset`, { method: 'POST' }),
  batchAction: (phone_ids: string[], action: 'start' | 'stop' | 'restart' | 'delete') =>
    request<{ results: any[] }>('/api/instances/batch-action', {
      method: 'POST',
      body: JSON.stringify({ phone_ids, action }),
    }),
  execShell: (id: string, command: string, as_root = false) =>
    request<{ exit_code: number; output: string }>(`/api/instances/${id}/shell`, {
      method: 'POST',
      body: JSON.stringify({ command, as_root }),
    }),
  getGsfId: (id: string) =>
    request<{ gsf_id: string; register_url: string }>(`/api/instances/${id}/gsf-id`),
  checkMagisk: (id: string) =>
    request<{ magisk_status: string }>(`/api/instances/${id}/magisk`),
  getUiHierarchy: (id: string) =>
    request<{ width: number; height: number; nodes: UiNode[] }>(`/api/instances/${id}/ui-hierarchy`),
  fetchScreenshotBlobUrl: async (id: string, width = 540): Promise<string> => {
    const token = getStoredToken()
    const res = await fetch(`/api/instances/${id}/screenshot?width=${width}&t=${Date.now()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('获取截图失败')
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  },

  // Scripts & Tasks
  listScripts: (mode?: string) =>
    request<ScriptItem[]>(`/api/scripts${mode ? `?mode=${mode}` : ''}`),
  createScript: (payload: Record<string, any>) =>
    request<ScriptItem>('/api/scripts', { method: 'POST', body: JSON.stringify(payload) }),
  updateScript: (id: string, payload: Record<string, any>) =>
    request<ScriptItem>(`/api/scripts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteScript: (id: string) => request<{ ok: boolean }>(`/api/scripts/${id}`, { method: 'DELETE' }),
  runScript: (id: string, payload: Record<string, any>) =>
    request<{ run_id: string }>(`/api/scripts/${id}/run`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runAdhoc: (payload: Record<string, any>) =>
    request<{ run_id: string }>('/api/scripts/adhoc-run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listTasks: (limit = 40) => request<TaskRun[]>(`/api/tasks?limit=${limit}`),
  getTask: (run_id: string) => request<TaskRun>(`/api/tasks/${run_id}`),
  cancelTask: (run_id: string) =>
    request<{ ok: boolean }>(`/api/tasks/${run_id}/cancel`, { method: 'POST' }),

  // Schedules
  listSchedules: () => request<ScheduleJob[]>('/api/schedules'),
  createSchedule: (payload: Record<string, any>) =>
    request<ScheduleJob>('/api/schedules', { method: 'POST', body: JSON.stringify(payload) }),
  updateSchedule: (id: string, payload: Record<string, any>) =>
    request<ScheduleJob>(`/api/schedules/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteSchedule: (id: string) =>
    request<{ ok: boolean }>(`/api/schedules/${id}`, { method: 'DELETE' }),

  // APKs
  listApks: () => request<ApkFile[]>('/api/apks'),
  uploadApk: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<ApkFile>('/api/apks', { method: 'POST', body: fd })
  },
  deleteApk: (id: string) => request<{ ok: boolean }>(`/api/apks/${id}`, { method: 'DELETE' }),
  batchInstallApk: (apk_id: string, phone_ids: string[]) =>
    request<{ apk: string; results: any[] }>('/api/apks/batch-install', {
      method: 'POST',
      body: JSON.stringify({ apk_id, phone_ids }),
    }),
}
