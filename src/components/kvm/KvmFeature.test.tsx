/*********************************************************************
 * Copyright (c) Intel Corporation 2026
 * SPDX-License-Identifier: Apache-2.0
 **********************************************************************/

import { fireEvent, render, screen } from '@testing-library/react'
import { MouseHelper } from '@device-management-toolkit/ui-toolkit/core'
import { KVM } from './UI'

const props = {
  deviceId: 'device-guid',
  mpsServer: 'http://relay.test',
  canvasHeight: '768px',
  canvasWidth: '1366px',
  authToken: 'test-token',
  autoConnect: true
}

it('forwards a native move once with the shared 33 ms limiter and releases it on unmount', () => {
  const move = vi.spyOn(MouseHelper.prototype, 'mousemove')
  const release = vi.spyOn(MouseHelper.prototype, 'UnGrabMouseInput')
  try {
    const { unmount } = render(<KVM {...props} mouseDebounceTime={5} />)
    fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
    const canvas = screen.getByTestId('pure-canvas-testid')
    fireEvent.mouseMove(canvas, { clientX: 10, clientY: 20 })
    expect(move).toHaveBeenCalledTimes(1)
    expect((move.mock.contexts[0] as MouseHelper).debounceTime).toBe(33)
    expect(move.mock.calls[0][0]).toBeInstanceOf(MouseEvent)
    unmount()
    expect(release.mock.contexts).toContain(move.mock.contexts[0])
    fireEvent.mouseMove(canvas)
    expect(move).toHaveBeenCalledTimes(1)
  } finally {
    move.mockRestore()
    release.mockRestore()
  }
})
