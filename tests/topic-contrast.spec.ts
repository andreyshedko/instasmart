import {test, expect, type Locator} from '@playwright/test'

// Use the rendered card background, including the selected state.
async function contrast(label:Locator, surfaceSelector='button'){
  return label.evaluate((el, selector)=>{
    const luminance=(rgb:string)=>{
      const [r,g,b]=rgb.match(/[\d.]+/g)!.slice(0,3).map(n=>{
        const c=Number(n)/255
        return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4
      })
      return .2126*r+.7152*g+.0722*b
    }
    const ink=luminance(getComputedStyle(el).color)
    const surface=luminance(getComputedStyle(el.closest(selector)!).backgroundColor)
    return (Math.max(ink,surface)+.05)/(Math.min(ink,surface)+.05)
  },surfaceSelector)
}
for(const theme of ['system-dark','dark','system-light','light']){
  test('Читаемый текст в карточках тем: '+theme,async({page})=>{
    await page.emulateMedia({colorScheme:theme==='system-dark'||theme==='light'?'dark':'light'})
    await page.setViewportSize({width:390,height:844})
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button',{name:'Настройки',exact:true}).last().click()
    await page.getByRole('button',{name:theme==='light'?'Светлое':theme==='dark'?'Тёмное':'Системное',exact:true}).click()
    await page.getByRole('slider').fill('2')
    await page.getByRole('button',{name:'Закрыть'}).click()
    const modes=page.getByRole('group',{name:'Режим ленты'})
    const widths=await modes.locator('button').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width))
    expect(Math.max(...widths)-Math.min(...widths)).toBeLessThan(1)
    expect(await modes.evaluate(el=>Math.abs(el.clientWidth-document.querySelector('header')!.clientWidth))).toBeLessThan(2)
    await page.getByRole('button',{name:'Сохранить',exact:true}).click()
    await page.getByRole('button',{name:'Чуть глубже'}).click()
    const related=page.getByRole('dialog').locator('.list-card').first()
    await expect(related).toBeVisible()
    expect(await contrast(related)).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button',{name:'Закрыть'}).click()
    await page.locator('nav button').filter({hasText:'Сохранённое'}).click()
    const saved=page.locator('.library .list-card').first()
    await expect(saved.locator('h2')).toContainText('Венере')
    expect(await saved.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
    expect(await page.locator('nav .nav-label').filter({hasText:'Сохранённое'}).evaluate(el=>getComputedStyle(el).whiteSpace)).toBe('nowrap')
    await page.getByRole('button',{name:'Профиль',exact:true}).click()
    for(const metric of await page.locator('.profile-stats strong').all())expect(await contrast(metric,'.profile-stats > div')).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button',{name:'Темы',exact:true}).click()
    const topic=page.locator('.topic-grid button').filter({hasText:'Человеческий мозг'})
    const label=topic.locator('.topic-name')
    await expect(label).toBeVisible()
    expect(await contrast(label)).toBeGreaterThanOrEqual(4.5)
    await topic.click()
    await expect(topic).toHaveAttribute('aria-pressed','true')
    expect(await contrast(label)).toBeGreaterThanOrEqual(4.5)
    const card=page.locator('.library .list-card').first()
    for(const selector of ['small','h2'])expect(await contrast(card.locator(selector))).toBeGreaterThanOrEqual(4.5)
    expect(await topic.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  })
}
