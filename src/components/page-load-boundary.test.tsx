import { render, screen, waitFor } from '@testing-library/react'

import { PageLoadError } from '@/app/lazy-page'
import { PageLoadBoundary } from '@/components/page-load-boundary'
import { newerRelease } from '@/lib/app-version'

function Missing(): never {
  throw new PageLoadError(new TypeError('Failed to fetch dynamically imported module'))
}

const live = (commit: string) =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ commit, assets: [] }))))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.stubEnv('VITE_COMMIT', 'old')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('a tab older than the live release [R-APP-541]', () => {
  it('reloads when a page is missing and another release is live, once for it', async () => {
    live('new')
    const reload = vi.fn()
    const { unmount } = render(
      <PageLoadBoundary reload={reload}>
        <Missing />
      </PageLoadBoundary>,
    )
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    unmount()
    const again = vi.fn()
    const fetched = live('new')
    fetched.mockClear()
    render(
      <PageLoadBoundary reload={again}>
        <Missing />
      </PageLoadBoundary>,
    )
    await waitFor(() => expect(fetched).toHaveBeenCalled())
    await fetched.mock.results[0]?.value
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(again).not.toHaveBeenCalled()
    expect(screen.getByTestId('page-load-failed')).toBeInTheDocument()
  })

  it('knows no newer release when its own is live, the answer is lost or it has no commit', async () => {
    live('old')
    expect(await newerRelease()).toBeNull()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await newerRelease()).toBeNull()
    live('new')
    expect(await newerRelease('')).toBeNull()
  })
})
