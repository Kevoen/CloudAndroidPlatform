import { create } from 'zustand'
import { api, setStoredToken } from '../api/client'
import type { ApkFile, CloudPhone, DeviceGroup, HostInfo, NavTab, ScriptItem, User } from '../types'

interface ToastItem {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
}

interface AppState {
  user: User | null
  authReady: boolean
  activeTab: NavTab
  phones: CloudPhone[]
  groups: DeviceGroup[]
  scripts: ScriptItem[]
  apks: ApkFile[]
  hostInfo: HostInfo | null
  loadingPhones: boolean

  // Multi-screen wall & Group Control state
  selectedPhoneIds: string[]
  groupControlActive: boolean
  masterPhoneId: string | null
  jitterMs: number
  jitterPx: number
  wallFps: number
  wallColumns: number

  // Modals / Drawers
  focusedPhoneId: string | null
  activeRunId: string | null
  toasts: ToastItem[]

  setUser: (u: User | null) => void
  setAuthReady: (v: boolean) => void
  logout: () => void
  setActiveTab: (tab: NavTab) => void

  refreshPhones: (includeStats?: boolean) => Promise<void>
  refreshGroups: () => Promise<void>
  refreshScripts: () => Promise<void>
  refreshApks: () => Promise<void>
  refreshHostInfo: () => Promise<void>
  refreshAll: () => Promise<void>

  toggleSelectPhone: (id: string) => void
  setSelectedPhoneIds: (ids: string[]) => void
  selectAllRunning: () => void
  clearSelection: () => void

  startGroupControl: (masterId?: string) => void
  stopGroupControl: () => void
  setMasterPhoneId: (id: string | null) => void
  setJitter: (ms: number, px: number) => void
  setWallFps: (fps: number) => void
  setWallColumns: (cols: number) => void

  setFocusedPhoneId: (id: string | null) => void
  setActiveRunId: (id: string | null) => void
  pushToast: (type: ToastItem['type'], message: string) => void
  removeToast: (id: string) => void
}

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  authReady: false,
  activeTab: 'wall',
  phones: [],
  groups: [],
  scripts: [],
  apks: [],
  hostInfo: null,
  loadingPhones: false,

  selectedPhoneIds: [],
  groupControlActive: false,
  masterPhoneId: null,
  jitterMs: 30,
  jitterPx: 1,
  wallFps: 2,
  wallColumns: 5,

  focusedPhoneId: null,
  activeRunId: null,
  toasts: [],

  setUser: (user) => set({ user }),
  setAuthReady: (authReady) => set({ authReady }),
  logout: () => {
    setStoredToken(null)
    set({
      user: null,
      phones: [],
      groups: [],
      scripts: [],
      groupControlActive: false,
      selectedPhoneIds: [],
    })
  },
  setActiveTab: (activeTab) => set({ activeTab }),

  refreshPhones: async (includeStats = true) => {
    set({ loadingPhones: true })
    try {
      const phones = await api.listInstances(includeStats)
      set({ phones })
    } finally {
      set({ loadingPhones: false })
    }
  },
  refreshGroups: async () => {
    const groups = await api.listGroups()
    set({ groups })
  },
  refreshScripts: async () => {
    const scripts = await api.listScripts()
    set({ scripts })
  },
  refreshApks: async () => {
    const apks = await api.listApks()
    set({ apks })
  },
  refreshHostInfo: async () => {
    const hostInfo = await api.hostInfo()
    set({ hostInfo })
  },
  refreshAll: async () => {
    await Promise.all([
      get().refreshPhones(true),
      get().refreshGroups(),
      get().refreshScripts(),
      get().refreshApks(),
      get().refreshHostInfo(),
    ])
  },

  toggleSelectPhone: (id) =>
    set((s) => {
      const exists = s.selectedPhoneIds.includes(id)
      const next = exists ? s.selectedPhoneIds.filter((x) => x !== id) : [...s.selectedPhoneIds, id]
      let master = s.masterPhoneId
      if (exists && master === id) {
        master = next[0] || null
      }
      return { selectedPhoneIds: next, masterPhoneId: master }
    }),

  setSelectedPhoneIds: (ids) =>
    set((s) => ({
      selectedPhoneIds: ids,
      masterPhoneId: s.masterPhoneId && ids.includes(s.masterPhoneId) ? s.masterPhoneId : ids[0] || null,
    })),

  selectAllRunning: () => {
    const runningIds = get()
      .phones.filter((p) => p.status === 'running')
      .map((p) => p.id)
    set({ selectedPhoneIds: runningIds, masterPhoneId: runningIds[0] || null })
  },

  clearSelection: () => set({ selectedPhoneIds: [], masterPhoneId: null, groupControlActive: false }),

  startGroupControl: (masterId) => {
    const state = get()
    const runningIds = state.phones.filter((p) => p.status === 'running').map((p) => p.id)
    let targets = state.selectedPhoneIds.filter((id) => runningIds.includes(id))
    if (targets.length === 0) {
      targets = runningIds
    }
    if (targets.length === 0) {
      state.pushToast('error', '当前没有运行中的云手机可加入群控')
      return
    }
    const chosenMaster = masterId && targets.includes(masterId) ? masterId : targets[0]
    set({
      selectedPhoneIds: targets,
      masterPhoneId: chosenMaster,
      groupControlActive: true,
    })
  },

  stopGroupControl: () => set({ groupControlActive: false }),
  setMasterPhoneId: (masterPhoneId) => set({ masterPhoneId }),
  setJitter: (jitterMs, jitterPx) => set({ jitterMs, jitterPx }),
  setWallFps: (wallFps) => set({ wallFps }),
  setWallColumns: (wallColumns) => set({ wallColumns }),

  setFocusedPhoneId: (focusedPhoneId) => set({ focusedPhoneId }),
  setActiveRunId: (activeRunId) => set({ activeRunId }),

  pushToast: (type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, type, message }] }))
    setTimeout(() => get().removeToast(id), 3600)
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))
