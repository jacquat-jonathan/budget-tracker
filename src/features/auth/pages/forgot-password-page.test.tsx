import { AuthError } from '@supabase/supabase-js'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ForgotPasswordPage } from '@/features/auth/pages/forgot-password-page'
import { renderRoutes } from '@/test/render'
import { createSupabaseMock } from '@/test/supabase-mock'

const mock = vi.hoisted(() => ({ current: null as ReturnType<typeof createSupabaseMock> | null }))

vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return mock.current?.client
  },
}))

function renderPage() {
  mock.current = createSupabaseMock(null)
  renderRoutes([{ path: '/forgot-password', element: <ForgotPasswordPage /> }], '/forgot-password')
  return mock.current.client.auth
}

async function send(email: string) {
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
}

describe('ForgotPasswordPage', () => {
  it('asks for a link that leads to the page where the new password is chosen', async () => {
    const auth = renderPage()
    await send('ana@example.test')
    expect(await screen.findByText('Check your inbox')).toBeInTheDocument()
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('ana@example.test', {
      redirectTo: `${window.location.origin}/reset-password`,
    })
  })

  it('never says whether the address has an account', async () => {
    renderPage()
    await send('nobody@example.test')
    expect(
      await screen.findByText(/^If an account exists for nobody@example\.test/),
    ).toBeInTheDocument()
  })

  it('refuses an address that is not one, without a call', async () => {
    const auth = renderPage()
    await send('not-an-email')
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('says why no email was sent and lets the user try again', async () => {
    const auth = renderPage()
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: new AuthError('too many', 429, 'over_email_send_rate_limit'),
    })
    await send('ana@example.test')
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement()
    expect(screen.queryByText('Check your inbox')).not.toBeInTheDocument()

    auth.resetPasswordForEmail.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement()

    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByText('Check your inbox')).toBeInTheDocument()
  })
})
