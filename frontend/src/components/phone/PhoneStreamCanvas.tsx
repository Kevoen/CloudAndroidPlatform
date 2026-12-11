import React, { useEffect, useRef, useState } from 'react'
import JMuxer from 'jmuxer'
import { buildWsUrl } from '../../api/client'
import type { CloudPhone } from '../../types'

export interface ControlEvent {
  type: 'touch' | 'key' | 'text' | 'scroll'
  action?: 'down' | 'move' | 'up' | 'tap'
  nx?: number
  ny?: number
  pointer_id?: number
  dx?: number
  dy?: number
  key?: string
  text?: string
}

interface PhoneStreamCanvasProps {
  phone: CloudPhone
  interactive?: boolean
  onControlEvent?: (ev: ControlEvent) => void
  onModeChange?: (mode: 'webcodecs' | 'jmuxer' | 'jpeg' | 'connecting') => void
  className?: string
}

/**
 * Custom low-latency Android stream renderer:
 * - Parses compact binary envelopes from /ws/stream/{phone_id}:
 *   byte 0: 1 = H.264 Annex-B NAL, 2 = JPEG fallback frame
 *   byte 1: flags (bit 0 = config SPS/PPS, bit 1 = keyframe)
 *   bytes 2..9: uint64 pts_us
 * - Uses WebCodecs VideoDecoder (HTTPS / localhost) for lowest latency,
 *   automatically falling back to JMuxer (MSE) on plain HTTP IPs,
 *   and Canvas bitmap rendering for JPEG streams (MockDriver / fallback).
 */
