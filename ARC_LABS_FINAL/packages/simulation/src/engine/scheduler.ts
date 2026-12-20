/**
 * İşbirlikçi zamanlama: uzun hesaplamalar zaman dilimleri arasında olay
 * döngüsüne döner; böylece duraklatma/iptal iletileri (özellikle işçi iş
 * parçacığında) gecikmeden işlenir.
 */

type Resolver = () => void;

let channel: MessageChannel | null = null;
const pending: Resolver[] = [];

function viaMessageChannel(): Promise<void> {
  if (channel === null) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const resolve = pending.shift();
      resolve?.();
    };
    // Node'da açık bir port süreci canlı tutar: başvuruyu bırak.
    (channel.port1 as unknown as { unref?: () => void }).unref?.();
    (channel.port2 as unknown as { unref?: () => void }).unref?.();
  }
  return new Promise<void>((resolve) => {
    pending.push(resolve);
    (channel as MessageChannel).port2.postMessage(0);
  });
}

/** Olay döngüsüne bir makro görev süresince döner (tarayıcı zamanlayıcı kısıtlamasına takılmadan). */
export function yieldToEventLoop(): Promise<void> {
  const immediate = (globalThis as { setImmediate?: (callback: () => void) => unknown }).setImmediate;
  if (typeof immediate === 'function') {
    return new Promise<void>((resolve) => {
      immediate(resolve);
    });
  }
  if (typeof MessageChannel === 'function') return viaMessageChannel();
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}
