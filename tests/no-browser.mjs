// What a browser keeps for a page, for tests without one: import this first. desk.ts asks for it as soon as it is loaded.
const none = () => ({ getItem: () => null, setItem() {}, removeItem() {} })
globalThis.localStorage ??= none(); globalThis.sessionStorage ??= none(); globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}
