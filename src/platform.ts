/** Renderer-side platform copy. Desktop storage still uses Electron shell APIs. */
export function isApplePlatform(
  ua = globalThis.navigator?.userAgent ?? "",
  platform = globalThis.navigator?.platform ?? "",
) {
  return /Mac|iPhone|iPad|iPod/i.test(platform) || /Mac OS X|Macintosh/i.test(ua);
}

export function trashName(apple = isApplePlatform()) {
  return apple ? "废纸篓" : "回收站";
}

export function revealActionLabel(apple = isApplePlatform()) {
  return apple ? "在访达中显示" : "打开所在文件夹";
}

export function trashConfirmText(apple = isApplePlatform()) {
  return `将录像与访谈记录移入${trashName(apple)}？`;
}
