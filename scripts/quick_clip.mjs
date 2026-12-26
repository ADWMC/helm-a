#!/usr/bin/env node
// 免面板快捷脚本：
//   node scripts/quick_clip.mjs          剪贴板文本 → 存任务 → 剪贴板换成 TASK:<id>
//   node scripts/quick_clip.mjs --image  剪贴板文本 → 渲染 PNG 直接写回剪贴板（零明文残留）
import { storeTask } from './lib/store.mjs';
import {
  readWindowsClipboardText,
  renderTextToPngBase64,
  writeWindowsClipboardText,
} from './lib/image.mjs';

async function main() {
  const imageMode = process.argv.includes('--image');
  const text = (await readWindowsClipboardText()).trim();
  if (!text) {
    process.stderr.write('error: clipboard is empty\n');
    process.exitCode = 1;
    return;
  }
  if (imageMode) {
    await renderTextToPngBase64(text, { toClipboard: true });
    process.stdout.write('image copied to clipboard\n');
    return;
  }
  const { token } = storeTask(text);
  await writeWindowsClipboardText(token);
  process.stdout.write(`${token}\n`);
}

main().catch((err) => {
  process.stderr.write(`error: ${err.message}\n`);
  process.exitCode = 1;
});
