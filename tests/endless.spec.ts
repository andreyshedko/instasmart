import { expect,test } from '@playwright/test';
import cards from '../src/content.json' with {type:'json'};

test('лента переходит через границу каталога и возвращается к предыдущей карточке',async({page})=>{
  test.setTimeout(90000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173');
  const current=page.locator('[data-current=true] h1');
  await expect(current).toContainText('Венере');
  const titles=new Set<string>();
  for(let turn=0;turn<cards.length;turn++){
    const title=await current.innerText();
    expect(titles.has(title)).toBe(false);
    titles.add(title);
    await page.keyboard.press('ArrowDown');
    await expect(current).not.toHaveText(title);
  }
  const repeated=await current.innerText();
  expect(titles.has(repeated)).toBe(true);
  await page.getByRole('button',{name:'Предыдущая карточка'}).click();
  await expect(current).toHaveText([...titles].at(-1)!);
  await expect(page.locator('.snap-panel')).toHaveCount(3);
  await expect(page.getByText(/\d+\s*\/\s*120/)).toHaveCount(0);
});

test('плавный переход сохраняет показанную публикацию после остановки', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('http://127.0.0.1:4173');
  await expect(page.locator('[data-current=true] h1')).toContainText('Венере');
  const moved = await page.locator('.viewport').evaluate(async el => {
    const start = el.scrollTop;
    const target = el.children[2] as HTMLElement;
    const destination = target.offsetTop;
    let inBetween = false;
    return new Promise<boolean>(resolve => {
      const deadline = performance.now() + 4000;
      const frame = () => {
        if (el.scrollTop > start + 1 && el.scrollTop < destination - 1) inBetween = true;
        if (target.dataset.current === 'true') resolve(inBetween && el.children[1] === target);
        else if (performance.now() > deadline) resolve(false);
        else requestAnimationFrame(frame);
      };
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true}));
      frame();
    });
  });
  expect(moved).toBe(true);
});
