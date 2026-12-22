/*********************************************************************
 * Copyright (c) Intel Corporation 2026
 * SPDX-License-Identifier: Apache-2.0
 **********************************************************************/

import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import {
  AMTKvmDataRedirector,
  DataProcessor
} from '@device-management-toolkit/ui-toolkit/core'
import { LegacyKvmWorker } from '../../mocks/ui-toolkit-core'
import { KVM } from './UI'

const props = {
  deviceId: 'device-guid',
  mpsServer: 'http://relay.test',
  canvasHeight: '768px',
  canvasWidth: '1366px',
  authToken: 'test-token',
  autoConnect: true
}

it('uses one worker across connections and keeps the legacy socket on the main thread', () => {
  const worker = {
    start: vi.fn(),
    push: vi.fn(),
    stop: vi.fn(),
    dispose: vi.fn()
  }
  const create = vi.spyOn(LegacyKvmWorker, 'create').mockReturnValue(worker)
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
  const start = vi
    .spyOn(AMTKvmDataRedirector.prototype, 'start')
    .mockImplementation(function (this: AMTKvmDataRedirector) {
      this.onStateChanged(this, 2)
      this.onStart()
    })
  const send = vi.spyOn(AMTKvmDataRedirector.prototype, 'send')
  try {
    const view = render(
      <StrictMode>
        <KVM {...props} mouseDebounceTime={200} />
      </StrictMode>
    )
    expect(create).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
    expect(create).toHaveBeenCalledExactlyOnceWith(
      screen.getByTestId('pure-canvas-testid')
    )
    expect(context).not.toHaveBeenCalled()
    const redirector = start.mock.contexts[0] as AMTKvmDataRedirector
    redirector.onProcessData('rfb-data')
    expect(worker.push).toHaveBeenCalledExactlyOnceWith('rfb-data')
    worker.start.mock.calls[0][1].send('rfb-reply')
    expect(send).toHaveBeenCalledExactlyOnceWith('rfb-reply')
    expect(send.mock.contexts[0]).toBe(redirector)
    fireEvent.click(screen.getByRole('button', { name: 'kvm.disconnect' }))
    fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
    expect(worker.start).toHaveBeenCalledTimes(2)
    expect(create).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(worker.dispose).toHaveBeenCalledTimes(1)
  } finally {
    vi.restoreAllMocks()
  }
})

it('uses the 2D canvas and legacy decoder when no worker is available', () => {
  const start = vi.spyOn(AMTKvmDataRedirector.prototype, 'start')
  const process = vi.spyOn(DataProcessor.prototype, 'processData')
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
  try {
    render(<KVM {...props} mouseDebounceTime={200} />)
    fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
    expect(context).toHaveBeenCalledWith('2d')
    const redirector = start.mock.contexts[0] as AMTKvmDataRedirector
    act(() => redirector.onProcessData('legacy-rfb'))
    expect(process).toHaveBeenCalledExactlyOnceWith('legacy-rfb')
  } finally {
    vi.restoreAllMocks()
  }
})
