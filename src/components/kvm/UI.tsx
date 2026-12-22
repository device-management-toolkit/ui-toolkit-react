/*********************************************************************
 * Copyright (c) Intel Corporation 2019
 * SPDX-License-Identifier: Apache-2.0
 * Author : Ramu Bachala
 **********************************************************************/

/**
 * KVM (Keyboard, Video, Mouse) Component
 *
 * Provides remote desktop access to AMT-enabled devices via WebSocket.
 * Allows users to view the remote screen and control the device using
 * their local keyboard and mouse.
 *
 * Features:
 * - Real-time screen rendering on HTML5 canvas
 * - Keyboard and mouse input forwarding
 * - Configurable encoding (RLE8/RLE16) for bandwidth optimization
 * - Auto-reconnect on desktop settings change
 */

import {
  DataProcessor,
  AMTKvmDataRedirector,
  AMTDesktop,
  Protocol,
  MouseHelper,
  KeyBoardHelper,
  RedirectorConfig
} from '@device-management-toolkit/ui-toolkit/core'
import * as toolkit from '@device-management-toolkit/ui-toolkit/core'
import { Header } from './Header'
import { PureCanvas } from './PureCanvas'
import { logger } from '../../utils/logger'
import React, { useState, useRef, useEffect, useCallback } from 'react'

interface WorkerSession {
  start: (
    bpp: number,
    events: {
      send: (data: string) => void
      ready: (width: number, height: number) => void
      error: (message: string) => void
    }
  ) => void
  push: (data: string) => void
  stop: () => void
  dispose: () => void
}

function createWorkerSession(canvas: HTMLCanvasElement): WorkerSession | null {
  // Older published toolkit versions use the main-thread fallback.
  const adapter = Reflect.get(toolkit, 'LegacyKvmWorker') as
    { create: (canvas: HTMLCanvasElement) => WorkerSession | null } | undefined
  return adapter?.create(canvas) ?? null
}

// Default styles for the KVM container
const DEFAULT_CONTAINER_STYLES: React.CSSProperties = {
  textAlign: 'center',
  margin: 0,
  padding: 0,
  boxSizing: 'border-box'
}

const ENCODING_RECONNECT_DELAY_MS = 800

// Props for the KVM component
export interface KVMProps {
  deviceId: string | null // Target AMT device GUID
  mpsServer: string | null // MPS server URL
  mouseDebounceTime?: number // Minimum interval between pointer moves, at least 33 ms
  canvasHeight: string // Canvas height (CSS value)
  canvasWidth: string // Canvas width (CSS value)
  autoConnect?: boolean // Show header with connect controls
  authToken: string // Authentication token for MPS server
  containerClassName?: string // Custom CSS class for container
  containerStyle?: React.CSSProperties // Custom inline styles for container
  headerClassName?: string // Custom CSS class for header
  headerStyle?: React.CSSProperties // Custom inline styles for header
  connectButtonClassName?: string // Custom CSS class for connect button
  connectButtonStyle?: React.CSSProperties // Custom inline styles for connect button
  encodingClassName?: string // Custom CSS class for encoding container
  encodingStyle?: React.CSSProperties // Custom inline styles for encoding container
  encodingSelectClassName?: string // Custom CSS class for encoding select
  encodingSelectStyle?: React.CSSProperties // Custom inline styles for encoding select
  canvasClassName?: string // Custom CSS class for canvas
  canvasStyle?: React.CSSProperties // Custom inline styles for canvas
}

