import { test, expect } from '@playwright/test';

// Two synthetic 160×90 VP8 keyframes: an orange rectangle at opposite ends
// of a blue canvas. No private footage, camera, downloads or ffmpeg required.
const frames = [
  'kAoAnQEqoABaAD6RSKBLpaSjIaPduACwEglnbuVQAHaA/gGEAfoB7//PAdYBzxf7R/BYAvTFQNu1GjObq0HymqmNjN8HoRhqaSVJxWy/HfoG3axq3tYGU1U+KDZAAP7w11/7pP1P9F/e5aKFlf9sx+hstc0LzvRYfnYhLjKiHIklcU6/UFlxYK7l34Vxkr+e4bbck+QTMl6Q+IglKXmxmIz96gb1YbC876vUFqw2lKObkAPx3SYd/iHS0hqrw0fPKuXXOC5gARH/s9PBL5fz078PXeRm9yVy32gu6ExS/vz58AedlQq4Pl3ly3cJek/90Z3gAAAAAAA=',
  '8AgAnQEqoABaAD6RSKBLpaQjIaPbaACwEglnbt1fmEUGlafrN8MACyYqBt2sDKacDCcs7AuKU/TQNJZAegkC4qF9voH/jdiA27ws+KDm28AA/vDXX/VlqIcj/vctFCyPpgRGR8fCDceIUGkmZYZQrWhx+Vvy2tgvFPPVFX/by7I/CNvCAg1aie1s7pE0qiUvv3N6VfD4D7ut4V2PYaTBb6hPUxAxlkClgASt757r3tAv2N5ub0XN0SIyq89o6YIAf/zrpQmkTAAAAAAA',
].map(data => Buffer.from(data, 'base64'));