export const PhoneStreamCanvas: React.FC<PhoneStreamCanvasProps> = ({
  phone,
  interactive = true,
  onControlEvent,
  onModeChange,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const draggingRef = useRef(false)
  const lastMoveTsRef = useRef(0)

  const [renderKind, setRenderKind] = useState<'canvas' | 'video'>('canvas')
  const [statusText, setStatusText] = useState('连接中...')

  const emitControl = (ev: ControlEvent) => {
    if (!interactive) return
    if (onControlEvent) {
      onControlEvent(ev)
    } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(ev))
    }
  }

  useEffect(() => {
    if (phone.status !== 'running') {
      setStatusText('云手机未运行')
      return
    }

    let closed = false
    let decoder: any = null
    let decoderConfigured = false
    let jmuxer: any = null
    let spsPpsBuffer: Uint8Array | null = null

    const canUseWebCodecs =
      typeof window !== 'undefined' &&
      'VideoDecoder' in window &&
      typeof (window as any).VideoDecoder === 'function'

    onModeChange?.('connecting')
    const ws = new WebSocket(buildWsUrl(`/ws/stream/${phone.id}`))
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    const initWebCodecs = (width: number, height: number) => {
      if (decoder) return
      const VideoDecoderCtor = (window as any).VideoDecoder
      decoder = new VideoDecoderCtor({
        output: (frame: any) => {
          const canvas = canvasRef.current
          if (canvas) {
            if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
              canvas.width = frame.displayWidth
              canvas.height = frame.displayHeight
            }
            const ctx = canvas.getContext('2d')
            ctx?.drawImage(frame, 0, 0)
          }
          frame.close()
        },
        error: () => {
          decoderConfigured = false
        },
      })
      try {
        decoder.configure({
          codec: 'avc1.42E01E',
          codedWidth: width,
          codedHeight: height,
          optimizeForLatency: true,
          avc: { format: 'annexb' },
        })
        decoderConfigured = true
        setRenderKind('canvas')
        onModeChange?.('webcodecs')
      } catch {
        decoder = null
        initJMuxer()
      }
    }

    const initJMuxer = () => {
      if (jmuxer || !videoRef.current) return
      setRenderKind('video')
      jmuxer = new JMuxer({
        node: videoRef.current,
        mode: 'video',
        flushingTime: 0,
        fps: phone.fps || 20,
        debug: false,
      })
      onModeChange?.('jmuxer')
    }

    ws.onopen = () => {
      setStatusText('')
    }

    ws.onmessage = async (event) => {
      if (closed) return
      if (typeof event.data === 'string') {
        try {
          const meta = JSON.parse(event.data)
          if (meta.type === 'meta') {
            if (meta.mode === 'h264') {
              if (canUseWebCodecs) initWebCodecs(meta.width || phone.width, meta.height || phone.height)
              else initJMuxer()
            } else {
              setRenderKind('canvas')
              onModeChange?.('jpeg')
            }
          }
        } catch {
          // ignore
        }
        return
      }

      const buf = new Uint8Array(event.data as ArrayBuffer)
      if (buf.byteLength <= 10) return
      const frameType = buf[0]
      const flags = buf[1]
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      const ptsUs = Number(view.getBigUint64(2))
      const payload = buf.subarray(10)

      if (frameType === 1) {
        // H.264 Annex-B NAL
        const isConfig = (flags & 1) !== 0
        const isKey = (flags & 2) !== 0
        if (isConfig) {
          spsPpsBuffer = new Uint8Array(payload)
          if (jmuxer) jmuxer.feed({ video: payload })
          return
        }
        if (decoder && decoderConfigured) {
          let chunkData = payload
          if (isKey && spsPpsBuffer) {
            const combined = new Uint8Array(spsPpsBuffer.length + payload.length)
            combined.set(spsPpsBuffer, 0)
            combined.set(payload, spsPpsBuffer.length)
            chunkData = combined
          }
          try {
            const EncodedVideoChunkCtor = (window as any).EncodedVideoChunk
            decoder.decode(
              new EncodedVideoChunkCtor({
                type: isKey ? 'key' : 'delta',
                timestamp: ptsUs,
                data: chunkData,
              })
            )
          } catch {
            // fallback to JMuxer if WebCodecs rejects bitstream
            decoderConfigured = false
            initJMuxer()
          }
        } else {
          if (!jmuxer) initJMuxer()
          if (jmuxer) {
            if (isKey && spsPpsBuffer) {
              const combined = new Uint8Array(spsPpsBuffer.length + payload.length)
              combined.set(spsPpsBuffer, 0)
              combined.set(payload, spsPpsBuffer.length)
              jmuxer.feed({ video: combined })
            } else {
              jmuxer.feed({ video: payload })
            }
          }
        }
      } else if (frameType === 2) {
        // JPEG fallback / MockDriver frame
        onModeChange?.('jpeg')
        const blob = new Blob([payload], { type: 'image/jpeg' })
        try {
          const bitmap = await createImageBitmap(blob)
          const canvas = canvasRef.current
          if (canvas && !closed) {
            if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
              canvas.width = bitmap.width
              canvas.height = bitmap.height
            }
            const ctx = canvas.getContext('2d')
            ctx?.drawImage(bitmap, 0, 0)
          }
          bitmap.close()
        } catch {
          // ignore transient decode drop
        }
      }
    }

    ws.onerror = () => setStatusText('流连接异常')
    ws.onclose = () => {
      if (!closed) setStatusText('连接已断开')
    }

    return () => {
      closed = true
      wsRef.current = null
      try {
        ws.close()
      } catch {}
      try {
        decoder?.close()
      } catch {}
      try {
        jmuxer?.destroy()
      } catch {}
    }
  }, [phone.id, phone.status])

  const getNormalizedCoords = (e: React.PointerEvent<HTMLElement> | React.WheelEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    return { nx, ny }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    draggingRef.current = true
    const { nx, ny } = getNormalizedCoords(e)
    emitControl({ type: 'touch', action: 'down', nx, ny, pointer_id: 1 })
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || !draggingRef.current) return
    const now = performance.now()
    if (now - lastMoveTsRef.current < 32) return
    lastMoveTsRef.current = now
    const { nx, ny } = getNormalizedCoords(e)
    emitControl({ type: 'touch', action: 'move', nx, ny, pointer_id: 1 })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || !draggingRef.current) return
    draggingRef.current = false
    const { nx, ny } = getNormalizedCoords(e)
    emitControl({ type: 'touch', action: 'up', nx, ny, pointer_id: 1 })
  }

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!interactive) return
    e.preventDefault()
    const { nx, ny } = getNormalizedCoords(e)
    const dy = Math.max(-1, Math.min(1, -e.deltaY / 240))
    const dx = Math.max(-1, Math.min(1, -e.deltaX / 240))
    emitControl({ type: 'scroll', nx, ny, dx, dy })
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative select-none touch-none overflow-hidden bg-slate-950 flex items-center justify-center ${
        interactive ? 'cursor-crosshair' : ''
      } ${className}`}
      style={{ aspectRatio: `${phone.width} / ${phone.height}` }}
    >
      <canvas
        ref={canvasRef}
        className={`w-full h-full object-contain ${renderKind === 'canvas' ? 'block' : 'hidden'}`}
      />
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full object-contain ${renderKind === 'video' ? 'block' : 'hidden'}`}
      />
      {statusText && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-xs text-slate-300 font-medium">
          {statusText}
        </div>
      )}
    </div>
  )
}