export const KVM: React.FC<KVMProps> = ({
  deviceId,
  mpsServer,
  mouseDebounceTime = 33,
  canvasHeight,
  canvasWidth,
  autoConnect,
  authToken,
  containerClassName,
  containerStyle,
  headerClassName,
  headerStyle,
  connectButtonClassName,
  connectButtonStyle,
  encodingClassName,
  encodingStyle,
  encodingSelectClassName,
  encodingSelectStyle,
  canvasClassName,
  canvasStyle
}) => {
  // Connection state: 0=disconnected, 1=connecting, 2=connected
  const [kvmstate, setKvmstate] = useState<number>(0)
  const encodingRef = useRef(1)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const redirectorRef = useRef<AMTKvmDataRedirector | null>(null)
  const mouseHelperRef = useRef<(MouseHelper & { wheel?: (event: WheelEvent) => boolean }) | null>(null)
  const keyboardRef = useRef<KeyBoardHelper | null>(null)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const workerRef = useRef<WorkerSession | null | undefined>(undefined)

  const cancelReconnect = useCallback((): void => {
    if (reconnectTimerRef.current != null) {
      clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
  }, [])

  const releaseConnection = useCallback((): void => {
    const redirector = redirectorRef.current
    redirectorRef.current = null
    keyboardRef.current?.UnGrabKeyInput()
    keyboardRef.current = null
    mouseHelperRef.current?.UnGrabMouseInput()
    mouseHelperRef.current = null
    workerRef.current?.stop()
    redirector?.stop()
    const ctx = ctxRef.current
    ctx?.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }, [])

  const startKVM = useCallback((): void => {
    if (redirectorRef.current != null) return
    const canvas = canvasRef.current
    if (canvas == null) return
    // Transfer before requesting a 2D context. The first connection owns
    // the transfer, so React's mount/cleanup replay never transfers twice.
    if (workerRef.current === undefined) {
      workerRef.current = createWorkerSession(canvas)
    }
    const worker = workerRef.current
    const ctx = worker == null ? canvas.getContext('2d') : null
    if (worker == null && ctx == null) return
    ctxRef.current = ctx
    const desktop = new AMTDesktop(ctx ?? { canvas })
    const config: RedirectorConfig = {
      mode: 'kvm',
      protocol: Protocol.KVM,
      fr: new FileReader(),
      host: deviceId ?? '',
      port: 16994,
      user: '',
      pass: '',
      tls: 0,
      tls1only: 0,
      authToken,
      server: mpsServer?.replace('http', 'ws') ?? ''
    }
    const redirector = new AMTKvmDataRedirector(config)
    redirectorRef.current = redirector
    const keyboard = new KeyBoardHelper(desktop, redirector)
    keyboardRef.current = keyboard
    mouseHelperRef.current = new MouseHelper(
      desktop,
      redirector,
      Math.max(33, mouseDebounceTime)
    )
    desktop.bpp = encodingRef.current
    desktop.onSend = redirector.send.bind(redirector)
    redirector.onProcessData = desktop.processData.bind(desktop)
    redirector.onSendKvmData = desktop.onSendKvmData.bind(desktop)
    if (worker == null) {
      const processor = new DataProcessor(redirector, desktop)
      desktop.onProcessData = processor.processData.bind(processor)
      redirector.onStart = desktop.start.bind(desktop)
      redirector.onNewState = desktop.onStateChange.bind(desktop)
    } else {
      desktop.onProcessData = (data) => worker.push(data)
      redirector.onStart = () => {
        desktop.start()
        worker.start(desktop.bpp, {
          send: (data) => redirector.send(data),
          ready: (width, height) => {
            desktop.state = 4
            desktop.rotation = 0
            desktop.ScreenWidth = desktop.width = desktop.rwidth = width
            desktop.ScreenHeight = desktop.height = desktop.rheight = height
          },
          error: (message) => {
            logger.warn(message)
            redirector.onError()
          }
        })
      }
      redirector.onNewState = (state) => {
        if (state === 0 && redirectorRef.current === redirector) worker.stop()
      }
    }
    redirector.onStateChanged = (_redirector, state) => {
      if (redirectorRef.current !== redirector) return
      if (state === 0) {
        redirectorRef.current = null
        keyboard.UnGrabKeyInput()
        keyboardRef.current = null
        mouseHelperRef.current?.UnGrabMouseInput()
        mouseHelperRef.current = null
      }
      setKvmstate(state)
    }
    redirector.onError = () => {
      if (redirectorRef.current !== redirector) return
      releaseConnection()
      setKvmstate(0)
    }
    redirector.start(WebSocket)
    if (redirectorRef.current === redirector) keyboard.GrabKeyInput()
  }, [authToken, deviceId, mouseDebounceTime, mpsServer, releaseConnection])

  const stopKVM = useCallback((): void => {
    cancelReconnect()
    releaseConnection()
    setKvmstate(0)
  }, [cancelReconnect, releaseConnection])

  const changeDesktopSettings = useCallback(
    ({ encoding }: { encoding: number }): void => {
      if (encodingRef.current === encoding) return
      encodingRef.current = encoding
      if (kvmstate !== 2) return
      cancelReconnect()
      releaseConnection()
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null
        startKVM()
      }, ENCODING_RECONNECT_DELAY_MS)
    },
    [cancelReconnect, kvmstate, releaseConnection, startKVM]
  )

  const saveCanvas = useCallback((canvas: HTMLCanvasElement): void => {
    canvasRef.current = canvas
  }, [])

  // Toggles KVM connection on/off based on current state
  const handleConnectClick = useCallback(
    (_e: React.MouseEvent): void => {
      if (kvmstate === 0) {
        startKVM()
      } else if (kvmstate === 1) {
        // Currently connecting - no action
      } else if (kvmstate === 2) {
        stopKVM()
      }
    },
    [kvmstate, startKVM, stopKVM]
  )

  // Cancel an old session before using a new device, relay, or token.
  useEffect(() => {
    setKvmstate(0)
    return () => {
      cancelReconnect()
      releaseConnection()
    }
  }, [
    deviceId,
    mpsServer,
    authToken,
    mouseDebounceTime,
    cancelReconnect,
    releaseConnection
  ])

  useEffect(() => {
    return () => {
      workerRef.current?.dispose()
      workerRef.current = undefined
    }
  }, [])

  const forwardMouseMove = useCallback((event: MouseEvent): void => {
    mouseHelperRef.current?.mousemove(event)
  }, [])

  const forwardWheel = useCallback((event: WheelEvent): void => {
    mouseHelperRef.current?.wheel?.(event)
  }, [])

  // Returns current connection state for child components
  const getConnectState = useCallback(() => kvmstate, [kvmstate])

  return (
    <div
      className={containerClassName}
      style={containerStyle ?? DEFAULT_CONTAINER_STYLES}
    >
      {autoConnect === true && (
        <Header
          key='kvm_header'
          handleConnectClick={handleConnectClick}
          getConnectState={getConnectState}
          kvmstate={kvmstate}
          changeDesktopSettings={changeDesktopSettings}
          className={headerClassName}
          style={headerStyle}
          connectButtonClassName={connectButtonClassName}
          connectButtonStyle={connectButtonStyle}
          encodingClassName={encodingClassName}
          encodingStyle={encodingStyle}
          encodingSelectClassName={encodingSelectClassName}
          encodingSelectStyle={encodingSelectStyle}
        />
      )}
      <PureCanvas
        key='kvm_comp'
        elementRef={saveCanvas}
        nativeWheel={forwardWheel}
        canvasHeight={canvasHeight}
        canvasWidth={canvasWidth}
        className={canvasClassName}
        style={canvasStyle}
        nativeMouseMove={forwardMouseMove}
        mouseDown={(event) => {
          if (mouseHelperRef.current !== null) {
            mouseHelperRef.current.mousedown(event.nativeEvent)
          }
        }}
        mouseUp={(event) => {
          if (mouseHelperRef.current !== null) {
            mouseHelperRef.current.mouseup(event.nativeEvent)
          }
        }}
      />
    </div>
  )
}
