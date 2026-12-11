export interface User {
  id: string
  username: string
  role: 'admin' | 'operator'
  is_active: boolean
  created_at: string
}

export interface DeviceGroup {
  id: string
  name: string
  description: string
  color: string
  created_at: string
  phone_count: number
}

export interface PhoneStats {
  cpu_percent: number
  mem_usage_mb: number
  mem_limit_mb: number
  mem_percent: number
  uptime_seconds: number
}

export interface CloudPhone {
  id: string
  name: string
  driver: string
  image_variant: 'full' | 'lite' | 'vanilla' | 'custom'
  image_name: string
  container_id: string
  container_name: string
  adb_host: string
  adb_port: number
  status: 'creating' | 'running' | 'stopped' | 'error'
  width: number
  height: number
  dpi: number
  fps: number
  mem_limit_mb: number
  cpu_cores: number
  gpu_mode: string
  device_model: string
  device_brand: string
  device_serial: string
  proxy_url: string
  gsf_id: string
  magisk_status: string
  group_id: string | null
  created_at: string
  updated_at: string
  stats?: PhoneStats | null
}

export interface UiNode {
  text: string
  resource_id: string
  class_name: string
  bounds: [number, number, number, number]
  center: [number, number]
  clickable: boolean
}

export interface ScriptItem {
  id: string
  name: string
  description: string
  mode: 'python' | 'shell' | 'visual'
  code: string
  flow_json: {
    nodes?: any[]
    edges?: any[]
  }
  tags: string
  default_params: Record<string, any>
  is_builtin: boolean
  created_at: string
  updated_at: string
}

export interface TaskDeviceRun {
  id: string
  task_run_id: string
  phone_id: string
  phone_name: string
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  current_step: string
  logs: string
  screenshots: string[]
  error_message: string
  started_at: string | null
  finished_at: string | null
}

export interface TaskRun {
  id: string
  script_id: string | null
  script_name: string
  script_mode: string
  trigger_type: string
  concurrency: number
  stagger_ms: number
  params: Record<string, any>
  status: 'pending' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'
  total_devices: number
  succeeded_devices: number
  failed_devices: number
  started_at: string
  finished_at: string | null
  device_runs: TaskDeviceRun[]
}

export interface ScheduleJob {
  id: string
  name: string
  script_id: string
  script_name: string
  target_phone_ids: string[]
  target_group_id: string | null
  cron_expr: string
  params: Record<string, any>
  concurrency: number
  stagger_ms: number
  enabled: boolean
  last_run_at: string | null
  next_run_at: string | null
  created_at: string
}

export interface ApkFile {
  id: string
  filename: string
  original_name: string
  size_bytes: number
  package_name: string
  uploaded_at: string
}

export interface HostInfo {
  driver: string
  os: string
  arch: string
  cpu_cores: number
  cpu_percent: number
  mem_total_gb: number
  mem_used_gb: number
  mem_percent: number
  disk_total_gb: number
  disk_used_gb: number
  disk_percent: number
  binderfs_ready: boolean
  kvm_available: boolean
  gpu_dri_available: boolean
  docker_ready: boolean
  docker_version: string
  scrcpy_server_ready: boolean
  images: Record<string, { image: string; available: boolean }>
  summary: {
    total_phones: number
    running_phones: number
    total_scripts: number
    total_runs: number
  }
  defaults: {
    width: number
    height: number
    dpi: number
    fps: number
    mem_limit_mb: number
    cpu_cores: number
    gpu_mode: string
    wall_default_fps: number
  }
}

export type NavTab = 'wall' | 'instances' | 'scripts' | 'tasks' | 'settings'
