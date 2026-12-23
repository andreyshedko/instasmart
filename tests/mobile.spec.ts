import {test, expect, devices} from '@playwright/test'

test('На сенсорном экране один свайп открывает следующую карточку',async({browser})=>{
  const context=await browser.newContext({...devices['iPhone 12']})
  const page=await context.newPage()
  await page.goto('http://127.0.0.1:4173')
  const heading=page.locator('[data-current=true] h1')
  await expect(heading).toContainText('Венере')
  const bounds = await page.locator('.viewport').boundingBox()
  if (!bounds) throw new Error('Лента скрыта')
  const x = Math.round(bounds.x + bounds.width * .42)
  const start = Math.round(bounds.y + bounds.height * .8)
  const distance = Math.round(bounds.height * .66)
  const cdp=await context.newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:start}]})
  for(let step=1;step<=16;step++){
    const y = Math.round(start - distance * step / 16)
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]})
    await page.waitForTimeout(17)
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await expect(heading).toContainText('Три сердца')
  await page.waitForTimeout(400)
  await expect(heading).toContainText('Три сердца')
  await context.close()
})

test('Установленный кэш открывает карточку и викторину без сети',async({page,context})=>{
  const url='http://127.0.0.1:4173/card/two-coins'
  await page.goto(url)
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready
    if(!navigator.serviceWorker.controller) await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}))
  })
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('[data-current=true] h1')).toContainText('монеты')
  await page.getByRole('button',{name:'Два орла',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('Ровно один орёл')
})

test('Коллекция сохраняет карточку и восстанавливается после перезапуска',async({page})=>{
  await page.goto('http://127.0.0.1:4173/card/mug')
  await expect(page.locator('[data-current=true] h1')).toContainText('кружка')
  await page.getByRole('button',{name:'Чуть глубже'}).click()
  await page.getByRole('button',{name:'В коллекцию'}).click()
  await page.getByPlaceholder('Название коллекции').fill('Для обсуждения')
  await page.getByRole('button',{name:'Создать',exact:true}).click()
  await expect(page.getByRole('checkbox',{name:'Для обсуждения'})).toBeChecked()
  await page.reload()
  await page.locator('nav button').filter({hasText:'Сохранённое'}).click()
  await page.getByRole('button',{name:'Для обсуждения'}).click()
  await expect(page.locator('.list-card')).toContainText('кружка')
})

test('прекеш открывает не открытую ранее карточку без сети', async ({ page, context }) => {
  await page.goto('http://127.0.0.1:4173/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      )
  })
  await context.setOffline(true)
  await page.goto('http://127.0.0.1:4173/card/venus/')
  await expect(page.locator('[data-current=true] h1')).toContainText('Венере')
  await context.setOffline(false)
})

test('По прямой ссылке доступны метаданные и два PNG',async({request})=>{
  const root='http://127.0.0.1:4173'
  const response=await request.get(root+'/card/pins/')
  expect(await response.text()).toContain('property="og:title" content="Что Адам Смит')
  for(const height of [1350,1920]){
    const image=await request.get(root+'/share/pins-'+height+'.png')
    const data=await image.body()
    expect(data.readUInt32BE(16)).toBe(1080)
    expect(data.readUInt32BE(20)).toBe(height)
  }
})
