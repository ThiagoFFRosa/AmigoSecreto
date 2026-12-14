import { expect, test as base, type Page } from '@playwright/test'
import { codes, presenter, sampleWav } from '../fixture'

const test = base.extend({
  baseURL: async ({}, use) => { await use(process.env.NATAL_TEST_BASE_URL) },
})

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
}
async function checkGlass(page: Page, webkit: boolean) {
  const card = page.locator('[data-story-card="invite"]:not([data-glass-shell])')
  const glass = card.locator('.story-glass')
  const filter = () => glass.evaluate(node => getComputedStyle(node).backdropFilter)
  await expect(glass).toBeVisible()
  const frame = await card.boundingBox()
  const viewport = page.viewportSize()
  expect(frame && viewport && Math.abs(frame.x + frame.width / 2 - viewport.width / 2)).toBeLessThan(2)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(0, 0, 0)')
  const refraction = webkit ? () => glass.locator('[data-glass-lens]').evaluate(node => getComputedStyle(node).filter) : filter
  await expect.poll(refraction).toContain('url(')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(filter).toContain('blur(12px)')
  await expect(page.getByLabel('Seu código secreto')).toBeEditable()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(refraction).toContain('url(')
}
async function cardFillsScene(page: Page, theme: string) {
  const card = page.locator('[data-story-card="' + theme + '"]:not([data-glass-shell])')
  const height = () => card.evaluate(node => {
    const scene = node.closest('main')!
    return {
      difference: Math.abs(node.getBoundingClientRect().height - scene.getBoundingClientRect().height),
      proportion: scene.getBoundingClientRect().height / window.innerHeight,
    }
  })
  await expect.poll(async () => (await height()).difference).toBeLessThan(2)
  const minimum = theme === 'result' && (page.viewportSize()?.height ?? 0) < 600 ? .77 : .79
  await expect.poll(async () => (await height()).proportion).toBeGreaterThan(minimum)
}
async function checkKeyboardLayout(page: Page) {
  const field = page.getByRole('textbox', { name: /gostaria de ganhar/ })
  await field.focus()
  const keyboardHeight = await page.evaluate(() => {
    const viewport = window.visualViewport!
    const height = window.innerHeight - 280
    Object.defineProperty(viewport, 'height', { configurable: true, value: height })
    viewport.dispatchEvent(new Event('resize'))
    return height
  })
  try {
    await expect.poll(() => page.locator('.story').evaluate(node => node.getBoundingClientRect().height)).toBe(keyboardHeight)
    await expect.poll(() => field.evaluate(node => {
      const area = node.closest('.story-card-content')!
      const bounds = area.getBoundingClientRect()
      const fieldBounds = node.getBoundingClientRect()
      return area.scrollHeight > area.clientHeight && fieldBounds.top >= bounds.top - 1 && fieldBounds.bottom <= bounds.bottom + 1
    })).toBe(true)
    await expect(field).toBeFocused()
    await noOverflow(page)
  } finally {
    await page.evaluate(() => {
      const viewport = window.visualViewport!
      Reflect.deleteProperty(viewport, 'height')
      viewport.dispatchEvent(new Event('resize'))
    })
  }
}
async function login(page: Page, code: string) {
  await page.goto('/')
  await page.getByLabel('Seu código secreto').fill(code)
  await page.getByRole('button', { name: 'Abrir meu convite' }).click()
}
async function firstSlides(page: Page, capture?: (name: string) => Promise<unknown>) {
  await page.getByRole('button', { name: 'Começar' }).click()
  await page.getByRole('heading', { name: 'VOCÊ!' }).waitFor()
  await expect(page.getByRole('main')).toBeFocused()
  await capture?.('introducao')
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await page.getByRole('button', { name: 'Escolher meu pedido' }).click()
  await page.getByRole('heading', { name: 'Do seu jeito.' }).waitFor()
  await capture?.('pedido')
}
async function reveal(page: Page, capture: (name: string) => Promise<unknown>) {
  await page.getByRole('button', { name: 'Ir para a revelação' }).click()
  await capture('caixa')
  await page.getByRole('button', { name: 'Abrir meu presente' }).click()
  await page.getByRole('button', { name: 'Ver o pedido de presente' }).waitFor()
  await capture('revelacao')
  await page.getByRole('button', { name: 'Ver o pedido de presente' }).click()
  await expect(page.getByRole('heading', { name: /O presente de/ })).toBeVisible()
}

