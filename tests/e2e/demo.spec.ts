import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test('手机示例不载入模型，不创建记录，切换动作和定位曲线', async ({ page }) => {
  const paths: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/')) paths.push(r.url());
  });
  await page.goto('/');
  await expect(page.locator('img[src*="spike"]')).toHaveCount(0);
  await page.getByRole('link', { name: '查看示例' }).tap();
  await expect(page.getByRole('heading', { name: '#27 实战示例' })).toBeVisible();
  const slider = page.getByRole('slider', { name: '回放进度' });
  await expect(slider).toHaveValue('3');
  await page.getByRole('button', { name: '播放', exact: true }).tap();
  await expect(slider).not.toHaveValue('3');
  await page.getByRole('button', { name: '暂停', exact: true }).tap();
  await page.getByText('拦网', { exact: true }).tap();
  await expect(slider).toHaveValue('3.3');
  await page.getByText('接一传', { exact: true }).tap();
  await expect(page.getByRole('heading', { name: '右膝角度变化' })).toBeVisible();
  await page.getByRole('button', { name: /最小/ }).tap();
  await expect(slider).not.toHaveValue('2.9');
  expect(paths).toEqual([]);
  await page.goto('/app/projects');
  await expect(page.getByTestId('project-card')).toHaveCount(0);
  for (const url of ['/docs', '/methodology', '/app/demo', '/app/settings', '/']) {
    await page.goto(url);
    await expect(page.locator('h1').first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    if (url === '/docs')
      expect((await page.locator('ol p').first().boundingBox())!.width).toBeGreaterThan(260);
  }
});
test('手机剪出短片，真实模型暂停、续算和本机回顾', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/private/pose-test.mp4');
  test.skip(!fs.existsSync(file), '本机私有测试片缺失');
  await page.goto('/');
  await page.getByTestId('new-project-video-input').setInputFiles(file);
  const end = page.getByLabel('终点', { exact: true });
  await end.fill('00:04.20');
  await end.press('Enter');
  await expect(end).toHaveValue('00:04.20');
  await page.getByRole('button', { name: /在片头定位球员/ }).tap();
  await page.getByRole('button', { name: '扣球', exact: true }).tap();
  await page.locator('#jersey').fill('7');
  const pick = page.getByRole('button', { name: /点选球员胸口/ });
  const b = await pick.boundingBox();
  await pick.tap({ position: { x: b!.width * 0.277, y: b!.height * 0.523 } });
  await page.getByRole('button', { name: '开始绑骨' }).tap();
  const stop = page.getByRole('button', { name: '暂停绑骨' });
  await expect(stop).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(
    () => Number(document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')) >= 15,
  );
  await stop.tap();
  await page.getByRole('button', { name: '继续绑骨' }).tap();
  await expect(page.locator('canvas[aria-label^="三维骨架"]')).toBeVisible({ timeout: 90000 });
  await page.getByText('测量说明与更多工具').tap();
  await expect(page.getByText(/已保存静音选段/)).toBeVisible();
  await page.getByRole('link', { name: '查看训练回顾' }).tap();
  await expect(page.getByTestId('project-card')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '训练变化' })).toBeVisible();
});

test('public demo loads only motion data', async ({ page }) => {
 const requests:string[]=[];
 page.on('request',req=>{if(req.url().includes('/local-video/') || req.resourceType()==='media')requests.push(req.url())});
 await page.goto('/app/demo');
 await expect(page.locator('canvas[aria-label^="三维骨架"]')).toBeVisible();
 await expect(page.locator('video')).toHaveCount(0);
 expect(requests).toEqual([]);
});
