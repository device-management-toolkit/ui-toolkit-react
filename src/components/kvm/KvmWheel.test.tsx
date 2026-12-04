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

it('forwards cancelable native wheel events and removes the listener with the canvas', () => {
  const mouse = MouseHelper.prototype as MouseHelper & {
    wheel: (event: WheelEvent) => boolean
  }
  const wheel = vi.spyOn(mouse, 'wheel').mockImplementation((event) => {
    event.preventDefault()
    return false
  })
  try {
    const { unmount } = render(<KVM {...props} mouseDebounceTime={200} />)
    fireEvent.click(screen.getByRole('button', { name: 'kvm.connect' }))
    const canvas = screen.getByTestId('pure-canvas-testid')
    const event = new WheelEvent('wheel', {
      deltaY: -50,
      deltaMode: 0,
      cancelable: true,
      bubbles: true
    })
    expect(fireEvent(canvas, event)).toBe(false)
    expect(wheel).toHaveBeenCalledExactlyOnceWith(event)
    unmount()
    fireEvent.wheel(canvas, { deltaY: 50 })
    expect(wheel).toHaveBeenCalledTimes(1)
  } finally {
    wheel.mockRestore()
  }
})
