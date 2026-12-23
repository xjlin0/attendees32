// Chrome no longer allows 'unload' listeners (Permissions policy violation). DevExtreme still adds them,
// so send them to 'pagehide'. Imported before anything that loads DevExtreme.
if (typeof window !== 'undefined' && window.addEventListener) {
  const add = window.addEventListener;
  const remove = window.removeEventListener;
  window.addEventListener = function (this: any, type: string, listener: any, options?: any) {
    return add.call(this || window, type === 'unload' ? 'pagehide' : type, listener, options);
  } as typeof window.addEventListener;
  window.removeEventListener = function (this: any, type: string, listener: any, options?: any) {
    return remove.call(this || window, type === 'unload' ? 'pagehide' : type, listener, options);
  } as typeof window.removeEventListener;
}
export {};