test('convite, pedido, retomada, revelação, edição e repetição', async ({ page }, info) => {
  const webkit = info.project.name === 'webkit-iphone'
  if (webkit) test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const capture = async (name: string) => {
    if (webkit && !['convite', 'revelacao', 'resultado'].includes(name)) return
    await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled', scale: 'css' })
  }
  const index = ['chrome-tv', 'chrome-android', 'webkit-iphone'].indexOf(info.project.name)
  await page.goto('/')
  const publicHtml = (await page.request.get('/')).text()
  expect(await publicHtml).toContain('Uma surpresa especial')
  expect(await publicHtml).not.toContain(codes[index])
  await noOverflow(page)
  await checkGlass(page, webkit)
  await cardFillsScene(page, 'invite')
  await capture('convite')
  await login(page, codes[index])
  const welcomeGlass = page.locator('[data-story-card="welcome"] .story-glass')
  await expect(welcomeGlass).toBeVisible()
  await expect.poll(() => welcomeGlass.evaluate(node => getComputedStyle(node).backdropFilter))
    .toContain(webkit ? 'blur(12px)' : 'url(')
  await expect(page.getByRole('heading', { name: /Olá,/ })).toBeVisible()
  await cardFillsScene(page, 'welcome')
  await expect(page.getByRole('button', { name: 'Rever apresentação' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Editar meu pedido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Som|Animações/i })).toHaveCount(0)
  await capture('saudacao')
  await firstSlides(page, capture)
  await page.getByRole('button', { name: 'Escrever meu pedido' }).click()
  if (info.project.name !== 'chrome-tv') await checkKeyboardLayout(page)
  await page.getByRole('textbox', { name: /gostaria de ganhar/ }).fill('Um cachecol verde')
  await page.getByRole('button', { name: 'Salvar meu pedido' }).click()
  await expect(page.getByRole('heading', { name: 'Muito obrigado!' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Muito obrigado!' })).toBeVisible()
  await reveal(page, capture)
  await noOverflow(page)
  await cardFillsScene(page, 'result')
  await expect(page.locator('.story-final-actions').getByRole('button')).toHaveCount(2)
  await expect.poll(() => page.locator('.story-final-actions').evaluate(node => {
    const scene = document.querySelector('.scene-slot')!
    return node.getBoundingClientRect().top - scene.getBoundingClientRect().bottom
  })).toBeGreaterThan(0)
  if (info.project.name === 'chrome-android') {
    const original = page.viewportSize()!
    for (const size of [{ width: 320, height: 568 }, { width: 430, height: 932 }]) {
      await page.setViewportSize(size)
      await noOverflow(page)
      await cardFillsScene(page, 'result')
    }
    await page.setViewportSize(original)
  }
  await capture('resultado')
  const name = await page.locator('.result-name').innerText()
  await page.getByRole('button', { name: 'Editar meu pedido' }).click()
  await expect(page.getByRole('textbox', { name: /gostaria de ganhar/ })).toBeVisible()
  await expect(page.locator('[data-story-card="edit"] .story-glass')).toBeVisible()
  await capture('edicao')
  await page.getByRole('textbox', { name: /gostaria de ganhar/ }).fill('Agora quero um livro')
  await page.getByRole('button', { name: 'Salvar meu pedido' }).click()
  await expect(page.getByRole('status')).toHaveText('Pedido atualizado!')
  await expect(page.getByText('Pedido atualizado!', { exact: true })).toHaveCount(0, { timeout: 6000 })
  await page.getByRole('button', { name: 'Rever apresentação' }).click()
  await firstSlides(page)
  await expect(page.getByRole('textbox', { name: /gostaria de ganhar/ })).toHaveValue('Agora quero um livro')
  await page.getByRole('button', { name: 'Continuar com meu pedido' }).click()
  await reveal(page, async () => {})
  await expect(page.locator('.result-name')).toHaveText(name)
  await page.getByRole('button', { name: 'Sair ou trocar de participante' }).click()
  await expect(page.getByLabel('Seu código secreto')).toBeVisible()
  await login(page, codes[index])
  await expect(page.locator('.result-name')).toHaveText(name)
  expect(errors).toEqual([])
})

test('ensaio isolado e cerimônia com teclado e recuperação após recarregar', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-tv')
  await page.goto('/live/ensaio')
  await expect(page.getByText('ENSAIO · DADOS FICTÍCIOS')).toBeVisible()
  await page.getByRole('button', { name: 'Reduzir animações' }).click()
  await page.keyboard.press('Enter')
  await expect(page.getByText('O microfone é seu!')).toBeVisible()
  await page.reload()
  await expect(page.getByText('O microfone é seu!')).toBeVisible()
  await page.goto('/live')
  await page.getByLabel('Código de apresentador').fill(presenter)
  await page.getByRole('button', { name: 'Entrar na cerimônia' }).click()
  await expect(page.getByRole('heading', { name: /Quem será/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath('cerimonia-tv.png') })
  await page.getByRole('button', { name: 'Reduzir animações' }).click()
  await page.locator('body').click({ position: { x: 300, y: 300 } })
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Quem vai entregar o presente?')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: 'Retomar', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('roleta-tv.png') })
  await page.keyboard.press('Space')
  await expect(page.getByText('O microfone é seu!')).toBeVisible()
  await page.reload()
  await expect(page.getByText('O microfone é seu!')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Hora de entregar o presente!')).toBeVisible()
  await page.screenshot({ path: info.outputPath('entrega-tv.png') })
  await page.keyboard.press('Enter')
  await expect(page.getByText('1 presente entregue')).toBeVisible()
})

test('permite escolher um arquivo de áudio quando o microfone é negado', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome-android')
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Sem permissão', 'NotAllowedError')),
    })
  })
  await login(page, codes[3])
  await firstSlides(page)
  await page.getByRole('button', { name: 'Gravar um áudio' }).click()
  await page.getByRole('button', { name: 'Começar gravação' }).click()
  await expect(page.getByRole('alert')).toContainText('Não consegui usar seu microfone')
  await page.getByLabel('Escolher áudio').setInputFiles({ name: 'recado.wav', mimeType: 'audio/wav', buffer: sampleWav() })
  await expect(page.getByRole('button', { name: 'Apagar áudio' })).toBeVisible()
  await page.getByRole('button', { name: 'Salvar meu pedido' }).click()
  await expect(page.getByRole('heading', { name: 'Muito obrigado!' })).toBeVisible()
})
