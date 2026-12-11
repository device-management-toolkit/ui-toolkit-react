/*********************************************************************
 * Copyright (c) Intel Corporation 2026
 * SPDX-License-Identifier: Apache-2.0
 **********************************************************************/

import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  AMTDesktop,
  AMTKvmDataRedirector
} from '@device-management-toolkit/ui-toolkit/core'
import { KVM } from './UI'

const props = {
  deviceId: 'device-guid',
  mpsServer: 'http://relay.test',
  canvasHeight: '768px',
  canvasWidth: '1366px',
  authToken: 'test-token',
  autoConnect: true
}

function connect() {
  fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
}

function selectRle16() {
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(AMTKvmDataRedirector.prototype, 'start').mockImplementation(
    function (this: AMTKvmDataRedirector) {
      this.onStateChanged(this, 2)
    }
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('connects immediately and opens a fresh RLE16 session after 800 ms', () => {
  const desktopStart = vi.spyOn(AMTDesktop.prototype, 'start')
  const sockets = vi.mocked(AMTKvmDataRedirector.prototype.start)
  const stop = vi.spyOn(AMTKvmDataRedirector.prototype, 'stop')
  render(<KVM {...props} mouseDebounceTime={200} />)
  connect()
  expect(sockets).toHaveBeenCalledTimes(1)
  const first = sockets.mock.contexts[0] as AMTKvmDataRedirector
  selectRle16()
  expect(stop.mock.contexts).toContain(first)
  act(() => vi.advanceTimersByTime(799))
  expect(sockets).toHaveBeenCalledTimes(1)
  act(() => vi.advanceTimersByTime(1))
  expect(sockets).toHaveBeenCalledTimes(2)
  const second = sockets.mock.contexts[1] as AMTKvmDataRedirector
  expect(second).not.toBe(first)
  second.onStart()
  expect((desktopStart.mock.contexts[0] as AMTDesktop).bpp).toBe(2)
  act(() => first.onStateChanged(first, 0))
  expect(
    screen.getByRole('button', { name: 'kvm.disconnect' })
  ).toBeInTheDocument()
})

it.each(['disconnect', 'unmount', 'device change'] as const)(
  'cancels a reconnect on %s',
  (action) => {
    const sockets = vi.mocked(AMTKvmDataRedirector.prototype.start)
    const view = render(<KVM {...props} mouseDebounceTime={200} />)
    connect()
    selectRle16()
    if (action === 'disconnect')
      fireEvent.click(screen.getByRole('button', { name: 'kvm.disconnect' }))
    if (action === 'unmount') view.unmount()
    if (action === 'device change')
      view.rerender(
        <KVM {...props} mouseDebounceTime={200} deviceId='next-guid' />
      )
    act(() => vi.advanceTimersByTime(1000))
    expect(sockets).toHaveBeenCalledTimes(1)
  }
)
