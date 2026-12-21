import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'

import { LanguageSelect } from '@/components/preferences/language-select'
import i18n, { currentLanguage } from '@/lib/i18n'
import * as load from '@/locales/load'

async function chooseFrench() {
  await userEvent.click(screen.getByRole('button', { name: 'Language' }))
  await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Français' }))
}

afterEach(async () => {
  vi.restoreAllMocks()
  await i18n.changeLanguage('en')
})

describe('the language menu [R-I18N-003]', () => {
  it('switches the language', async () => {
    render(<LanguageSelect />)
    await chooseFrench()
    await waitFor(() => expect(currentLanguage()).toBe('fr'))
    expect(await screen.findByRole('button', { name: 'Langue' })).toHaveTextContent('fr')
  })

  it('stays in the current language and says so when the other cannot be downloaded', async () => {
    vi.spyOn(load, 'readLanguage').mockRejectedValue(new TypeError('Failed to fetch'))
    const error = vi.spyOn(toast, 'error')
    render(<LanguageSelect />)
    await chooseFrench()
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        'The language could not be downloaded. Check your connection and try again.',
      ),
    )
    expect(currentLanguage()).toBe('en')
  })
})