function syntheticMatch(seconds = 1800) {
  const uint = (number: number, width = 1) => {
    const data = Buffer.alloc(width);
    data.writeUIntBE(number, 0, width);
    return data;
  };
  // All container elements except the streaming Segment fit in two size bytes.
  const element = (id: string, ...children: Buffer[]) => {
    const body = Buffer.concat(children);
    return Buffer.concat([Buffer.from(id, 'hex'), uint(body.length | 0x4000, 2), body]);
  };
  const duration = Buffer.alloc(8);
  duration.writeDoubleBE(seconds * 1000);
  const header = element('1a45dfa3', element('4286', uint(1)), element('42f7', uint(1)),
    element('42f2', uint(4)), element('42f3', uint(8)), element('4282', Buffer.from('webm')),
    element('4287', uint(2)), element('4285', uint(2)));
  const info = element('1549a966', element('2ad7b1', uint(1_000_000, 4)), element('4489', duration),
    element('4d80', Buffer.from('test')), element('5741', Buffer.from('test')));
  const tracks = element('1654ae6b', element('ae', element('d7', uint(1)), element('73c5', uint(1)),
    element('83', uint(1)), element('86', Buffer.from('V_VP8')),
    element('e0', element('b0', uint(160)), element('ba', uint(90)))));
  const clusters = Array.from({ length: seconds }, (_, t) =>
    element('1f43b675', element('e7', uint(t * 1000, 4)),
      element('a3', Buffer.from([0x81, 0, 0, 0x80]), frames[t % 2])));
  return Buffer.concat([header, Buffer.from('18538067ff', 'hex'), info, tracks, ...clusters]);
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('长视频在同一页定位、精剪与触控选人，更换片头后重选球员', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const file = page.getByTestId('new-project-video-input');
  await file.setInputFiles({ name: 'empty.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('alert')).toContainText('请选择');
  await file.setInputFiles({ name: 'match.webm', mimeType: 'video/webm', buffer: syntheticMatch() });
  const start = page.getByLabel('起点', { exact: true });
  const end = page.getByLabel('终点', { exact: true });
  const full = page.getByRole('slider', { name: '全场定位' });
  await expect(full).toHaveAttribute('max', '1800');
  await expect(end).toHaveValue('00:08.00');
  await full.fill('900');
  await expect(start).toHaveValue('14:56.00');
  await expect(end).toHaveValue('15:04.00');

  await start.fill('05:65');
  await start.press('Enter');
  await expect(page.getByRole('alert')).toContainText('请输入');
  await expect(start).toHaveValue('14:56.00');
  await start.fill('12:35.07');
  await start.press('Enter');
  await expect(start).toHaveValue('12:35.07');
  await expect(end).toHaveValue('12:43.07');
  await expect(start).toHaveAttribute('aria-invalid', 'false');
  const handle = page.getByRole('slider', { name: '拖动起点' });
  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 36, y, { steps: 6 });
  await page.mouse.up();
  // 36 px moves the local selection by about two seconds, not several minutes.
  const newStart = Number(await handle.getAttribute('aria-valuenow'));
  expect(newStart).toBeGreaterThan(756);
  expect(newStart).toBeLessThan(759);
  await expect(end).toHaveValue('12:43.07');
  await button('终点提前 0.1 秒').tap();
  await expect(end).toHaveValue('12:42.97');
  await button('在片头定位球员').tap();
  await expect(end).toHaveValue('12:42.97');
  await expect(handle).toHaveAttribute('aria-valuenow', String(newStart));

  const picker = page.getByRole('button', { name: /点选球员胸口/ });
  const jersey = page.getByLabel('球衣号码');
  const submit = button('开始绑骨');
  await button('拦网').tap();
  await jersey.fill('ab');
  await expect(jersey).toHaveValue('');
  await jersey.fill('7');
  await expect(submit).toBeDisabled();
  await picker.tap({ position: { x: 114, y: 90 } });
  await expect(submit).toBeEnabled();
  await expect(page.getByText('#7')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Changing only the end keeps the selected player and the chosen shot intact.
  await button('终点提前 0.1 秒').tap();
  await expect(submit).toBeEnabled();
  await expect(picker).toHaveCount(0);
  await button('查看已选球员').tap();
  await expect(page.getByText('#7')).toBeVisible();
  await button('起点推迟 0.1 秒').tap();
  await expect(page.getByText('#7')).toHaveCount(0);
  await expect(button('拦网')).toHaveAttribute('aria-pressed', 'true');
  await expect(jersey).toHaveValue('7');
  await expect(submit).toBeDisabled();
  await picker.tap({ position: { x: 152, y: 109 } });
  await expect(submit).toBeEnabled();
  await expect(page.getByText('#7')).toBeVisible();
  await button('返回导入').tap();
  await expect(page.getByRole('heading', { name: '排球动作分析' })).toBeVisible();
  await expect(button('导入视频')).toBeEnabled();
});

test('短片可直接点选，预览到文件末尾后自动回到选中球员', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project-video-input').setInputFiles({
    name: 'short.webm', mimeType: 'video/webm', buffer: syntheticMatch(2),
  });
  const picker = page.getByRole('button', { name: /点选球员胸口/ });
  await expect(page.getByLabel('终点', { exact: true })).toHaveValue('00:02.00');
  await expect(page.getByRole('slider', { name: '全场定位' })).toHaveCount(0);
  await picker.press('Enter');
  await picker.press('ArrowRight');
  await expect(page.getByText('请填写号码')).toBeVisible();
  await page.getByRole('button', { name: '定位到终点' }).tap();
  await expect(picker).toHaveCount(0);
  await page.getByRole('button', { name: '回到片头重新选人' }).tap();
  await expect(picker).toBeFocused();
  await page.getByLabel('球衣号码').fill('23');
  await expect(page.getByText('#23')).toBeVisible();
  await page.getByRole('button', { name: '预览片段' }).tap();
  await expect(page.getByRole('button', { name: '暂停预览' })).toBeVisible();
  await expect(page.getByText('#23')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: '开始绑骨' })).toBeEnabled();
});
